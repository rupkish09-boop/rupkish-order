import { Decimal } from 'decimal.js';
import mongoose from 'mongoose';

// Configure high precision with no intermediate rounding
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

export type NumericInput = string | number | Decimal | mongoose.Types.Decimal128 | null | undefined;

export function toDecimal(value: NumericInput): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(0);
  }
  if (value instanceof Decimal) {
    return value;
  }
  if (typeof value === 'object' && 'toString' in value) {
    const str = value.toString().trim();
    return str ? new Decimal(str) : new Decimal(0);
  }
  return new Decimal(value);
}

export function toDecimal128(value: NumericInput): mongoose.Types.Decimal128 {
  return mongoose.Types.Decimal128.fromString(toDecimal(value).toString());
}

export function decimalToNumber(value: NumericInput): number {
  return toDecimal(value).toNumber();
}

export function decimalToString(value: NumericInput): string {
  return toDecimal(value).toString();
}

export interface OrderFinancialInput {
  sellingPrice: NumericInput;
  purchaseRate: NumericInput;
  quantity: number;
  commission: NumericInput;
  shippingCharge: NumericInput;
  fixedFee: NumericInput;
}

export interface OrderFinancialBreakdown {
  revenue: Decimal;
  totalCharges: Decimal;
  profitBeforePurchaseCost: Decimal;
  purchaseCost: Decimal;
  netProfit: Decimal;
}

/**
 * Exact backend order profit calculation without intermediate rounding.
 * Order-level charges (commission, shippingCharge, fixedFee) are never multiplied by quantity.
 */
export function calculateOrderFinancials(input: OrderFinancialInput): OrderFinancialBreakdown {
  const qty = new Decimal(input.quantity);
  const sellingPrice = toDecimal(input.sellingPrice);
  const purchaseRate = toDecimal(input.purchaseRate);
  const commission = toDecimal(input.commission);
  const shippingCharge = toDecimal(input.shippingCharge);
  const fixedFee = toDecimal(input.fixedFee);

  const revenue = sellingPrice.times(qty);
  const totalCharges = commission.plus(shippingCharge).plus(fixedFee);
  const profitBeforePurchaseCost = revenue.minus(totalCharges);
  const purchaseCost = purchaseRate.times(qty);
  const netProfit = profitBeforePurchaseCost.minus(purchaseCost);

  return {
    revenue,
    totalCharges,
    profitBeforePurchaseCost,
    purchaseCost,
    netProfit,
  };
}

export interface ReturnAdjustmentSummary {
  returnedQuantity: number;
  damagedReturnedQuantity: number;
  wrongReturnQuantity?: number;
  refundedCommission: NumericInput;
  refundedShippingCharge: NumericInput;
  refundedFixedFee: NumericInput;
  returnPenaltyCharge: NumericInput;
}

export interface RealizedOrderFinancials {
  keptQuantity: number;
  realizedRevenue: Decimal;
  realizedCommission: Decimal;
  realizedShippingCharge: Decimal;
  realizedFixedFee: Decimal;
  returnPenaltyCharge: Decimal;
  totalRealizedCharges: Decimal;
  realizedPurchaseCost: Decimal;
  damagedLossCost: Decimal;
  realizedNetProfit: Decimal;
}

/**
 * Computes the realized revenue, charges, purchase cost, and net profit
 * after accounting for cancellations, full returns, partial returns, and damaged units.
 */
export function calculateRealizedOrderFinancials(
  order: OrderFinancialInput & { orderStatus: 'Confirm' | 'Return' | 'Cancelled' },
  returnsSummary: ReturnAdjustmentSummary
): RealizedOrderFinancials {
  if (order.orderStatus === 'Cancelled') {
    const zero = new Decimal(0);
    return {
      keptQuantity: 0,
      realizedRevenue: zero,
      realizedCommission: zero,
      realizedShippingCharge: zero,
      realizedFixedFee: zero,
      returnPenaltyCharge: zero,
      totalRealizedCharges: zero,
      realizedPurchaseCost: zero,
      damagedLossCost: zero,
      realizedNetProfit: zero,
    };
  }

  const totalQty = order.quantity;
  const returnedQty = Math.min(Math.max(0, returnsSummary.returnedQuantity), totalQty);
  const keptQuantity = totalQty - returnedQty;
  const damagedQty = Math.min(Math.max(0, returnsSummary.damagedReturnedQuantity), returnedQty);
  const wrongQty = Math.min(Math.max(0, returnsSummary.wrongReturnQuantity ?? 0), returnedQty);
  const unrecoverableQty = Math.min(returnedQty, damagedQty + wrongQty);

  const sellingPrice = toDecimal(order.sellingPrice);
  const purchaseRate = toDecimal(order.purchaseRate);

  const realizedRevenue = sellingPrice.times(keptQuantity);
  const realizedCommission = toDecimal(order.commission).minus(toDecimal(returnsSummary.refundedCommission));
  const realizedShippingCharge = toDecimal(order.shippingCharge).minus(
    toDecimal(returnsSummary.refundedShippingCharge)
  );
  const realizedFixedFee = toDecimal(order.fixedFee).minus(toDecimal(returnsSummary.refundedFixedFee));
  const returnPenaltyCharge = toDecimal(returnsSummary.returnPenaltyCharge);

  const totalRealizedCharges = realizedCommission
    .plus(realizedShippingCharge)
    .plus(realizedFixedFee)
    .plus(returnPenaltyCharge);

  // Kept units retain their purchase cost; damaged or wrong-return units represent an unrecoverable purchase cost loss.
  // Good returned units are restored to sellable inventory, so their purchase cost is not expensed on this order.
  const keptPurchaseCost = purchaseRate.times(keptQuantity);
  const damagedLossCost = purchaseRate.times(unrecoverableQty);
  const realizedPurchaseCost = keptPurchaseCost.plus(damagedLossCost);

  const realizedNetProfit = realizedRevenue.minus(totalRealizedCharges).minus(realizedPurchaseCost);

  return {
    keptQuantity,
    realizedRevenue,
    realizedCommission,
    realizedShippingCharge,
    realizedFixedFee,
    returnPenaltyCharge,
    totalRealizedCharges,
    realizedPurchaseCost,
    damagedLossCost,
    realizedNetProfit,
  };
}
