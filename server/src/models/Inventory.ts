import mongoose, { Schema, Document } from 'mongoose';

export interface IInventory extends Document {
  userId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  mySku: string;
  companyName: string;
  companySku: string;
  availableStock: number;
  reservedStock: number;
  soldQuantity: number;
  returnedQuantity: number;
  damagedQuantity: number;
  lastUpdatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const InventorySchema = new Schema<IInventory>(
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
    },
    mySku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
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
    availableStock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    reservedStock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    soldQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    returnedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    damagedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    lastUpdatedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

InventorySchema.index({ userId: 1, productId: 1 }, { unique: true });
InventorySchema.index({ userId: 1, mySku: 1 }, { unique: true });

export const Inventory = mongoose.model<IInventory>('Inventory', InventorySchema);
