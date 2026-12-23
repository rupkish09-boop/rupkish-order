import mongoose, { Schema, Document } from 'mongoose';
import { decimalToNumber } from '../utils/decimal.js';

export interface IExchange extends Document {
  userId: mongoose.Types.ObjectId;
  exchangeId: string;
  exchangeDate: Date;
  companyName: string;
  returnedProductId: mongoose.Types.ObjectId;
  returnedMySku: string;
  returnedRate: mongoose.Types.Decimal128;
  receivedProductId: mongoose.Types.ObjectId;
  receivedMySku: string;
  receivedRate: mongoose.Types.Decimal128;
  quantity: number;
  priceDifference: mongoose.Types.Decimal128;
  paymentStatus: 'Paid' | 'Pending' | 'Settled';
  paymentType?: 'GPay' | 'PhonePay' | 'Checque' | 'RTGS' | 'CASH' | '';
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ExchangeSchema = new Schema<IExchange>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    exchangeId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    exchangeDate: {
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
    returnedProductId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    returnedMySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    returnedRate: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    receivedProductId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    receivedMySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    receivedRate: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    priceDifference: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Pending', 'Settled'],
      default: 'Paid',
    },
    paymentType: {
      type: String,
      enum: ['GPay', 'PhonePay', 'Checque', 'RTGS', 'CASH', ''],
      default: 'CASH',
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
        ret.returnedRate = decimalToNumber(ret.returnedRate as mongoose.Types.Decimal128);
        ret.receivedRate = decimalToNumber(ret.receivedRate as mongoose.Types.Decimal128);
        ret.priceDifference = decimalToNumber(ret.priceDifference as mongoose.Types.Decimal128);
        return ret;
      },
    },
  }
);

ExchangeSchema.index({ userId: 1, exchangeId: 1 }, { unique: true });

export const Exchange = mongoose.model<IExchange>('Exchange', ExchangeSchema);
