import { Router } from 'express';
import { Decimal } from 'decimal.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { Order, IOrder } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { runAtomic, sessionOpts } from '../config/db.js';
import {
  restoreStockFromReturnReceipt,
  revertStockFromDeletedReturn,
} from '../services/inventoryService.js';
import {
  calculateRealizedOrderFinancials,
  toDecimal,
  toDecimal128,
  decimalToNumber,
} from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { sendSpreadsheet } from '../utils/spreadsheet.js';

const router = Router();

const createReturnSchema = z.object({
  returnId: z
    .string()
    .trim()
    .min(1, 'Return ID is required')
    .transform((s) => s.toUpperCase()),
  orderId: z
    .string()
    .trim()
    .min(1, 'Order ID is required')
    .transform((s) => s.toUpperCase()),
  returnDate: z.coerce.date().default(() => new Date()),
  returnType: z.enum(['Customer', 'RTO']),
  isWrongReturn: z.boolean().optional().default(false),
  returnedQuantity: z.coerce.number().int().min(1, 'Returned quantity must be at least 1'),
  returnReason: z.string().trim().optional().default(''),
  refundedCommission: z.coerce.number().min(0).default(0),
  refundedShippingCharge: z.coerce.number().min(0).default(0),
  refundedFixedFee: z.coerce.number().min(0).default(0),
  returnPenaltyCharge: z.coerce.number().min(0).default(0),
  notes: z.string().trim().optional().default(''),
});

async function recalculateAndSaveOrderAfterReturns(
  order: IOrder,
  session: mongoose.ClientSession | null
): Promise<IOrder> {
  const allReturns = await ReturnRecord.find({ orderObjectId: order._id }, null, sessionOpts(session));

  let totalReturned = 0;
  let totalDamaged = 0;
  let totalWrong = 0;
  let totalRefundedCommission = new Decimal(0);
  let totalRefundedShipping = new Decimal(0);
  let totalRefundedFixedFee = new Decimal(0);
  let totalPenalty = new Decimal(0);

  for (const r of allReturns) {
    totalReturned += r.returnedQuantity;
    if (r.receiptStatus === 'MovedToDamaged') {
      totalDamaged += r.returnedQuantity;
    } else if (r.isWrongReturn) {
      totalWrong += r.returnedQuantity;
    }
    totalRefundedCommission = totalRefundedCommission.plus(toDecimal(r.refundedCommission));
    totalRefundedShipping = totalRefundedShipping.plus(toDecimal(r.refundedShippingCharge));
    totalRefundedFixedFee = totalRefundedFixedFee.plus(toDecimal(r.refundedFixedFee));
    totalPenalty = totalPenalty.plus(toDecimal(r.returnPenaltyCharge));
  }

  const latestReturn = allReturns[allReturns.length - 1];
  const realized = calculateRealizedOrderFinancials(
    {
      sellingPrice: order.sellingPrice,
      purchaseRate: order.purchaseRate,
      quantity: order.quantity,
      commission: order.commission,
      shippingCharge: order.shippingCharge,
      fixedFee: order.fixedFee,
      orderStatus: 'Return',
    },
    {
      returnedQuantity: totalReturned,
      damagedReturnedQuantity: totalDamaged,
      wrongReturnQuantity: totalWrong,
      refundedCommission: totalRefundedCommission,
      refundedShippingCharge: totalRefundedShipping,
      refundedFixedFee: totalRefundedFixedFee,
      returnPenaltyCharge: totalPenalty,
    }
  );

  order.orderStatus = 'Return';
  order.fulfillmentStatus = 'Returned';
  order.returnedQuantity = totalReturned;
  order.damagedReturnedQuantity = totalDamaged;
  order.wrongReturnQuantity = totalWrong;
  if (latestReturn) {
    order.returnId = latestReturn.returnId;
    order.returnDate = latestReturn.returnDate;
    order.returnStatus = latestReturn.returnType;
  }

  order.realizedRevenue = toDecimal128(realized.realizedRevenue);
  order.realizedCommission = toDecimal128(realized.realizedCommission);
  order.realizedShippingCharge = toDecimal128(realized.realizedShippingCharge);
  order.realizedFixedFee = toDecimal128(realized.realizedFixedFee);
  order.realizedReturnPenalty = toDecimal128(realized.returnPenaltyCharge);
  order.realizedPurchaseCost = toDecimal128(realized.realizedPurchaseCost);
  order.realizedNetProfit = toDecimal128(realized.realizedNetProfit);

  await order.save(sessionOpts(session));
  return order;
}

function buildReturnFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { returnId: regex },
      { orderId: regex },
      { mySku: regex },
      { companyName: regex },
      { returnReason: regex },
    ];
  }
  if (typeof query.returnId === 'string' && query.returnId.trim()) {
    filter.returnId = new RegExp(
      query.returnId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    );
  }
  if (typeof query.orderId === 'string' && query.orderId.trim()) {
    filter.orderId = new RegExp(query.orderId.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (typeof query.mySku === 'string' && query.mySku.trim()) {
    filter.mySku = new RegExp(query.mySku.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  }
  if (typeof query.companyName === 'string' && query.companyName.trim()) {
    filter.companyName = query.companyName.trim();
  }
  if (typeof query.returnType === 'string' && query.returnType.trim()) {
    filter.returnType = query.returnType.trim();
  }
  if (typeof query.receiptStatus === 'string' && query.receiptStatus.trim()) {
    filter.receiptStatus = query.receiptStatus.trim();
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
    filter.returnDate = cond;
  }
  return filter;
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildReturnFilter(req.query as Record<string, unknown>) };
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));

    const [items, total, allFiltered, companies] = await Promise.all([
      ReturnRecord.find(filter)
        .sort({ returnDate: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ReturnRecord.countDocuments(filter),
      ReturnRecord.find(filter).select('returnType receiptStatus returnedQuantity'),
      ReturnRecord.distinct('companyName', { userId: req.userId! }),
    ]);

    const orderIds = [...new Set(items.map((i) => i.orderObjectId))];
    const linkedOrders = await Order.find({ _id: { $in: orderIds } }).select(
      'purchaseRate realizedNetProfit'
    );
    const orderMap = new Map(linkedOrders.map((o) => [String(o._id), o]));

    const enrichedItems = items.map((item) => {
      const ord = orderMap.get(String(item.orderObjectId));
      return {
        ...item.toJSON(),
        orderPurchaseRate: ord ? decimalToNumber(ord.purchaseRate) : 0,
        orderRealizedNetProfit: ord ? decimalToNumber(ord.realizedNetProfit) : 0,
      };
    });

    let customerCount = 0;
    let rtoCount = 0;
    let pendingReceiptCount = 0;
    let restoredGoodQty = 0;
    let damagedQty = 0;

    for (const r of allFiltered) {
      if (r.returnType === 'Customer') customerCount++;
      else rtoCount++;
      if (r.receiptStatus === 'PendingReceipt') pendingReceiptCount++;
      else if (r.receiptStatus === 'RestoredToAvailable') restoredGoodQty += r.returnedQuantity;
      else if (r.receiptStatus === 'MovedToDamaged') damagedQty += r.returnedQuantity;
    }

    res.json({
      success: true,
      data: enrichedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary: {
        totalReturns: total,
        customerCount,
        rtoCount,
        pendingReceiptCount,
        restoredGoodQty,
        damagedQty,
      },
      companies: companies.sort(),
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildReturnFilter(req.query as Record<string, unknown>) };
    const format = String(req.query.format || 'xlsx');
    const records = await ReturnRecord.find(filter).sort({ returnDate: -1 });

    const rows = records.map((r) => ({
      ReturnID: r.returnId,
      OrderID: r.orderId,
      ReturnDate: r.returnDate.toISOString().split('T')[0],
      ReturnType: r.returnType,
      MySKU: r.mySku,
      CompanyName: r.companyName,
      CompanySKU: r.companySku,
      ReturnedQuantity: r.returnedQuantity,
      ReceiptStatus: r.receiptStatus,
      Condition: r.condition || 'Pending',
      RefundedCommission: decimalToNumber(r.refundedCommission),
      RefundedShippingCharge: decimalToNumber(r.refundedShippingCharge),
      RefundedFixedFee: decimalToNumber(r.refundedFixedFee),
      ReturnPenaltyCharge: decimalToNumber(r.returnPenaltyCharge),
      Reason: r.returnReason || '',
      Notes: r.notes || '',
    }));

    sendSpreadsheet(res, rows, 'returns-report', format, 'Returns');
  })
);

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = createReturnSchema.parse(req.body);

    const dupReturn = await ReturnRecord.findOne({ userId: req.userId!, returnId: parsed.returnId });
    if (dupReturn) {
      throw new AppError(409, `Return ID '${parsed.returnId}' already exists`);
    }

    const order = await Order.findOne({ userId: req.userId!, orderId: parsed.orderId });
    if (!order) {
      throw new AppError(404, `Order '${parsed.orderId}' not found`);
    }
    if (order.orderStatus === 'Cancelled') {
      throw new AppError(400, `Cannot create return for cancelled order '${order.orderId}'`);
    }

    const remainingQty = order.quantity - order.returnedQuantity;
    if (parsed.returnedQuantity > remainingQty) {
      throw new AppError(
        400,
        `Cannot return ${parsed.returnedQuantity} units: only ${remainingQty} units remain returnable on order '${order.orderId}'`
      );
    }

    const result = await runAtomic(async (session) => {
      const [retDoc] = await ReturnRecord.create(
        [
          {
            userId: req.userId!,
            returnId: parsed.returnId,
            orderObjectId: order._id,
            orderId: order.orderId,
            productId: order.productId,
            mySku: order.mySku,
            companyName: order.companyName,
            companySku: order.companySku,
            returnDate: parsed.returnDate,
            returnType: parsed.returnType,
            isWrongReturn: parsed.isWrongReturn,
            returnReason: parsed.returnReason,
            returnedQuantity: parsed.returnedQuantity,
            receiptStatus: 'PendingReceipt',
            condition: null,
            stockProcessed: false,
            refundedCommission: toDecimal128(parsed.refundedCommission),
            refundedShippingCharge: toDecimal128(parsed.refundedShippingCharge),
            refundedFixedFee: toDecimal128(parsed.refundedFixedFee),
            returnPenaltyCharge: toDecimal128(parsed.returnPenaltyCharge),
            notes: parsed.notes,
          },
        ],
        sessionOpts(session)
      );

      const updatedOrder = await recalculateAndSaveOrderAfterReturns(order, session);
      return { returnRecord: retDoc, order: updatedOrder };
    });

    res.status(201).json({
      success: true,
      data: result.returnRecord,
      order: result.order,
    });
  })
);

router.post(
  '/:id/receive',
  asyncHandler(async (req: AuthRequest, res) => {
    const schema = z.object({
      condition: z.enum(['Good', 'Damaged']),
      notes: z.string().trim().optional(),
    });
    const parsed = schema.parse(req.body);

    const returnDoc = await ReturnRecord.findOne({ _id: req.params.id, userId: req.userId! });
    if (!returnDoc) {
      throw new AppError(404, 'Return record not found');
    }

    if (returnDoc.stockProcessed) {
      throw new AppError(
        409,
        `Duplicate stock restoration blocked: Return ${returnDoc.returnId} has already been processed.`
      );
    }

    const order = await Order.findById(returnDoc.orderObjectId);
    if (!order) {
      throw new AppError(404, `Original order '${returnDoc.orderId}' not found`);
    }

    const product = await Product.findById(returnDoc.productId);
    const productInfo = product ?? {
      _id: returnDoc.productId,
      userId: req.userId!,
      mySku: returnDoc.mySku,
      companyName: returnDoc.companyName,
      companySku: returnDoc.companySku,
    };

    const result = await runAtomic(async (session) => {
      const { claimedReturn, updatedInv, releasedCount } = await restoreStockFromReturnReceipt(
        {
          returnDoc,
          order,
          product: productInfo,
          condition: parsed.condition,
          notes: parsed.notes,
        },
        session
      );

      if (releasedCount > 0) {
        order.stockReservedOrDeducted = Math.max(0, (order.stockReservedOrDeducted ?? 0) - releasedCount);
      }
      const updatedOrder = await recalculateAndSaveOrderAfterReturns(order, session);
      return { returnRecord: claimedReturn, inventory: updatedInv, order: updatedOrder };
    });

    res.json({
      success: true,
      data: result.returnRecord,
      inventory: result.inventory,
      order: result.order,
    });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const returnDoc = await ReturnRecord.findOne({ _id: req.params.id, userId: req.userId! });
    if (!returnDoc) {
      throw new AppError(404, 'Return record not found');
    }

    const order = await Order.findById(returnDoc.orderObjectId);
    if (!order) {
      throw new AppError(404, `Original order '${returnDoc.orderId}' not found`);
    }

    const updatedOrder = await runAtomic(async (session) => {
      const restoredOrderUnits = await revertStockFromDeletedReturn(
        { returnDoc, order },
        session
      );

      if (restoredOrderUnits > 0) {
        order.stockReservedOrDeducted = (order.stockReservedOrDeducted ?? 0) + restoredOrderUnits;
      }

      await ReturnRecord.deleteOne({ _id: returnDoc._id }, sessionOpts(session));

      const remainingReturns = await ReturnRecord.find(
        { orderObjectId: order._id },
        null,
        sessionOpts(session)
      );

      if (remainingReturns.length === 0) {
        order.orderStatus = 'Confirm';
        order.fulfillmentStatus = order.stockBucket === 'sold' ? 'Delivered' : 'Reserved';
        order.returnId = null;
        order.returnDate = null;
        order.returnStatus = null;
        order.returnedQuantity = 0;
        order.damagedReturnedQuantity = 0;
        order.wrongReturnQuantity = 0;
        order.realizedRevenue = order.revenue;
        order.realizedCommission = order.commission;
        order.realizedShippingCharge = order.shippingCharge;
        order.realizedFixedFee = order.fixedFee;
        order.realizedReturnPenalty = toDecimal128(0);
        order.realizedPurchaseCost = order.purchaseCost;
        order.realizedNetProfit = order.netProfit;
        await order.save(sessionOpts(session));
        return order;
      }

      return recalculateAndSaveOrderAfterReturns(order, session);
    });

    res.json({
      success: true,
      message: `Return '${returnDoc.returnId}' deleted and order '${order.orderId}' reverted`,
      order: updatedOrder,
    });
  })
);

export default router;
