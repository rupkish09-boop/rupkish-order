import mongoose, { Schema, Document } from 'mongoose';

export interface ISetting extends Document {
  userId: mongoose.Types.ObjectId;
  key: string;
  businessName: string;
  currencySymbol: string;
  allowInsufficientStockOrders: boolean;
  defaultLowStockThreshold: number;
  autoMarkOrderDelivered: boolean;
}

const SettingSchema = new Schema<ISetting>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    key: {
      type: String,
      default: 'default',
    },
    businessName: {
      type: String,
      default: 'My Clothing Store',
    },
    currencySymbol: {
      type: String,
      default: '₹',
    },
    allowInsufficientStockOrders: {
      type: Boolean,
      default: false,
    },
    defaultLowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },
    autoMarkOrderDelivered: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

SettingSchema.index({ userId: 1, key: 1 }, { unique: true });

export const Setting = mongoose.model<ISetting>('Setting', SettingSchema);

export async function getAppSettings(userId: mongoose.Types.ObjectId): Promise<ISetting> {
  let doc = await Setting.findOne({ userId, key: 'default' });
  if (!doc) {
    doc = await Setting.create({ userId, key: 'default' });
  }
  return doc;
}
