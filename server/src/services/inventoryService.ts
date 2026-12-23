import mongoose from 'mongoose';
import { Inventory, IInventory } from '../models/Inventory.js';
import { StockMovement, MovementType } from '../models/StockMovement.js';
import { IProduct } from '../models/Product.js';
import { IOrder } from '../models/Order.js';
import { ReturnRecord, IReturnRecord } from '../models/ReturnRecord.js';
import { sessionOpts } from '../config/db.js';
import { AppError } from '../utils/errors.js';

export async function ensureInventoryForProduct(
  product: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>,
  session: mongoose.ClientSession | null = null
): Promise<IInventory> {
  const opts = { ...sessionOpts(session), upsert: true, new: true, setDefaultsOnInsert: true };
  const inv = await Inventory.findOneAndUpdate(
    { userId: product.userId, productId: product._id },
    {
      $setOnInsert: {
        userId: product.userId,
        productId: product._id,
        mySku: product.mySku,
        availableStock: 0,
        reservedStock: 0,
        soldQuantity: 0,
        returnedQuantity: 0,
        damagedQuantity: 0,
      },
      $set: {
        companyName: product.companyName,
        companySku: product.companySku,
        lastUpdatedAt: new Date(),
      },
    },
    opts
  );
  return inv!;
}

interface LogMovementParams {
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
  movementDate?: Date;
}

export async function logStockMovement(
  params: LogMovementParams,
  session: mongoose.ClientSession | null = null
) {
  const [movement] = await StockMovement.create(
    [
      {
        ...params,
        movementDate: params.movementDate || new Date(),
      },
    ],
    sessionOpts(session)
  );
  return movement;
}

export async function addStockFromPurchase(
  params: {
    purchaseId: string;
    product: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    quantity: number;
    movementDate: Date;
    notes?: string;
  },
  session: mongoose.ClientSession | null = null
) {
  const { purchaseId, product, quantity, movementDate, notes } = params;
  const idempotencyKey = `PURCHASE_IN:${purchaseId}:${product.mySku}`;

  const existing = await StockMovement.findOne(
    { userId: product.userId, idempotencyKey },
    null,
    sessionOpts(session)
  );
  if (existing) {
    throw new AppError(409, `Stock for purchase ${purchaseId} (${product.mySku}) already added`);
  }

  await ensureInventoryForProduct(product, session);

  const updated = await Inventory.findOneAndUpdate(
    { productId: product._id },
    {
      $inc: { availableStock: quantity },
      $set: {
        companyName: product.companyName,
        companySku: product.companySku,
        lastUpdatedAt: new Date(),
      },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!updated) {
    throw new AppError(500, 'Failed to update inventory for purchase');
  }

  const previousBalance = updated.availableStock - quantity;
  await logStockMovement(
    {
      userId: product.userId,
      productId: product._id as mongoose.Types.ObjectId,
      mySku: product.mySku,
      companyName: product.companyName,
      movementType: 'PURCHASE_IN',
      quantityDelta: quantity,
      bucket: 'available',
      previousBalance,
      newBalance: updated.availableStock,
      referenceType: 'Purchase',
      referenceId: purchaseId,
      idempotencyKey,
      reason: 'Supplier purchase received',
      notes: notes || '',
      movementDate,
    },
    session
  );

  return updated;
}

export async function reserveStockForOrder(
  params: {
    orderId: string;
    product: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    quantity: number;
    allowInsufficient: boolean;
    autoDeliver: boolean;
    movementDate: Date;
  },
  session: mongoose.ClientSession | null = null
): Promise<{
  inventory: IInventory;
  deductedQty: number;
  shortageQty: number;
  fulfillmentStatus: 'Reserved' | 'Delivered';
}> {
  const { orderId, product, quantity, allowInsufficient, autoDeliver, movementDate } = params;
  const idempotencyKey = `ORDER_RESERVE:${orderId}`;

  const existing = await StockMovement.findOne(
    { userId: product.userId, idempotencyKey },
    null,
    sessionOpts(session)
  );
  if (existing) {
    throw new AppError(409, `Stock already deducted for order ${orderId}`);
  }

  const inv = await ensureInventoryForProduct(product, session);
  const targetBucket = autoDeliver ? 'soldQuantity' : 'reservedStock';
  const targetStatus: 'Reserved' | 'Delivered' = autoDeliver ? 'Delivered' : 'Reserved';

  if (!allowInsufficient) {
    const updated = await Inventory.findOneAndUpdate(
      { productId: product._id, availableStock: { $gte: quantity } },
      {
        $inc: { availableStock: -quantity, [targetBucket]: quantity },
        $set: { lastUpdatedAt: new Date() },
      },
      { ...sessionOpts(session), new: true }
    );

    if (!updated) {
      const current = await Inventory.findOne({ productId: product._id }, null, sessionOpts(session));
      const avail = current?.availableStock ?? 0;
      const shortage = Math.max(0, quantity - avail);
      throw new AppError(
        409,
        `Insufficient stock for ${product.mySku}. Available: ${avail}, Ordered: ${quantity}, Shortage: ${shortage}`,
        { availableStock: avail, orderedQuantity: quantity, shortageQuantity: shortage }
      );
    }

    const prevAvail = updated.availableStock + quantity;
    await logStockMovement(
      {
        userId: product.userId,
        productId: product._id as mongoose.Types.ObjectId,
        mySku: product.mySku,
        companyName: product.companyName,
        movementType: autoDeliver ? 'ORDER_DISPATCH' : 'ORDER_RESERVE',
        quantityDelta: -quantity,
        bucket: 'available',
        previousBalance: prevAvail,
        newBalance: updated.availableStock,
        referenceType: 'Order',
        referenceId: orderId,
        idempotencyKey,
        reason: autoDeliver
          ? `Order ${orderId} confirmed & marked delivered`
          : `Order ${orderId} confirmed (stock reserved)`,
        movementDate,
      },
      session
    );

    return {
      inventory: updated,
      deductedQty: quantity,
      shortageQty: 0,
      fulfillmentStatus: targetStatus,
    };
  }

  // allowInsufficient = true: deduct whatever is available without letting availableStock go negative
  const deduct = Math.min(inv.availableStock, quantity);
  const shortage = Math.max(0, quantity - deduct);

  let updated = inv;
  if (deduct > 0) {
    const res = await Inventory.findOneAndUpdate(
      { productId: product._id, availableStock: { $gte: deduct } },
      {
        $inc: { availableStock: -deduct, [targetBucket]: deduct },
        $set: { lastUpdatedAt: new Date() },
      },
      { ...sessionOpts(session), new: true }
    );
    if (!res) {
      throw new AppError(409, `Concurrent stock change detected for ${product.mySku}. Please retry.`);
    }
    updated = res;
  }

  await logStockMovement(
    {
      userId: product.userId,
      productId: product._id as mongoose.Types.ObjectId,
      mySku: product.mySku,
      companyName: product.companyName,
      movementType: autoDeliver ? 'ORDER_DISPATCH' : 'ORDER_RESERVE',
      quantityDelta: -deduct,
      bucket: 'available',
      previousBalance: updated.availableStock + deduct,
      newBalance: updated.availableStock,
      referenceType: 'Order',
      referenceId: orderId,
      idempotencyKey,
      reason:
        shortage > 0
          ? `Order ${orderId} confirmed with shortage (${shortage} units short)`
          : `Order ${orderId} confirmed`,
      movementDate,
    },
    session
  );

  return {
    inventory: updated,
    deductedQty: deduct,
    shortageQty: shortage,
    fulfillmentStatus: targetStatus,
  };
}

export async function markOrderDeliveredStock(
  order: IOrder,
  session: mongoose.ClientSession | null = null
) {
  if (order.orderStatus !== 'Confirm') {
    throw new AppError(400, `Only Confirm orders can be marked delivered (status is ${order.orderStatus})`);
  }
  if (order.fulfillmentStatus === 'Delivered') {
    throw new AppError(409, `Order ${order.orderId} is already delivered`);
  }

  const qtyToMove = order.stockReservedOrDeducted;
  const idempotencyKey = `ORDER_DISPATCH:${order.orderId}`;

  if (qtyToMove > 0) {
    const updated = await Inventory.findOneAndUpdate(
      { productId: order.productId, reservedStock: { $gte: qtyToMove } },
      {
        $inc: { reservedStock: -qtyToMove, soldQuantity: qtyToMove },
        $set: { lastUpdatedAt: new Date() },
      },
      { ...sessionOpts(session), new: true }
    );

    if (!updated) {
      throw new AppError(409, `Reserved stock mismatch for order ${order.orderId}`);
    }

    await logStockMovement(
      {
        userId: order.userId,
        productId: order.productId,
        mySku: order.mySku,
        companyName: order.companyName,
        movementType: 'ORDER_DISPATCH',
        quantityDelta: qtyToMove,
        bucket: 'sold',
        previousBalance: updated.soldQuantity - qtyToMove,
        newBalance: updated.soldQuantity,
        referenceType: 'Order',
        referenceId: order.orderId,
        idempotencyKey,
        reason: `Order ${order.orderId} dispatched & delivered`,
        movementDate: new Date(),
      },
      session
    );
  }
}

export async function releaseStockOnOrderCancel(
  order: IOrder,
  session: mongoose.ClientSession | null = null
) {
  const idempotencyKey = `ORDER_CANCEL_RELEASE:${order.orderId}`;
  const existing = await StockMovement.findOne(
    { userId: order.userId, idempotencyKey },
    null,
    sessionOpts(session)
  );
  if (existing) {
    throw new AppError(409, `Stock already released for cancelled order ${order.orderId}`);
  }

  const qtyToRelease = order.stockReservedOrDeducted;
  if (qtyToRelease <= 0) {
    return;
  }

  const sourceField =
    order.stockBucket === 'sold' || order.fulfillmentStatus === 'Delivered'
      ? 'soldQuantity'
      : 'reservedStock';
  const updated = await Inventory.findOneAndUpdate(
    { productId: order.productId, [sourceField]: { $gte: qtyToRelease } },
    {
      $inc: { [sourceField]: -qtyToRelease, availableStock: qtyToRelease },
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!updated) {
    throw new AppError(409, `Unable to release stock for order ${order.orderId}`);
  }

  await logStockMovement(
    {
      userId: order.userId,
      productId: order.productId,
      mySku: order.mySku,
      companyName: order.companyName,
      movementType: 'ORDER_CANCEL_RELEASE',
      quantityDelta: qtyToRelease,
      bucket: 'available',
      previousBalance: updated.availableStock - qtyToRelease,
      newBalance: updated.availableStock,
      referenceType: 'Order',
      referenceId: order.orderId,
      idempotencyKey,
      reason: `Order ${order.orderId} cancelled — stock released back to available`,
      movementDate: new Date(),
    },
    session
  );
}

export async function restoreStockFromReturnReceipt(
  params: {
    returnDoc: IReturnRecord;
    order: IOrder;
    product: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    condition: 'Good' | 'Damaged';
    notes?: string;
  },
  session: mongoose.ClientSession | null = null
) {
  const { returnDoc, order, product, condition, notes } = params;
  const idempotencyKey = `RETURN_RESTORE:${returnDoc.returnId}`;

  // Atomic idempotency claim on the ReturnRecord itself
  const claimedReturn = await ReturnRecord.findOneAndUpdate(
    { _id: returnDoc._id, stockProcessed: false },
    {
      $set: {
        stockProcessed: true,
        stockProcessedAt: new Date(),
        condition,
        receiptStatus: condition === 'Good' ? 'RestoredToAvailable' : 'MovedToDamaged',
        ...(notes !== undefined ? { notes } : {}),
      },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!claimedReturn) {
    throw new AppError(
      409,
      `Duplicate stock restoration blocked: Return ${returnDoc.returnId} has already been processed.`
    );
  }

  const existingMovement = await StockMovement.findOne(
    { userId: returnDoc.userId, idempotencyKey },
    null,
    sessionOpts(session)
  );
  if (existingMovement) {
    throw new AppError(
      409,
      `Duplicate stock restoration blocked for Return ${returnDoc.returnId}.`
    );
  }

  // Scenario 8: Automatically create inventory record if SKU doesn't exist yet
  const inv = await ensureInventoryForProduct(product, session);
  const qty = returnDoc.returnedQuantity;

  // Release units still held in reservedStock or soldQuantity for this specific order
  const heldQty = Math.min(qty, order.stockReservedOrDeducted ?? qty);
  const reservedRelease =
    order.stockBucket === 'reserved' ? Math.min(inv.reservedStock, heldQty) : 0;
  const soldAdjust =
    order.stockBucket === 'sold' ? Math.min(inv.soldQuantity, heldQty) : 0;

  const incPayload: Record<string, number> = {
    returnedQuantity: qty,
  };
  if (reservedRelease > 0) incPayload.reservedStock = -reservedRelease;
  if (soldAdjust > 0) incPayload.soldQuantity = -soldAdjust;

  if (condition === 'Good') {
    incPayload.availableStock = qty;
  } else {
    incPayload.damagedQuantity = qty;
  }

  const updatedInv = await Inventory.findOneAndUpdate(
    { productId: product._id },
    {
      $inc: incPayload,
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!updatedInv) {
    throw new AppError(500, 'Failed to update inventory during return receipt');
  }

  const isGood = condition === 'Good';
  const movementType: MovementType = isGood
    ? returnDoc.returnType === 'RTO'
      ? 'RTO_RETURN_IN'
      : 'CUSTOMER_RETURN_IN'
    : 'RETURN_DAMAGED';

  const newBal = isGood ? updatedInv.availableStock : updatedInv.damagedQuantity;

  await logStockMovement(
    {
      userId: product.userId,
      productId: product._id as mongoose.Types.ObjectId,
      mySku: product.mySku,
      companyName: product.companyName,
      movementType,
      quantityDelta: qty,
      bucket: isGood ? 'available' : 'damaged',
      previousBalance: newBal - qty,
      newBalance: newBal,
      referenceType: 'Return',
      referenceId: returnDoc.returnId,
      idempotencyKey,
      reason: `${returnDoc.returnType} return physically received (${condition}) for Order ${order.orderId}`,
      notes: notes || returnDoc.returnReason || '',
      movementDate: new Date(),
    },
    session
  );

  return { claimedReturn, updatedInv, releasedCount: reservedRelease + soldAdjust };
}

export async function revertStockFromDeletedReturn(
  params: {
    returnDoc: IReturnRecord;
    order: IOrder;
  },
  session: mongoose.ClientSession | null = null
): Promise<number> {
  const { returnDoc, order } = params;
  if (!returnDoc.stockProcessed) {
    return 0;
  }

  const qty = returnDoc.returnedQuantity;
  const isGood = returnDoc.receiptStatus === 'RestoredToAvailable';
  const sourceField = isGood ? 'availableStock' : 'damagedQuantity';
  const restoreOrderBucket = order.stockBucket === 'sold' ? 'soldQuantity' : 'reservedStock';

  const updatedInv = await Inventory.findOneAndUpdate(
    { productId: returnDoc.productId, [sourceField]: { $gte: qty } },
    {
      $inc: {
        [sourceField]: -qty,
        [restoreOrderBucket]: qty,
      },
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!updatedInv) {
    throw new AppError(
      409,
      `Cannot delete return '${returnDoc.returnId}': insufficient ${
        isGood ? 'available' : 'damaged'
      } stock to revert ${qty} units.`
    );
  }

  if (updatedInv.returnedQuantity > 0) {
    const decRet = Math.min(updatedInv.returnedQuantity, qty);
    await Inventory.updateOne(
      { _id: updatedInv._id },
      { $inc: { returnedQuantity: -decRet } },
      sessionOpts(session)
    );
  }

  const newBal = isGood ? updatedInv.availableStock : updatedInv.damagedQuantity;
  await logStockMovement(
    {
      userId: returnDoc.userId,
      productId: returnDoc.productId,
      mySku: returnDoc.mySku,
      companyName: returnDoc.companyName,
      movementType: 'RETURN_REVERTED',
      quantityDelta: -qty,
      bucket: isGood ? 'available' : 'damaged',
      previousBalance: newBal + qty,
      newBalance: newBal,
      referenceType: 'Return',
      referenceId: returnDoc.returnId,
      reason: `Return ${returnDoc.returnId} deleted — stock & order calculation reverted`,
      movementDate: new Date(),
    },
    session
  );

  return qty;
}

export async function applyManualStockAdjustment(
  params: {
    product: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    adjustmentType:
      | 'Add Stock'
      | 'Remove Stock'
      | 'Stock Correction'
      | 'Damaged Stock'
      | 'Stock Transfer';
    quantity: number;
    reason: string;
    date: Date;
    notes?: string;
  },
  session: mongoose.ClientSession | null = null
) {
  const { product, adjustmentType, quantity, reason, date, notes } = params;
  const inv = await ensureInventoryForProduct(product, session);
  const refId = `ADJ-${Date.now()}`;

  let movementType: MovementType = 'MANUAL_ADD';
  let bucket: 'available' | 'damaged' = 'available';
  let delta = 0;
  let inc: Record<string, number> = {};
  let filter: Record<string, unknown> = { productId: product._id };

  if (adjustmentType === 'Add Stock') {
    if (quantity <= 0) throw new AppError(400, 'Quantity must be positive for Add Stock');
    movementType = 'MANUAL_ADD';
    delta = quantity;
    inc = { availableStock: quantity };
  } else if (adjustmentType === 'Remove Stock' || adjustmentType === 'Stock Transfer') {
    if (quantity <= 0) throw new AppError(400, `Quantity must be positive for ${adjustmentType}`);
    movementType = adjustmentType === 'Stock Transfer' ? 'STOCK_TRANSFER' : 'MANUAL_REMOVE';
    delta = -quantity;
    filter = { productId: product._id, availableStock: { $gte: quantity } };
    inc = { availableStock: -quantity };
  } else if (adjustmentType === 'Damaged Stock') {
    if (quantity <= 0) throw new AppError(400, 'Quantity must be positive for Damaged Stock');
    movementType = 'MANUAL_DAMAGED';
    bucket = 'damaged';
    delta = quantity;
    filter = { productId: product._id, availableStock: { $gte: quantity } };
    inc = { availableStock: -quantity, damagedQuantity: quantity };
  } else if (adjustmentType === 'Stock Correction') {
    if (quantity < 0) throw new AppError(400, 'Corrected stock quantity cannot be negative');
    movementType = 'STOCK_CORRECTION';
    delta = quantity - inv.availableStock;
    inc = { availableStock: delta };
  }

  const updated = await Inventory.findOneAndUpdate(
    filter,
    {
      $inc: inc,
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!updated) {
    throw new AppError(
      409,
      `Insufficient available stock (${inv.availableStock}) for ${adjustmentType} of ${quantity} units`
    );
  }

  const newBal = bucket === 'damaged' ? updated.damagedQuantity : updated.availableStock;
  const prevBal = newBal - delta;

  const movement = await logStockMovement(
    {
      userId: product.userId,
      productId: product._id as mongoose.Types.ObjectId,
      mySku: product.mySku,
      companyName: product.companyName,
      movementType,
      quantityDelta: delta,
      bucket,
      previousBalance: prevBal,
      newBalance: newBal,
      referenceType: 'Manual',
      referenceId: refId,
      reason,
      notes: notes || '',
      movementDate: date,
    },
    session
  );

  return { inventory: updated, movement };
}

export async function applySupplierExchange(
  params: {
    exchangeId: string;
    returnedProduct: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    receivedProduct: Pick<IProduct, '_id' | 'userId' | 'mySku' | 'companyName' | 'companySku'>;
    quantity: number;
    date: Date;
    notes?: string;
  },
  session: mongoose.ClientSession | null = null
) {
  const { exchangeId, returnedProduct, receivedProduct, quantity, date, notes } = params;

  await ensureInventoryForProduct(returnedProduct, session);
  await ensureInventoryForProduct(receivedProduct, session);

  const outInv = await Inventory.findOneAndUpdate(
    { productId: returnedProduct._id, availableStock: { $gte: quantity } },
    {
      $inc: { availableStock: -quantity },
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!outInv) {
    const current = await Inventory.findOne(
      { productId: returnedProduct._id },
      null,
      sessionOpts(session)
    );
    throw new AppError(
      409,
      `Insufficient available stock for '${returnedProduct.mySku}' (Available: ${
        current?.availableStock ?? 0
      }, Requested: ${quantity})`
    );
  }

  const inInv = await Inventory.findOneAndUpdate(
    { productId: receivedProduct._id },
    {
      $inc: { availableStock: quantity },
      $set: { lastUpdatedAt: new Date() },
    },
    { ...sessionOpts(session), new: true }
  );

  if (!inInv) {
    throw new AppError(500, 'Failed to increment received SKU inventory');
  }

  await logStockMovement(
    {
      userId: returnedProduct.userId,
      productId: returnedProduct._id as mongoose.Types.ObjectId,
      mySku: returnedProduct.mySku,
      companyName: returnedProduct.companyName,
      movementType: 'EXCHANGE_OUT',
      quantityDelta: -quantity,
      bucket: 'available',
      previousBalance: outInv.availableStock + quantity,
      newBalance: outInv.availableStock,
      referenceType: 'Exchange',
      referenceId: exchangeId,
      idempotencyKey: `EXCHANGE_OUT:${exchangeId}`,
      reason: `Exchanged ${quantity} × ${returnedProduct.mySku} for ${receivedProduct.mySku}`,
      notes: notes || '',
      movementDate: date,
    },
    session
  );

  await logStockMovement(
    {
      userId: receivedProduct.userId,
      productId: receivedProduct._id as mongoose.Types.ObjectId,
      mySku: receivedProduct.mySku,
      companyName: receivedProduct.companyName,
      movementType: 'EXCHANGE_IN',
      quantityDelta: quantity,
      bucket: 'available',
      previousBalance: inInv.availableStock - quantity,
      newBalance: inInv.availableStock,
      referenceType: 'Exchange',
      referenceId: exchangeId,
      idempotencyKey: `EXCHANGE_IN:${exchangeId}`,
      reason: `Received ${quantity} × ${receivedProduct.mySku} in exchange for ${returnedProduct.mySku}`,
      notes: notes || '',
      movementDate: date,
    },
    session
  );

  return { outInv, inInv };
}
