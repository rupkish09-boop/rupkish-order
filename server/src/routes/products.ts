import { Router } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { Product } from '../models/Product.js';
import { Company } from '../models/Company.js';
import { Order } from '../models/Order.js';
import { Purchase } from '../models/Purchase.js';
import { Inventory } from '../models/Inventory.js';
import { StockMovement } from '../models/StockMovement.js';
import { toDecimal, toDecimal128, decimalToNumber } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import {
  sendSpreadsheet,
  parseSpreadsheetBuffer,
  normalizeColumnKey,
} from '../utils/spreadsheet.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const productSchema = z.object({
  mySku: z.string().trim().min(1, 'MySKU is required').transform((s) => s.toUpperCase()),
  companyId: z.string().trim().optional(),
  companyName: z.string().trim().min(1, 'Company Name is required'),
  companySku: z.string().trim().min(1, 'Company SKU is required'),
  purchaseRate: z.coerce.number().min(0, 'Purchase Rate must be >= 0'),
  igstPercent: z.coerce.number().min(0, 'IGST % must be >= 0').optional().default(0),
  sgstPercent: z.coerce.number().min(0, 'SGST % must be >= 0').optional().default(0),
  sellingPrice: z.coerce.number().min(0, 'Selling Price must be >= 0'),
  productName: z.string().trim().optional().default(''),
  category: z.string().trim().optional().default(''),
  lowStockThreshold: z.coerce.number().int().min(0).optional().default(5),
});

async function resolveCompany(
  userId: mongoose.Types.ObjectId,
  companyId?: string,
  companyName?: string
) {
  if (companyId) {
    const byId = await Company.findOne({ _id: companyId, userId });
    if (!byId) {
      throw new AppError(400, 'Selected company not found');
    }
    return byId;
  }
  if (companyName) {
    const escaped = companyName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let byName = await Company.findOne({ userId, name: new RegExp(`^${escaped}$`, 'i') });
    if (!byName) {
      byName = await Company.create({ userId, name: companyName.trim() });
    }
    return byName;
  }
  return null;
}

function buildProductFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { mySku: regex },
      { companyName: regex },
      { companySku: regex },
      { productName: regex },
      { category: regex },
    ];
  }
  if (typeof query.mySku === 'string' && query.mySku.trim()) {
    filter.mySku = new RegExp(query.mySku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (typeof query.companyName === 'string' && query.companyName.trim()) {
    filter.companyName = query.companyName.trim();
  }
  if (typeof query.companySku === 'string' && query.companySku.trim()) {
    filter.companySku = new RegExp(
      query.companySku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
  }
  if (typeof query.category === 'string' && query.category.trim()) {
    filter.category = query.category.trim();
  }
  if (query.minPurchaseRate !== undefined && query.minPurchaseRate !== '') {
    filter.purchaseRate = {
      ...(filter.purchaseRate as object),
      $gte: toDecimal128(String(query.minPurchaseRate)),
    };
  }
  if (query.maxPurchaseRate !== undefined && query.maxPurchaseRate !== '') {
    filter.purchaseRate = {
      ...(filter.purchaseRate as object),
      $lte: toDecimal128(String(query.maxPurchaseRate)),
    };
  }
  if (query.minSellingPrice !== undefined && query.minSellingPrice !== '') {
    filter.sellingPrice = {
      ...(filter.sellingPrice as object),
      $gte: toDecimal128(String(query.minSellingPrice)),
    };
  }
  if (query.maxSellingPrice !== undefined && query.maxSellingPrice !== '') {
    filter.sellingPrice = {
      ...(filter.sellingPrice as object),
      $lte: toDecimal128(String(query.maxSellingPrice)),
    };
  }
  return filter;
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildProductFilter(req.query as Record<string, unknown>) };
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));
    const sortBy = String(req.query.sortBy || 'createdAt');
    const sortOrder = String(req.query.sortOrder || 'desc') === 'asc' ? 1 : -1;

    const allowedSort = [
      'mySku',
      'companyName',
      'companySku',
      'purchaseRate',
      'sellingPrice',
      'createdAt',
      'updatedAt',
    ];
    const sortField = allowedSort.includes(sortBy) ? sortBy : 'createdAt';

    const [items, total, companies, allFiltered] = await Promise.all([
      Product.find(filter)
        .sort({ [sortField]: sortOrder })
        .skip((page - 1) * limit)
        .limit(limit),
      Product.countDocuments(filter),
      Product.distinct('companyName', { userId: req.userId! }),
      Product.find(filter).select('purchaseRate sellingPrice companyName'),
    ]);

    let totalMargin = 0;
    for (const p of allFiltered) {
      totalMargin += decimalToNumber(p.sellingPrice) - decimalToNumber(p.purchaseRate);
    }

    res.json({
      success: true,
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      stats: {
        totalProducts: total,
        totalCompanies: new Set(allFiltered.map((p) => p.companyName)).size,
        avgMargin: allFiltered.length > 0 ? totalMargin / allFiltered.length : 0,
      },
      companies: companies.sort(),
    });
  })
);

router.get(
  '/all-skus',
  asyncHandler(async (req: AuthRequest, res) => {
    const products = await Product.find({ userId: req.userId! })
      .sort({ mySku: 1 })
      .select('mySku companyName companySku purchaseRate igstPercent sgstPercent finalPurchaseAmount sellingPrice productName category');
    const inventories = await Inventory.find({ userId: req.userId! }).select('mySku availableStock reservedStock');
    const stockMap = new Map(inventories.map((i) => [i.mySku, i]));

    const result = products.map((p) => {
      const inv = stockMap.get(p.mySku);
      return {
        ...p.toJSON(),
        availableStock: inv?.availableStock ?? 0,
        reservedStock: inv?.reservedStock ?? 0,
      };
    });

    res.json({ success: true, data: result });
  })
);

router.get(
  '/sku/:mySku',
  asyncHandler(async (req: AuthRequest, res) => {
    const mySku = String(req.params.mySku).trim().toUpperCase();
    const product = await Product.findOne({ userId: req.userId!, mySku });
    if (!product) {
      throw new AppError(404, `Product Master SKU '${mySku}' not found`);
    }
    const inventory = await Inventory.findOne({ userId: req.userId!, productId: product._id });
    res.json({
      success: true,
      data: {
        ...product.toJSON(),
        availableStock: inventory?.availableStock ?? 0,
        reservedStock: inventory?.reservedStock ?? 0,
      },
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildProductFilter(req.query as Record<string, unknown>) };
    const format = String(req.query.format || 'xlsx');
    const products = await Product.find(filter).sort({ mySku: 1 });

    const rows = products.map((p) => ({
      MySKU: p.mySku,
      CompanyName: p.companyName,
      CompanySKU: p.companySku,
      PurchaseRate: decimalToNumber(p.purchaseRate),
      SellingPrice: decimalToNumber(p.sellingPrice),
      ProductName: p.productName || '',
      Category: p.category || '',
      LowStockThreshold: p.lowStockThreshold,
      CreatedDate: p.createdAt.toISOString().split('T')[0],
      UpdatedDate: p.updatedAt.toISOString().split('T')[0],
    }));

    sendSpreadsheet(res, rows, 'product-master', format, 'Product Master');
  })
);

router.post(
  '/import',
  upload.single('file'),
  asyncHandler(async (req: AuthRequest, res) => {
    if (!req.file) {
      throw new AppError(400, 'Please upload an Excel (.xlsx) or CSV (.csv) file');
    }

    const rawRows = parseSpreadsheetBuffer(req.file.buffer);
    if (rawRows.length === 0) {
      throw new AppError(400, 'Uploaded spreadsheet has no data rows');
    }

    let created = 0;
    let skipped = 0;
    const errors: Array<{ row: number; message: string }> = [];

    for (let idx = 0; idx < rawRows.length; idx++) {
      const row = rawRows[idx];
      try {
        const parsed = productSchema.parse({
          mySku: normalizeColumnKey(row, ['MySKU', 'my_sku', 'SKU']),
          companyName: normalizeColumnKey(row, ['Company Name', 'CompanyName', 'Company']),
          companySku: normalizeColumnKey(row, ['Company SKU', 'CompanySKU', 'SupplierSKU']),
          purchaseRate: normalizeColumnKey(row, ['Purchase Rate', 'PurchaseRate', 'Rate']),
          sellingPrice: normalizeColumnKey(row, ['Selling Price', 'SellingPrice', 'Price']),
          productName: normalizeColumnKey(row, ['Product Name', 'ProductName', 'Name']) ?? '',
          category: normalizeColumnKey(row, ['Category']) ?? '',
          lowStockThreshold:
            normalizeColumnKey(row, ['LowStockThreshold', 'Low Stock Threshold']) ?? 5,
        });

        const exists = await Product.findOne({ userId: req.userId!, mySku: parsed.mySku });
        if (exists) {
          skipped++;
          errors.push({ row: idx + 2, message: `Duplicate MySKU '${parsed.mySku}' skipped` });
          continue;
        }

        const company = await resolveCompany(req.userId!, undefined, parsed.companyName);

        const pRate = toDecimal(parsed.purchaseRate);
        const igst = toDecimal(parsed.igstPercent);
        const sgst = toDecimal(parsed.sgstPercent);
        const finalAmt = pRate.times(toDecimal(1).plus(igst.plus(sgst).div(100)));

        await Product.create({
          userId: req.userId!,
          mySku: parsed.mySku,
          companyId: company?._id,
          companyName: company?.name || parsed.companyName,
          companySku: parsed.companySku,
          purchaseRate: toDecimal128(pRate),
          igstPercent: toDecimal128(igst),
          sgstPercent: toDecimal128(sgst),
          finalPurchaseAmount: toDecimal128(finalAmt),
          sellingPrice: toDecimal128(parsed.sellingPrice),
          productName: parsed.productName,
          category: parsed.category,
          lowStockThreshold: parsed.lowStockThreshold,
        });
        created++;
      } catch (err) {
        errors.push({
          row: idx + 2,
          message: err instanceof Error ? err.message : 'Invalid row',
        });
      }
    }

    res.status(201).json({
      success: true,
      message: `Imported ${created} products (${skipped} skipped, ${errors.length} issues)`,
      summary: { totalRows: rawRows.length, created, skipped, errors },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = productSchema.parse(req.body);
    const existing = await Product.findOne({ userId: req.userId!, mySku: parsed.mySku });
    if (existing) {
      throw new AppError(409, `Product with MySKU '${parsed.mySku}' already exists`);
    }

    const company = await resolveCompany(req.userId!, parsed.companyId, parsed.companyName);

    const pRate = toDecimal(parsed.purchaseRate);
    const igst = toDecimal(parsed.igstPercent);
    const sgst = toDecimal(parsed.sgstPercent);
    const finalAmt = pRate.times(toDecimal(1).plus(igst.plus(sgst).div(100)));

    const product = await Product.create({
      userId: req.userId!,
      mySku: parsed.mySku,
      companyId: company?._id,
      companyName: company?.name || parsed.companyName,
      companySku: parsed.companySku,
      purchaseRate: toDecimal128(pRate),
      igstPercent: toDecimal128(igst),
      sgstPercent: toDecimal128(sgst),
      finalPurchaseAmount: toDecimal128(finalAmt),
      sellingPrice: toDecimal128(toDecimal(parsed.sellingPrice)),
      productName: parsed.productName,
      category: parsed.category,
      lowStockThreshold: parsed.lowStockThreshold,
    });

    res.status(201).json({ success: true, data: product });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const existing = await Product.findOne({ _id: req.params.id, userId: req.userId! });
    if (!existing) {
      throw new AppError(404, 'Product not found');
    }

    const parsed = productSchema.partial().parse(req.body);

    // Do not allow changing mySku if already referenced in orders/purchases
    if (parsed.mySku && parsed.mySku !== existing.mySku) {
      const [orderRef, purchaseRef] = await Promise.all([
        Order.exists({ userId: req.userId!, productId: existing._id }),
        Purchase.exists({ userId: req.userId!, 'items.productId': existing._id }),
      ]);
      if (orderRef || purchaseRef) {
        throw new AppError(
          409,
          'Cannot rename MySKU because this product is already referenced in orders or purchases'
        );
      }
      const dup = await Product.findOne({
        userId: req.userId!,
        mySku: parsed.mySku,
        _id: { $ne: existing._id },
      });
      if (dup) {
        throw new AppError(409, `Product with MySKU '${parsed.mySku}' already exists`);
      }
      existing.mySku = parsed.mySku;
    }

    if (parsed.companyId !== undefined || parsed.companyName !== undefined) {
      const company = await resolveCompany(req.userId!, parsed.companyId, parsed.companyName);
      if (company) {
        existing.companyId = company._id as typeof existing.companyId;
        existing.companyName = company.name;
      } else if (parsed.companyName !== undefined) {
        existing.companyName = parsed.companyName;
      }
    }
    if (parsed.companySku !== undefined) existing.companySku = parsed.companySku;
    if (parsed.purchaseRate !== undefined) {
      existing.purchaseRate = toDecimal128(toDecimal(parsed.purchaseRate));
    }
    if (parsed.igstPercent !== undefined) {
      existing.igstPercent = toDecimal128(toDecimal(parsed.igstPercent));
    }
    if (parsed.sgstPercent !== undefined) {
      existing.sgstPercent = toDecimal128(toDecimal(parsed.sgstPercent));
    }
    const pRate = toDecimal(existing.purchaseRate);
    const igst = toDecimal(existing.igstPercent ?? 0);
    const sgst = toDecimal(existing.sgstPercent ?? 0);
    existing.finalPurchaseAmount = toDecimal128(
      pRate.times(toDecimal(1).plus(igst.plus(sgst).div(100)))
    );
    if (parsed.sellingPrice !== undefined) {
      existing.sellingPrice = toDecimal128(toDecimal(parsed.sellingPrice));
    }
    if (parsed.productName !== undefined) existing.productName = parsed.productName;
    if (parsed.category !== undefined) existing.category = parsed.category;
    if (parsed.lowStockThreshold !== undefined) {
      existing.lowStockThreshold = parsed.lowStockThreshold;
    }

    await existing.save();

    // Sync non-financial metadata in Inventory (never touch historical orders or purchases!)
    await Inventory.updateOne(
      { productId: existing._id },
      {
        $set: {
          mySku: existing.mySku,
          companyName: existing.companyName,
          companySku: existing.companySku,
        },
      }
    );

    res.json({ success: true, data: existing });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const product = await Product.findOne({ _id: req.params.id, userId: req.userId! });
    if (!product) {
      throw new AppError(404, 'Product not found');
    }

    const [usedInOrders, usedInPurchases, usedInMovements, inv] = await Promise.all([
      Order.exists({ userId: req.userId!, $or: [{ productId: product._id }, { mySku: product.mySku }] }),
      Purchase.exists({ userId: req.userId!, 'items.productId': product._id }),
      StockMovement.exists({ userId: req.userId!, productId: product._id }),
      Inventory.findOne({ userId: req.userId!, productId: product._id }),
    ]);

    if (usedInOrders) {
      throw new AppError(
        409,
        `Cannot delete '${product.mySku}': it is already used in existing orders.`
      );
    }
    if (usedInPurchases || usedInMovements) {
      throw new AppError(
        409,
        `Cannot delete '${product.mySku}': it has existing purchase or stock movement history.`
      );
    }
    if (
      inv &&
      (inv.availableStock > 0 ||
        inv.reservedStock > 0 ||
        inv.soldQuantity > 0 ||
        inv.damagedQuantity > 0)
    ) {
      throw new AppError(409, `Cannot delete '${product.mySku}': it has non-zero inventory.`);
    }

    await Inventory.deleteOne({ productId: product._id });
    await product.deleteOne();

    res.json({ success: true, message: `Product '${product.mySku}' deleted` });
  })
);

export default router;
