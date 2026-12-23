import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Trash2,
  Download,
  Upload,
  FilterX,
  CreditCard,
  CheckCircle2,
} from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { Purchase, Product, PaginationMeta } from '../types';
import { formatINR, formatDate, toInputDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination, SortHeader } from '../components/UIHelpers';
import { SearchableSelect } from '../components/SearchableSelect';
import { GstComboInput } from '../components/GstComboInput';

interface PurchaseLineDraft {
  mySku: string;
  companySku: string;
  companyName: string;
  purchaseRate: string;
  igstPercent: string;
  sgstPercent: string;
  quantity: string;
}

export function PurchasesPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [skus, setSkus] = useState<Product[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [summary, setSummary] = useState({
    totalPurchases: 0,
    totalUnits: 0,
    totalPurchaseAmount: 0,
    totalPaidAmount: 0,
    totalPendingAmount: 0,
  });
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    search: searchParams.get('search') || '',
    purchaseId: '',
    startDate: '',
    endDate: '',
    companyName: '',
    mySku: '',
    paymentStatus: '',
  });
  const [sortBy, setSortBy] = useState('purchaseDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  // Create Purchase Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState(toInputDate(new Date()));
  const [companyName, setCompanyName] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'Pending' | 'Paid' | 'Partial'>('Pending');
  const [paymentType, setPaymentType] = useState<'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH'>('CASH');
  const [paidAmount, setPaidAmount] = useState('0');
  const [receiptStatus, setReceiptStatus] = useState<'Received' | 'Draft'>('Received');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([
    { mySku: '', companySku: '', companyName: '', purchaseRate: '0', igstPercent: '0', sgstPercent: '0', quantity: '1' },
  ]);
  const [saving, setSaving] = useState(false);

  // Payment update modal
  const [paymentTarget, setPaymentTarget] = useState<Purchase | null>(null);
  const [editPayStatus, setEditPayStatus] = useState<'Pending' | 'Paid' | 'Partial'>('Paid');
  const [editPayType, setEditPayType] = useState<'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH'>('CASH');
  const [editPaidAmt, setEditPaidAmt] = useState('0');

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setFilters((f) => ({ ...f, search: q }));
  }, [searchParams]);

  const fetchPurchases = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...filters, sortBy, sortOrder, page, limit: 25 });
      const [purRes, skuRes] = await Promise.all([
        api.get(`/purchases?${qs}`),
        api.get('/products/all-skus'),
      ]);
      setPurchases(purRes.data.data);
      setPagination(purRes.data.pagination);
      setSummary(purRes.data.summary);
      setCompanies(purRes.data.companies || []);
      setSkus(skuRes.data.data || []);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch purchases'));
    } finally {
      setLoading(false);
    }
  }, [filters, sortBy, sortOrder, page, showToast]);

  useEffect(() => {
    fetchPurchases();
  }, [fetchPurchases]);

  const handleSort = (field: string) => {
    if (sortBy === field) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const handleLineSkuChange = (index: number, mySku: string) => {
    const prod = skus.find((s) => s.mySku === mySku);
    setLines((prev) =>
      prev.map((l, i) =>
        i === index
          ? {
              ...l,
              mySku,
              companySku: prod?.companySku || '',
              companyName: prod?.companyName || '',
              purchaseRate: prod ? String(prod.purchaseRate) : '0',
              igstPercent: prod ? String(prod.igstPercent ?? 0) : '0',
              sgstPercent: prod ? String(prod.sgstPercent ?? 0) : '0',
            }
          : l
      )
    );
    if (prod && !companyName) {
      setCompanyName(prod.companyName);
    }
  };

  const getLineUnitFinal = (l: PurchaseLineDraft) => {
    const rate = Number(l.purchaseRate || 0);
    const igst = Number(l.igstPercent || 0);
    const sgst = Number(l.sgstPercent || 0);
    return rate * (1 + (igst + sgst) / 100);
  };

  const draftTotal = lines.reduce(
    (sum, l) => sum + getLineUnitFinal(l) * Number(l.quantity || 0),
    0
  );

  const openNewPurchase = () => {
    setPurchaseDate(toInputDate(new Date()));
    setCompanyName('');
    setPaymentStatus('Pending');
    setPaymentType('CASH');
    setPaidAmount('0');
    setReceiptStatus('Received');
    setNotes('');
    setLines([{ mySku: '', companySku: '', companyName: '', purchaseRate: '0', igstPercent: '0', sgstPercent: '0', quantity: '1' }]);
    setModalOpen(true);
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.some((l) => !l.mySku || Number(l.quantity) < 1)) {
      showToast('error', 'Please select valid MySKU and quantity >= 1 for every row');
      return;
    }
    setSaving(true);
    try {
      await api.post('/purchases', {
        purchaseDate,
        companyName: companyName.trim(),
        paymentStatus,
        paymentType,
        paidAmount: paymentStatus === 'Partial' ? Number(paidAmount) : undefined,
        status: receiptStatus,
        notes,
        items: lines.map((l) => ({
          mySku: l.mySku,
          quantity: Number(l.quantity),
          purchaseRate: Number(l.purchaseRate),
          igstPercent: Number(l.igstPercent || 0),
          sgstPercent: Number(l.sgstPercent || 0),
        })),
      });
      showToast(
        'success',
        receiptStatus === 'Received'
          ? 'Purchase recorded and stock added to inventory'
          : 'Draft purchase saved'
      );
      setModalOpen(false);
      fetchPurchases();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to create purchase'));
    } finally {
      setSaving(false);
    }
  };

  const handleReceiveDraft = async (p: Purchase) => {
    try {
      await api.post(`/purchases/${p._id}/receive`);
      showToast('success', `Purchase ${p.purchaseId} received and stock updated`);
      fetchPurchases();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to receive purchase'));
    }
  };

  const handleUpdatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTarget) return;
    try {
      await api.patch(`/purchases/${paymentTarget._id}/payment`, {
        paymentStatus: editPayStatus,
        paymentType: editPayType,
        paidAmount: editPayStatus === 'Partial' ? Number(editPaidAmt) : undefined,
      });
      showToast('success', `Payment status updated for ${paymentTarget.purchaseId}`);
      setPaymentTarget(null);
      fetchPurchases();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to update payment'));
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await api.post('/purchases/import', fd);
      showToast('success', res.data.message);
      setImportOpen(false);
      setImportFile(null);
      fetchPurchases();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Import failed'));
    } finally {
      setImporting(false);
    }
  };

  const clearFilters = () => {
    setFilters({
      search: '',
      purchaseId: '',
      startDate: '',
      endDate: '',
      companyName: '',
      mySku: '',
      paymentStatus: '',
    });
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Purchase Management</h1>
          <p className="text-sm text-slate-500">
            Record wholesaler purchases, multi-SKU bills, supplier payments & automatic stock additions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Upload className="w-4 h-4" /> Import Excel/CSV
          </button>
          <button
            onClick={() =>
              downloadExportFile('/purchases/export', { ...filters, format: 'xlsx' }, 'purchases.xlsx')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              downloadExportFile('/purchases/export', { ...filters, format: 'csv' }, 'purchases.csv')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={openNewPurchase}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" /> New Purchase
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Purchases / Units</p>
          <p className="text-xl font-bold text-slate-900 mt-1">
            {summary.totalPurchases} <span className="text-sm font-normal text-slate-500">({summary.totalUnits} units)</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Purchase Amount</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{formatINR(summary.totalPurchaseAmount)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Paid</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{formatINR(summary.totalPaidAmount)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Pending Payables</p>
          <p className="text-xl font-bold text-amber-600 mt-1">{formatINR(summary.totalPendingAmount)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <input
            type="text"
            placeholder="Search ID, Company, SKU..."
            value={filters.search}
            onChange={(e) => {
              setFilters((f) => ({ ...f, search: e.target.value }));
              setPage(1);
            }}
            className="xl:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            placeholder="Purchase ID"
            value={filters.purchaseId}
            onChange={(e) => {
              setFilters((f) => ({ ...f, purchaseId: e.target.value }));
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
            value={filters.paymentStatus}
            onChange={(e) => {
              setFilters((f) => ({ ...f, paymentStatus: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Payments</option>
            <option value="Paid">Paid</option>
            <option value="Pending">Pending</option>
            <option value="Partial">Partial</option>
          </select>
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => {
              setFilters((f) => ({ ...f, startDate: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <div className="flex gap-2">
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => {
                setFilters((f) => ({ ...f, endDate: e.target.value }));
                setPage(1);
              }}
              className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              onClick={clearFilters}
              title="Clear All"
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
            >
              <FilterX className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-4 py-3">
                  <SortHeader label="Purchase ID" field="purchaseId" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3">
                  <SortHeader label="Date" field="purchaseDate" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3">
                  <SortHeader label="Company" field="companyName" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Items (MySKU × Qty @ Rate)</th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Total Amount" field="totalPurchaseAmount" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Payment</th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Stock Status</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Loading purchases...
                  </td>
                </tr>
              ) : purchases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    No purchase entries yet.
                  </td>
                </tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p._id} className="hover:bg-slate-50/70 align-top">
                    <td className="px-4 py-3 font-semibold text-indigo-700">{p.purchaseId}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{formatDate(p.purchaseDate)}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{p.companyName}</td>
                    <td className="px-4 py-3">
                      <div className="space-y-1">
                        {p.items.map((it, idx) => (
                          <div key={idx} className="text-xs text-slate-700">
                            <span className="font-semibold text-slate-900">{it.mySku}</span> ({it.companySku}) —{' '}
                            {it.quantity} × {formatINR(it.purchaseRate)} ={' '}
                            <span className="font-medium">{formatINR(it.lineTotal)}</span>
                          </div>
                        ))}
                      </div>
                      {p.notes && <div className="text-[11px] text-slate-400 mt-1">Note: {p.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">{formatINR(p.totalPurchaseAmount)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          p.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : p.paymentStatus === 'Partial'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {p.paymentStatus}
                      </span>
                      {p.paymentType && (
                        <div className="text-[11px] font-medium text-slate-600 mt-0.5">{p.paymentType}</div>
                      )}
                      {p.paymentStatus === 'Partial' && (
                        <div className="text-[11px] text-slate-500 mt-0.5">Paid: {formatINR(p.paidAmount)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          p.status === 'Received'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => {
                            setPaymentTarget(p);
                            setEditPayStatus(p.paymentStatus);
                            setEditPayType(
                              (p.paymentType as 'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH') || 'CASH'
                            );
                            setEditPaidAmt(String(p.paidAmount));
                          }}
                          title="Update Payment"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        {p.status === 'Draft' && (
                          <button
                            onClick={() => handleReceiveDraft(p)}
                            title="Confirm & Receive into Stock"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Receive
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

      {/* New Purchase Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Supplier Purchase"
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Date *</label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Wholesaler Name *</label>
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Auto-filled from SKU or enter supplier"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Inventory Receipt Status</label>
              <select
                value={receiptStatus}
                onChange={(e) => setReceiptStatus(e.target.value as 'Received' | 'Draft')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Received">Received (Add Stock Now)</option>
                <option value="Draft">Draft (Pending Receipt)</option>
              </select>
            </div>
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700 uppercase">Purchase Line Items</label>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { mySku: '', companySku: '', companyName: '', purchaseRate: '0', igstPercent: '0', sgstPercent: '0', quantity: '1' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <Plus className="w-3.5 h-3.5" /> Add Product Row
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-visible">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 min-w-[180px]">MySKU *</th>
                    <th className="px-3 py-2">Company SKU</th>
                    <th className="px-3 py-2">Rate (₹) *</th>
                    <th className="px-3 py-2">IGST (%)</th>
                    <th className="px-3 py-2">SGST (%)</th>
                    <th className="px-3 py-2">Qty *</th>
                    <th className="px-3 py-2 text-right">Final / Unit</th>
                    <th className="px-3 py-2 text-right">Line Total</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((line, idx) => {
                    const unitFinal = getLineUnitFinal(line);
                    return (
                      <tr key={idx}>
                        <td className="p-2">
                          <SearchableSelect
                            required
                            value={line.mySku}
                            onChange={(val) => handleLineSkuChange(idx, val)}
                            options={skus.map((s) => ({
                              value: s.mySku,
                              label: s.mySku,
                            }))}
                            placeholder="Select MySKU..."
                            searchPlaceholder="Search MySKU..."
                          />
                        </td>
                        <td className="p-2 font-mono text-slate-600">{line.companySku || '—'}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={line.purchaseRate}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, purchaseRate: e.target.value } : l))
                              )
                            }
                            className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          />
                        </td>
                        <td className="p-2">
                          <GstComboInput
                            value={line.igstPercent}
                            onChange={(val) =>
                              setLines((prev) =>
                                prev.map((l, i) =>
                                  i === idx ? { ...l, igstPercent: val, sgstPercent: val } : l
                                )
                              )
                            }
                            className="w-24"
                          />
                        </td>
                        <td className="p-2">
                          <GstComboInput
                            value={line.sgstPercent}
                            onChange={(val) =>
                              setLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, sgstPercent: val } : l))
                              )
                            }
                            className="w-24"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="1"
                            required
                            value={line.quantity}
                            onChange={(e) =>
                              setLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l))
                              )
                            }
                            className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          />
                        </td>
                        <td className="p-2 text-right font-medium text-slate-700">
                          {formatINR(unitFinal)}
                        </td>
                        <td className="p-2 text-right font-semibold text-slate-900">
                          {formatINR(unitFinal * Number(line.quantity || 0))}
                        </td>
                        <td className="p-2 text-right">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-rose-500 hover:text-rose-700 p-1"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as 'Pending' | 'Paid' | 'Partial')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
                <option value="Partial">Partial</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Type</label>
              <select
                value={paymentType}
                onChange={(e) =>
                  setPaymentType(e.target.value as 'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH')
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="GPay">GPay</option>
                <option value="PhonePay">PhonePay</option>
                <option value="cheque">cheque</option>
                <option value="RTGS">RTGS</option>
                <option value="CASH">CASH</option>
              </select>
            </div>
            {paymentStatus === 'Partial' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Paid Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={draftTotal}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}
            <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 text-right sm:col-start-4">
              <div className="text-xs text-slate-500">Total Purchase Amount</div>
              <div className="text-lg font-bold text-slate-900">{formatINR(draftTotal)}</div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Invoice no, transport details..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Purchase'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title={`Update Payment — ${paymentTarget?.purchaseId}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleUpdatePayment} className="space-y-4">
          <div className="text-sm text-slate-600">
            Total Purchase Amount:{' '}
            <strong className="text-slate-900">{formatINR(paymentTarget?.totalPurchaseAmount)}</strong>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Status</label>
            <select
              value={editPayStatus}
              onChange={(e) => setEditPayStatus(e.target.value as 'Pending' | 'Paid' | 'Partial')}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="Pending">Pending</option>
              <option value="Partial">Partial</option>
              <option value="Paid">Paid</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Type</label>
            <select
              value={editPayType}
              onChange={(e) =>
                setEditPayType(e.target.value as 'GPay' | 'PhonePay' | 'cheque' | 'RTGS' | 'CASH')
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="GPay">GPay</option>
              <option value="PhonePay">PhonePay</option>
              <option value="cheque">cheque</option>
              <option value="RTGS">RTGS</option>
              <option value="CASH">CASH</option>
            </select>
          </div>
          {editPayStatus === 'Partial' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Paid Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={editPaidAmt}
                onChange={(e) => setEditPaidAmt(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPaymentTarget(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Update Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Modal */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import Purchases (Excel / CSV)">
        <form onSubmit={handleImport} className="space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Expected Columns:</p>
            <p>
              <code>MySKU</code>, <code>Quantity</code>, optional <code>Purchase Rate</code>,{' '}
              <code>Purchase Date</code>, <code>Payment Status</code>, <code>Purchase ID</code>,{' '}
              <code>Notes</code>.
            </p>
          </div>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            required
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-indigo-700"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing || !importFile}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {importing ? 'Importing...' : 'Upload & Import'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
