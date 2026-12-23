import { Router } from 'express';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { AuthRequest } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { getAppSettings } from '../models/Setting.js';
import { runAtomic, sessionOpts } from '../config/db.js';
import {
  reserveStockForOrder,
  markOrderDeliveredStock,
  releaseStockOnOrderCancel,
} from '../services/inventoryService.js';
import {
  calculateOrderFinancials,
  calculateRealizedOrderFinancials,
  toDecimal,
  toDecimal128,
  decimalToNumber,
} from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { sendSpreadsheet } from '../utils/spreadsheet.js';

const router = Router();

const createOrderSchema = z.object({
  orderId: z
    .string()
    .trim()
    .min(1, 'Order ID is required')
    .transform((s) => s.toUpperCase()),
  orderDate: z.coerce.date().default(() => new Date()),
  mySku: z
    .string()
    .trim()
    .optional()
    .transform((s) => (s ? s.toUpperCase() : '')),
  masterSku: z
    .string()
    .trim()
    .optional()
    .transform((s) => (s ? s.toUpperCase() : '')),
  size: z.string().trim().optional().default('Free Size'),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  sellingPrice: z.coerce.number().min(0, 'Selling Price must be >= 0').optional(),
  commission: z.coerce.number().min(0, 'Commission must be >= 0').default(0),
  shippingCharge: z.coerce.number().min(0, 'Shipping Charge must be >= 0').default(0),
  fixedFee: z.coerce.number().min(0, 'Fixed Fee must be >= 0').default(0),
  allowBackorder: z.boolean().optional().default(false),
  markDelivered: z.boolean().optional().default(false),
});

function buildOrderFilter(query: Record<string, unknown>): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) {
    const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { orderId: regex },
      { mySku: regex },
      { masterSku: regex },
      { companyName: regex },
      { companySku: regex },
      { returnId: regex },
      { size: regex },
    ];
  }

  const regexField = (param: unknown) =>
    typeof param === 'string' && param.trim()
      ? new RegExp(param.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      : null;

  const orderIdRx = regexField(query.orderId);
  if (orderIdRx) filter.orderId = orderIdRx;

  const mySkuRx = regexField(query.mySku);
  if (mySkuRx) filter.mySku = mySkuRx;

  const masterSkuRx = regexField(query.masterSku);
  if (masterSkuRx) filter.masterSku = masterSkuRx;

  if (typeof query.companyName === 'string' && query.companyName.trim()) {
    filter.companyName = query.companyName.trim();
  }

  const companySkuRx = regexField(query.companySku);
  if (companySkuRx) filter.companySku = companySkuRx;

  const sizeRx = regexField(query.size);
  if (sizeRx) filter.size = sizeRx;

  const returnIdRx = regexField(query.returnId);
  if (returnIdRx) filter.returnId = returnIdRx;

  if (typeof query.orderStatus === 'string' && query.orderStatus.trim()) {
    filter.orderStatus = query.orderStatus.trim();
  }
  if (typeof query.returnStatus === 'string' && query.returnStatus.trim()) {
    filter.returnStatus = query.returnStatus.trim();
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
    filter.orderDate = cond;
  }

  if (query.returnStartDate || query.returnEndDate) {
    const cond: Record<string, Date> = {};
    if (typeof query.returnStartDate === 'string' && query.returnStartDate) {
      cond.$gte = new Date(query.returnStartDate);
    }
    if (typeof query.returnEndDate === 'string' && query.returnEndDate) {
      const end = new Date(query.returnEndDate);
      end.setHours(23, 59, 59, 999);
      cond.$lte = end;
    }
    filter.returnDate = cond;
  }

  const addNumberRange = (field: string, minKey: string, maxKey: string, isDecimal = true) => {
    const minVal = query[minKey];
    const maxVal = query[maxKey];
    if ((minVal !== undefined && minVal !== '') || (maxVal !== undefined && maxVal !== '')) {
      const cond: Record<string, unknown> = {};
      if (minVal !== undefined && minVal !== '') {
        cond.$gte = isDecimal ? toDecimal128(String(minVal)) : Number(minVal);
      }
      if (maxVal !== undefined && maxVal !== '') {
        cond.$lte = isDecimal ? toDecimal128(String(maxVal)) : Number(maxVal);
      }
      filter[field] = cond;
    }
  };

  addNumberRange('quantity', 'minQty', 'maxQty', false);
  addNumberRange('purchaseRate', 'minPurchaseRate', 'maxPurchaseRate', true);
  addNumberRange('sellingPrice', 'minSellingPrice', 'maxSellingPrice', true);
  addNumberRange('commission', 'minCommission', 'maxCommission', true);
  addNumberRange('shippingCharge', 'minShipping', 'maxShipping', true);
  addNumberRange('fixedFee', 'minFixedFee', 'maxFixedFee', true);
  addNumberRange('realizedNetProfit', 'minProfit', 'maxProfit', true);

  return filter;
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildOrderFilter(req.query as Record<string, unknown>) };
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '25'), 10)));
    const sortBy = String(req.query.sortBy || 'orderDate');
    const sortOrder = String(req.query.sortOrder || 'desc') === 'asc' ? 1 : -1;

    const allowedSort = [
      'orderId',
      'orderDate',
      'mySku',
      'companyName',
      'quantity',
      'sellingPrice',
      'purchaseRate',
      'revenue',
      'netProfit',
      'realizedNetProfit',
      'orderStatus',
      'createdAt',
    ];
    const sortField = allowedSort.includes(sortBy) ? sortBy : 'orderDate';

    const [items, total, allFiltered, companies] = await Promise.all([
      Order.find(filter)
        .sort({ [sortField]: sortOrder, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Order.countDocuments(filter),
      Order.find(filter).select(
        'orderStatus quantity returnedQuantity realizedRevenue realizedCommission realizedShippingCharge realizedFixedFee realizedReturnPenalty realizedPurchaseCost realizedNetProfit'
      ),
      Order.distinct('companyName', { userId: req.userId! }),
    ]);

    let confirmedCount = 0;
    let returnedCount = 0;
    let cancelledCount = 0;
    let totalRealizedRevenue = new Decimal(0);
    let totalRealizedCharges = new Decimal(0);
    let totalRealizedPurchaseCost = new Decimal(0);
    let totalRealizedNetProfit = new Decimal(0);

    for (const o of allFiltered) {
      if (o.orderStatus === 'Confirm') confirmedCount++;
      else if (o.orderStatus === 'Return') returnedCount++;
      else if (o.orderStatus === 'Cancelled') cancelledCount++;

      totalRealizedRevenue = totalRealizedRevenue.plus(toDecimal(o.realizedRevenue));
      totalRealizedCharges = totalRealizedCharges
        .plus(toDecimal(o.realizedCommission))
        .plus(toDecimal(o.realizedShippingCharge))
        .plus(toDecimal(o.realizedFixedFee))
        .plus(toDecimal(o.realizedReturnPenalty));
      totalRealizedPurchaseCost = totalRealizedPurchaseCost.plus(toDecimal(o.realizedPurchaseCost));
      totalRealizedNetProfit = totalRealizedNetProfit.plus(toDecimal(o.realizedNetProfit));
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
        totalOrders: total,
        confirmedCount,
        returnedCount,
        cancelledCount,
        totalRealizedRevenue: totalRealizedRevenue.toNumber(),
        totalRealizedCharges: totalRealizedCharges.toNumber(),
        totalRealizedPurchaseCost: totalRealizedPurchaseCost.toNumber(),
        totalRealizedNetProfit: totalRealizedNetProfit.toNumber(),
      },
      companies: companies.sort(),
    });
  })
);

router.get(
  '/export',
  asyncHandler(async (req: AuthRequest, res) => {
    const filter = { userId: req.userId!, ...buildOrderFilter(req.query as Record<string, unknown>) };
    const format = String(req.query.format || 'xlsx');
    const orders = await Order.find(filter).sort({ orderDate: -1 });

    const rows = orders.map((o) => ({
      OrderID: o.orderId,
      OrderDate: o.orderDate.toISOString().split('T')[0],
      MySKU: o.mySku,
      MasterSKU: o.masterSku,
      CompanyName: o.companyName,
      CompanySKU: o.companySku,
      Size: o.size || '',
      Quantity: o.quantity,
      PurchaseRate: decimalToNumber(o.purchaseRate),
      SellingPrice: decimalToNumber(o.sellingPrice),
      Commission: decimalToNumber(o.commission),
      ShippingCharge: decimalToNumber(o.shippingCharge),
      FixedFee: decimalToNumber(o.fixedFee),
      OrderRevenue: decimalToNumber(o.revenue),
      PurchaseCost: decimalToNumber(o.purchaseCost),
      OriginalNetProfit: decimalToNumber(o.netProfit),
      OrderStatus: o.orderStatus,
      FulfillmentStatus: o.fulfillmentStatus,
      ReturnID: o.returnId || '',
      ReturnDate: o.returnDate ? o.returnDate.toISOString().split('T')[0] : '',
      ReturnStatus: o.returnStatus || '',
      ReturnedQuantity: o.returnedQuantity,
      RealizedRevenue: decimalToNumber(o.realizedRevenue),
      RealizedNetProfit: decimalToNumber(o.realizedNetProfit),
    }));

    sendSpreadsheet(res, rows, 'orders-report', format, 'Orders');
  })
);

router.get(
  '/:id',
  asyncHandler(async (req: AuthRequest, res) => {
    const order = await Order.findOne({ _id: req.params.id, userId: req.userId! });
    if (!order) {
      throw new AppError(404, 'Order not found');
    }
    const returns = await ReturnRecord.find({ orderObjectId: order._id }).sort({ createdAt: -1 });
    res.json({ success: true, data: { ...order.toJSON(), returns } });
  })
);

router.post(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const parsed = createOrderSchema.parse(req.body);
    const lookupSku = parsed.masterSku || parsed.mySku;
    if (!lookupSku) {
      throw new AppError(400, 'MySKU / Master SKU is required');
    }

    const existingOrder = await Order.findOne({ userId: req.userId!, orderId: parsed.orderId });
    if (existingOrder) {
      throw new AppError(409, `Duplicate Order ID '${parsed.orderId}' is not allowed`);
    }

    const product = await Product.findOne({ userId: req.userId!, mySku: lookupSku });
    if (!product) {
      throw new AppError(400, `Invalid Master SKU '${lookupSku}': not found in Product Master`);
    }

    const settings = await getAppSettings(req.userId!);
    const allowInsufficient = parsed.allowBackorder || settings.allowInsufficientStockOrders;
    const autoDeliver = parsed.markDelivered || settings.autoMarkOrderDelivered;

    // Fetch Purchase Rate from Product Master; allow Selling Price override or default from Master
    const purchaseRate = toDecimal(product.purchaseRate);
    const sellingPrice =
      parsed.sellingPrice !== undefined
        ? toDecimal(parsed.sellingPrice)
        : toDecimal(product.sellingPrice);

    const calc = calculateOrderFinancials({
      sellingPrice,
      purchaseRate,
      quantity: parsed.quantity,
      commission: parsed.commission,
      shippingCharge: parsed.shippingCharge,
      fixedFee: parsed.fixedFee,
    });

    const created = await runAtomic(async (session) => {
      const stockResult = await reserveStockForOrder(
        {
          orderId: parsed.orderId,
          product,
          quantity: parsed.quantity,
          allowInsufficient,
          autoDeliver,
          movementDate: parsed.orderDate,
        },
        session
      );

      const [order] = await Order.create(
        [
          {
            userId: req.userId!,
            orderId: parsed.orderId,
            orderDate: parsed.orderDate,
            productId: product._id,
            mySku: product.mySku,
            masterSku: product.mySku,
            companyName: product.companyName,
            companySku: product.companySku,
            size: parsed.size,
            quantity: parsed.quantity,
            purchaseRate: toDecimal128(purchaseRate),
            sellingPrice: toDecimal128(sellingPrice),
            commission: toDecimal128(parsed.commission),
            shippingCharge: toDecimal128(parsed.shippingCharge),
            fixedFee: toDecimal128(parsed.fixedFee),
            revenue: toDecimal128(calc.revenue),
            totalCharges: toDecimal128(calc.totalCharges),
            profitBeforePurchaseCost: toDecimal128(calc.profitBeforePurchaseCost),
            purchaseCost: toDecimal128(calc.purchaseCost),
            netProfit: toDecimal128(calc.netProfit),
            orderStatus: 'Confirm',
            fulfillmentStatus: stockResult.fulfillmentStatus,
            stockShortage: stockResult.shortageQty,
            stockReservedOrDeducted: stockResult.deductedQty,
            stockBucket: stockResult.fulfillmentStatus === 'Delivered' ? 'sold' : 'reserved',
            returnedQuantity: 0,
            damagedReturnedQuantity: 0,
            realizedRevenue: toDecimal128(calc.revenue),
            realizedCommission: toDecimal128(parsed.commission),
            realizedShippingCharge: toDecimal128(parsed.shippingCharge),
            realizedFixedFee: toDecimal128(parsed.fixedFee),
            realizedReturnPenalty: toDecimal128(0),
            realizedPurchaseCost: toDecimal128(calc.purchaseCost),
            realizedNetProfit: toDecimal128(calc.netProfit),
          },
        ],
        sessionOpts(session)
      );

      return { order, stockResult };
    });

    res.status(201).json({
      success: true,
      data: created.order,
      stockInfo: {
        availableAfter: created.stockResult.inventory.availableStock,
        reservedAfter: created.stockResult.inventory.reservedStock,
        shortageQuantity: created.stockResult.shortageQty,
      },
    });
  })
);

router.post(
  '/:id/deliver',
  asyncHandler(async (req: AuthRequest, res) => {
    const order = await Order.findOne({ _id: req.params.id, userId: req.userId! });
    if (!order) {
      throw new AppError(404, 'Order not found');
    }

    const updated = await runAtomic(async (session) => {
      await markOrderDeliveredStock(order, session);
      order.fulfillmentStatus = 'Delivered';
      order.stockBucket = 'sold';
      await order.save(sessionOpts(session));
      return order;
    });

    res.json({ success: true, data: updated });
  })
);

router.post(
  '/:id/cancel',
  asyncHandler(async (req: AuthRequest, res) => {
    const order = await Order.findOne({ _id: req.params.id, userId: req.userId! });
    if (!order) {
      throw new AppError(404, 'Order not found');
    }
    if (order.orderStatus === 'Cancelled') {
      throw new AppError(409, `Order ${order.orderId} is already cancelled`);
    }
    if (order.orderStatus === 'Return' || order.returnedQuantity > 0) {
      throw new AppError(409, `Cannot cancel order ${order.orderId} because it already has returns`);
    }

    const updated = await runAtomic(async (session) => {
      await releaseStockOnOrderCancel(order, session);

      const realized = calculateRealizedOrderFinancials(
        {
          sellingPrice: order.sellingPrice,
          purchaseRate: order.purchaseRate,
          quantity: order.quantity,
          commission: order.commission,
          shippingCharge: order.shippingCharge,
          fixedFee: order.fixedFee,
          orderStatus: 'Cancelled',
        },
        {
          returnedQuantity: 0,
          damagedReturnedQuantity: 0,
          refundedCommission: 0,
          refundedShippingCharge: 0,
          refundedFixedFee: 0,
          returnPenaltyCharge: 0,
        }
      );

      order.orderStatus = 'Cancelled';
      order.fulfillmentStatus = 'Cancelled';
      order.realizedRevenue = toDecimal128(realized.realizedRevenue);
      order.realizedCommission = toDecimal128(realized.realizedCommission);
      order.realizedShippingCharge = toDecimal128(realized.realizedShippingCharge);
      order.realizedFixedFee = toDecimal128(realized.realizedFixedFee);
      order.realizedReturnPenalty = toDecimal128(realized.returnPenaltyCharge);
      order.realizedPurchaseCost = toDecimal128(realized.realizedPurchaseCost);
      order.realizedNetProfit = toDecimal128(realized.realizedNetProfit);
      await order.save(sessionOpts(session));
      return order;
    });

    res.json({ success: true, data: updated });
  })
);

export default router;
