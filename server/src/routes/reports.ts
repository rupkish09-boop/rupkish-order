import { Router } from 'express';
import { Decimal } from 'decimal.js';
import { AuthRequest } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Purchase } from '../models/Purchase.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { Product } from '../models/Product.js';
import { Inventory } from '../models/Inventory.js';
import { StockMovement } from '../models/StockMovement.js';
import { toDecimal, decimalToNumber } from '../utils/decimal.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { sendSpreadsheet } from '../utils/spreadsheet.js';

const router = Router();

function buildCommonFilters(query: Record<string, unknown>) {
  const startDate =
    typeof query.startDate === 'string' && query.startDate ? new Date(query.startDate) : undefined;
  let endDate: Date | undefined;
  if (typeof query.endDate === 'string' && query.endDate) {
    endDate = new Date(query.endDate);
    endDate.setHours(23, 59, 59, 999);
  }
  const mySku = typeof query.mySku === 'string' ? query.mySku.trim().toUpperCase() : '';
  const companyName = typeof query.companyName === 'string' ? query.companyName.trim() : '';
  return { startDate, endDate, mySku, companyName };
}

function dateCondition(startDate?: Date, endDate?: Date) {
  if (!startDate && !endDate) return undefined;
  const cond: Record<string, Date> = {};
  if (startDate) cond.$gte = startDate;
  if (endDate) cond.$lte = endDate;
  return cond;
}

router.get(
  '/:reportType',
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = req.userId!;
    const reportType = String(req.params.reportType);
    const query = req.query as Record<string, unknown>;
    const { startDate, endDate, mySku, companyName } = buildCommonFilters(query);
    const exportFmt = typeof query.export === 'string' ? query.export.trim() : '';

    const skuRegex = mySku
      ? new RegExp(mySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
      : undefined;

    let rows: Record<string, unknown>[] = [];
    let summary: Record<string, unknown> = {};
    let title = reportType;

    if (reportType === 'daily-orders' || reportType === 'monthly-orders') {
      const isMonthly = reportType === 'monthly-orders';
      title = isMonthly ? 'Monthly Order Report' : 'Daily Order Report';
      const filter: Record<string, unknown> = { userId };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.orderDate = dc;
      if (skuRegex) filter.mySku = skuRegex;
      if (companyName) filter.companyName = companyName;

      const orders = await Order.find(filter).sort({ orderDate: -1 });
      const grouped = new Map<
        string,
        {
          period: string;
          totalOrders: number;
          confirmedOrders: number;
          returnedOrders: number;
          cancelledOrders: number;
          unitsSold: number;
          revenue: Decimal;
          commission: Decimal;
          shipping: Decimal;
          fixedFee: Decimal;
          purchaseCost: Decimal;
          netProfit: Decimal;
        }
      >();

      for (const o of orders) {
        const d = new Date(o.orderDate);
        const key = isMonthly
          ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
          : d.toISOString().split('T')[0];

        const g = grouped.get(key) ?? {
          period: key,
          totalOrders: 0,
          confirmedOrders: 0,
          returnedOrders: 0,
          cancelledOrders: 0,
          unitsSold: 0,
          revenue: new Decimal(0),
          commission: new Decimal(0),
          shipping: new Decimal(0),
          fixedFee: new Decimal(0),
          purchaseCost: new Decimal(0),
          netProfit: new Decimal(0),
        };
        g.totalOrders++;
        if (o.orderStatus === 'Confirm') g.confirmedOrders++;
        else if (o.orderStatus === 'Return') g.returnedOrders++;
        else g.cancelledOrders++;

        g.unitsSold += o.orderStatus === 'Cancelled' ? 0 : Math.max(0, o.quantity - o.returnedQuantity);
        g.revenue = g.revenue.plus(toDecimal(o.realizedRevenue));
        g.commission = g.commission.plus(toDecimal(o.realizedCommission));
        g.shipping = g.shipping.plus(toDecimal(o.realizedShippingCharge));
        g.fixedFee = g.fixedFee.plus(toDecimal(o.realizedFixedFee));
        g.purchaseCost = g.purchaseCost.plus(toDecimal(o.realizedPurchaseCost));
        g.netProfit = g.netProfit.plus(toDecimal(o.realizedNetProfit));
        grouped.set(key, g);
      }

      rows = Array.from(grouped.values())
        .sort((a, b) => b.period.localeCompare(a.period))
        .map((g) => ({
          Period: g.period,
          TotalOrders: g.totalOrders,
          Confirmed: g.confirmedOrders,
          Returned: g.returnedOrders,
          Cancelled: g.cancelledOrders,
          KeptUnits: g.unitsSold,
          RealizedSales: g.revenue.toNumber(),
          Commission: g.commission.toNumber(),
          Shipping: g.shipping.toNumber(),
          FixedFee: g.fixedFee.toNumber(),
          PurchaseCost: g.purchaseCost.toNumber(),
          NetProfit: g.netProfit.toNumber(),
        }));
    } else if (reportType === 'company-purchases') {
      title = 'Company-wise Purchase Report';
      const filter: Record<string, unknown> = { userId, status: 'Received' };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.purchaseDate = dc;
      if (companyName) filter.companyName = companyName;
      if (skuRegex) filter['items.mySku'] = skuRegex;

      const purchases = await Purchase.find(filter);
      const map = new Map<
        string,
        { companyName: string; purchaseCount: number; units: number; totalAmount: Decimal; paidAmount: Decimal }
      >();

      for (const p of purchases) {
        let matchedAmt = new Decimal(0);
        let matchedUnits = 0;
        for (const it of p.items) {
          if (mySku && !it.mySku.toUpperCase().includes(mySku)) continue;
          matchedAmt = matchedAmt.plus(toDecimal(it.lineTotal));
          matchedUnits += it.quantity;
        }
        if (matchedUnits === 0) continue;

        const ratio = toDecimal(p.totalPurchaseAmount).gt(0)
          ? matchedAmt.div(toDecimal(p.totalPurchaseAmount))
          : new Decimal(1);
        const paidPortion =
          p.paymentStatus === 'Paid'
            ? matchedAmt
            : p.paymentStatus === 'Pending'
            ? new Decimal(0)
            : toDecimal(p.paidAmount).times(ratio);

        const cur = map.get(p.companyName) ?? {
          companyName: p.companyName,
          purchaseCount: 0,
          units: 0,
          totalAmount: new Decimal(0),
          paidAmount: new Decimal(0),
        };
        cur.purchaseCount += 1;
        cur.units += matchedUnits;
        cur.totalAmount = cur.totalAmount.plus(matchedAmt);
        cur.paidAmount = cur.paidAmount.plus(paidPortion);
        map.set(p.companyName, cur);
      }

      rows = Array.from(map.values()).map((c) => ({
        CompanyName: c.companyName,
        PurchaseCount: c.purchaseCount,
        TotalUnits: c.units,
        TotalPurchaseAmount: c.totalAmount.toNumber(),
        PaidAmount: c.paidAmount.toNumber(),
        PendingAmount: Decimal.max(0, c.totalAmount.minus(c.paidAmount)).toNumber(),
      }));
    } else if (reportType === 'sku-sales' || reportType === 'sku-profit') {
      title = reportType === 'sku-sales' ? 'SKU-wise Sales Report' : 'SKU-wise Profit Report';
      const filter: Record<string, unknown> = { userId };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.orderDate = dc;
      if (skuRegex) filter.mySku = skuRegex;
      if (companyName) filter.companyName = companyName;

      const orders = await Order.find(filter);
      const map = new Map<
        string,
        {
          mySku: string;
          companyName: string;
          companySku: string;
          ordersCount: number;
          orderedQty: number;
          returnedQty: number;
          keptQty: number;
          sales: Decimal;
          charges: Decimal;
          purchaseCost: Decimal;
          netProfit: Decimal;
        }
      >();

      for (const o of orders) {
        const cur = map.get(o.mySku) ?? {
          mySku: o.mySku,
          companyName: o.companyName,
          companySku: o.companySku,
          ordersCount: 0,
          orderedQty: 0,
          returnedQty: 0,
          keptQty: 0,
          sales: new Decimal(0),
          charges: new Decimal(0),
          purchaseCost: new Decimal(0),
          netProfit: new Decimal(0),
        };
        cur.ordersCount += 1;
        cur.orderedQty += o.quantity;
        cur.returnedQty += o.returnedQuantity;
        cur.keptQty += o.orderStatus === 'Cancelled' ? 0 : Math.max(0, o.quantity - o.returnedQuantity);
        cur.sales = cur.sales.plus(toDecimal(o.realizedRevenue));
        cur.charges = cur.charges
          .plus(toDecimal(o.realizedCommission))
          .plus(toDecimal(o.realizedShippingCharge))
          .plus(toDecimal(o.realizedFixedFee))
          .plus(toDecimal(o.realizedReturnPenalty));
        cur.purchaseCost = cur.purchaseCost.plus(toDecimal(o.realizedPurchaseCost));
        cur.netProfit = cur.netProfit.plus(toDecimal(o.realizedNetProfit));
        map.set(o.mySku, cur);
      }

      rows = Array.from(map.values()).map((s) => ({
        MySKU: s.mySku,
        CompanyName: s.companyName,
        CompanySKU: s.companySku,
        TotalOrders: s.ordersCount,
        OrderedQty: s.orderedQty,
        ReturnedQty: s.returnedQty,
        NetSoldQty: s.keptQty,
        RealizedSales: s.sales.toNumber(),
        MarketplaceCharges: s.charges.toNumber(),
        PurchaseCost: s.purchaseCost.toNumber(),
        NetProfit: s.netProfit.toNumber(),
        MarginPct: s.sales.gt(0) ? Number(s.netProfit.div(s.sales).times(100).toFixed(2)) : 0,
      }));
    } else if (
      reportType === 'returns' ||
      reportType === 'rto-returns' ||
      reportType === 'customer-returns'
    ) {
      title =
        reportType === 'rto-returns'
          ? 'RTO Return Report'
          : reportType === 'customer-returns'
          ? 'Customer Return Report'
          : 'All Returns Report';

      const filter: Record<string, unknown> = { userId };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.returnDate = dc;
      if (skuRegex) filter.mySku = skuRegex;
      if (companyName) filter.companyName = companyName;
      if (reportType === 'rto-returns') filter.returnType = 'RTO';
      if (reportType === 'customer-returns') filter.returnType = 'Customer';

      const recs = await ReturnRecord.find(filter).sort({ returnDate: -1 });
      rows = recs.map((r) => ({
        ReturnID: r.returnId,
        OrderID: r.orderId,
        ReturnDate: r.returnDate.toISOString().split('T')[0],
        ReturnType: r.returnType,
        MySKU: r.mySku,
        CompanyName: r.companyName,
        ReturnedQty: r.returnedQuantity,
        ReceiptStatus: r.receiptStatus,
        Condition: r.condition || 'Pending',
        RefundedCommission: decimalToNumber(r.refundedCommission),
        RefundedShipping: decimalToNumber(r.refundedShippingCharge),
        RefundedFixedFee: decimalToNumber(r.refundedFixedFee),
        ReturnPenalty: decimalToNumber(r.returnPenaltyCharge),
        Reason: r.returnReason || '',
      }));
    } else if (reportType === 'inventory') {
      title = 'Inventory Report';
      const pFilter: Record<string, unknown> = { userId };
      if (skuRegex) pFilter.mySku = skuRegex;
      if (companyName) pFilter.companyName = companyName;
      const [products, inventories] = await Promise.all([
        Product.find(pFilter).sort({ mySku: 1 }),
        Inventory.find({ userId }),
      ]);
      const invMap = new Map(inventories.map((i) => [i.mySku, i]));
      rows = products.map((p) => {
        const inv = invMap.get(p.mySku);
        const avail = inv?.availableStock ?? 0;
        const rate = decimalToNumber(p.purchaseRate);
        return {
          MySKU: p.mySku,
          CompanyName: p.companyName,
          CompanySKU: p.companySku,
          AvailableStock: avail,
          ReservedStock: inv?.reservedStock ?? 0,
          SoldQty: inv?.soldQuantity ?? 0,
          ReturnedQty: inv?.returnedQuantity ?? 0,
          DamagedQty: inv?.damagedQuantity ?? 0,
          PurchaseRate: rate,
          InventoryValue: avail * rate,
        };
      });
    } else if (reportType === 'stock-movements') {
      title = 'Stock Movement Report';
      const filter: Record<string, unknown> = { userId };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.movementDate = dc;
      if (skuRegex) filter.mySku = skuRegex;
      if (companyName) filter.companyName = companyName;
      const moves = await StockMovement.find(filter).sort({ movementDate: -1, createdAt: -1 }).limit(1000);
      rows = moves.map((m) => ({
        Date: m.movementDate.toISOString().split('T')[0],
        MySKU: m.mySku,
        CompanyName: m.companyName,
        MovementType: m.movementType,
        Bucket: m.bucket,
        Delta: m.quantityDelta,
        PrevBalance: m.previousBalance,
        NewBalance: m.newBalance,
        ReferenceType: m.referenceType,
        ReferenceID: m.referenceId,
        Reason: m.reason || '',
      }));
    } else if (reportType === 'profit-loss') {
      title = 'Profit & Loss Report';
      const filter: Record<string, unknown> = { userId };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.orderDate = dc;
      if (skuRegex) filter.mySku = skuRegex;
      if (companyName) filter.companyName = companyName;

      const orders = await Order.find(filter).sort({ orderDate: 1 });
      const monthMap = new Map<
        string,
        {
          month: string;
          orders: number;
          confirmed: number;
          returned: number;
          revenue: Decimal;
          commission: Decimal;
          shipping: Decimal;
          fixedFee: Decimal;
          returnPenalty: Decimal;
          purchaseCost: Decimal;
          grossProfit: Decimal;
          netProfit: Decimal;
        }
      >();

      for (const o of orders) {
        const d = new Date(o.orderDate);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const m = monthMap.get(key) ?? {
          month: key,
          orders: 0,
          confirmed: 0,
          returned: 0,
          revenue: new Decimal(0),
          commission: new Decimal(0),
          shipping: new Decimal(0),
          fixedFee: new Decimal(0),
          returnPenalty: new Decimal(0),
          purchaseCost: new Decimal(0),
          grossProfit: new Decimal(0),
          netProfit: new Decimal(0),
        };
        m.orders++;
        if (o.orderStatus === 'Confirm') m.confirmed++;
        if (o.orderStatus === 'Return') m.returned++;

        const rev = toDecimal(o.realizedRevenue);
        const pCost = toDecimal(o.realizedPurchaseCost);
        m.revenue = m.revenue.plus(rev);
        m.commission = m.commission.plus(toDecimal(o.realizedCommission));
        m.shipping = m.shipping.plus(toDecimal(o.realizedShippingCharge));
        m.fixedFee = m.fixedFee.plus(toDecimal(o.realizedFixedFee));
        m.returnPenalty = m.returnPenalty.plus(toDecimal(o.realizedReturnPenalty));
        m.purchaseCost = m.purchaseCost.plus(pCost);
        m.grossProfit = m.grossProfit.plus(rev.minus(pCost));
        m.netProfit = m.netProfit.plus(toDecimal(o.realizedNetProfit));
        monthMap.set(key, m);
      }

      rows = Array.from(monthMap.values()).map((m) => ({
        Month: m.month,
        Orders: m.orders,
        Confirmed: m.confirmed,
        Returned: m.returned,
        RealizedSales: m.revenue.toNumber(),
        PurchaseCost: m.purchaseCost.toNumber(),
        GrossProfit: m.grossProfit.toNumber(),
        Commission: m.commission.toNumber(),
        ShippingCharges: m.shipping.toNumber(),
        FixedFees: m.fixedFee.toNumber(),
        ReturnPenalties: m.returnPenalty.toNumber(),
        NetProfit: m.netProfit.toNumber(),
      }));
    } else if (reportType === 'pending-payments') {
      title = 'Pending Payment Report';
      const filter: Record<string, unknown> = { userId, paymentStatus: { $in: ['Pending', 'Partial'] } };
      const dc = dateCondition(startDate, endDate);
      if (dc) filter.purchaseDate = dc;
      if (companyName) filter.companyName = companyName;
      if (skuRegex) filter['items.mySku'] = skuRegex;

      const purchases = await Purchase.find(filter).sort({ purchaseDate: -1 });
      rows = purchases.map((p) => {
        const total = toDecimal(p.totalPurchaseAmount);
        const paid = p.paymentStatus === 'Pending' ? new Decimal(0) : toDecimal(p.paidAmount);
        return {
          PurchaseID: p.purchaseId,
          PurchaseDate: p.purchaseDate.toISOString().split('T')[0],
          CompanyName: p.companyName,
          SKUs: p.items.map((i) => `${i.mySku} (${i.quantity})`).join(', '),
          TotalAmount: total.toNumber(),
          PaidAmount: paid.toNumber(),
          BalanceDue: Decimal.max(0, total.minus(paid)).toNumber(),
          PaymentStatus: p.paymentStatus,
          Notes: p.notes || '',
        };
      });
    } else {
      throw new AppError(404, `Unknown report type '${reportType}'`);
    }

    summary = { totalRows: rows.length };

    if (exportFmt === 'xlsx' || exportFmt === 'csv') {
      sendSpreadsheet(res, rows, `report-${reportType}`, exportFmt, title);
      return;
    }

    res.json({
      success: true,
      reportType,
      title,
      data: rows,
      summary,
    });
  })
);

export default router;
