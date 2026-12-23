import mongoose, { Schema, Document } from 'mongoose';
import { decimalToNumber } from '../utils/decimal.js';

export interface IOrder extends Document {
  userId: mongoose.Types.ObjectId;
  orderId: string;
  orderDate: Date;
  productId: mongoose.Types.ObjectId;
  mySku: string;
  masterSku: string;
  companyName: string;
  companySku: string;
  size?: string;
  quantity: number;
  purchaseRate: mongoose.Types.Decimal128;
  sellingPrice: mongoose.Types.Decimal128;
  commission: mongoose.Types.Decimal128;
  shippingCharge: mongoose.Types.Decimal128;
  fixedFee: mongoose.Types.Decimal128;
  revenue: mongoose.Types.Decimal128;
  totalCharges: mongoose.Types.Decimal128;
  profitBeforePurchaseCost: mongoose.Types.Decimal128;
  purchaseCost: mongoose.Types.Decimal128;
  netProfit: mongoose.Types.Decimal128;
  orderStatus: 'Confirm' | 'Return' | 'Cancelled';
  fulfillmentStatus: 'Reserved' | 'Dispatched' | 'Delivered' | 'Returned' | 'Cancelled';
  stockShortage: number;
  stockReservedOrDeducted: number;
  stockBucket: 'reserved' | 'sold';
  returnId?: string | null;
  returnDate?: Date | null;
  returnStatus?: 'RTO' | 'Customer' | null;
  returnedQuantity: number;
  damagedReturnedQuantity: number;
  wrongReturnQuantity: number;
  realizedRevenue: mongoose.Types.Decimal128;
  realizedCommission: mongoose.Types.Decimal128;
  realizedShippingCharge: mongoose.Types.Decimal128;
  realizedFixedFee: mongoose.Types.Decimal128;
  realizedReturnPenalty: mongoose.Types.Decimal128;
  realizedPurchaseCost: mongoose.Types.Decimal128;
  realizedNetProfit: mongoose.Types.Decimal128;
  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    orderId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    orderDate: {
      type: Date,
      required: true,
      index: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      index: true,
    },
    mySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    masterSku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    companyName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    companySku: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    size: {
      type: String,
      trim: true,
      default: 'Free Size',
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    purchaseRate: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    sellingPrice: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    commission: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    shippingCharge: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    fixedFee: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    revenue: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    totalCharges: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    profitBeforePurchaseCost: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    purchaseCost: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    netProfit: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    orderStatus: {
      type: String,
      enum: ['Confirm', 'Return', 'Cancelled'],
      default: 'Confirm',
      index: true,
    },
    fulfillmentStatus: {
      type: String,
      enum: ['Reserved', 'Dispatched', 'Delivered', 'Returned', 'Cancelled'],
      default: 'Reserved',
      index: true,
    },
    stockShortage: {
      type: Number,
      default: 0,
      min: 0,
    },
    stockReservedOrDeducted: {
      type: Number,
      default: 0,
      min: 0,
    },
    stockBucket: {
      type: String,
      enum: ['reserved', 'sold'],
      default: 'reserved',
    },
    returnId: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      index: true,
    },
    returnDate: {
      type: Date,
      default: null,
    },
    returnStatus: {
      type: String,
      enum: ['RTO', 'Customer', null],
      default: null,
      index: true,
    },
    returnedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    damagedReturnedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    wrongReturnQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    realizedRevenue: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    realizedCommission: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    realizedShippingCharge: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    realizedFixedFee: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    realizedReturnPenalty: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    realizedPurchaseCost: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    realizedNetProfit: {
      type: Schema.Types.Decimal128,
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        const decimalKeys = [
          'purchaseRate',
          'sellingPrice',
          'commission',
          'shippingCharge',
          'fixedFee',
          'revenue',
          'totalCharges',
          'profitBeforePurchaseCost',
          'purchaseCost',
          'netProfit',
          'realizedRevenue',
          'realizedCommission',
          'realizedShippingCharge',
          'realizedFixedFee',
          'realizedReturnPenalty',
          'realizedPurchaseCost',
          'realizedNetProfit',
        ];
        for (const k of decimalKeys) {
          if (ret[k] !== undefined && ret[k] !== null) {
            ret[k] = decimalToNumber(ret[k] as mongoose.Types.Decimal128);
          }
        }
        return ret;
      },
    },
  }
);

OrderSchema.index({ userId: 1, orderId: 1 }, { unique: true });

export const Order = mongoose.model<IOrder>('Order', OrderSchema);
