import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sliders, Download, FilterX, History, Boxes, RefreshCw, ArrowLeftRight } from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { InventoryItem, StockMovement, SupplierExchange, Product, PaginationMeta } from '../types';
import { formatINR, formatDate, toInputDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination, SortHeader } from '../components/UIHelpers';
import { SearchableSelect } from '../components/SearchableSelect';

export function StockPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState<'inventory' | 'movements' | 'exchanges'>('inventory');

  // Inventory State
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [skus, setSkus] = useState<Product[]>([]);
  const [invPageMeta, setInvPageMeta] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [summary, setSummary] = useState({
    totalSkus: 0,
    totalAvailable: 0,
    totalReserved: 0,
    totalSold: 0,
    totalReturned: 0,
    totalDamaged: 0,
    totalInventoryValue: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
  });
  const [invFilters, setInvFilters] = useState({
    search: searchParams.get('search') || '',
    mySku: '',
    companyName: '',
    stockFilter: 'all',
    minAvailable: '',
    maxAvailable: '',
  });
  const [sortBy, setSortBy] = useState('mySku');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [invPage, setInvPage] = useState(1);

  // Movements State
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movPageMeta, setMovPageMeta] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [movFilters, setMovFilters] = useState({
    search: '',
    mySku: '',
    companyName: '',
    movementType: '',
    startDate: '',
    endDate: '',
  });
  const [movPage, setMovPage] = useState(1);
  const [exchanges, setExchanges] = useState<SupplierExchange[]>([]);
  const [excPageMeta, setExcPageMeta] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [excPage, setExcPage] = useState(1);
  const [loading, setLoading] = useState(true);

  // Supplier Exchange Modal
  const [exchangeOpen, setExchangeOpen] = useState(false);
  const [exchangeForm, setExchangeForm] = useState({
    exchangeDate: toInputDate(new Date()),
    returnedMySku: '',
    returnedRate: '0',
    receivedMySku: '',
    receivedRate: '0',
    quantity: '1',
    paymentStatus: 'Paid' as 'Paid' | 'Pending' | 'Settled',
    paymentType: 'CASH' as 'GPay' | 'PhonePay' | 'Checque' | 'RTGS' | 'CASH',
    notes: '',
  });
  const [savingExchange, setSavingExchange] = useState(false);

  // Manual Adjustment Modal
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustForm, setAdjustForm] = useState({
    mySku: '',
    adjustmentType: 'Add Stock' as
      | 'Add Stock'
      | 'Remove Stock'
      | 'Stock Correction'
      | 'Damaged Stock'
      | 'Stock Transfer',
    quantity: '1',
    reason: '',
    date: toInputDate(new Date()),
    notes: '',
  });
  const [savingAdjust, setSavingAdjust] = useState(false);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setInvFilters((f) => ({ ...f, search: q }));
  }, [searchParams]);

  const fetchInventory = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...invFilters, sortBy, sortOrder, page: invPage, limit: 25 });
      const [invRes, skuRes] = await Promise.all([
        api.get(`/inventory?${qs}`),
        api.get('/products/all-skus'),
      ]);
      setItems(invRes.data.data);
      setInvPageMeta(invRes.data.pagination);
      setSummary(invRes.data.summary);
      setCompanies(invRes.data.companies || []);
      setSkus(skuRes.data.data || []);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch inventory'));
    } finally {
      setLoading(false);
    }
  }, [invFilters, sortBy, sortOrder, invPage, showToast]);

  const fetchMovements = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...movFilters, page: movPage, limit: 25 });
      const res = await api.get(`/inventory/movements?${qs}`);
      setMovements(res.data.data);
      setMovPageMeta(res.data.pagination);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch stock movements'));
    } finally {
      setLoading(false);
    }
  }, [movFilters, movPage, showToast]);

  const fetchExchanges = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ page: excPage, limit: 25 });
      const res = await api.get(`/exchanges?${qs}`);
      setExchanges(res.data.data);
      setExcPageMeta(res.data.pagination);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch supplier exchanges'));
    } finally {
      setLoading(false);
    }
  }, [excPage, showToast]);

  useEffect(() => {
    if (tab === 'inventory') fetchInventory();
    else if (tab === 'movements') fetchMovements();
    else fetchExchanges();
  }, [tab, fetchInventory, fetchMovements, fetchExchanges]);

  const handleSort = (field: string) => {
    if (sortBy === field) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const handleManualAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdjust(true);
    try {
      await api.post('/inventory/adjust', {
        ...adjustForm,
        quantity: Number(adjustForm.quantity),
      });
      showToast('success', `Stock adjustment recorded for ${adjustForm.mySku}`);
      setAdjustOpen(false);
      fetchInventory();
      if (tab === 'movements') fetchMovements();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to adjust stock'));
    } finally {
      setSavingAdjust(false);
    }
  };

  const handleCreateExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExchange(true);
    try {
      await api.post('/exchanges', {
        exchangeDate: exchangeForm.exchangeDate,
        returnedMySku: exchangeForm.returnedMySku,
        returnedRate: Number(exchangeForm.returnedRate),
        receivedMySku: exchangeForm.receivedMySku,
        receivedRate: Number(exchangeForm.receivedRate),
        quantity: Number(exchangeForm.quantity),
        paymentStatus: exchangeForm.paymentStatus,
        paymentType: exchangeForm.paymentType,
        notes: exchangeForm.notes,
      });
      showToast(
        'success',
        `Exchanged ${exchangeForm.quantity} × ${exchangeForm.returnedMySku} for ${exchangeForm.receivedMySku}`
      );
      setExchangeOpen(false);
      fetchInventory();
      if (tab === 'exchanges') fetchExchanges();
      if (tab === 'movements') fetchMovements();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to process supplier exchange'));
    } finally {
      setSavingExchange(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Stock & Inventory Management</h1>
          <p className="text-sm text-slate-500">
            Real-time stock balances, manual adjustments, and complete movement audit trail
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              tab === 'inventory'
                ? downloadExportFile('/inventory/export', { ...invFilters, format: 'xlsx' }, 'inventory.xlsx')
                : downloadExportFile('/inventory/movements/export', { ...movFilters, format: 'xlsx' }, 'stock-movements.xlsx')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              tab === 'inventory'
                ? downloadExportFile('/inventory/export', { ...invFilters, format: 'csv' }, 'inventory.csv')
                : downloadExportFile('/inventory/movements/export', { ...movFilters, format: 'csv' }, 'stock-movements.csv')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={async () => {
              try {
                const res = await api.post('/inventory/reconcile');
                showToast('success', res.data.message);
                fetchInventory();
              } catch (err) {
                showToast('error', getApiErrorMessage(err, 'Failed to sync stock'));
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-4 h-4" /> Sync Stock
          </button>
          <button
            onClick={() => {
              setExchangeForm({
                exchangeDate: toInputDate(new Date()),
                returnedMySku: '',
                returnedRate: '0',
                receivedMySku: '',
                receivedRate: '0',
                quantity: '1',
                paymentStatus: 'Paid',
                paymentType: 'CASH',
                notes: '',
              });
              setExchangeOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs"
          >
            <ArrowLeftRight className="w-4 h-4" /> Supplier Exchange
          </button>
          <button
            onClick={() => {
              setAdjustForm({
                mySku: '',
                adjustmentType: 'Add Stock',
                quantity: '1',
                reason: '',
                date: toInputDate(new Date()),
                notes: '',
              });
              setAdjustOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Sliders className="w-4 h-4" /> Manual Adjustment
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Available Stock</p>
          <p className="text-lg font-bold text-emerald-600 mt-0.5">{summary.totalAvailable}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Reserved Stock</p>
          <p className="text-lg font-bold text-amber-600 mt-0.5">{summary.totalReserved}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Sold Qty</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{summary.totalSold}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Damaged Qty</p>
          <p className="text-lg font-bold text-rose-600 mt-0.5">{summary.totalDamaged}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Low / Out Stock</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">
            {summary.lowStockCount} / <span className="text-rose-600">{summary.outOfStockCount}</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Inventory Value</p>
          <p className="text-lg font-bold text-indigo-700 mt-0.5">{formatINR(summary.totalInventoryValue)}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => setTab('inventory')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
            tab === 'inventory'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Boxes className="w-4 h-4" /> Current Inventory
        </button>
        <button
          onClick={() => setTab('movements')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
            tab === 'movements'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <History className="w-4 h-4" /> Stock Movement History
        </button>
        <button
          onClick={() => setTab('exchanges')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold ${
            tab === 'exchanges'
              ? 'bg-slate-900 text-white'
              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" /> Supplier Exchanges
        </button>
      </div>

      {tab === 'inventory' ? (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                placeholder="Search SKU, Company..."
                value={invFilters.search}
                onChange={(e) => {
                  setInvFilters((f) => ({ ...f, search: e.target.value }));
                  setInvPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="MySKU"
                value={invFilters.mySku}
                onChange={(e) => {
                  setInvFilters((f) => ({ ...f, mySku: e.target.value }));
                  setInvPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={invFilters.companyName}
                onChange={(e) => {
                  setInvFilters((f) => ({ ...f, companyName: e.target.value }));
                  setInvPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="">All Companies</option>
                {companies.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={invFilters.stockFilter}
                onChange={(e) => {
                  setInvFilters((f) => ({ ...f, stockFilter: e.target.value }));
                  setInvPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="all">All Stock Levels</option>
                <option value="in_stock">In Stock</option>
                <option value="low_stock">Low Stock</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="has_damaged">Has Damaged Stock</option>
              </select>
              <input
                type="number"
                placeholder="Min Available"
                value={invFilters.minAvailable}
                onChange={(e) => {
                  setInvFilters((f) => ({ ...f, minAvailable: e.target.value }));
                  setInvPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                onClick={() => {
                  setInvFilters({ search: '', mySku: '', companyName: '', stockFilter: 'all', minAvailable: '', maxAvailable: '' });
                  setInvPage(1);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FilterX className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="px-4 py-3"><SortHeader label="MySKU" field="mySku" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>
                    <th className="px-4 py-3"><SortHeader label="Company" field="companyName" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} /></th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Company SKU</th>
                    <th className="px-4 py-3 text-right"><SortHeader label="Available" field="availableStock" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" /></th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Reserved</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Sold</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Returned</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Damaged</th>
                    <th className="px-4 py-3 text-right"><SortHeader label="Value (₹)" field="inventoryValue" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" /></th>
                    <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">Loading inventory...</td></tr>
                  ) : items.length === 0 ? (
                    <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-400">No inventory records match filters.</td></tr>
                  ) : (
                    items.map((r) => (
                      <tr key={r.mySku} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-indigo-700">{r.mySku}</td>
                        <td className="px-4 py-3 text-slate-800">{r.companyName}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.companySku}</td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900">{r.availableStock}</td>
                        <td className="px-4 py-3 text-right text-amber-700 font-medium">{r.reservedStock}</td>
                        <td className="px-4 py-3 text-right text-slate-700">{r.soldQuantity}</td>
                        <td className="px-4 py-3 text-right text-slate-700">{r.returnedQuantity}</td>
                        <td className="px-4 py-3 text-right text-rose-600 font-medium">{r.damagedQuantity}</td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(r.inventoryValue)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              r.stockStatus === 'In Stock'
                                ? 'bg-emerald-100 text-emerald-800'
                                : r.stockStatus === 'Low Stock'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {r.stockStatus}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination pagination={invPageMeta} onPageChange={setInvPage} />
          </div>
        </>
      ) : tab === 'movements' ? (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <input
                type="text"
                placeholder="Search SKU, Ref ID, Reason..."
                value={movFilters.search}
                onChange={(e) => {
                  setMovFilters((f) => ({ ...f, search: e.target.value }));
                  setMovPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                placeholder="MySKU"
                value={movFilters.mySku}
                onChange={(e) => {
                  setMovFilters((f) => ({ ...f, mySku: e.target.value }));
                  setMovPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={movFilters.movementType}
                onChange={(e) => {
                  setMovFilters((f) => ({ ...f, movementType: e.target.value }));
                  setMovPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="">All Movement Types</option>
                <option value="PURCHASE_IN">PURCHASE_IN</option>
                <option value="ORDER_RESERVE">ORDER_RESERVE</option>
                <option value="ORDER_DISPATCH">ORDER_DISPATCH</option>
                <option value="ORDER_CANCEL_RELEASE">ORDER_CANCEL_RELEASE</option>
                <option value="CUSTOMER_RETURN_IN">CUSTOMER_RETURN_IN</option>
                <option value="RTO_RETURN_IN">RTO_RETURN_IN</option>
                <option value="RETURN_DAMAGED">RETURN_DAMAGED</option>
                <option value="EXCHANGE_OUT">EXCHANGE_OUT</option>
                <option value="EXCHANGE_IN">EXCHANGE_IN</option>
                <option value="MANUAL_ADD">MANUAL_ADD</option>
                <option value="MANUAL_REMOVE">MANUAL_REMOVE</option>
                <option value="STOCK_CORRECTION">STOCK_CORRECTION</option>
                <option value="MANUAL_DAMAGED">MANUAL_DAMAGED</option>
                <option value="STOCK_TRANSFER">STOCK_TRANSFER</option>
              </select>
              <input
                type="date"
                value={movFilters.startDate}
                onChange={(e) => {
                  setMovFilters((f) => ({ ...f, startDate: e.target.value }));
                  setMovPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                type="date"
                value={movFilters.endDate}
                onChange={(e) => {
                  setMovFilters((f) => ({ ...f, endDate: e.target.value }));
                  setMovPage(1);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <button
                onClick={() => {
                  setMovFilters({ search: '', mySku: '', companyName: '', movementType: '', startDate: '', endDate: '' });
                  setMovPage(1);
                }}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <FilterX className="w-3.5 h-3.5" /> Clear
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">MySKU</th>
                    <th className="px-4 py-3">Movement Type</th>
                    <th className="px-4 py-3">Bucket</th>
                    <th className="px-4 py-3 text-right">Delta</th>
                    <th className="px-4 py-3 text-right">Prev → New</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Reason / Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {loading ? (
                    <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Loading movement history...</td></tr>
                  ) : movements.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">No stock movements recorded yet.</td></tr>
                  ) : (
                    movements.map((m) => (
                      <tr key={m._id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">{formatDate(m.movementDate)}</td>
                        <td className="px-4 py-3 font-semibold text-indigo-700">{m.mySku}</td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-800">{m.movementType}</td>
                        <td className="px-4 py-3 capitalize text-slate-600">{m.bucket}</td>
                        <td className={`px-4 py-3 text-right font-bold ${m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-700">
                          {m.previousBalance} → <strong>{m.newBalance}</strong>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-medium text-slate-800">{m.referenceType}</span>{' '}
                          <span className="font-mono text-slate-500">{m.referenceId}</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{m.reason || '—'}</div>
                          {m.notes && <div className="text-[11px] text-slate-400">{m.notes}</div>}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination pagination={movPageMeta} onPageChange={setMovPage} />
          </div>
        </>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                  <th className="px-4 py-3">Exchange ID</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">Returned SKU (Out)</th>
                  <th className="px-4 py-3">Received SKU (In)</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Price Difference</th>
                  <th className="px-4 py-3">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      Loading exchanges...
                    </td>
                  </tr>
                ) : exchanges.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      No supplier exchanges recorded yet. Click "Supplier Exchange" to swap sizes/SKUs.
                    </td>
                  </tr>
                ) : (
                  exchanges.map((ex) => (
                    <tr key={ex._id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-semibold text-indigo-700">{ex.exchangeId}</td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{formatDate(ex.exchangeDate)}</td>
                      <td className="px-4 py-3 text-slate-800 font-medium">{ex.companyName}</td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-rose-600">-{ex.returnedMySku}</span>{' '}
                        <span className="text-slate-400">({formatINR(ex.returnedRate)})</span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-emerald-600">+{ex.receivedMySku}</span>{' '}
                        <span className="text-slate-400">({formatINR(ex.receivedRate)})</span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold">{ex.quantity}</td>
                      <td className="px-4 py-3 text-right font-bold">
                        {ex.priceDifference > 0 ? (
                          <span className="text-amber-600">Pay {formatINR(ex.priceDifference)}</span>
                        ) : ex.priceDifference < 0 ? (
                          <span className="text-emerald-600">Credit {formatINR(Math.abs(ex.priceDifference))}</span>
                        ) : (
                          <span className="text-slate-500">₹0.00</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                          {ex.paymentStatus}
                        </span>
                        {ex.paymentType && ex.priceDifference !== 0 && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{ex.paymentType}</div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination pagination={excPageMeta} onPageChange={setExcPage} />
        </div>
      )}

      {/* Manual Adjustment Modal */}
      <Modal
        open={adjustOpen}
        onClose={() => setAdjustOpen(false)}
        title="Manual Stock Adjustment"
      >
        <form onSubmit={handleManualAdjust} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">MySKU *</label>
              <SearchableSelect
                required
                value={adjustForm.mySku}
                onChange={(val) => setAdjustForm((f) => ({ ...f, mySku: val }))}
                options={skus.map((s) => ({
                  value: s.mySku,
                  label: s.mySku,
                  subLabel: `Avail: ${s.availableStock ?? 0}`,
                }))}
                placeholder="Select MySKU..."
                searchPlaceholder="Search MySKU..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Adjustment Type *</label>
              <select
                value={adjustForm.adjustmentType}
                onChange={(e) =>
                  setAdjustForm((f) => ({
                    ...f,
                    adjustmentType: e.target.value as typeof adjustForm.adjustmentType,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Add Stock">Add Stock</option>
                <option value="Remove Stock">Remove Stock</option>
                <option value="Stock Correction">Stock Correction (Set Exact Count)</option>
                <option value="Damaged Stock">Damaged Stock (Move Available → Damaged)</option>
                <option value="Stock Transfer">Stock Transfer (Out)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {adjustForm.adjustmentType === 'Stock Correction' ? 'New Exact Available Quantity *' : 'Quantity *'}
              </label>
              <input
                type="number"
                min={adjustForm.adjustmentType === 'Stock Correction' ? 0 : 1}
                required
                value={adjustForm.quantity}
                onChange={(e) => setAdjustForm((f) => ({ ...f, quantity: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Date *</label>
              <input
                type="date"
                required
                value={adjustForm.date}
                onChange={(e) => setAdjustForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Reason *</label>
            <input
              required
              value={adjustForm.reason}
              onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))}
              placeholder="Physical stock count mismatch, warehouse damage, opening balance..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              value={adjustForm.notes}
              onChange={(e) => setAdjustForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjustOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingAdjust}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingAdjust ? 'Applying...' : 'Apply Adjustment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Exchange Modal */}
      <Modal
        open={exchangeOpen}
        onClose={() => setExchangeOpen(false)}
        title="Supplier Stock Exchange (Size / SKU Swap)"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateExchange} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Return to Supplier (Stock Out) *
              </label>
              <SearchableSelect
                required
                value={exchangeForm.returnedMySku}
                onChange={(val) => {
                  const prod = skus.find((s) => s.mySku === val);
                  setExchangeForm((f) => ({
                    ...f,
                    returnedMySku: val,
                    returnedRate: prod ? String(prod.finalPurchaseAmount ?? prod.purchaseRate) : '0',
                  }));
                }}
                options={skus.map((s) => ({
                  value: s.mySku,
                  label: s.mySku,
                  subLabel: `Avail: ${s.availableStock ?? 0}`,
                }))}
                placeholder="Select SKU returning..."
                searchPlaceholder="Search MySKU..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Returned Product Rate (₹) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={exchangeForm.returnedRate}
                onChange={(e) => setExchangeForm((f) => ({ ...f, returnedRate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Receive from Supplier (Stock In) *
              </label>
              <SearchableSelect
                required
                value={exchangeForm.receivedMySku}
                onChange={(val) => {
                  const prod = skus.find((s) => s.mySku === val);
                  setExchangeForm((f) => ({
                    ...f,
                    receivedMySku: val,
                    receivedRate: prod ? String(prod.finalPurchaseAmount ?? prod.purchaseRate) : '0',
                  }));
                }}
                options={skus.map((s) => ({
                  value: s.mySku,
                  label: s.mySku,
                  subLabel: `Avail: ${s.availableStock ?? 0}`,
                }))}
                placeholder="Select SKU receiving..."
                searchPlaceholder="Search MySKU..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Received Product Rate (₹) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={exchangeForm.receivedRate}
                onChange={(e) => setExchangeForm((f) => ({ ...f, receivedRate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity *</label>
              <input
                type="number"
                min="1"
                required
                value={exchangeForm.quantity}
                onChange={(e) => setExchangeForm((f) => ({ ...f, quantity: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Exchange Date *</label>
              <input
                type="date"
                required
                value={exchangeForm.exchangeDate}
                onChange={(e) => setExchangeForm((f) => ({ ...f, exchangeDate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Status</label>
              <select
                value={exchangeForm.paymentStatus}
                onChange={(e) =>
                  setExchangeForm((f) => ({
                    ...f,
                    paymentStatus: e.target.value as 'Paid' | 'Pending' | 'Settled',
                  }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Paid">Paid</option>
                <option value="Pending">Pending</option>
                <option value="Settled">Settled</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Type</label>
              <select
                value={exchangeForm.paymentType}
                onChange={(e) =>
                  setExchangeForm((f) => ({
                    ...f,
                    paymentType: e.target.value as 'GPay' | 'PhonePay' | 'Checque' | 'RTGS' | 'CASH',
                  }))
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="GPay">GPay</option>
                <option value="PhonePay">PhonePay</option>
                <option value="Checque">Checque</option>
                <option value="RTGS">RTGS</option>
                <option value="CASH">CASH</option>
              </select>
            </div>
          </div>

          {(() => {
            const diff =
              (Number(exchangeForm.receivedRate || 0) - Number(exchangeForm.returnedRate || 0)) *
              Number(exchangeForm.quantity || 1);
            return (
              <div
                className={`rounded-xl border p-3 text-xs flex items-center justify-between ${
                  diff > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : diff < 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <span className="font-semibold">
                  {diff > 0
                    ? 'Net Difference to Pay Supplier:'
                    : diff < 0
                    ? 'Net Credit / Refund from Supplier:'
                    : 'Even Exchange (No Price Difference):'}
                </span>
                <span className="text-base font-bold">{formatINR(Math.abs(diff))}</span>
              </div>
            );
          })()}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              value={exchangeForm.notes}
              onChange={(e) => setExchangeForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Size M returned for Size S..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setExchangeOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingExchange}
              className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingExchange ? 'Processing...' : 'Confirm Exchange'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
