import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { Company } from '../models/Company.js';
import { Product } from '../models/Product.js';
import { Inventory } from '../models/Inventory.js';
import { Purchase } from '../models/Purchase.js';
import { Order } from '../models/Order.js';
import { ReturnRecord } from '../models/ReturnRecord.js';
import { StockMovement } from '../models/StockMovement.js';
import { Setting } from '../models/Setting.js';

const DEFAULT_EMAIL = 'sujeet@gmail.com';
const DEFAULT_PASSWORD = 'Moneyy@200CR';

async function dropLegacyGlobalIndex(collection: mongoose.Collection, fieldName: string) {
  try {
    const indexes = await collection.indexes();
    for (const idx of indexes) {
      if (
        idx.unique &&
        idx.name &&
        idx.key &&
        idx.key[fieldName] !== undefined &&
        idx.key.userId === undefined
      ) {
        await collection.dropIndex(idx.name);
      }
    }
  } catch {
    // Collection may not exist yet; ignore
  }
}

export async function ensureDefaultUserAndMigrateExistingData(): Promise<void> {
  // 1. Drop legacy global unique indexes so multi-user compound indexes work cleanly
  await Promise.all([
    dropLegacyGlobalIndex(Company.collection, 'name'),
    dropLegacyGlobalIndex(Product.collection, 'mySku'),
    dropLegacyGlobalIndex(Inventory.collection, 'productId'),
    dropLegacyGlobalIndex(Inventory.collection, 'mySku'),
    dropLegacyGlobalIndex(Purchase.collection, 'purchaseId'),
    dropLegacyGlobalIndex(Order.collection, 'orderId'),
    dropLegacyGlobalIndex(ReturnRecord.collection, 'returnId'),
    dropLegacyGlobalIndex(StockMovement.collection, 'idempotencyKey'),
    dropLegacyGlobalIndex(Setting.collection, 'key'),
  ]);

  // 2. Ensure sujeet@gmail.com exists
  let user = await User.findOne({ email: DEFAULT_EMAIL });
  if (!user) {
    const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);
    user = await User.create({
      name: 'Sujeet',
      email: DEFAULT_EMAIL,
      passwordHash,
    });
  }

  // 3. Assign any existing unowned records (userId missing/null) to sujeet@gmail.com
  const unownedFilter = { $or: [{ userId: { $exists: false } }, { userId: null }] };
  const assign = { $set: { userId: user._id } };

  const results = await Promise.all([
    Company.updateMany(unownedFilter, assign),
    Product.updateMany(unownedFilter, assign),
    Inventory.updateMany(unownedFilter, assign),
    Purchase.updateMany(unownedFilter, assign),
    Order.updateMany(unownedFilter, assign),
    ReturnRecord.updateMany(unownedFilter, assign),
    StockMovement.updateMany(unownedFilter, assign),
    Setting.updateMany(unownedFilter, assign),
  ]);

  const totalMigrated = results.reduce((sum, r) => sum + (r.modifiedCount || 0), 0);
  if (totalMigrated > 0) {
    console.log(`Migrated ${totalMigrated} existing records to ${DEFAULT_EMAIL}`);
  }
}
