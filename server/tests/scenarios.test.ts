import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { createApp } from '../src/app.js';
import { Product } from '../src/models/Product.js';
import { User } from '../src/models/User.js';
import { Company } from '../src/models/Company.js';
import { Inventory } from '../src/models/Inventory.js';
import { Purchase } from '../src/models/Purchase.js';
import { Order } from '../src/models/Order.js';
import { ReturnRecord } from '../src/models/ReturnRecord.js';
import { StockMovement } from '../src/models/StockMovement.js';
import { Setting } from '../src/models/Setting.js';
import { decimalToNumber } from '../src/utils/decimal.js';

const TEST_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/order_management_test';
const app = createApp();
const rawApp = app;
let authToken = '';

function request(target: unknown) {
  const agent = supertest(target as Parameters<typeof supertest>[0]);
  if (!authToken) return agent;
  return {
    get: (url: string) => agent.get(url).set('Authorization', `Bearer ${authToken}`),
    post: (url: string) => agent.post(url).set('Authorization', `Bearer ${authToken}`),
    put: (url: string) => agent.put(url).set('Authorization', `Bearer ${authToken}`),
    patch: (url: string) => agent.patch(url).set('Authorization', `Bearer ${authToken}`),
    delete: (url: string) => agent.delete(url).set('Authorization', `Bearer ${authToken}`),
  };
}

beforeAll(async () => {
  await connectDB(TEST_URI);
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Product.deleteMany({}),
    Company.deleteMany({}),
    Inventory.deleteMany({}),
    Purchase.deleteMany({}),
    Order.deleteMany({}),
    ReturnRecord.deleteMany({}),
    StockMovement.deleteMany({}),
    Setting.deleteMany({}),
  ]);
  const regRes = await supertest(rawApp).post('/api/auth/register').send({
    name: 'Test User',
    email: 'testuser@example.com',
    password: 'Password123',
  });
  authToken = regRes.body.token;
});

describe('Purchase, Order & Inventory System — All 18 Required Scenarios', () => {
  it('1. Add a new SKU and purchase stock', async () => {
    const prodRes = await request(app).post('/api/products').send({
      mySku: 'SHIRT001',
      companyName: 'ABC Fashion',
      companySku: 'ABC-101',
      purchaseRate: 250,
      sellingPrice: 499,
      productName: 'Classic Cotton Shirt',
      category: 'Shirts',
    });
    expect(prodRes.status).toBe(201);
    expect(prodRes.body.data.mySku).toBe('SHIRT001');

    const purRes = await request(app).post('/api/purchases').send({
      purchaseDate: '2026-12-01',
      paymentStatus: 'Paid',
      status: 'Received',
      items: [{ mySku: 'SHIRT001', quantity: 20 }],
    });
    expect(purRes.status).toBe(201);
    expect(purRes.body.data.totalPurchaseAmount).toBe(5000);

    // Verify DB Inventory & StockMovement
    const inv = await Inventory.findOne({ mySku: 'SHIRT001' });
    expect(inv).not.toBeNull();
    expect(inv!.availableStock).toBe(20);

    const movement = await StockMovement.findOne({ mySku: 'SHIRT001', movementType: 'PURCHASE_IN' });
    expect(movement).not.toBeNull();
    expect(movement!.quantityDelta).toBe(20);
    expect(movement!.newBalance).toBe(20);
  });

  it('2. Create an order when sufficient stock exists (exact prompt calculation)', async () => {
    await request(app).post('/api/products').send({
      mySku: 'SHIRT001',
      companyName: 'ABC Fashion',
      companySku: 'ABC-101',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({
      items: [{ mySku: 'SHIRT001', quantity: 10 }],
    });

    const ordRes = await request(app).post('/api/orders').send({
      orderId: 'ORD-1001',
      orderDate: '2026-12-02',
      mySku: 'SHIRT001',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
    });

    expect(ordRes.status).toBe(201);
    expect(ordRes.body.data.revenue).toBe(499);
    expect(ordRes.body.data.totalCharges).toBe(105);
    expect(ordRes.body.data.profitBeforePurchaseCost).toBe(394);
    expect(ordRes.body.data.purchaseCost).toBe(250);
    expect(ordRes.body.data.netProfit).toBe(144);
    expect(ordRes.body.data.realizedNetProfit).toBe(144);

    // Verify DB Order & Inventory
    const dbOrder = await Order.findOne({ orderId: 'ORD-1001' });
    expect(decimalToNumber(dbOrder!.netProfit)).toBe(144);

    const inv = await Inventory.findOne({ mySku: 'SHIRT001' });
    expect(inv!.availableStock).toBe(9);
    expect(inv!.reservedStock).toBe(1);
  });

  it('3. Create an order when stock is insufficient (shows shortage and supports backorder override)', async () => {
    await request(app).post('/api/products').send({
      mySku: 'SHIRT002',
      companyName: 'XYZ Clothing',
      companySku: 'XYZ-201',
      purchaseRate: 300,
      sellingPrice: 599,
    });
    await request(app).post('/api/purchases').send({
      items: [{ mySku: 'SHIRT002', quantity: 2 }],
    });

    // Strict mode blocks with exact shortage quantity
    const blockedRes = await request(app).post('/api/orders').send({
      orderId: 'ORD-SHORT-1',
      mySku: 'SHIRT002',
      quantity: 5,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
    });
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body.details.shortageQuantity).toBe(3);
    expect(blockedRes.body.details.availableStock).toBe(2);

    // Backorder override succeeds and records exact shortage without negative inventory
    const overrideRes = await request(app).post('/api/orders').send({
      orderId: 'ORD-SHORT-2',
      mySku: 'SHIRT002',
      quantity: 5,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
      allowBackorder: true,
    });
    expect(overrideRes.status).toBe(201);
    expect(overrideRes.body.data.stockShortage).toBe(3);

    const inv = await Inventory.findOne({ mySku: 'SHIRT002' });
    expect(inv!.availableStock).toBe(0);
    expect(inv!.reservedStock).toBe(2);
  });

  it('4. Create multiple orders for the same SKU & block duplicate Order ID', async () => {
    await request(app).post('/api/products').send({
      mySku: 'SHIRT003',
      companyName: 'ABC Fashion',
      companySku: 'ABC-102',
      purchaseRate: 200,
      sellingPrice: 449,
    });
    await request(app).post('/api/purchases').send({
      items: [{ mySku: 'SHIRT003', quantity: 10 }],
    });

    const o1 = await request(app).post('/api/orders').send({ orderId: 'ORD-A1', mySku: 'SHIRT003', quantity: 2 });
    const o2 = await request(app).post('/api/orders').send({ orderId: 'ORD-A2', mySku: 'SHIRT003', quantity: 3 });
    const dup = await request(app).post('/api/orders').send({ orderId: 'ORD-A1', mySku: 'SHIRT003', quantity: 1 });

    expect(o1.status).toBe(201);
    expect(o2.status).toBe(201);
    expect(dup.status).toBe(409);

    const inv = await Inventory.findOne({ mySku: 'SHIRT003' });
    expect(inv!.availableStock).toBe(5);
    expect(inv!.reservedStock).toBe(5);
  });

  it('5. Return a customer order and restore stock only after physical receipt', async () => {
    await request(app).post('/api/products').send({
      mySku: 'KURTI01',
      companyName: 'ABC Fashion',
      companySku: 'K-01',
      purchaseRate: 300,
      sellingPrice: 699,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'KURTI01', quantity: 5 }] });
    const ord = await request(app).post('/api/orders').send({
      orderId: 'ORD-CUST-1',
      mySku: 'KURTI01',
      quantity: 1,
      commission: 60,
      shippingCharge: 50,
      fixedFee: 10,
      markDelivered: true,
    });
    expect(ord.status).toBe(201);

    // Initiate Customer Return -> stock must NOT be restored yet!
    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-CUST-1',
      orderId: 'ORD-CUST-1',
      returnType: 'Customer',
      returnedQuantity: 1,
      refundedCommission: 60,
      refundedShippingCharge: 0,
      refundedFixedFee: 10,
      returnPenaltyCharge: 30,
    });
    expect(ret.status).toBe(201);
    expect(ret.body.data.receiptStatus).toBe('PendingReceipt');

    let inv = await Inventory.findOne({ mySku: 'KURTI01' });
    expect(inv!.availableStock).toBe(4); // Still 4 before physical receipt

    // Physical receipt as Good -> restores stock
    const rec = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({
      condition: 'Good',
    });
    expect(rec.status).toBe(200);
    inv = await Inventory.findOne({ mySku: 'KURTI01' });
    expect(inv!.availableStock).toBe(5);
    expect(inv!.returnedQuantity).toBe(1);
    expect(inv!.soldQuantity).toBe(0);
  });

  it('6. Receive an RTO order and restore stock', async () => {
    await request(app).post('/api/products').send({
      mySku: 'JEANS01',
      companyName: 'Denim Co',
      companySku: 'D-99',
      purchaseRate: 400,
      sellingPrice: 899,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'JEANS01', quantity: 4 }] });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-RTO-1',
      mySku: 'JEANS01',
      quantity: 1,
      commission: 80,
      shippingCharge: 60,
      fixedFee: 15,
    });

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RTO-100',
      orderId: 'ORD-RTO-1',
      returnType: 'RTO',
      returnedQuantity: 1,
      refundedCommission: 80,
      refundedShippingCharge: 60,
      refundedFixedFee: 15,
    });
    expect(ret.status).toBe(201);

    const rec = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({
      condition: 'Good',
    });
    expect(rec.status).toBe(200);
    expect(rec.body.order.realizedNetProfit).toBe(0);

    const inv = await Inventory.findOne({ mySku: 'JEANS01' });
    expect(inv!.availableStock).toBe(4);
    expect(inv!.reservedStock).toBe(0);
    expect(inv!.returnedQuantity).toBe(1);
  });

  it('7. Receive a damaged returned product (moves to damaged stock and counts purchase cost loss)', async () => {
    await request(app).post('/api/products').send({
      mySku: 'DRESS01',
      companyName: 'Glam Wear',
      companySku: 'GW-10',
      purchaseRate: 500,
      sellingPrice: 999,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'DRESS01', quantity: 3 }] });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-DMG-1',
      mySku: 'DRESS01',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 10,
    });

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-DMG-1',
      orderId: 'ORD-DMG-1',
      returnType: 'RTO',
      returnedQuantity: 1,
      refundedCommission: 50,
      refundedShippingCharge: 40,
      refundedFixedFee: 10,
    });

    const rec = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({
      condition: 'Damaged',
      notes: 'Torn fabric in transit',
    });
    expect(rec.status).toBe(200);
    // All fees refunded, but 500 purchase cost is lost because item is damaged
    expect(rec.body.order.realizedNetProfit).toBe(-500);

    const inv = await Inventory.findOne({ mySku: 'DRESS01' });
    expect(inv!.availableStock).toBe(2);
    expect(inv!.damagedQuantity).toBe(1);
    expect(inv!.returnedQuantity).toBe(1);
  });

  it('8. Return an item when its SKU does not yet exist in inventory (auto-creates inventory record)', async () => {
    const prodRes = await request(app).post('/api/products').send({
      mySku: 'NOINV01',
      companyName: 'ABC Fashion',
      companySku: 'NI-01',
      purchaseRate: 200,
      sellingPrice: 450,
    });
    // Create order via backorder (never had a purchase), then remove Inventory doc to simulate missing record
    await request(app).post('/api/orders').send({
      orderId: 'ORD-NOINV-1',
      mySku: 'NOINV01',
      quantity: 1,
      allowBackorder: true,
    });
    await Inventory.deleteMany({ productId: prodRes.body.data._id });
    expect(await Inventory.findOne({ mySku: 'NOINV01' })).toBeNull();

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-NOINV-1',
      orderId: 'ORD-NOINV-1',
      returnType: 'Customer',
      returnedQuantity: 1,
    });
    const rec = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({
      condition: 'Good',
    });
    expect(rec.status).toBe(200);

    const createdInv = await Inventory.findOne({ mySku: 'NOINV01' });
    expect(createdInv).not.toBeNull();
    expect(createdInv!.availableStock).toBe(1);
    expect(createdInv!.returnedQuantity).toBe(1);
  });

  it('9. Try to restore stock twice for the same return (must be blocked)', async () => {
    await request(app).post('/api/products').send({
      mySku: 'DUPRET01',
      companyName: 'ABC Fashion',
      companySku: 'DR-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'DUPRET01', quantity: 5 }] });
    await request(app).post('/api/orders').send({ orderId: 'ORD-DR-1', mySku: 'DUPRET01', quantity: 1 });

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-DR-1',
      orderId: 'ORD-DR-1',
      returnType: 'Customer',
      returnedQuantity: 1,
    });

    const first = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({ condition: 'Good' });
    expect(first.status).toBe(200);

    const second = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({ condition: 'Good' });
    expect(second.status).toBe(409);

    const inv = await Inventory.findOne({ mySku: 'DUPRET01' });
    expect(inv!.availableStock).toBe(5);
  });

  it('10. Update Product Master purchase rate & selling price and verify old orders remain unchanged', async () => {
    const prod = await request(app).post('/api/products').send({
      mySku: 'SNAP01',
      companyName: 'ABC Fashion',
      companySku: 'S-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'SNAP01', quantity: 10 }] });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-OLD-1',
      mySku: 'SNAP01',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
    });

    // Update master rates
    const upd = await request(app).put(`/api/products/${prod.body.data._id}`).send({
      purchaseRate: 350,
      sellingPrice: 699,
    });
    expect(upd.status).toBe(200);

    const oldOrder = await Order.findOne({ orderId: 'ORD-OLD-1' });
    expect(decimalToNumber(oldOrder!.purchaseRate)).toBe(250);
    expect(decimalToNumber(oldOrder!.sellingPrice)).toBe(499);
    expect(decimalToNumber(oldOrder!.netProfit)).toBe(144);
  });

  it('11. Test orders with quantity > 1 (order-level fees not multiplied by quantity)', async () => {
    await request(app).post('/api/products').send({
      mySku: 'MULTI01',
      companyName: 'ABC Fashion',
      companySku: 'M-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'MULTI01', quantity: 10 }] });

    const ord = await request(app).post('/api/orders').send({
      orderId: 'ORD-QTY3',
      mySku: 'MULTI01',
      quantity: 3,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
    });
    expect(ord.status).toBe(201);
    // Revenue = 499*3 = 1497; Charges = 50+40+15 = 105; ProfitBeforeCost = 1392; PurchaseCost = 250*3 = 750; NetProfit = 642
    expect(ord.body.data.revenue).toBe(1497);
    expect(ord.body.data.totalCharges).toBe(105);
    expect(ord.body.data.profitBeforePurchaseCost).toBe(1392);
    expect(ord.body.data.purchaseCost).toBe(750);
    expect(ord.body.data.netProfit).toBe(642);
  });

  it('12 & 13. Test zero profit, negative profit, and marketplace charges greater than selling price', async () => {
    await request(app).post('/api/products').send({
      mySku: 'LOWM01',
      companyName: 'ABC Fashion',
      companySku: 'L-01',
      purchaseRate: 200,
      sellingPrice: 300,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'LOWM01', quantity: 10 }] });

    // Zero profit: 300 - (50+40+10) - 200 = 0
    const zeroOrd = await request(app).post('/api/orders').send({
      orderId: 'ORD-ZERO',
      mySku: 'LOWM01',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 10,
    });
    expect(zeroOrd.status).toBe(201);
    expect(zeroOrd.body.data.netProfit).toBe(0);

    // Charges > Selling Price (Scenario 13): Selling=300, Charges=350, Purchase=200 => ProfitBeforeCost=-50, NetProfit=-250
    const negOrd = await request(app).post('/api/orders').send({
      orderId: 'ORD-NEG',
      mySku: 'LOWM01',
      quantity: 1,
      commission: 200,
      shippingCharge: 100,
      fixedFee: 50,
    });
    expect(negOrd.status).toBe(201);
    expect(negOrd.body.data.profitBeforePurchaseCost).toBe(-50);
    expect(negOrd.body.data.netProfit).toBe(-250);
  });

  it('14 & 15. Multiple companies/Company SKUs & dashboard multi-filter accuracy', async () => {
    await request(app).post('/api/products').send({
      mySku: 'COMP-A1',
      companyName: 'Alpha Textiles',
      companySku: 'AL-101',
      purchaseRate: 200,
      sellingPrice: 500,
    });
    await request(app).post('/api/products').send({
      mySku: 'COMP-B1',
      companyName: 'Beta Apparels',
      companySku: 'BT-202',
      purchaseRate: 300,
      sellingPrice: 700,
    });
    await request(app).post('/api/purchases').send({
      companyName: 'Alpha Textiles',
      items: [{ mySku: 'COMP-A1', quantity: 10 }],
    });
    await request(app).post('/api/purchases').send({
      companyName: 'Beta Apparels',
      items: [{ mySku: 'COMP-B1', quantity: 5 }],
    });

    await request(app).post('/api/orders').send({
      orderId: 'ORD-AL-1',
      orderDate: '2026-12-03',
      mySku: 'COMP-A1',
      quantity: 2,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 10,
    });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-BT-1',
      orderDate: '2026-12-03',
      mySku: 'COMP-B1',
      quantity: 1,
      commission: 70,
      shippingCharge: 50,
      fixedFee: 20,
    });

    // Filter dashboard strictly to Alpha Textiles + Confirm
    const dashAlpha = await request(app).get(
      '/api/dashboard?companyName=Alpha+Textiles&orderStatus=Confirm&startDate=2026-12-01&endDate=2026-12-31'
    );
    expect(dashAlpha.status).toBe(200);
    expect(dashAlpha.body.stats.totalOrders).toBe(1);
    expect(dashAlpha.body.stats.totalSales).toBe(1000);
    expect(dashAlpha.body.stats.totalPurchaseCost).toBe(400);
    expect(dashAlpha.body.stats.netProfit).toBe(500);
    expect(dashAlpha.body.stats.totalAvailableStock).toBe(8);
    expect(dashAlpha.body.stats.totalInventoryValue).toBe(1600);
    expect(dashAlpha.body.stats.totalPurchaseAmount).toBe(2000);
  });

  it('16 & 18. Partial return on multi-quantity order & profit recalculation after returns/refunds', async () => {
    await request(app).post('/api/products').send({
      mySku: 'PART01',
      companyName: 'ABC Fashion',
      companySku: 'P-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'PART01', quantity: 10 }] });

    // Order Qty 2: Revenue = 998, Charges = 50+40+15=105, Purchase = 500, Original NetProfit = 393
    await request(app).post('/api/orders').send({
      orderId: 'ORD-PART-1',
      mySku: 'PART01',
      quantity: 2,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
      markDelivered: true,
    });

    // Partial return of 1 unit (Customer Return, half commission 25 refunded, penalty 0)
    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-PART-1',
      orderId: 'ORD-PART-1',
      returnType: 'Customer',
      returnedQuantity: 1,
      refundedCommission: 25,
      refundedShippingCharge: 0,
      refundedFixedFee: 0,
      returnPenaltyCharge: 0,
    });
    expect(ret.status).toBe(201);
    // Kept = 1 => RealizedRevenue = 499; RealizedCharges = (50-25)+40+15 = 80; RealizedPurchaseCost = 250; NetProfit = 499-80-250 = 169
    expect(ret.body.order.realizedRevenue).toBe(499);
    expect(ret.body.order.realizedNetProfit).toBe(169);

    const rec = await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({ condition: 'Good' });
    expect(rec.status).toBe(200);

    const inv = await Inventory.findOne({ mySku: 'PART01' });
    expect(inv!.availableStock).toBe(9);
    expect(inv!.soldQuantity).toBe(1);
    expect(inv!.returnedQuantity).toBe(1);
  });

  it('17. Cancelled orders and stock release + zero realized profit', async () => {
    await request(app).post('/api/products').send({
      mySku: 'CANC01',
      companyName: 'ABC Fashion',
      companySku: 'C-01',
      purchaseRate: 200,
      sellingPrice: 500,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'CANC01', quantity: 6 }] });

    const ord = await request(app).post('/api/orders').send({
      orderId: 'ORD-CANC-1',
      mySku: 'CANC01',
      quantity: 2,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 10,
    });
    expect(ord.status).toBe(201);

    let inv = await Inventory.findOne({ mySku: 'CANC01' });
    expect(inv!.availableStock).toBe(4);
    expect(inv!.reservedStock).toBe(2);

    const cancelRes = await request(app).post(`/api/orders/${ord.body.data._id}/cancel`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.orderStatus).toBe('Cancelled');
    expect(cancelRes.body.data.realizedRevenue).toBe(0);
    expect(cancelRes.body.data.realizedNetProfit).toBe(0);

    inv = await Inventory.findOne({ mySku: 'CANC01' });
    expect(inv!.availableStock).toBe(6);
    expect(inv!.reservedStock).toBe(0);
  });

  it('Prevents deleting a product already used in orders & supports manual stock adjustment audit', async () => {
    const prod = await request(app).post('/api/products').send({
      mySku: 'LOCK01',
      companyName: 'ABC Fashion',
      companySku: 'LK-01',
      purchaseRate: 100,
      sellingPrice: 299,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'LOCK01', quantity: 5 }] });
    await request(app).post('/api/orders').send({ orderId: 'ORD-LOCK-1', mySku: 'LOCK01', quantity: 1 });

    const delRes = await request(app).delete(`/api/products/${prod.body.data._id}`);
    expect(delRes.status).toBe(409);

    const adjRes = await request(app).post('/api/inventory/adjust').send({
      mySku: 'LOCK01',
      adjustmentType: 'Damaged Stock',
      quantity: 1,
      reason: 'Water damage in shelf',
      date: '2026-12-04',
      notes: 'Shelf B2',
    });
    expect(adjRes.status).toBe(201);
    expect(adjRes.body.data.availableStock).toBe(3);
    expect(adjRes.body.data.damagedQuantity).toBe(1);
  });

  it('Verifies decimal precision without intermediate rounding, all 12 reports, and Excel/CSV exports', async () => {
    await request(app).post('/api/products').send({
      mySku: 'DEC01',
      companyName: 'Precision Mills',
      companySku: 'PM-01',
      purchaseRate: 250.17,
      sellingPrice: 499.33,
    });
    const purRes = await request(app).post('/api/purchases').send({
      paymentStatus: 'Partial',
      paidAmount: 1000,
      items: [{ mySku: 'DEC01', quantity: 10, purchaseRate: 250.17 }],
    });
    expect(purRes.status).toBe(201);
    expect(purRes.body.data.totalPurchaseAmount).toBe(2501.7);

    // Revenue = 499.33 * 3 = 1497.99
    // Charges = 50.11 + 40.05 + 15.02 = 105.18
    // ProfitBeforeCost = 1497.99 - 105.18 = 1392.81
    // PurchaseCost = 250.17 * 3 = 750.51
    // NetProfit = 1392.81 - 750.51 = 642.3
    const ordRes = await request(app).post('/api/orders').send({
      orderId: 'ORD-DEC-1',
      orderDate: '2026-12-04',
      mySku: 'DEC01',
      quantity: 3,
      commission: 50.11,
      shippingCharge: 40.05,
      fixedFee: 15.02,
    });
    expect(ordRes.status).toBe(201);
    expect(ordRes.body.data.revenue).toBe(1497.99);
    expect(ordRes.body.data.totalCharges).toBe(105.18);
    expect(ordRes.body.data.profitBeforePurchaseCost).toBe(1392.81);
    expect(ordRes.body.data.purchaseCost).toBe(750.51);
    expect(ordRes.body.data.netProfit).toBe(642.3);

    const reportTypes = [
      'daily-orders',
      'monthly-orders',
      'company-purchases',
      'sku-sales',
      'sku-profit',
      'returns',
      'rto-returns',
      'customer-returns',
      'inventory',
      'stock-movements',
      'profit-loss',
      'pending-payments',
    ];
    for (const rType of reportTypes) {
      const rRes = await request(app).get(`/api/reports/${rType}`);
      expect(rRes.status).toBe(200);
      expect(rRes.body.success).toBe(true);
    }

    const csvRes = await request(app).get('/api/orders/export?format=csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('ORD-DEC-1');

    const xlsxRes = await request(app).get('/api/reports/profit-loss?export=xlsx');
    expect(xlsxRes.status).toBe(200);
  });

  it('Company Master: creates company, links products, tracks stock purchased, items, paid & pending', async () => {
    const compRes = await request(app).post('/api/companies').send({
      name: 'Royal Fabrics',
      contactPerson: 'Rajesh',
      phone: '9876543210',
    });
    expect(compRes.status).toBe(201);

    await request(app).post('/api/products').send({
      mySku: 'RF-SHIRT1',
      companyId: compRes.body.data._id,
      companyName: 'Royal Fabrics',
      companySku: 'RF-101',
      purchaseRate: 300,
      sellingPrice: 699,
    });

    await request(app).post('/api/purchases').send({
      companyName: 'Royal Fabrics',
      paymentStatus: 'Partial',
      paidAmount: 1000,
      items: [{ mySku: 'RF-SHIRT1', quantity: 10 }],
    });

    const listRes = await request(app).get('/api/companies');
    expect(listRes.status).toBe(200);
    const rf = listRes.body.data.find((c: { name: string }) => c.name === 'Royal Fabrics');
    expect(rf).toBeDefined();
    expect(rf.totalStockPurchased).toBe(10);
    expect(rf.totalPurchaseAmount).toBe(3000);
    expect(rf.totalPaidAmount).toBe(1000);
    expect(rf.totalPendingAmount).toBe(2000);
    expect(rf.purchasedItems).toHaveLength(1);
    expect(rf.purchasedItems[0].mySku).toBe('RF-SHIRT1');
  });

  it('Delete Return: reverts order status, profit calculation, and restored inventory stock', async () => {
    await request(app).post('/api/products').send({
      mySku: 'REV01',
      companyName: 'ABC Fashion',
      companySku: 'RV-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'REV01', quantity: 5 }] });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-REV-1',
      mySku: 'REV01',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
      markDelivered: true,
    });

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-REV-1',
      orderId: 'ORD-REV-1',
      returnType: 'Customer',
      returnedQuantity: 1,
      refundedCommission: 50,
      refundedFixedFee: 15,
    });
    await request(app).post(`/api/returns/${ret.body.data._id}/receive`).send({ condition: 'Good' });

    let inv = await Inventory.findOne({ mySku: 'REV01' });
    expect(inv!.availableStock).toBe(5);
    expect(inv!.soldQuantity).toBe(0);

    // Delete return -> reverts stock & order back to Confirm with NetProfit = 144
    const delRes = await request(app).delete(`/api/returns/${ret.body.data._id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.order.orderStatus).toBe('Confirm');
    expect(delRes.body.order.fulfillmentStatus).toBe('Delivered');
    expect(delRes.body.order.realizedRevenue).toBe(499);
    expect(delRes.body.order.realizedNetProfit).toBe(144);

    inv = await Inventory.findOne({ mySku: 'REV01' });
    expect(inv!.availableStock).toBe(4);
    expect(inv!.soldQuantity).toBe(1);
    expect(inv!.returnedQuantity).toBe(0);
  });

  it('IGST & SGST: computes finalPurchaseAmount in Product Master & Purchase, while Order uses base purchaseRate', async () => {
    const prodRes = await request(app).post('/api/products').send({
      mySku: 'SH_1_BROWN',
      companyName: 'SHAHIGRUH',
      companySku: 'SG-01',
      purchaseRate: 440,
      igstPercent: 2.5,
      sgstPercent: 2.5,
      sellingPrice: 899,
    });
    expect(prodRes.status).toBe(201);
    expect(prodRes.body.data.purchaseRate).toBe(440);
    expect(prodRes.body.data.igstPercent).toBe(2.5);
    expect(prodRes.body.data.sgstPercent).toBe(2.5);
    expect(prodRes.body.data.finalPurchaseAmount).toBe(462);

    const purRes = await request(app).post('/api/purchases').send({
      items: [{ mySku: 'SH_1_BROWN', quantity: 2 }],
    });
    expect(purRes.status).toBe(201);
    expect(purRes.body.data.items[0].unitFinalAmount).toBe(462);
    expect(purRes.body.data.items[0].lineTotal).toBe(924);
    expect(purRes.body.data.totalPurchaseAmount).toBe(924);

    // Order must use base purchaseRate (440), NOT 462
    const ordRes = await request(app).post('/api/orders').send({
      orderId: 'ORD-GST-1',
      mySku: 'SH_1_BROWN',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 10,
    });
    expect(ordRes.status).toBe(201);
    expect(ordRes.body.data.purchaseRate).toBe(440);
    expect(ordRes.body.data.purchaseCost).toBe(440);
    // 899 - (50+40+10) - 440 = 359
    expect(ordRes.body.data.netProfit).toBe(359);
  });

  it('Wrong Return: deducts original product purchaseRate from realizedNetProfit when isWrongReturn is true', async () => {
    await request(app).post('/api/products').send({
      mySku: 'WRONG01',
      companyName: 'ABC Fashion',
      companySku: 'W-01',
      purchaseRate: 250,
      sellingPrice: 499,
    });
    await request(app).post('/api/purchases').send({ items: [{ mySku: 'WRONG01', quantity: 5 }] });
    await request(app).post('/api/orders').send({
      orderId: 'ORD-WRONG-1',
      mySku: 'WRONG01',
      quantity: 1,
      commission: 50,
      shippingCharge: 40,
      fixedFee: 15,
      markDelivered: true,
    });

    const ret = await request(app).post('/api/returns').send({
      returnId: 'RET-WRONG-1',
      orderId: 'ORD-WRONG-1',
      returnType: 'Customer',
      isWrongReturn: true,
      returnedQuantity: 1,
      refundedCommission: 50,
      refundedShippingCharge: 0,
      refundedFixedFee: 15,
    });
    expect(ret.status).toBe(201);
    expect(ret.body.data.isWrongReturn).toBe(true);
    // RealizedRevenue=0, RetainedShipping=40, PurchaseCost=250 (not received back) => NetProfit = -290
    expect(ret.body.order.realizedPurchaseCost).toBe(250);
    expect(ret.body.order.realizedNetProfit).toBe(-290);
  });

  it('Multi-user isolation: unauthenticated requests are 401, and User B cannot see User A data', async () => {
    const unauth = await supertest(rawApp).get('/api/products');
    expect(unauth.status).toBe(401);

    await supertest(rawApp)
      .post('/api/products')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        mySku: 'SHARED01',
        companyName: 'User A Co',
        companySku: 'UA-01',
        purchaseRate: 100,
        sellingPrice: 200,
      });

    const userBReg = await supertest(rawApp).post('/api/auth/register').send({
      name: 'User B',
      email: 'userb@example.com',
      password: 'Password123',
    });
    const tokenB = userBReg.body.token;

    const listB = await supertest(rawApp)
      .get('/api/products')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    // User B can create their own SHARED01 without conflict
    const createB = await supertest(rawApp)
      .post('/api/products')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        mySku: 'SHARED01',
        companyName: 'User B Co',
        companySku: 'UB-01',
        purchaseRate: 150,
        sellingPrice: 300,
      });
    expect(createB.status).toBe(201);
  });

  it('Supplier Exchange: swaps SH_1_BROWN_M (550) for SH_1_BROWN_S (600), updates both stocks & calculates ₹50 difference', async () => {
    await request(app).post('/api/products').send({
      mySku: 'SH_1_BROWN_M',
      companyName: 'SHAHIGRUH',
      companySku: 'SG-M',
      purchaseRate: 550,
      sellingPrice: 899,
    });
    await request(app).post('/api/products').send({
      mySku: 'SH_1_BROWN_S',
      companyName: 'SHAHIGRUH',
      companySku: 'SG-S',
      purchaseRate: 600,
      sellingPrice: 899,
    });
    await request(app).post('/api/purchases').send({
      items: [{ mySku: 'SH_1_BROWN_M', quantity: 2 }],
    });

    const excRes = await request(app).post('/api/exchanges').send({
      returnedMySku: 'SH_1_BROWN_M',
      receivedMySku: 'SH_1_BROWN_S',
      quantity: 1,
      paymentStatus: 'Paid',
      paymentType: 'GPay',
    });
    expect(excRes.status).toBe(201);
    expect(excRes.body.data.returnedRate).toBe(550);
    expect(excRes.body.data.receivedRate).toBe(600);
    expect(excRes.body.data.priceDifference).toBe(50);

    const invM = await Inventory.findOne({ mySku: 'SH_1_BROWN_M' });
    const invS = await Inventory.findOne({ mySku: 'SH_1_BROWN_S' });
    expect(invM!.availableStock).toBe(1);
    expect(invS!.availableStock).toBe(1);
  });
});
