import { Router } from 'express';
import { Decimal } from 'decimal.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { Company } from '../models/Company.js';
import { Product } from '../models/Product.js';
import { Purchase } from '../models/Purchase.js';
import { Inventory } from '../models/Inventory.js';
import { Order } from '../models/Order.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { StockMovement } from '../models/StockMovement.js';
import { toDecimal, decimalToNumber } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { sendSpreadsheet } from '../utils/spreadsheet.js';

const router = Router();

const companySchema = z.object({
  name: z.string().trim().min(1, 'Company name is required'),
  contactPerson: z.string().trim().optional().default(''),
  phone: z.string().trim().optional().default(''),
  email: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  gstNumber: z.string().trim().optional().default(''),
  notes: z.string().trim().optional().default(''),
  isActive: z.boolean().optional().default(true),
});

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function computeCompanyAnalytics(userId: mongoose.Types.ObjectId, search?: string) {
  const filter: Record<string, unknown> = { userId };
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ name: rx }, { contactPerson: rx }, { phone: rx }, { gstNumber: rx }];
  }

  const [companies, products, purchases, inventories] = await Promise.all([
    Company.find(filter).sort({ name: 1 }),
    Product.find({ userId }).select('mySku companyName companySku productName'),
    Purchase.find({ userId }).sort({ purchaseDate: -1 }),
    Inventory.find({ userId }).select('mySku availableStock'),
  ]);

  const prodNameMap = new Map(products.map((p) => [p.mySku, p.productName || '']));
  const invMap = new Map(inventories.map((i) => [i.mySku, i.availableStock]));

  const skuCountByCompany = new Map<string, number>();
  for (const p of products) {
    const key = p.companyName.toLowerCase();
    skuCountByCompany.set(key, (skuCountByCompany.get(key) ?? 0) + 1);
  }

  type ItemAgg = {
    mySku: string;
    companySku: string;
    productName: string;
    totalQuantity: number;
    totalSpend: Decimal;
    lastRate: number;
    lastPurchaseDate: Date;
    availableStock: number;
  };

  type PurchaseAgg = {
    totalPurchases: number;
    totalStockPurchased: number;
    draftStockUnits: number;
    totalPurchaseAmount: Decimal;
    totalPaidAmount: Decimal;
    totalPendingAmount: Decimal;
    itemsMap: Map<string, ItemAgg>;
  };

  const aggByCompany = new Map<string, PurchaseAgg>();

  for (const pur of purchases) {
    const key = pur.companyName.toLowerCase();
    const cur: PurchaseAgg = aggByCompany.get(key) ?? {
      totalPurchases: 0,
      totalStockPurchased: 0,
      draftStockUnits: 0,
      totalPurchaseAmount: new Decimal(0),
      totalPaidAmount: new Decimal(0),
      totalPendingAmount: new Decimal(0),
      itemsMap: new Map<string, ItemAgg>(),
    };

    const amt = toDecimal(pur.totalPurchaseAmount);
    const paid =
      pur.paymentStatus === 'Paid'
        ? amt
        : pur.paymentStatus === 'Pending'
        ? new Decimal(0)
        : toDecimal(pur.paidAmount);
    const pending = Decimal.max(0, amt.minus(paid));

    cur.totalPurchases += 1;
    cur.totalPurchaseAmount = cur.totalPurchaseAmount.plus(amt);
    cur.totalPaidAmount = cur.totalPaidAmount.plus(paid);
    cur.totalPendingAmount = cur.totalPendingAmount.plus(pending);

    for (const item of pur.items) {
      if (pur.status === 'Received') {
        cur.totalStockPurchased += item.quantity;
      } else {
        cur.draftStockUnits += item.quantity;
      }

      const existingItem = cur.itemsMap.get(item.mySku);
      const lineTotal = toDecimal(item.lineTotal);
      const rate = decimalToNumber(item.purchaseRate);

      if (!existingItem) {
        cur.itemsMap.set(item.mySku, {
          mySku: item.mySku,
          companySku: item.companySku,
          productName: prodNameMap.get(item.mySku) || '',
          totalQuantity: item.quantity,
          totalSpend: lineTotal,
          lastRate: rate,
          lastPurchaseDate: pur.purchaseDate,
          availableStock: invMap.get(item.mySku) ?? 0,
        });
      } else {
        existingItem.totalQuantity += item.quantity;
        existingItem.totalSpend = existingItem.totalSpend.plus(lineTotal);
        if (pur.purchaseDate > existingItem.lastPurchaseDate) {
          existingItem.lastPurchaseDate = pur.purchaseDate;
          existingItem.lastRate = rate;
        }
      }
    }

    aggByCompany.set(key, cur);
  }

  let grandStockPurchased = 0;
  let grandPurchaseAmount = new Decimal(0);
  let grandPaidAmount = new Decimal(0);
  let grandPendingAmount = new Decimal(0);

  const enriched = companies.map((c) => {
    const key = c.name.toLowerCase();
    const agg = aggByCompany.get(key);

    const totalStockPurchased = agg?.totalStockPurchased ?? 0;
    const totalPurchaseAmount = agg ? agg.totalPurchaseAmount.toNumber() : 0;
    const totalPaidAmount = agg ? agg.totalPaidAmount.toNumber() : 0;
    const totalPendingAmount = agg ? agg.totalPendingAmount.toNumber() : 0;

    grandStockPurchased += totalStockPurchased;
    if (agg) {
      grandPurchaseAmount = grandPurchaseAmount.plus(agg.totalPurchaseAmount);
      grandPaidAmount = grandPaidAmount.plus(agg.totalPaidAmount);
      grandPendingAmount = grandPendingAmount.plus(agg.totalPendingAmount);
    }

    const purchasedItems = agg
      ? Array.from(agg.itemsMap.values()).map((it) => ({
          ...it,
          totalSpend: it.totalSpend.toNumber(),
        }))
      : [];

    return {
      ...c.toJSON(),
      totalProducts: skuCountByCompany.get(key) ?? 0,
      totalPurchases: agg?.totalPurchases ?? 0,
      totalStockPurchased,
      draftStockUnits: agg?.draftStockUnits ?? 0,
      totalPurchaseAmount,
      totalPaidAmount,
      totalPendingAmount,
      purchasedItems,
    };
  });

  return {
    companies: enriched,
    summary: {
      totalCompanies: enriched.length,
      totalStockPurchased: grandStockPurchased,
      totalPurchaseAmount: grandPurchaseAmount.toNumber(),
      totalPaidAmount: grandPaidAmount.toNumber(),
      totalPendingAmount: grandPendingAmount.toNumber(),
    },
  };
}

router.get(
  '/all',
  asyncHandler(async (req: AuthRequest, res) => {
    const companies = await Company.find({ userId: req.userId!, isActive: true })
      .sort({ name: 1 })
      .select('name contactPerson phone gstNumber');
    res.json({ success: true, data: companies });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const format = String(req.query.format || 'xlsx');
    const { companies } = await computeCompanyAnalytics(req.userId!, search);

    const rows = companies.map((c) => ({
      CompanyName: c.name,
      ContactPerson: c.contactPerson || '',
      Phone: c.phone || '',
      Email: c.email || '',
      GSTNumber: c.gstNumber || '',
      MappedSKUs: c.totalProducts,
      TotalPurchaseBills: c.totalPurchases,
      TotalStockPurchased: c.totalStockPurchased,
      TotalPurchaseAmount: c.totalPurchaseAmount,
      PaidUntilNow: c.totalPaidAmount,
      PendingToPay: c.totalPendingAmount,
      PurchasedItems: c.purchasedItems.map((i) => `${i.mySku} (${i.totalQuantity})`).join(', '),
    }));

    sendSpreadsheet(res, rows, 'companies-ledger', format, 'Companies');
  })
);

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const paymentFilter =
      typeof req.query.paymentFilter === 'string' ? req.query.paymentFilter : 'all';
    const sortBy = String(req.query.sortBy || 'name');
    const sortOrder = String(req.query.sortOrder || 'asc') === 'desc' ? -1 : 1;

    const { companies, summary } = await computeCompanyAnalytics(req.userId!, search);

    const filtered = companies.filter((c) => {
      if (paymentFilter === 'has_pending') return c.totalPendingAmount > 0;
      if (paymentFilter === 'fully_paid') return c.totalPurchaseAmount > 0 && c.totalPendingAmount === 0;
      return true;
    });

    filtered.sort((a, b) => {
      const va = (a as Record<string, unknown>)[sortBy];
      const vb = (b as Record<string, unknown>)[sortBy];
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * sortOrder;
      return String(va ?? '').localeCompare(String(vb ?? '')) * sortOrder;
    });

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));
    const paged = filtered.slice((page - 1) * limit, page * limit);

    res.json({
      success: true,
      data: paged,
      pagination: {
        page,
        limit,
        total: filtered.length,
        totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
      },
      summary,
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const company = await Company.findOne({ _id: req.params.id, userId: req.userId! });
    if (!company) {
      throw new AppError(404, 'Company not found');
    }

    const rx = new RegExp(`^${escapeRegex(company.name)}$`, 'i');
    const [products, purchases, inventories] = await Promise.all([
      Product.find({ userId: req.userId!, $or: [{ companyId: company._id }, { companyName: rx }] }).sort({ mySku: 1 }),
      Purchase.find({ userId: req.userId!, companyName: rx }).sort({ purchaseDate: -1, createdAt: -1 }),
      Inventory.find({ userId: req.userId!, companyName: rx }).select('mySku availableStock reservedStock'),
    ]);

    const invMap = new Map(inventories.map((i) => [i.mySku, i]));
    const prodMap = new Map(products.map((p) => [p.mySku, p]));

    let totalStockPurchased = 0;
    let draftStockUnits = 0;
    let totalPurchaseAmount = new Decimal(0);
    let totalPaidAmount = new Decimal(0);
    let totalPendingAmount = new Decimal(0);

    const itemsMap = new Map<
      string,
      {
        mySku: string;
        companySku: string;
        productName: string;
        totalQuantity: number;
        totalSpend: Decimal;
        lastRate: number;
        lastPurchaseDate: Date;
        availableStock: number;
      }
    >();

    for (const pur of purchases) {
      const amt = toDecimal(pur.totalPurchaseAmount);
      const paid =
        pur.paymentStatus === 'Paid'
          ? amt
          : pur.paymentStatus === 'Pending'
          ? new Decimal(0)
          : toDecimal(pur.paidAmount);
      const pending = Decimal.max(0, amt.minus(paid));

      totalPurchaseAmount = totalPurchaseAmount.plus(amt);
      totalPaidAmount = totalPaidAmount.plus(paid);
      totalPendingAmount = totalPendingAmount.plus(pending);

      for (const item of pur.items) {
        if (pur.status === 'Received') totalStockPurchased += item.quantity;
        else draftStockUnits += item.quantity;

        const existing = itemsMap.get(item.mySku);
        const lineTotal = toDecimal(item.lineTotal);
        const rate = decimalToNumber(item.purchaseRate);

        if (!existing) {
          itemsMap.set(item.mySku, {
            mySku: item.mySku,
            companySku: item.companySku,
            productName: prodMap.get(item.mySku)?.productName || '',
            totalQuantity: item.quantity,
            totalSpend: lineTotal,
            lastRate: rate,
            lastPurchaseDate: pur.purchaseDate,
            availableStock: invMap.get(item.mySku)?.availableStock ?? 0,
          });
        } else {
          existing.totalQuantity += item.quantity;
          existing.totalSpend = existing.totalSpend.plus(lineTotal);
          if (pur.purchaseDate > existing.lastPurchaseDate) {
            existing.lastPurchaseDate = pur.purchaseDate;
            existing.lastRate = rate;
          }
        }
      }
    }

    res.json({
      success: true,
      data: {
        company: company.toJSON(),
        summary: {
          totalProducts: products.length,
          totalPurchases: purchases.length,
          totalStockPurchased,
          draftStockUnits,
          totalPurchaseAmount: totalPurchaseAmount.toNumber(),
          totalPaidAmount: totalPaidAmount.toNumber(),
          totalPendingAmount: totalPendingAmount.toNumber(),
        },
        purchasedItems: Array.from(itemsMap.values()).map((it) => ({
          ...it,
          totalSpend: it.totalSpend.toNumber(),
        })),
        products,
        purchases,
      },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = companySchema.parse(req.body);
    const existing = await Company.findOne({
      userId: req.userId!,
      name: new RegExp(`^${escapeRegex(parsed.name)}$`, 'i'),
    });
    if (existing) {
      throw new AppError(409, `Company '${existing.name}' already exists`);
    }

    const company = await Company.create({ userId: req.userId!, ...parsed });
    res.status(201).json({ success: true, data: company });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const company = await Company.findOne({ _id: req.params.id, userId: req.userId! });
    if (!company) {
      throw new AppError(404, 'Company not found');
    }

    const parsed = companySchema.partial().parse(req.body);
    const oldName = company.name;

    if (parsed.name && parsed.name.toLowerCase() !== oldName.toLowerCase()) {
      const dup = await Company.findOne({
        userId: req.userId!,
        name: new RegExp(`^${escapeRegex(parsed.name)}$`, 'i'),
        _id: { $ne: company._id },
      });
      if (dup) {
        throw new AppError(409, `Company '${dup.name}' already exists`);
      }
      company.name = parsed.name;
    } else if (parsed.name) {
      company.name = parsed.name;
    }

    if (parsed.contactPerson !== undefined) company.contactPerson = parsed.contactPerson;
    if (parsed.phone !== undefined) company.phone = parsed.phone;
    if (parsed.email !== undefined) company.email = parsed.email;
    if (parsed.address !== undefined) company.address = parsed.address;
    if (parsed.gstNumber !== undefined) company.gstNumber = parsed.gstNumber;
    if (parsed.notes !== undefined) company.notes = parsed.notes;
    if (parsed.isActive !== undefined) company.isActive = parsed.isActive;

    await company.save();

    if (company.name !== oldName) {
      const oldRx = new RegExp(`^${escapeRegex(oldName)}$`, 'i');
      await Promise.all([
        Product.updateMany(
          { userId: req.userId!, $or: [{ companyId: company._id }, { companyName: oldRx }] },
          { $set: { companyId: company._id, companyName: company.name } }
        ),
        Inventory.updateMany({ userId: req.userId!, companyName: oldRx }, { $set: { companyName: company.name } }),
        Purchase.updateMany({ userId: req.userId!, companyName: oldRx }, { $set: { companyName: company.name } }),
        Order.updateMany({ userId: req.userId!, companyName: oldRx }, { $set: { companyName: company.name } }),
        ReturnRecord.updateMany({ userId: req.userId!, companyName: oldRx }, { $set: { companyName: company.name } }),
        StockMovement.updateMany({ userId: req.userId!, companyName: oldRx }, { $set: { companyName: company.name } }),
      ]);
    }

    res.json({ success: true, data: company });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const company = await Company.findOne({ _id: req.params.id, userId: req.userId! });
    if (!company) {
      throw new AppError(404, 'Company not found');
    }

    const rx = new RegExp(`^${escapeRegex(company.name)}$`, 'i');
    const [usedInProducts, usedInPurchases] = await Promise.all([
      Product.exists({ userId: req.userId!, $or: [{ companyId: company._id }, { companyName: rx }] }),
      Purchase.exists({ userId: req.userId!, companyName: rx }),
    ]);

    if (usedInProducts || usedInPurchases) {
      throw new AppError(
        409,
        `Cannot delete '${company.name}': it is linked to existing products or purchases.`
      );
    }

    await company.deleteOne();
    res.json({ success: true, message: `Company '${company.name}' deleted` });
  })
);

export default router;
