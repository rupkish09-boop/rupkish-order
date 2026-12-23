import mongoose, { Schema, Document } from 'mongoose';

export type MovementType =
  | 'PURCHASE_IN'
  | 'ORDER_RESERVE'
  | 'ORDER_DISPATCH'
  | 'ORDER_CANCEL_RELEASE'
  | 'CUSTOMER_RETURN_IN'
  | 'RTO_RETURN_IN'
  | 'RETURN_DAMAGED'
  | 'RETURN_REVERTED'
  | 'EXCHANGE_OUT'
  | 'EXCHANGE_IN'
  | 'MANUAL_ADD'
  | 'MANUAL_REMOVE'
  | 'STOCK_CORRECTION'
  | 'MANUAL_DAMAGED'
  | 'STOCK_TRANSFER';

export interface IStockMovement extends Document {
  userId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  mySku: string;
  companyName: string;
  movementType: MovementType;
  quantityDelta: number;
  bucket: 'available' | 'reserved' | 'sold' | 'returned' | 'damaged';
  previousBalance: number;
  newBalance: number;
  referenceType: 'Purchase' | 'Order' | 'Return' | 'Manual' | 'Exchange';
  referenceId: string;
  idempotencyKey?: string;
  reason?: string;
  notes?: string;
  movementDate: Date;
  createdAt: Date;
}

const StockMovementSchema = new Schema<IStockMovement>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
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
    companyName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    movementType: {
      type: String,
      required: true,
      index: true,
    },
    quantityDelta: {
      type: Number,
      required: true,
    },
    bucket: {
      type: String,
      enum: ['available', 'reserved', 'sold', 'returned', 'damaged'],
      required: true,
    },
    previousBalance: {
      type: Number,
      required: true,
    },
    newBalance: {
      type: Number,
      required: true,
    },
    referenceType: {
      type: String,
      enum: ['Purchase', 'Order', 'Return', 'Manual', 'Exchange'],
      required: true,
    },
    referenceId: {
      type: String,
      required: true,
      index: true,
    },
    idempotencyKey: {
      type: String,
    },
    reason: {
      type: String,
      default: '',
    },
    notes: {
      type: String,
      default: '',
    },
    movementDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: true }
);

StockMovementSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const StockMovement = mongoose.model<IStockMovement>('StockMovement', StockMovementSchema);
