import mongoose, { Schema, Document } from 'mongoose';
import { decimalToNumber } from '../utils/decimal.js';

export interface IPurchaseItem {
  productId: mongoose.Types.ObjectId;
  mySku: string;
  companySku: string;
  purchaseRate: mongoose.Types.Decimal128;
  igstPercent: mongoose.Types.Decimal128;
  sgstPercent: mongoose.Types.Decimal128;
  unitFinalAmount: mongoose.Types.Decimal128;
  quantity: number;
  lineTotal: mongoose.Types.Decimal128;
}

export interface IPurchase extends Document {
  userId: mongoose.Types.ObjectId;
  purchaseId: string;
  purchaseDate: Date;
  companyName: string;
  paymentStatus: 'Pending' | 'Paid' | 'Partial';
  paymentType?: 'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH' | '';
  paidAmount: mongoose.Types.Decimal128;
  totalPurchaseAmount: mongoose.Types.Decimal128;
  status: 'Received' | 'Draft';
  notes?: string;
  items: IPurchaseItem[];
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseItemSchema = new Schema<IPurchaseItem>(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    mySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    companySku: {
      type: String,
      required: true,
      trim: true,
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
    unitFinalAmount: {
      type: Schema.Types.Decimal128,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    lineTotal: {
      type: Schema.Types.Decimal128,
      required: true,
    },
  },
  { _id: false }
);

const PurchaseSchema = new Schema<IPurchase>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    purchaseId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    purchaseDate: {
      type: Date,
      required: true,
      index: true,
    },
    companyName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Pending', 'Paid', 'Partial'],
      default: 'Pending',
      index: true,
    },
    paymentType: {
      type: String,
      enum: ['GPay', 'PhonePay', 'cheque', 'RTGS', 'CASH', ''],
      default: 'CASH',
    },
    paidAmount: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    totalPurchaseAmount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    status: {
      type: String,
      enum: ['Received', 'Draft'],
      default: 'Received',
      index: true,
    },
    notes: {
      type: String,
      default: '',
    },
    items: {
      type: [PurchaseItemSchema],
      required: true,
      validate: [(v: IPurchaseItem[]) => v.length > 0, 'At least one purchase item is required'],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        ret.paidAmount = decimalToNumber(ret.paidAmount as mongoose.Types.Decimal128);
        ret.totalPurchaseAmount = decimalToNumber(
          ret.totalPurchaseAmount as mongoose.Types.Decimal128
        );
        if (Array.isArray(ret.items)) {
          ret.items = ret.items.map((item: Record<string, unknown>) => ({
            ...item,
            purchaseRate: decimalToNumber(item.purchaseRate as mongoose.Types.Decimal128),
            igstPercent: decimalToNumber((item.igstPercent as mongoose.Types.Decimal128) ?? 0),
            sgstPercent: decimalToNumber((item.sgstPercent as mongoose.Types.Decimal128) ?? 0),
            unitFinalAmount:
              item.unitFinalAmount !== undefined && item.unitFinalAmount !== null
                ? decimalToNumber(item.unitFinalAmount as mongoose.Types.Decimal128)
                : decimalToNumber(item.purchaseRate as mongoose.Types.Decimal128),
            lineTotal: decimalToNumber(item.lineTotal as mongoose.Types.Decimal128),
          }));
        }
        return ret;
      },
    },
  }
);

PurchaseSchema.index({ userId: 1, purchaseId: 1 }, { unique: true });
PurchaseSchema.index({ 'items.mySku': 1 });

export const Purchase = mongoose.model<IPurchase>('Purchase', PurchaseSchema);
