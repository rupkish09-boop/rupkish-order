import mongoose, { Schema, Document } from 'mongoose';
import { decimalToNumber } from '../utils/decimal.js';

export interface IProduct extends Document {
  userId: mongoose.Types.ObjectId;
  mySku: string;
  companyId?: mongoose.Types.ObjectId;
  companyName: string;
  companySku: string;
  purchaseRate: mongoose.Types.Decimal128;
  igstPercent: mongoose.Types.Decimal128;
  sgstPercent: mongoose.Types.Decimal128;
  finalPurchaseAmount: mongoose.Types.Decimal128;
  sellingPrice: mongoose.Types.Decimal128;
  productName?: string;
  category?: string;
  lowStockThreshold: number;
  createdAt: Date;
  updatedAt: Date;
}

const ProductSchema = new Schema<IProduct>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    mySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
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
    purchaseRate: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    igstPercent: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    sgstPercent: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    finalPurchaseAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    sellingPrice: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    productName: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      default: '',
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.purchaseRate = decimalToNumber(ret.purchaseRate as mongoose.Types.Decimal128);
        ret.igstPercent = decimalToNumber((ret.igstPercent as mongoose.Types.Decimal128) ?? 0);
        ret.sgstPercent = decimalToNumber((ret.sgstPercent as mongoose.Types.Decimal128) ?? 0);
        ret.finalPurchaseAmount =
          ret.finalPurchaseAmount !== undefined && ret.finalPurchaseAmount !== null
            ? decimalToNumber(ret.finalPurchaseAmount as mongoose.Types.Decimal128)
            : ret.purchaseRate;
        ret.sellingPrice = decimalToNumber(ret.sellingPrice as mongoose.Types.Decimal128);
        return ret;
      },
    },
  }
);

ProductSchema.index({ userId: 1, mySku: 1 }, { unique: true });
ProductSchema.index({ mySku: 'text', companyName: 'text', companySku: 'text', productName: 'text' });

export const Product = mongoose.model<IProduct>('Product', ProductSchema);
