import { Router } from 'express';
import { Decimal } from 'decimal.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Exchange } from '../models/Exchange.js';
import { Product } from '../models/Product.js';
import { runAtomic, sessionOpts } from '../config/db.js';
import { AuthRequest } from '../middleware/auth.js';
import { applySupplierExchange } from '../services/inventoryService.js';
import { toDecimal, toDecimal128 } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';

const router = Router();

const createExchangeSchema = z.object({
  exchangeDate: z.coerce.date().default(() => new Date()),
  returnedMySku: z
    .string()
    .trim()
    .min(1, 'Returned MySKU is required')
    .transform((s) => s.toUpperCase()),
  receivedMySku: z
    .string()
    .trim()
    .min(1, 'Received MySKU is required')
    .transform((s) => s.toUpperCase()),
  returnedRate: z.coerce.number().min(0).optional(),
  receivedRate: z.coerce.number().min(0).optional(),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  paymentStatus: z.enum(['Paid', 'Pending', 'Settled']).default('Paid'),
  paymentType: z.enum(['GPay', 'PhonePay', 'Checque', 'RTGS', 'CASH', '']).optional().default('CASH'),
  notes: z.string().trim().optional().default(''),
});

async function generateExchangeId(userId: mongoose.Types.ObjectId): Promise<string> {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `EXC-${ym}-`;
  const latest = await Exchange.findOne({ userId, exchangeId: new RegExp(`^${prefix}`) })
    .sort({ exchangeId: -1 })
    .select('exchangeId');
  let seq = 1;
  if (latest) {
    const tail = parseInt(latest.exchangeId.replace(prefix, ''), 10);
    if (!Number.isNaN(tail)) seq = tail + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const filter: Record<string, unknown> = { userId: req.userId! };
    if (search) {
      const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { exchangeId: rx },
        { returnedMySku: rx },
        { receivedMySku: rx },
        { companyName: rx },
        { notes: rx },
      ];
    }

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));

    const [items, total] = await Promise.all([
      Exchange.find(filter)
        .sort({ exchangeDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Exchange.countDocuments(filter),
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

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = createExchangeSchema.parse(req.body);

    if (parsed.returnedMySku === parsed.receivedMySku) {
      throw new AppError(400, 'Returned SKU and Received SKU cannot be the same');
    }

    const [returnedProd, receivedProd] = await Promise.all([
      Product.findOne({ userId: req.userId!, mySku: parsed.returnedMySku }),
      Product.findOne({ userId: req.userId!, mySku: parsed.receivedMySku }),
    ]);

    if (!returnedProd) {
      throw new AppError(404, `Returned MySKU '${parsed.returnedMySku}' not found in Product Master`);
    }
    if (!receivedProd) {
      throw new AppError(404, `Received MySKU '${parsed.receivedMySku}' not found in Product Master`);
    }

    const retRate =
      parsed.returnedRate !== undefined
        ? toDecimal(parsed.returnedRate)
        : toDecimal(returnedProd.finalPurchaseAmount ?? returnedProd.purchaseRate);
    const recRate =
      parsed.receivedRate !== undefined
        ? toDecimal(parsed.receivedRate)
        : toDecimal(receivedProd.finalPurchaseAmount ?? receivedProd.purchaseRate);

    const qty = new Decimal(parsed.quantity);
    const priceDifference = recRate.minus(retRate).times(qty);
    const exchangeId = await generateExchangeId(req.userId!);

    const result = await runAtomic(async (session) => {
      const stockRes = await applySupplierExchange(
        {
          exchangeId,
          returnedProduct: returnedProd,
          receivedProduct: receivedProd,
          quantity: parsed.quantity,
          date: parsed.exchangeDate,
          notes: parsed.notes,
        },
        session
      );

      const [exchange] = await Exchange.create(
        [
          {
            userId: req.userId!,
            exchangeId,
            exchangeDate: parsed.exchangeDate,
            companyName: receivedProd.companyName || returnedProd.companyName,
            returnedProductId: returnedProd._id,
            returnedMySku: returnedProd.mySku,
            returnedRate: toDecimal128(retRate),
            receivedProductId: receivedProd._id,
            receivedMySku: receivedProd.mySku,
            receivedRate: toDecimal128(recRate),
            quantity: parsed.quantity,
            priceDifference: toDecimal128(priceDifference),
            paymentStatus: priceDifference.eq(0) ? 'Settled' : parsed.paymentStatus,
            paymentType: parsed.paymentType,
            notes: parsed.notes,
          },
        ],
        sessionOpts(session)
      );

      return { exchange, ...stockRes };
    });

    res.status(201).json({
      success: true,
      data: result.exchange,
      inventory: {
        returnedSkuAvailable: result.outInv.availableStock,
        receivedSkuAvailable: result.inInv.availableStock,
      },
    });
  })
);

router.patch(
  '/:id/payment',
  asyncHandler(async (req: AuthRequest, res) => {
    const schema = z.object({
      paymentStatus: z.enum(['Paid', 'Pending', 'Settled']),
      paymentType: z.enum(['GPay', 'PhonePay', 'Checque', 'RTGS', 'CASH', '']).optional(),
    });
    const parsed = schema.parse(req.body);
    const exchange = await Exchange.findOne({ _id: req.params.id, userId: req.userId! });
    if (!exchange) {
      throw new AppError(404, 'Exchange record not found');
    }
    exchange.paymentStatus = parsed.paymentStatus;
    if (parsed.paymentType !== undefined) exchange.paymentType = parsed.paymentType;
    await exchange.save();
    res.json({ success: true, data: exchange });
  })
);

export default router;
