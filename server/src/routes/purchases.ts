import { Router } from 'express';
import multer from 'multer';
import { Decimal } from 'decimal.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { Purchase } from '../models/Purchase.js';
import { Product } from '../models/Product.js';
import { runAtomic, sessionOpts } from '../config/db.js';
import { addStockFromPurchase } from '../services/inventoryService.js';
import { toDecimal, toDecimal128, decimalToNumber } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import {
  sendSpreadsheet,
  parseSpreadsheetBuffer,
  normalizeColumnKey,
} from '../utils/spreadsheet.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const purchaseItemInputSchema = z.object({
  mySku: z.string().trim().min(1).transform((s) => s.toUpperCase()),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  purchaseRate: z.coerce.number().min(0).optional(),
  igstPercent: z.coerce.number().min(0).optional(),
  sgstPercent: z.coerce.number().min(0).optional(),
});

const purchaseCreateSchema = z.object({
  purchaseId: z
    .string()
    .trim()
    .optional()
    .transform((s) => (s ? s.toUpperCase() : '')),
  purchaseDate: z.coerce.date().default(() => new Date()),
  companyName: z.string().trim().optional().default(''),
  paymentStatus: z.enum(['Pending', 'Paid', 'Partial']).default('Pending'),
  paymentType: z.enum(['GPay', 'PhonePay', 'cheque', 'RTGS', 'CASH', '']).optional().default('CASH'),
  paidAmount: z.coerce.number().min(0).optional().default(0),
  status: z.enum(['Received', 'Draft']).default('Received'),
  notes: z.string().trim().optional().default(''),
  items: z.array(purchaseItemInputSchema).min(1, 'At least one item is required'),
});

async function generatePurchaseId(userId: mongoose.Types.ObjectId): Promise<string> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `PUR-${ym}-`;
  const latest = await Purchase.findOne({ userId, purchaseId: new RegExp(`^${prefix}`) })
    .sort({ purchaseId: -1 })
    .select('purchaseId');
  let seq = 1;
  if (latest) {
    const tail = parseInt(latest.purchaseId.replace(prefix, ''), 10);
    if (!Number.isNaN(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

function buildPurchaseFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { purchaseId: regex },
      { companyName: regex },
      { 'items.mySku': regex },
      { 'items.companySku': regex },
      { notes: regex },
    ];
  }
  if (typeof query.purchaseId === 'string' && query.purchaseId.trim()) {
    filter.purchaseId = new RegExp(
      query.purchaseId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
  }
  if (typeof query.companyName === 'string' && query.companyName.trim()) {
    filter.companyName = query.companyName.trim();
  }
  if (typeof query.mySku === 'string' && query.mySku.trim()) {
    filter['items.mySku'] = new RegExp(
      query.mySku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
  }
  if (typeof query.paymentStatus === 'string' && query.paymentStatus.trim()) {
    filter.paymentStatus = query.paymentStatus.trim();
  }
  if (typeof query.status === 'string' && query.status.trim()) {
    filter.status = query.status.trim();
  }
  if (query.startDate || query.endDate) {
    const dateCond: Record<string, Date> = {};
    if (typeof query.startDate === 'string' && query.startDate) {
      dateCond.$gte = new Date(query.startDate);
    }
    if (typeof query.endDate === 'string' && query.endDate) {
      const end = new Date(query.endDate);
      end.setHours(23, 59, 59, 999);
      dateCond.$lte = end;
    }
    filter.purchaseDate = dateCond;
  }
  return filter;
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildPurchaseFilter(req.query as Record<string, unknown>) };
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));
    const sortBy = String(req.query.sortBy || 'purchaseDate');
    const sortOrder = String(req.query.sortOrder || 'desc') === 'asc' ? 1 : -1;

    const allowedSort = [
      'purchaseId',
      'purchaseDate',
      'companyName',
      'totalPurchaseAmount',
      'paymentStatus',
      'createdAt',
    ];
    const sortField = allowedSort.includes(sortBy) ? sortBy : 'purchaseDate';

    const [items, total, allFiltered, companies] = await Promise.all([
      Purchase.find(filter)
        .sort({ [sortField]: sortOrder, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Purchase.countDocuments(filter),
      Purchase.find(filter).select('totalPurchaseAmount paidAmount paymentStatus items.quantity'),
      Purchase.distinct('companyName', { userId: req.userId! }),
    ]);

    let totalPurchaseAmount = new Decimal(0);
    let totalPaidAmount = new Decimal(0);
    let totalPendingAmount = new Decimal(0);
    let totalUnits = 0;

    for (const p of allFiltered) {
      const amt = toDecimal(p.totalPurchaseAmount);
      const paid =
        p.paymentStatus === 'Paid'
          ? amt
          : p.paymentStatus === 'Pending'
          ? new Decimal(0)
          : toDecimal(p.paidAmount);
      totalPurchaseAmount = totalPurchaseAmount.plus(amt);
      totalPaidAmount = totalPaidAmount.plus(paid);
      totalPendingAmount = totalPendingAmount.plus(Decimal.max(0, amt.minus(paid)));
      for (const it of p.items) totalUnits += it.quantity;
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
      summary: {
        totalPurchases: total,
        totalUnits,
        totalPurchaseAmount: totalPurchaseAmount.toNumber(),
        totalPaidAmount: totalPaidAmount.toNumber(),
        totalPendingAmount: totalPendingAmount.toNumber(),
      },
      companies: companies.sort(),
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildPurchaseFilter(req.query as Record<string, unknown>) };
    const format = String(req.query.format || 'xlsx');
    const purchases = await Purchase.find(filter).sort({ purchaseDate: -1 });

    const rows: Record<string, unknown>[] = [];
    for (const p of purchases) {
      const totalAmt = decimalToNumber(p.totalPurchaseAmount);
      const paidAmt = decimalToNumber(p.paidAmount);
      for (const item of p.items) {
        rows.push({
          PurchaseID: p.purchaseId,
          PurchaseDate: p.purchaseDate.toISOString().split('T')[0],
          CompanyName: p.companyName,
          MySKU: item.mySku,
          CompanySKU: item.companySku,
          PurchaseRate: decimalToNumber(item.purchaseRate),
          Quantity: item.quantity,
          LineAmount: decimalToNumber(item.lineTotal),
          TotalPurchaseAmount: totalAmt,
          PaidAmount: paidAmt,
          PaymentStatus: p.paymentStatus,
          PaymentType: p.paymentType || '',
          ReceiptStatus: p.status,
          Notes: p.notes || '',
        });
      }
    }

    sendSpreadsheet(res, rows, 'purchases-report', format, 'Purchases');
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
    const errors: Array<{ row: number; message: string }> = [];

    for (let idx = 0; idx < rawRows.length; idx++) {
      const row = rawRows[idx];
      try {
        const mySku = String(normalizeColumnKey(row, ['MySKU', 'SKU']) || '')
          .trim()
          .toUpperCase();
        const qty = Number(normalizeColumnKey(row, ['Quantity', 'Qty']));
        const rateRaw = normalizeColumnKey(row, ['Purchase Rate', 'PurchaseRate', 'Rate']);
        const purchaseDateRaw = normalizeColumnKey(row, ['Purchase Date', 'PurchaseDate', 'Date']);
        const paymentStatusRaw = String(
          normalizeColumnKey(row, ['Payment Status', 'PaymentStatus']) || 'Pending'
        ).trim();
        const paymentStatus = ['Pending', 'Paid', 'Partial'].includes(paymentStatusRaw)
          ? (paymentStatusRaw as 'Pending' | 'Paid' | 'Partial')
          : 'Pending';
        const notes = String(normalizeColumnKey(row, ['Notes']) || '');
        const customPid = String(normalizeColumnKey(row, ['Purchase ID', 'PurchaseID']) || '')
          .trim()
          .toUpperCase();

        if (!mySku || !Number.isInteger(qty) || qty < 1) {
          throw new Error('Valid MySKU and positive integer Quantity are required');
        }

        const product = await Product.findOne({ userId: req.userId!, mySku });
        if (!product) {
          throw new Error(`MySKU '${mySku}' not found in Product Master`);
        }

        const purchaseRate =
          rateRaw !== undefined && rateRaw !== ''
            ? toDecimal(String(rateRaw))
            : toDecimal(product.purchaseRate);
        const lineTotal = purchaseRate.times(qty);
        const purchaseId = customPid || (await generatePurchaseId(req.userId!));

        const dup = await Purchase.findOne({ userId: req.userId!, purchaseId });
        if (dup) {
          throw new Error(`Duplicate Purchase ID '${purchaseId}'`);
        }

        const purchaseDate = purchaseDateRaw ? new Date(String(purchaseDateRaw)) : new Date();
        const paidAmount = paymentStatus === 'Paid' ? lineTotal : new Decimal(0);

        await runAtomic(async (session) => {
          await Purchase.create(
            [
              {
                userId: req.userId!,
                purchaseId,
                purchaseDate: Number.isNaN(purchaseDate.getTime()) ? new Date() : purchaseDate,
                companyName:
                  String(normalizeColumnKey(row, ['Company Name', 'CompanyName']) || '').trim() ||
                  product.companyName,
                paymentStatus,
                paidAmount: toDecimal128(paidAmount),
                totalPurchaseAmount: toDecimal128(lineTotal),
                status: 'Received',
                notes,
                items: [
                  {
                    productId: product._id,
                    mySku: product.mySku,
                    companySku: product.companySku,
                    purchaseRate: toDecimal128(purchaseRate),
                    quantity: qty,
                    lineTotal: toDecimal128(lineTotal),
                  },
                ],
              },
            ],
            sessionOpts(session)
          );

          await addStockFromPurchase(
            {
              purchaseId,
              product,
              quantity: qty,
              movementDate: Number.isNaN(purchaseDate.getTime()) ? new Date() : purchaseDate,
              notes,
            },
            session
          );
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
      message: `Imported ${created} purchase entries (${errors.length} errors)`,
      summary: { totalRows: rawRows.length, created, errors },
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = purchaseCreateSchema.parse(req.body);
    const purchaseId = parsed.purchaseId || (await generatePurchaseId(req.userId!));

    const existing = await Purchase.findOne({ userId: req.userId!, purchaseId });
    if (existing) {
      throw new AppError(409, `Purchase ID '${purchaseId}' already exists`);
    }

    // Resolve all SKUs from Product Master (snapshot rates & company details)
    const skuList = parsed.items.map((i) => i.mySku);
    const products = await Product.find({ userId: req.userId!, mySku: { $in: skuList } });
    const productMap = new Map(products.map((p) => [p.mySku, p]));

    let totalAmount = new Decimal(0);
    const resolvedItems: Array<{
      product: (typeof products)[number];
      quantity: number;
      purchaseRate: Decimal;
      igstPercent: Decimal;
      sgstPercent: Decimal;
      unitFinalAmount: Decimal;
      lineTotal: Decimal;
    }> = [];

    for (const item of parsed.items) {
      const prod = productMap.get(item.mySku);
      if (!prod) {
        throw new AppError(400, `MySKU '${item.mySku}' does not exist in Product Master`);
      }
      const rate =
        item.purchaseRate !== undefined ? toDecimal(item.purchaseRate) : toDecimal(prod.purchaseRate);
      const igst =
        item.igstPercent !== undefined ? toDecimal(item.igstPercent) : toDecimal(prod.igstPercent ?? 0);
      const sgst =
        item.sgstPercent !== undefined ? toDecimal(item.sgstPercent) : toDecimal(prod.sgstPercent ?? 0);
      const unitFinalAmount = rate.times(new Decimal(1).plus(igst.plus(sgst).div(100)));
      const lineTotal = unitFinalAmount.times(item.quantity);
      totalAmount = totalAmount.plus(lineTotal);

      resolvedItems.push({
        product: prod,
        quantity: item.quantity,
        purchaseRate: rate,
        igstPercent: igst,
        sgstPercent: sgst,
        unitFinalAmount,
        lineTotal,
      });
    }

    const companyName = parsed.companyName || resolvedItems[0].product.companyName;

    let paidAmount = toDecimal(parsed.paidAmount);
    if (parsed.paymentStatus === 'Paid') {
      paidAmount = totalAmount;
    } else if (parsed.paymentStatus === 'Pending') {
      paidAmount = new Decimal(0);
    } else if (paidAmount.greaterThan(totalAmount)) {
      throw new AppError(400, 'Paid amount cannot exceed Total Purchase Amount');
    }

    const created = await runAtomic(async (session) => {
      const [purchase] = await Purchase.create(
        [
          {
            userId: req.userId!,
            purchaseId,
            purchaseDate: parsed.purchaseDate,
            companyName,
            paymentStatus: parsed.paymentStatus,
            paymentType: parsed.paymentType,
            paidAmount: toDecimal128(paidAmount),
            totalPurchaseAmount: toDecimal128(totalAmount),
            status: parsed.status,
            notes: parsed.notes,
            items: resolvedItems.map((ri) => ({
              productId: ri.product._id,
              mySku: ri.product.mySku,
              companySku: ri.product.companySku,
              purchaseRate: toDecimal128(ri.purchaseRate),
              igstPercent: toDecimal128(ri.igstPercent),
              sgstPercent: toDecimal128(ri.sgstPercent),
              unitFinalAmount: toDecimal128(ri.unitFinalAmount),
              quantity: ri.quantity,
              lineTotal: toDecimal128(ri.lineTotal),
            })),
          },
        ],
        sessionOpts(session)
      );

      if (parsed.status === 'Received') {
        for (const ri of resolvedItems) {
          await addStockFromPurchase(
            {
              purchaseId,
              product: ri.product,
              quantity: ri.quantity,
              movementDate: parsed.purchaseDate,
              notes: parsed.notes,
            },
            session
          );
        }
      }

      return purchase;
    });

    res.status(201).json({ success: true, data: created });
  })
);

router.patch(
  '/:id/payment',
  asyncHandler(async (req: AuthRequest, res) => {
    const schema = z.object({
      paymentStatus: z.enum(['Pending', 'Paid', 'Partial']),
      paymentType: z.enum(['GPay', 'PhonePay', 'cheque', 'RTGS', 'CASH', '']).optional(),
      paidAmount: z.coerce.number().min(0).optional(),
    });
    const parsed = schema.parse(req.body);
    const purchase = await Purchase.findOne({ _id: req.params.id, userId: req.userId! });
    if (!purchase) {
      throw new AppError(404, 'Purchase record not found');
    }

    const totalAmt = toDecimal(purchase.totalPurchaseAmount);
    let paid = toDecimal(parsed.paidAmount ?? 0);

    if (parsed.paymentStatus === 'Paid') {
      paid = totalAmt;
    } else if (parsed.paymentStatus === 'Pending') {
      paid = new Decimal(0);
    } else if (paid.greaterThan(totalAmt)) {
      throw new AppError(400, 'Paid amount cannot exceed Total Purchase Amount');
    }

    purchase.paymentStatus = parsed.paymentStatus;
    if (parsed.paymentType !== undefined) purchase.paymentType = parsed.paymentType;
    purchase.paidAmount = toDecimal128(paid);
    await purchase.save();

    res.json({ success: true, data: purchase });
  })
);

router.post(
  '/:id/receive',
  asyncHandler(async (req: AuthRequest, res) => {
    const purchase = await Purchase.findOne({ _id: req.params.id, userId: req.userId! });
    if (!purchase) {
      throw new AppError(404, 'Purchase record not found');
    }
    if (purchase.status === 'Received') {
      throw new AppError(409, `Purchase ${purchase.purchaseId} has already been received`);
    }

    const updated = await runAtomic(async (session) => {
      const claimed = await Purchase.findOneAndUpdate(
        { _id: purchase._id, status: 'Draft' },
        { $set: { status: 'Received' } },
        { ...sessionOpts(session), new: true }
      );
      if (!claimed) {
        throw new AppError(409, `Purchase ${purchase.purchaseId} has already been received`);
      }

      for (const item of claimed.items) {
        const prod = await Product.findById(item.productId, null, sessionOpts(session));
        if (!prod) {
          throw new AppError(404, `Product ${item.mySku} not found`);
        }
        await addStockFromPurchase(
          {
            purchaseId: claimed.purchaseId,
            product: prod,
            quantity: item.quantity,
            movementDate: new Date(),
            notes: claimed.notes,
          },
          session
        );
      }
      return claimed;
    });

    res.json({ success: true, data: updated });
  })
);

export default router;
