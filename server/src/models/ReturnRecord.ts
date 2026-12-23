import mongoose, { Schema, Document } from 'mongoose';
import { decimalToNumber } from '../utils/decimal.js';

export interface IReturnRecord extends Document {
  userId: mongoose.Types.ObjectId;
  returnId: string;
  orderObjectId: mongoose.Types.ObjectId;
  orderId: string;
  productId: mongoose.Types.ObjectId;
  mySku: string;
  companyName: string;
  companySku: string;
  returnDate: Date;
  returnType: 'Customer' | 'RTO';
  isWrongReturn: boolean;
  returnReason?: string;
  returnedQuantity: number;
  receiptStatus: 'PendingReceipt' | 'RestoredToAvailable' | 'MovedToDamaged';
  condition: 'Good' | 'Damaged' | null;
  stockProcessed: boolean;
  stockProcessedAt?: Date | null;
  refundedCommission: mongoose.Types.Decimal128;
  refundedShippingCharge: mongoose.Types.Decimal128;
  refundedFixedFee: mongoose.Types.Decimal128;
  returnPenaltyCharge: mongoose.Types.Decimal128;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReturnRecordSchema = new Schema<IReturnRecord>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    returnId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    orderObjectId: {
      type: Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    orderId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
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
    },
    returnDate: {
      type: Date,
      required: true,
      index: true,
    },
    returnType: {
      type: String,
      enum: ['Customer', 'RTO'],
      required: true,
      index: true,
    },
    isWrongReturn: {
      type: Boolean,
      default: false,
    },
    returnReason: {
      type: String,
      trim: true,
      default: '',
    },
    returnedQuantity: {
      type: Number,
      required: true,
      min: 1,
    },
    receiptStatus: {
      type: String,
      enum: ['PendingReceipt', 'RestoredToAvailable', 'MovedToDamaged'],
      default: 'PendingReceipt',
      index: true,
    },
    condition: {
      type: String,
      enum: ['Good', 'Damaged', null],
      default: null,
    },
    stockProcessed: {
      type: Boolean,
      default: false,
      index: true,
    },
    stockProcessedAt: {
      type: Date,
      default: null,
    },
    refundedCommission: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    refundedShippingCharge: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    refundedFixedFee: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    returnPenaltyCharge: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => mongoose.Types.Decimal128.fromString('0'),
    },
    notes: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        for (const k of [
          'refundedCommission',
          'refundedShippingCharge',
          'refundedFixedFee',
          'returnPenaltyCharge',
        ]) {
          if (ret[k] !== undefined && ret[k] !== null) {
            ret[k] = decimalToNumber(ret[k] as mongoose.Types.Decimal128);
          }
        }
        return ret;
      },
    },
  }
);

ReturnRecordSchema.index({ userId: 1, returnId: 1 }, { unique: true });

export const ReturnRecord = mongoose.model<IReturnRecord>('ReturnRecord', ReturnRecordSchema);
