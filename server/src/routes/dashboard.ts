import { Router } from 'express';
import { Decimal } from 'decimal.js';
import { AuthRequest } from '../middleware/auth.js';
import { Order } from '../models/Order.js';
import { Purchase } from '../models/Purchase.js';
import { Product } from '../models/Product.js';
import { Inventory } from '../models/Inventory.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { toDecimal, decimalToNumber } from '../utils/decimal.js';
import { asyncHandler } from '../utils/errors.js';

const router = Router();

export function resolveDateRange(query: Record<string, unknown>): {
  startDate?: Date;
  endDate?: Date;
} {
  const preset = typeof query.datePreset === 'string' ? query.datePreset.trim() : '';
  const now = new Date();

  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (preset === 'today') {
    return { startDate: startOfDay(now), endDate: endOfDay(now) };
  }
  if (preset === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { startDate: startOfDay(y), endDate: endOfDay(y) };
  }
  if (preset === 'this_week') {
    const day = now.getDay();
    const diff = day === 0 ? 6 : day - 1; // Monday start
    const start = new Date(now);
    start.setDate(now.getDate() - diff);
    return { startDate: startOfDay(start), endDate: endOfDay(now) };
  }
  if (preset === 'this_month') {
    return {
      startDate: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
      endDate: endOfDay(now),
    };
  }
  if (preset === 'previous_month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    return { startDate: start, endDate: end };
  }

  let startDate: Date | undefined;
  let endDate: Date | undefined;
  if (typeof query.startDate === 'string' && query.startDate) {
    startDate = new Date(query.startDate);
    startDate.setHours(0, 0, 0, 0);
  }
  if (typeof query.endDate === 'string' && query.endDate) {
    endDate = new Date(query.endDate);
    endDate.setHours(23, 59, 59, 999);
  }
  return { startDate, endDate };
}

router.get(
  '/',
  asyncHandler(async (req: AuthRequest, res) => {
    const userId = req.userId!;
    const query = req.query as Record<string, unknown>;
    const { startDate, endDate } = resolveDateRange(query);

    const companyName = typeof query.companyName === 'string' ? query.companyName.trim() : '';
    const mySku = typeof query.mySku === 'string' ? query.mySku.trim().toUpperCase() : '';
    const companySku = typeof query.companySku === 'string' ? query.companySku.trim() : '';
    const orderStatus = typeof query.orderStatus === 'string' ? query.orderStatus.trim() : '';
    const returnStatus = typeof query.returnStatus === 'string' ? query.returnStatus.trim() : '';

    // 1. Order filter
    const orderFilter: Record<string, unknown> = { userId };
    if (startDate || endDate) {
      const cond: Record<string, Date> = {};
      if (startDate) cond.$gte = startDate;
      if (endDate) cond.$lte = endDate;
      orderFilter.orderDate = cond;
    }
    if (companyName) orderFilter.companyName = companyName;
    if (mySku) orderFilter.mySku = new RegExp(mySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (companySku) {
      orderFilter.companySku = new RegExp(
        companySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }
    if (orderStatus) orderFilter.orderStatus = orderStatus;
    if (returnStatus) orderFilter.returnStatus = returnStatus;

    // 2. Purchase filter
    const purchaseFilter: Record<string, unknown> = { userId, status: 'Received' };
    if (startDate || endDate) {
      const cond: Record<string, Date> = {};
      if (startDate) cond.$gte = startDate;
      if (endDate) cond.$lte = endDate;
      purchaseFilter.purchaseDate = cond;
    }
    if (companyName) purchaseFilter.companyName = companyName;
    if (mySku) {
      purchaseFilter['items.mySku'] = new RegExp(
        mySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }
    if (companySku) {
      purchaseFilter['items.companySku'] = new RegExp(
        companySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }

    // 3. Product / Inventory filter
    const productFilter: Record<string, unknown> = { userId };
    if (companyName) productFilter.companyName = companyName;
    if (mySku) {
      productFilter.mySku = new RegExp(mySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    if (companySku) {
      productFilter.companySku = new RegExp(
        companySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );
    }

    const [orders, purchases, products, inventories, allCompanies, allSkus, returnRecords] =
      await Promise.all([
        Order.find(orderFilter).sort({ orderDate: 1 }),
        Purchase.find(purchaseFilter).sort({ purchaseDate: 1 }),
        Product.find(productFilter).sort({ mySku: 1 }),
        Inventory.find({ userId }),
        Product.distinct('companyName', { userId }),
        Product.distinct('mySku', { userId }),
        ReturnRecord.find({
          userId,
          ...(startDate || endDate
            ? {
                returnDate: {
                  ...(startDate ? { $gte: startDate } : {}),
                  ...(endDate ? { $lte: endDate } : {}),
                },
              }
            : {}),
          ...(companyName ? { companyName } : {}),
          ...(mySku
            ? { mySku: new RegExp(mySku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }
            : {}),
        }),
      ]);

    let confirmedOrders = 0;
    let returnedOrders = 0;
    let cancelledOrders = 0;
    let rtoReturnOrders = 0;
    let customerReturnOrders = 0;

    let totalSales = new Decimal(0);
    let totalPurchaseCost = new Decimal(0);
    let totalCommission = new Decimal(0);
    let totalShipping = new Decimal(0);
    let totalFixedFees = new Decimal(0);
    let totalReturnPenalties = new Decimal(0);
    let netProfit = new Decimal(0);

    const monthlyMap = new Map<
      string,
      {
        month: string;
        sales: Decimal;
        purchaseCost: Decimal;
        charges: Decimal;
        netProfit: Decimal;
        orders: number;
      }
    >();

    const skuSalesMap = new Map<
      string,
      { mySku: string; companyName: string; units: number; sales: Decimal; netProfit: Decimal }
    >();

    for (const o of orders) {
      if (o.orderStatus === 'Confirm') confirmedOrders++;
      else if (o.orderStatus === 'Return') {
        returnedOrders++;
        if (o.returnStatus === 'RTO') rtoReturnOrders++;
        else if (o.returnStatus === 'Customer') customerReturnOrders++;
      } else if (o.orderStatus === 'Cancelled') cancelledOrders++;

      const rev = toDecimal(o.realizedRevenue);
      const pCost = toDecimal(o.realizedPurchaseCost);
      const comm = toDecimal(o.realizedCommission);
      const ship = toDecimal(o.realizedShippingCharge);
      const fixed = toDecimal(o.realizedFixedFee);
      const penalty = toDecimal(o.realizedReturnPenalty);
      const np = toDecimal(o.realizedNetProfit);

      totalSales = totalSales.plus(rev);
      totalPurchaseCost = totalPurchaseCost.plus(pCost);
      totalCommission = totalCommission.plus(comm);
      totalShipping = totalShipping.plus(ship);
      totalFixedFees = totalFixedFees.plus(fixed);
      totalReturnPenalties = totalReturnPenalties.plus(penalty);
      netProfit = netProfit.plus(np);

      const d = new Date(o.orderDate);
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const existingMonth = monthlyMap.get(monthKey) ?? {
        month: monthKey,
        sales: new Decimal(0),
        purchaseCost: new Decimal(0),
        charges: new Decimal(0),
        netProfit: new Decimal(0),
        orders: 0,
      };
      existingMonth.sales = existingMonth.sales.plus(rev);
      existingMonth.purchaseCost = existingMonth.purchaseCost.plus(pCost);
      existingMonth.charges = existingMonth.charges
        .plus(comm)
        .plus(ship)
        .plus(fixed)
        .plus(penalty);
      existingMonth.netProfit = existingMonth.netProfit.plus(np);
      existingMonth.orders += 1;
      monthlyMap.set(monthKey, existingMonth);

      const keptUnits =
        o.orderStatus === 'Cancelled' ? 0 : Math.max(0, o.quantity - o.returnedQuantity);
      const skuEntry = skuSalesMap.get(o.mySku) ?? {
        mySku: o.mySku,
        companyName: o.companyName,
        units: 0,
        sales: new Decimal(0),
        netProfit: new Decimal(0),
      };
      skuEntry.units += keptUnits;
      skuEntry.sales = skuEntry.sales.plus(rev);
      skuEntry.netProfit = skuEntry.netProfit.plus(np);
      skuSalesMap.set(o.mySku, skuEntry);
    }

    const grossProfit = totalSales.minus(totalPurchaseCost);

    // Purchase amount filtered accurately at item-level if SKU filter is active
    let totalPurchaseAmount = new Decimal(0);
    const companyPurchaseMap = new Map<
      string,
      { companyName: string; amount: Decimal; units: number }
    >();

    for (const p of purchases) {
      for (const item of p.items) {
        if (mySku && !item.mySku.toUpperCase().includes(mySku)) continue;
        if (companySku && !item.companySku.toLowerCase().includes(companySku.toLowerCase())) {
          continue;
        }
        const lineAmt = toDecimal(item.lineTotal);
        totalPurchaseAmount = totalPurchaseAmount.plus(lineAmt);

        const cp = companyPurchaseMap.get(p.companyName) ?? {
          companyName: p.companyName,
          amount: new Decimal(0),
          units: 0,
        };
        cp.amount = cp.amount.plus(lineAmt);
        cp.units += item.quantity;
        companyPurchaseMap.set(p.companyName, cp);
      }
    }

    // Inventory stats for matching products
    const invMap = new Map(inventories.map((i) => [i.mySku, i]));
    let totalAvailableStock = 0;
    let totalInventoryValue = new Decimal(0);
    const stockOverview: Array<{
      mySku: string;
      available: number;
      reserved: number;
      sold: number;
      damaged: number;
    }> = [];

    for (const prod of products) {
      const inv = invMap.get(prod.mySku);
      const avail = inv?.availableStock ?? 0;
      const reserved = inv?.reservedStock ?? 0;
      const sold = inv?.soldQuantity ?? 0;
      const damaged = inv?.damagedQuantity ?? 0;
      totalAvailableStock += avail;
      totalInventoryValue = totalInventoryValue.plus(toDecimal(prod.purchaseRate).times(avail));
      stockOverview.push({
        mySku: prod.mySku,
        available: avail,
        reserved,
        sold,
        damaged,
      });
    }

    const monthlySeries = Array.from(monthlyMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((m) => ({
        month: m.month,
        sales: m.sales.toNumber(),
        purchaseCost: m.purchaseCost.toNumber(),
        charges: m.charges.toNumber(),
        netProfit: m.netProfit.toNumber(),
        orders: m.orders,
      }));

    const companyPurchasesChart = Array.from(companyPurchaseMap.values())
      .sort((a, b) => b.amount.minus(a.amount).toNumber())
      .map((c) => ({
        companyName: c.companyName,
        amount: c.amount.toNumber(),
        units: c.units,
      }));

    const skuSalesChart = Array.from(skuSalesMap.values())
      .sort((a, b) => b.sales.minus(a.sales).toNumber())
      .slice(0, 12)
      .map((s) => ({
        mySku: s.mySku,
        companyName: s.companyName,
        units: s.units,
        sales: s.sales.toNumber(),
        netProfit: s.netProfit.toNumber(),
      }));

    const confirmedVsReturned = [
      { name: 'Confirmed', count: confirmedOrders },
      { name: 'Customer Return', count: customerReturnOrders },
      { name: 'RTO Return', count: rtoReturnOrders },
      ...(cancelledOrders > 0 ? [{ name: 'Cancelled', count: cancelledOrders }] : []),
    ];

    res.json({
      success: true,
      stats: {
        totalOrders: orders.length,
        confirmedOrders,
        returnedOrders,
        cancelledOrders,
        rtoReturnOrders,
        customerReturnOrders,
        totalSales: totalSales.toNumber(),
        totalPurchaseCost: totalPurchaseCost.toNumber(),
        totalMarketplaceCommission: totalCommission.toNumber(),
        totalShippingCharges: totalShipping.toNumber(),
        totalFixedFees: totalFixedFees.toNumber(),
        totalReturnPenalties: totalReturnPenalties.toNumber(),
        grossProfit: grossProfit.toNumber(),
        netProfit: netProfit.toNumber(),
        totalAvailableStock,
        totalInventoryValue: totalInventoryValue.toNumber(),
        totalPurchaseAmount: totalPurchaseAmount.toNumber(),
        pendingReturnReceipts: returnRecords.filter((r) => !r.stockProcessed).length,
      },
      charts: {
        monthlySales: monthlySeries,
        monthlyProfitLoss: monthlySeries,
        companyWisePurchases: companyPurchasesChart,
        skuWiseSales: skuSalesChart,
        confirmedVsReturned,
        stockOverview: stockOverview
          .sort((a, b) => b.available + b.sold - (a.available + a.sold))
          .slice(0, 12),
      },
      filterOptions: {
        companies: allCompanies.sort(),
        skus: allSkus.sort(),
      },
      lowStockAlerts: products
        .map((p) => {
          const inv = invMap.get(p.mySku);
          const avail = inv?.availableStock ?? 0;
          return {
            mySku: p.mySku,
            companyName: p.companyName,
            availableStock: avail,
            threshold: p.lowStockThreshold ?? 5,
            purchaseRate: decimalToNumber(p.purchaseRate),
          };
        })
        .filter((x) => x.availableStock <= x.threshold)
        .slice(0, 10),
    });
  })
);

export default router;
