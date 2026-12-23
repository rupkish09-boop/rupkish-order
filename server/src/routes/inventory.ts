import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { Inventory } from '../models/Inventory.js';
import { Product } from '../models/Product.js';
import { Order } from '../models/Order.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { StockMovement } from '../models/StockMovement.js';
import { runAtomic } from '../config/db.js';
import { applyManualStockAdjustment } from '../services/inventoryService.js';
import { decimalToNumber } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { sendSpreadsheet } from '../utils/spreadsheet.js';

const router = Router();

const adjustmentSchema = z.object({
  mySku: z
    .string()
    .trim()
    .min(1, 'MySKU is required')
    .transform((s) => s.toUpperCase()),
  adjustmentType: z.enum([
    'Add Stock',
    'Remove Stock',
    'Stock Correction',
    'Damaged Stock',
    'Stock Transfer',
  ]),
  quantity: z.coerce.number().int().min(0, 'Quantity must be >= 0'),
  reason: z.string().trim().min(1, 'Reason is required'),
  date: z.coerce.date().default(() => new Date()),
  notes: z.string().trim().optional().default(''),
});

async function getEnrichedInventoryList(userId: mongoose.Types.ObjectId, query: Record<string, unknown>) {
  const [products, inventories] = await Promise.all([
    Product.find({ userId }).sort({ mySku: 1 }),
    Inventory.find({ userId }),
  ]);

  const invMap = new Map(inventories.map((i) => [i.mySku, i]));
  const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : '';
  const mySkuFilter = typeof query.mySku === 'string' ? query.mySku.trim().toLowerCase() : '';
  const companyFilter = typeof query.companyName === 'string' ? query.companyName.trim() : '';
  const stockFilter = typeof query.stockFilter === 'string' ? query.stockFilter.trim() : 'all';
  const minAvail = query.minAvailable !== undefined && query.minAvailable !== '' ? Number(query.minAvailable) : null;
  const maxAvail = query.maxAvailable !== undefined && query.maxAvailable !== '' ? Number(query.maxAvailable) : null;

  const rows = products.map((p) => {
    const inv = invMap.get(p.mySku);
    const availableStock = inv?.availableStock ?? 0;
    const reservedStock = inv?.reservedStock ?? 0;
    const soldQuantity = inv?.soldQuantity ?? 0;
    const returnedQuantity = inv?.returnedQuantity ?? 0;
    const damagedQuantity = inv?.damagedQuantity ?? 0;
    const purchaseRate = decimalToNumber(p.purchaseRate);
    const sellingPrice = decimalToNumber(p.sellingPrice);
    const inventoryValue = availableStock * purchaseRate;
    const threshold = p.lowStockThreshold ?? 5;
    const stockStatus =
      availableStock === 0
        ? 'Out of Stock'
        : availableStock <= threshold
        ? 'Low Stock'
        : 'In Stock';

    return {
      _id: inv?._id ?? p._id,
      productId: p._id,
      mySku: p.mySku,
      companyName: p.companyName,
      companySku: p.companySku,
      productName: p.productName || '',
      category: p.category || '',
      purchaseRate,
      sellingPrice,
      lowStockThreshold: threshold,
      availableStock,
      reservedStock,
      soldQuantity,
      returnedQuantity,
      damagedQuantity,
      inventoryValue,
      stockStatus,
      lastUpdatedAt: inv?.lastUpdatedAt ?? p.updatedAt,
    };
  });

  const filtered = rows.filter((r) => {
    if (search) {
      const hay = `${r.mySku} ${r.companyName} ${r.companySku} ${r.productName}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (mySkuFilter && !r.mySku.toLowerCase().includes(mySkuFilter)) return false;
    if (companyFilter && r.companyName !== companyFilter) return false;
    if (stockFilter === 'low_stock' && r.stockStatus !== 'Low Stock') return false;
    if (stockFilter === 'out_of_stock' && r.availableStock !== 0) return false;
    if (stockFilter === 'in_stock' && r.stockStatus !== 'In Stock') return false;
    if (stockFilter === 'has_damaged' && r.damagedQuantity === 0) return false;
    if (minAvail !== null && r.availableStock < minAvail) return false;
    if (maxAvail !== null && r.availableStock > maxAvail) return false;
    return true;
  });

  return { filtered, allCompanies: [...new Set(products.map((p) => p.companyName))].sort() };
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const query = req.query as Record<string, unknown>;
    const { filtered, allCompanies } = await getEnrichedInventoryList(req.userId!, query);

    const sortBy = String(query.sortBy || 'mySku');
    const sortOrder = String(query.sortOrder || 'asc') === 'desc' ? -1 : 1;
    filtered.sort((a, b) => {
      const va = (a as Record<string, unknown>)[sortBy];
      const vb = (b as Record<string, unknown>)[sortBy];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortOrder;
      return String(va ?? '').localeCompare(String(vb ?? '')) * sortOrder;
    });

    const page = Math.max(1, parseInt(String(query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(query.limit || '25'), 10)));
    const paged = filtered.slice((page - 1) * limit, page * limit);

    let totalAvailable = 0;
    let totalReserved = 0;
    let totalSold = 0;
    let totalReturned = 0;
    let totalDamaged = 0;
    let totalInventoryValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    for (const r of filtered) {
      totalAvailable += r.availableStock;
      totalReserved += r.reservedStock;
      totalSold += r.soldQuantity;
      totalReturned += r.returnedQuantity;
      totalDamaged += r.damagedQuantity;
      totalInventoryValue += r.inventoryValue;
      if (r.availableStock === 0) outOfStockCount++;
      else if (r.stockStatus === 'Low Stock') lowStockCount++;
    }

    res.json({
      success: true,
      data: paged,
      pagination: {
        page,
        limit,
        total: filtered.length,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
      },
      summary: {
        totalSkus: filtered.length,
        totalAvailable,
        totalReserved,
        totalSold,
        totalReturned,
        totalDamaged,
        totalInventoryValue,
        lowStockCount,
        outOfStockCount,
      },
      companies: allCompanies,
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const query = req.query as Record<string, unknown>;
    const format = String(query.format || 'xlsx');
    const { filtered } = await getEnrichedInventoryList(req.userId!, query);

    const rows = filtered.map((r) => ({
      MySKU: r.mySku,
      CompanyName: r.companyName,
      CompanySKU: r.companySku,
      ProductName: r.productName,
      AvailableStock: r.availableStock,
      ReservedStock: r.reservedStock,
      SoldQuantity: r.soldQuantity,
      ReturnedQuantity: r.returnedQuantity,
      DamagedQuantity: r.damagedQuantity,
      PurchaseRate: r.purchaseRate,
      InventoryValue: r.inventoryValue,
      Status: r.stockStatus,
      LastUpdated: new Date(r.lastUpdatedAt).toISOString().split('T')[0],
    }));

    sendSpreadsheet(res, rows, 'inventory-report', format, 'Inventory');
  })
);

function buildMovementFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { mySku: regex },
      { companyName: regex },
      { referenceId: regex },
      { reason: regex },
      { notes: regex },
    ];
  }
  if (typeof query.mySku === 'string' && query.mySku.trim()) {
    filter.mySku = new RegExp(query.mySku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (typeof query.companyName === 'string' && query.companyName.trim()) {
    filter.companyName = query.companyName.trim();
  }
  if (typeof query.movementType === 'string' && query.movementType.trim()) {
    filter.movementType = query.movementType.trim();
  }
  if (typeof query.referenceType === 'string' && query.referenceType.trim()) {
    filter.referenceType = query.referenceType.trim();
  }
  if (query.startDate || query.endDate) {
    const cond: Record<string, Date> = {};
    if (typeof query.startDate === 'string' && query.startDate) {
      cond.$gte = new Date(query.startDate);
    }
    if (typeof query.endDate === 'string' && query.endDate) {
      const end = new Date(query.endDate);
      end.setHours(23, 59, 59, 999);
      cond.$lte = end;
    }
    filter.movementDate = cond;
  }
  return filter;
}

router.get(
  '/movements',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildMovementFilter(req.query as Record<string, unknown>) };
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));

    const [items, total] = await Promise.all([
      StockMovement.find(filter)
        .sort({ movementDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      StockMovement.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  })
);

router.get(
  '/movements/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildMovementFilter(req.query as Record<string, unknown>) };
    const format = String(req.query.format || 'xlsx');
    const movements = await StockMovement.find(filter).sort({ movementDate: -1, createdAt: -1 });

    const rows = movements.map((m) => ({
      Date: m.movementDate.toISOString().split('T')[0],
      MySKU: m.mySku,
      CompanyName: m.companyName,
      MovementType: m.movementType,
      Bucket: m.bucket,
      QuantityDelta: m.quantityDelta,
      PreviousBalance: m.previousBalance,
      NewBalance: m.newBalance,
      ReferenceType: m.referenceType,
      ReferenceID: m.referenceId,
      Reason: m.reason || '',
      Notes: m.notes || '',
    }));

    sendSpreadsheet(res, rows, 'stock-movements', format, 'Stock Movements');
  })
);

router.post(
  '/adjust',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = adjustmentSchema.parse(req.body);
    const product = await Product.findOne({ userId: req.userId!, mySku: parsed.mySku });
    if (!product) {
      throw new AppError(404, `Product Master SKU '${parsed.mySku}' not found`);
    }

    const result = await runAtomic(async (session) =>
      applyManualStockAdjustment(
        {
          product,
          adjustmentType: parsed.adjustmentType,
          quantity: parsed.quantity,
          reason: parsed.reason,
          date: parsed.date,
          notes: parsed.notes,
        },
        session
      )
    );

    res.status(201).json({
      success: true,
      data: result.inventory,
      movement: result.movement,
    });
  })
);

router.post(
  '/reconcile',
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = req.userId!;
    const [inventories, orders, returns] = await Promise.all([
      Inventory.find({ userId }),
      Order.find({ userId, orderStatus: { $ne: 'Cancelled' } }),
      ReturnRecord.find({ userId, stockProcessed: true }),
    ]);

    const reservedBySku = new Map<string, number>();
    const soldBySku = new Map<string, number>();
    const returnedBySku = new Map<string, number>();

    for (const o of orders) {
      const activeQty = Math.max(0, o.quantity - o.returnedQuantity);
      if (o.orderStatus === 'Confirm') {
        if (o.fulfillmentStatus === 'Delivered' || o.stockBucket === 'sold') {
          soldBySku.set(o.mySku, (soldBySku.get(o.mySku) ?? 0) + activeQty);
        } else {
          reservedBySku.set(o.mySku, (reservedBySku.get(o.mySku) ?? 0) + activeQty);
        }
      }
    }

    for (const r of returns) {
      returnedBySku.set(r.mySku, (returnedBySku.get(r.mySku) ?? 0) + r.returnedQuantity);
    }

    let updatedCount = 0;
    for (const inv of inventories) {
      const targetReserved = reservedBySku.get(inv.mySku) ?? 0;
      const targetSold = soldBySku.get(inv.mySku) ?? 0;
      const targetReturned = returnedBySku.get(inv.mySku) ?? 0;

      if (
        inv.reservedStock !== targetReserved ||
        inv.soldQuantity !== targetSold ||
        inv.returnedQuantity !== targetReturned
      ) {
        inv.reservedStock = targetReserved;
        inv.soldQuantity = targetSold;
        inv.returnedQuantity = targetReturned;
        inv.lastUpdatedAt = new Date();
        await inv.save();
        updatedCount++;
      }
    }

    res.json({
      success: true,
      message: `Stock reconciled (${updatedCount} SKU${updatedCount === 1 ? '' : 's'} updated)`,
      updatedCount,
    });
  })
);

export default router;
