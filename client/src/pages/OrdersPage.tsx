import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Download,
  FilterX,
  SlidersHorizontal,
  Eye,
  Truck,
  Ban,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { Order, Product, PaginationMeta } from '../types';
import { formatINR, formatDate, toInputDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination, SortHeader } from '../components/UIHelpers';
import { SearchableSelect } from '../components/SearchableSelect';

const emptyFilters = {
  search: '',
  orderId: '',
  startDate: '',
  endDate: '',
  mySku: '',
  masterSku: '',
  companyName: '',
  companySku: '',
  size: '',
  minQty: '',
  maxQty: '',
  minPurchaseRate: '',
  maxPurchaseRate: '',
  minSellingPrice: '',
  maxSellingPrice: '',
  minCommission: '',
  maxCommission: '',
  minShipping: '',
  maxShipping: '',
  minFixedFee: '',
  maxFixedFee: '',
  orderStatus: '',
  returnId: '',
  returnStartDate: '',
  returnEndDate: '',
  returnStatus: '',
  minProfit: '',
  maxProfit: '',
};

export function OrdersPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [orders, setOrders] = useState<Order[]>([]);
  const [skus, setSkus] = useState<Product[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [summary, setSummary] = useState({
    totalOrders: 0,
    confirmedCount: 0,
    returnedCount: 0,
    cancelledCount: 0,
    totalRealizedRevenue: 0,
    totalRealizedCharges: 0,
    totalRealizedPurchaseCost: 0,
    totalRealizedNetProfit: 0,
  });
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({ ...emptyFilters, search: searchParams.get('search') || '' });
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [sortBy, setSortBy] = useState('orderDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  // New Order Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [orderForm, setOrderForm] = useState({
    orderId: '',
    orderDate: toInputDate(new Date()),
    mySku: '',
    size: 'M',
    quantity: '1',
    sellingPrice: '0',
    commission: '0',
    shippingCharge: '0',
    fixedFee: '0',
    allowBackorder: false,
    markDelivered: false,
  });
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  // Order Detail Modal
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);

  // Quick Return Modal from Order row
  const [returnOrderTarget, setReturnOrderTarget] = useState<Order | null>(null);
  const [returnForm, setReturnForm] = useState({
    returnId: '',
    returnDate: toInputDate(new Date()),
    returnType: 'Customer' as 'Customer' | 'RTO',
    isWrongReturn: false,
    returnedQuantity: '1',
    returnReason: '',
    refundedCommission: '0',
    refundedShippingCharge: '0',
    refundedFixedFee: '0',
    returnPenaltyCharge: '0',
  });
  const [savingReturn, setSavingReturn] = useState(false);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setFilters((f) => ({ ...f, search: q }));
  }, [searchParams]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...filters, sortBy, sortOrder, page, limit: 25 });
      const [ordRes, skuRes] = await Promise.all([
        api.get(`/orders?${qs}`),
        api.get('/products/all-skus'),
      ]);
      setOrders(ordRes.data.data);
      setPagination(ordRes.data.pagination);
      setSummary(ordRes.data.summary);
      setCompanies(ordRes.data.companies || []);
      setSkus(skuRes.data.data || []);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch orders'));
    } finally {
      setLoading(false);
    }
  }, [filters, sortBy, sortOrder, page, showToast]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleSort = (field: string) => {
    if (sortBy === field) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const handleSkuSelect = async (skuCode: string) => {
    const code = skuCode.trim().toUpperCase();
    setOrderForm((f) => ({ ...f, mySku: code }));
    if (!code) {
      setSelectedProduct(null);
      return;
    }
    const localMatch = skus.find((s) => s.mySku === code);
    if (localMatch) {
      setSelectedProduct(localMatch);
      setOrderForm((f) => ({ ...f, mySku: code, sellingPrice: String(localMatch.sellingPrice) }));
    }
    try {
      const res = await api.get(`/products/sku/${encodeURIComponent(code)}`);
      const prod: Product = res.data.data;
      setSelectedProduct(prod);
      setOrderForm((f) => ({ ...f, mySku: prod.mySku, sellingPrice: String(prod.sellingPrice) }));
    } catch {
      if (!localMatch) setSelectedProduct(null);
    }
  };

  // Transparent live preview matching exact backend formulas
  const previewQty = Math.max(1, Number(orderForm.quantity || 1));
  const previewSelling = Number(orderForm.sellingPrice || 0);
  const previewPurchase = selectedProduct ? Number(selectedProduct.purchaseRate) : 0;
  const previewComm = Number(orderForm.commission || 0);
  const previewShip = Number(orderForm.shippingCharge || 0);
  const previewFixed = Number(orderForm.fixedFee || 0);

  const previewRevenue = previewSelling * previewQty;
  const previewCharges = previewComm + previewShip + previewFixed;
  const previewProfitBeforeCost = previewRevenue - previewCharges;
  const previewPurchaseCost = previewPurchase * previewQty;
  const previewNetProfit = previewProfitBeforeCost - previewPurchaseCost;

  const availableStock = selectedProduct?.availableStock ?? 0;
  const shortageQty = selectedProduct ? Math.max(0, previewQty - availableStock) : 0;

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      showToast('error', 'Please select a valid MySKU from Product Master');
      return;
    }
    setSavingOrder(true);
    try {
      await api.post('/orders', {
        orderId: orderForm.orderId.trim().toUpperCase(),
        orderDate: orderForm.orderDate,
        mySku: selectedProduct.mySku,
        masterSku: selectedProduct.mySku,
        size: orderForm.size.trim(),
        quantity: Number(orderForm.quantity),
        sellingPrice: Number(orderForm.sellingPrice),
        commission: Number(orderForm.commission),
        shippingCharge: Number(orderForm.shippingCharge),
        fixedFee: Number(orderForm.fixedFee),
        allowBackorder: orderForm.allowBackorder,
        markDelivered: orderForm.markDelivered,
      });
      showToast('success', `Order ${orderForm.orderId.toUpperCase()} created successfully`);
      setCreateOpen(false);
      fetchOrders();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to create order'));
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDeliver = async (o: Order) => {
    try {
      await api.post(`/orders/${o._id}/deliver`);
      showToast('success', `Order ${o.orderId} marked Delivered (Sold stock updated)`);
      fetchOrders();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to mark delivered'));
    }
  };

  const handleCancel = async (o: Order) => {
    if (!window.confirm(`Cancel order ${o.orderId} and release stock back to available?`)) return;
    try {
      await api.post(`/orders/${o._id}/cancel`);
      showToast('success', `Order ${o.orderId} cancelled & stock released`);
      fetchOrders();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to cancel order'));
    }
  };

  const openReturnModal = (o: Order) => {
    const remaining = Math.max(1, o.quantity - o.returnedQuantity);
    setReturnOrderTarget(o);
    setReturnForm({
      returnId: `RET-${o.orderId}-${o.returnedQuantity + 1}`,
      returnDate: toInputDate(new Date()),
      returnType: 'Customer',
      isWrongReturn: false,
      returnedQuantity: String(remaining),
      returnReason: '',
      refundedCommission: String(o.commission),
      refundedShippingCharge: '0',
      refundedFixedFee: String(o.fixedFee),
      returnPenaltyCharge: '0',
    });
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnOrderTarget) return;
    setSavingReturn(true);
    try {
      await api.post('/returns', {
        returnId: returnForm.returnId.trim().toUpperCase(),
        orderId: returnOrderTarget.orderId,
        returnDate: returnForm.returnDate,
        returnType: returnForm.returnType,
        isWrongReturn: returnForm.isWrongReturn,
        returnedQuantity: Number(returnForm.returnedQuantity),
        returnReason: returnForm.returnReason,
        refundedCommission: Number(returnForm.refundedCommission || 0),
        refundedShippingCharge: Number(returnForm.refundedShippingCharge || 0),
        refundedFixedFee: Number(returnForm.refundedFixedFee || 0),
        returnPenaltyCharge: Number(returnForm.returnPenaltyCharge || 0),
      });
      showToast(
        'success',
        `Return ${returnForm.returnId} recorded. Mark physical receipt in Returns Management to restore stock.`
      );
      setReturnOrderTarget(null);
      fetchOrders();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to record return'));
    } finally {
      setSavingReturn(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Order Management</h1>
          <p className="text-sm text-slate-500">
            Create marketplace orders with automatic SKU rate snapshots & accurate profit calculation
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              downloadExportFile('/orders/export', { ...filters, format: 'xlsx' }, 'orders.xlsx')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              downloadExportFile('/orders/export', { ...filters, format: 'csv' }, 'orders.csv')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={() => {
              setSelectedProduct(null);
              setOrderForm({
                orderId: '',
                orderDate: toInputDate(new Date()),
                mySku: '',
                size: 'M',
                quantity: '1',
                sellingPrice: '0',
                commission: '0',
                shippingCharge: '0',
                fixedFee: '0',
                allowBackorder: false,
                markDelivered: false,
              });
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" /> New Order
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Filtered Orders</p>
          <p className="text-lg font-bold text-slate-900 mt-1">
            {summary.totalOrders}{' '}
            <span className="text-xs font-normal text-slate-500">
              (Conf: {summary.confirmedCount} | Ret: {summary.returnedCount} | Canc: {summary.cancelledCount})
            </span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Realized Sales Revenue</p>
          <p className="text-lg font-bold text-slate-900 mt-1">{formatINR(summary.totalRealizedRevenue)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Realized Charges + Cost</p>
          <p className="text-lg font-bold text-slate-700 mt-1">
            {formatINR(summary.totalRealizedCharges + summary.totalRealizedPurchaseCost)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Realized Net Profit</p>
          <p
            className={`text-lg font-bold mt-1 ${
              summary.totalRealizedNetProfit < 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {formatINR(summary.totalRealizedNetProfit)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <input
            type="text"
            placeholder="Search Order, SKU, Return..."
            value={filters.search}
            onChange={(e) => {
              setFilters((f) => ({ ...f, search: e.target.value }));
              setPage(1);
            }}
            className="xl:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="Order ID"
            value={filters.orderId}
            onChange={(e) => {
              setFilters((f) => ({ ...f, orderId: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="MySKU"
            value={filters.mySku}
            onChange={(e) => {
              setFilters((f) => ({ ...f, mySku: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <select
            value={filters.companyName}
            onChange={(e) => {
              setFilters((f) => ({ ...f, companyName: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Companies</option>
            {companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={filters.orderStatus}
            onChange={(e) => {
              setFilters((f) => ({ ...f, orderStatus: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Order Status</option>
            <option value="Confirm">Confirm</option>
            <option value="Return">Return</option>
            <option value="Cancelled">Cancelled</option>
          </select>
          <select
            value={filters.returnStatus}
            onChange={(e) => {
              setFilters((f) => ({ ...f, returnStatus: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Return Types</option>
            <option value="Customer">Customer</option>
            <option value="RTO">RTO</option>
          </select>
          <div className="flex gap-2">
            <button
              onClick={() => setShowMoreFilters((v) => !v)}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> More
            </button>
            <button
              onClick={() => {
                setFilters(emptyFilters);
                setPage(1);
              }}
              title="Clear All Filters"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              <FilterX className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showMoreFilters && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <input type="date" title="Order From" value={filters.startDate} onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="date" title="Order To" value={filters.endDate} onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input placeholder="Master SKU" value={filters.masterSku} onChange={(e) => setFilters((f) => ({ ...f, masterSku: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input placeholder="Company SKU" value={filters.companySku} onChange={(e) => setFilters((f) => ({ ...f, companySku: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input placeholder="Size" value={filters.size} onChange={(e) => setFilters((f) => ({ ...f, size: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input placeholder="Return ID" value={filters.returnId} onChange={(e) => setFilters((f) => ({ ...f, returnId: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Qty" value={filters.minQty} onChange={(e) => setFilters((f) => ({ ...f, minQty: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Max Qty" value={filters.maxQty} onChange={(e) => setFilters((f) => ({ ...f, maxQty: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Profit ₹" value={filters.minProfit} onChange={(e) => setFilters((f) => ({ ...f, minProfit: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Max Profit ₹" value={filters.maxProfit} onChange={(e) => setFilters((f) => ({ ...f, maxProfit: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Selling ₹" value={filters.minSellingPrice} onChange={(e) => setFilters((f) => ({ ...f, minSellingPrice: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Max Selling ₹" value={filters.maxSellingPrice} onChange={(e) => setFilters((f) => ({ ...f, maxSellingPrice: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Rate ₹" value={filters.minPurchaseRate} onChange={(e) => setFilters((f) => ({ ...f, minPurchaseRate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Max Rate ₹" value={filters.maxPurchaseRate} onChange={(e) => setFilters((f) => ({ ...f, maxPurchaseRate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Comm ₹" value={filters.minCommission} onChange={(e) => setFilters((f) => ({ ...f, minCommission: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="number" placeholder="Min Ship ₹" value={filters.minShipping} onChange={(e) => setFilters((f) => ({ ...f, minShipping: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="date" title="Return Date From" value={filters.returnStartDate} onChange={(e) => setFilters((f) => ({ ...f, returnStartDate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
            <input type="date" title="Return Date To" value={filters.returnEndDate} onChange={(e) => setFilters((f) => ({ ...f, returnEndDate: e.target.value }))} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
          </div>
        )}
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-3 py-3"><SortHeader label="Order ID" field="orderId" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>
                <th className="px-3 py-3"><SortHeader label="Date" field="orderDate" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>
                <th className="px-3 py-3"><SortHeader label="MySKU" field="mySku" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>
                <th className="px-3 py-3 text-xs font-semibold text-slate-600 uppercase">Company / SKU</th>
                <th className="px-3 py-3 text-right"><SortHeader label="Qty" field="quantity" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" /></th>
                <th className="px-3 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Sell / Rate</th>
                <th className="px-3 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Charges</th>
                <th className="px-3 py-3 text-right"><SortHeader label="Realized Profit" field="realizedNetProfit" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" /></th>
                <th className="px-3 py-3 text-xs font-semibold text-slate-600 uppercase">Status</th>
                <th className="px-3 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">Loading orders...</td></tr>
              ) : orders.length === 0 ? (
                <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">No orders found.</td></tr>
              ) : (
                orders.map((o) => (
                  <tr key={o._id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-3 font-semibold text-indigo-700">{o.orderId}</td>
                    <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">{formatDate(o.orderDate)}</td>
                    <td className="px-3 py-3">
                      <div className="font-semibold text-slate-900">{o.mySku}</div>
                      <div className="text-[11px] text-slate-500">Size: {o.size || '—'}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-slate-800 text-xs font-medium">{o.companyName}</div>
                      <div className="text-[11px] font-mono text-slate-500">{o.companySku}</div>
                    </td>
                    <td className="px-3 py-3 text-right font-medium">
                      {o.quantity}
                      {o.returnedQuantity > 0 && (
                        <div className="text-[10px] text-amber-600">Ret: {o.returnedQuantity}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right text-xs">
                      <div className="font-semibold text-slate-900">{formatINR(o.sellingPrice)}</div>
                      <div className="text-slate-500">Cost: {formatINR(o.purchaseRate)}</div>
                    </td>
                    <td className="px-3 py-3 text-right text-xs text-slate-600">
                      <div>{formatINR(o.totalCharges)}</div>
                      <div className="text-[10px] text-slate-400">
                        C:{o.commission} S:{o.shippingCharge} F:{o.fixedFee}
                      </div>
                    </td>
                    <td
                      className={`px-3 py-3 text-right font-bold ${
                        o.realizedNetProfit < 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                    >
                      {formatINR(o.realizedNetProfit)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            o.orderStatus === 'Confirm'
                              ? 'bg-emerald-100 text-emerald-800'
                              : o.orderStatus === 'Return'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {o.orderStatus}
                        </span>
                        {o.returnStatus && (
                          <span className="inline-flex w-fit rounded-full bg-rose-100 text-rose-800 px-2 py-0.5 text-[10px] font-semibold">
                            {o.returnStatus} ({o.returnId})
                          </span>
                        )}
                        <span className="text-[10px] text-slate-500">{o.fulfillmentStatus}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => setDetailOrder(o)}
                          title="View Profit Breakdown"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {o.orderStatus === 'Confirm' && o.fulfillmentStatus === 'Reserved' && (
                          <button
                            onClick={() => handleDeliver(o)}
                            title="Mark Delivered"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-emerald-50 hover:text-emerald-600"
                          >
                            <Truck className="w-4 h-4" />
                          </button>
                        )}
                        {(o.orderStatus === 'Confirm' || (o.orderStatus === 'Return' && o.returnedQuantity < o.quantity)) && (
                          <button
                            onClick={() => openReturnModal(o)}
                            title="Record Return / RTO"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-amber-50 hover:text-amber-600"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                        {o.orderStatus === 'Confirm' && (
                          <button
                            onClick={() => handleCancel(o)}
                            title="Cancel Order & Release Stock"
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination pagination={pagination} onPageChange={setPage} />
      </div>

      {/* Create Order Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Marketplace Order"
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateOrder} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Order ID *</label>
              <input
                required
                value={orderForm.orderId}
                onChange={(e) => setOrderForm((f) => ({ ...f, orderId: e.target.value.toUpperCase() }))}
                placeholder="e.g. ORD-1001"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Order Date *</label>
              <input
                type="date"
                required
                value={orderForm.orderDate}
                onChange={(e) => setOrderForm((f) => ({ ...f, orderDate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">MySKU (Master SKU) *</label>
              <SearchableSelect
                required
                value={orderForm.mySku}
                onChange={(val) => handleSkuSelect(val)}
                options={skus.map((s) => ({
                  value: s.mySku,
                  label: s.mySku,
                  subLabel: `Stock: ${s.availableStock ?? 0}`,
                }))}
                placeholder="Select MySKU..."
                searchPlaceholder="Search MySKU..."
              />
            </div>
          </div>

          {selectedProduct && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Company Name</span>
                <div className="font-semibold text-slate-900">{selectedProduct.companyName}</div>
              </div>
              <div>
                <span className="text-slate-500">Company SKU</span>
                <div className="font-mono font-semibold text-slate-900">{selectedProduct.companySku}</div>
              </div>
              <div>
                <span className="text-slate-500">Master Purchase Rate</span>
                <div className="font-semibold text-slate-900">{formatINR(selectedProduct.purchaseRate)}</div>
              </div>
              <div>
                <span className="text-slate-500">Available Stock</span>
                <div className={`font-bold ${availableStock < previewQty ? 'text-rose-600' : 'text-emerald-600'}`}>
                  {availableStock} units
                </div>
              </div>
            </div>
          )}

          {selectedProduct && shortageQty > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-start justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>Insufficient Stock!</strong> Available: {availableStock}, Ordered: {previewQty},{' '}
                  <span className="font-bold text-rose-700">Shortage: {shortageQty} units</span>.
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={orderForm.allowBackorder}
                  onChange={(e) => setOrderForm((f) => ({ ...f, allowBackorder: e.target.checked }))}
                />
                Allow Backorder
              </label>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Size</label>
              <select
                value={orderForm.size}
                onChange={(e) => setOrderForm((f) => ({ ...f, size: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {['S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', '6XL', '7XL'].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity *</label>
              <input
                type="number"
                min="1"
                required
                value={orderForm.quantity}
                onChange={(e) => setOrderForm((f) => ({ ...f, quantity: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Selling Price (Per Unit ₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={orderForm.sellingPrice}
                onChange={(e) => setOrderForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Commission (Order-level ₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={orderForm.commission}
                onChange={(e) => setOrderForm((f) => ({ ...f, commission: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Shipping Charge (Order-level ₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={orderForm.shippingCharge}
                onChange={(e) => setOrderForm((f) => ({ ...f, shippingCharge: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fixed Fee (Order-level ₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={orderForm.fixedFee}
                onChange={(e) => setOrderForm((f) => ({ ...f, fixedFee: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={orderForm.markDelivered}
              onChange={(e) => setOrderForm((f) => ({ ...f, markDelivered: e.target.checked }))}
            />
            Immediately mark as Delivered (deducts directly to Sold Quantity instead of Reserved Stock)
          </label>

          {/* Transparent Profit Breakdown */}
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-2 text-xs">
            <div className="font-bold text-indigo-950 uppercase tracking-wider text-[11px]">
              Profit Calculation Breakdown (Preview — Verified on Backend)
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Revenue ({formatINR(previewSelling)} × {previewQty})</span>
              <span className="font-semibold text-slate-900">{formatINR(previewRevenue)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">
                Total Marketplace Charges ({formatINR(previewComm)} + {formatINR(previewShip)} + {formatINR(previewFixed)})
              </span>
              <span className="font-semibold text-rose-600">-{formatINR(previewCharges)}</span>
            </div>
            <div className="flex justify-between border-t border-indigo-100 pt-1.5">
              <span className="text-slate-700 font-medium">Profit Before Purchase Cost</span>
              <span className="font-semibold text-slate-900">{formatINR(previewProfitBeforeCost)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Purchase Cost ({formatINR(previewPurchase)} × {previewQty})</span>
              <span className="font-semibold text-rose-600">-{formatINR(previewPurchaseCost)}</span>
            </div>
            <div className="flex justify-between border-t border-indigo-200 pt-2 text-sm font-bold">
              <span className="text-slate-900">Final Net Profit</span>
              <span className={previewNetProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                {formatINR(previewNetProfit)}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingOrder}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingOrder ? 'Creating...' : 'Confirm Order'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Order Profit Breakdown Modal */}
      <Modal
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={`Order Breakdown — ${detailOrder?.orderId}`}
      >
        {detailOrder && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 rounded-xl p-3 text-xs">
              <div><span className="text-slate-500">MySKU:</span> <strong>{detailOrder.mySku}</strong></div>
              <div><span className="text-slate-500">Company:</span> <strong>{detailOrder.companyName}</strong></div>
              <div><span className="text-slate-500">Company SKU:</span> <strong>{detailOrder.companySku}</strong></div>
              <div><span className="text-slate-500">Quantity:</span> <strong>{detailOrder.quantity}</strong></div>
              <div><span className="text-slate-500">Returned Qty:</span> <strong>{detailOrder.returnedQuantity}</strong></div>
              <div><span className="text-slate-500">Status:</span> <strong>{detailOrder.orderStatus} ({detailOrder.fulfillmentStatus})</strong></div>
            </div>
            <div className="space-y-2 border border-slate-200 rounded-xl p-4 text-xs">
              <div className="font-bold text-slate-800 uppercase">Original Snapshot Calculation</div>
              <div className="flex justify-between"><span>Revenue ({formatINR(detailOrder.sellingPrice)} × {detailOrder.quantity})</span><span>{formatINR(detailOrder.revenue)}</span></div>
              <div className="flex justify-between"><span>Commission</span><span>-{formatINR(detailOrder.commission)}</span></div>
              <div className="flex justify-between"><span>Shipping Charge</span><span>-{formatINR(detailOrder.shippingCharge)}</span></div>
              <div className="flex justify-between"><span>Fixed Fee</span><span>-{formatINR(detailOrder.fixedFee)}</span></div>
              <div className="flex justify-between font-medium border-t pt-1"><span>Profit Before Purchase Cost</span><span>{formatINR(detailOrder.profitBeforePurchaseCost)}</span></div>
              <div className="flex justify-between"><span>Purchase Cost ({formatINR(detailOrder.purchaseRate)} × {detailOrder.quantity})</span><span>-{formatINR(detailOrder.purchaseCost)}</span></div>
              <div className="flex justify-between font-bold text-sm border-t pt-2">
                <span>Original Net Profit</span>
                <span className={detailOrder.netProfit < 0 ? 'text-rose-600' : 'text-emerald-600'}>{formatINR(detailOrder.netProfit)}</span>
              </div>
            </div>
            <div className="space-y-2 border border-indigo-200 bg-indigo-50/40 rounded-xl p-4 text-xs">
              <div className="font-bold text-indigo-900 uppercase">Realized Post-Return / Cancellation Financials</div>
              <div className="flex justify-between"><span>Realized Revenue</span><span>{formatINR(detailOrder.realizedRevenue)}</span></div>
              <div className="flex justify-between"><span>Retained Commission + Shipping + Fixed</span><span>-{formatINR(detailOrder.realizedCommission + detailOrder.realizedShippingCharge + detailOrder.realizedFixedFee)}</span></div>
              <div className="flex justify-between"><span>Return Penalty Charges</span><span>-{formatINR(detailOrder.realizedReturnPenalty)}</span></div>
              <div className="flex justify-between"><span>Realized Purchase Cost (incl. damaged write-off)</span><span>-{formatINR(detailOrder.realizedPurchaseCost)}</span></div>
              <div className="flex justify-between font-bold text-sm border-t border-indigo-200 pt-2">
                <span>Final Realized Net Profit</span>
                <span className={detailOrder.realizedNetProfit < 0 ? 'text-rose-600' : 'text-emerald-700'}>{formatINR(detailOrder.realizedNetProfit)}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Record Return Modal */}
      <Modal
        open={Boolean(returnOrderTarget)}
        onClose={() => setReturnOrderTarget(null)}
        title={`Record Return / RTO — ${returnOrderTarget?.orderId}`}
      >
        {returnOrderTarget && (
          <form onSubmit={handleCreateReturn} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Return ID *</label>
                <input
                  required
                  value={returnForm.returnId}
                  onChange={(e) => setReturnForm((f) => ({ ...f, returnId: e.target.value.toUpperCase() }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Return Date *</label>
                <input
                  type="date"
                  required
                  value={returnForm.returnDate}
                  onChange={(e) => setReturnForm((f) => ({ ...f, returnDate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Return Status *</label>
                <select
                  value={returnForm.returnType}
                  onChange={(e) => setReturnForm((f) => ({ ...f, returnType: e.target.value as 'Customer' | 'RTO' }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="Customer">Customer Return</option>
                  <option value="RTO">RTO Return</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Returned Qty (Max {returnOrderTarget.quantity - returnOrderTarget.returnedQuantity}) *
                </label>
                <input
                  type="number"
                  min="1"
                  max={returnOrderTarget.quantity - returnOrderTarget.returnedQuantity}
                  required
                  value={returnForm.returnedQuantity}
                  onChange={(e) => setReturnForm((f) => ({ ...f, returnedQuantity: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Commission (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={returnForm.refundedCommission}
                  onChange={(e) => setReturnForm((f) => ({ ...f, refundedCommission: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Shipping (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={returnForm.refundedShippingCharge}
                  onChange={(e) => setReturnForm((f) => ({ ...f, refundedShippingCharge: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Fixed Fee (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={returnForm.refundedFixedFee}
                  onChange={(e) => setReturnForm((f) => ({ ...f, refundedFixedFee: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Return Penalty / Reverse Ship (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={returnForm.returnPenaltyCharge}
                  onChange={(e) => setReturnForm((f) => ({ ...f, returnPenaltyCharge: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Reason (Optional)</label>
              <input
                value={returnForm.returnReason}
                onChange={(e) => setReturnForm((f) => ({ ...f, returnReason: e.target.value }))}
                placeholder="Size issue, damaged in transit, customer unavailable..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 cursor-pointer">
              <input
                type="checkbox"
                checked={returnForm.isWrongReturn}
                onChange={(e) => setReturnForm((f) => ({ ...f, isWrongReturn: e.target.checked }))}
                className="mt-0.5"
              />
              <div>
                <span className="font-semibold">Wrong Return</span> — Original product was NOT received back (deducts original product Purchase Rate from order profit).
              </div>
            </label>
            <p className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-xl p-3">
              Stock is NOT added yet. Go to <strong>Returns Management</strong> and verify physical receipt (Good or Damaged) to update inventory.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnOrderTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingReturn}
                className="rounded-xl bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {savingReturn ? 'Recording...' : 'Record Return'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
