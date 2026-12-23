import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Download,
  Pencil,
  Trash2,
  Eye,
  FilterX,
  Building2,
} from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { Company, CompanyPurchasedItem, Purchase, PaginationMeta } from '../types';
import { formatINR, formatDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination, SortHeader } from '../components/UIHelpers';

const emptyForm = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  gstNumber: '',
  notes: '',
};

interface CompanyDetailPayload {
  company: Company;
  summary: {
    totalProducts: number;
    totalPurchases: number;
    totalStockPurchased: number;
    draftStockUnits: number;
    totalPurchaseAmount: number;
    totalPaidAmount: number;
    totalPendingAmount: number;
  };
  purchasedItems: CompanyPurchasedItem[];
  purchases: Purchase[];
}

export function CompaniesPage() {
  const { showToast } = useToast();

  const [companies, setCompanies] = useState<Company[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [summary, setSummary] = useState({
    totalCompanies: 0,
    totalStockPurchased: 0,
    totalPurchaseAmount: 0,
    totalPaidAmount: 0,
    totalPendingAmount: 0,
  });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'has_pending' | 'fully_paid'>('all');
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<CompanyDetailPayload | null>(null);

  const fetchCompanies = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ search, paymentFilter, sortBy, sortOrder, page, limit: 25 });
      const res = await api.get(`/companies?${qs}`);
      setCompanies(res.data.data);
      setPagination(res.data.pagination);
      setSummary(res.data.summary);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch companies'));
    } finally {
      setLoading(false);
    }
  }, [search, paymentFilter, sortBy, sortOrder, page, showToast]);

  useEffect(() => {
    fetchCompanies();
  }, [fetchCompanies]);

  const handleSort = (field: string) => {
    if (sortBy === field) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (c: Company) => {
    setEditing(c);
    setForm({
      name: c.name,
      contactPerson: c.contactPerson || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      gstNumber: c.gstNumber || '',
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const openDetail = async (c: Company) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const res = await api.get(`/companies/${c._id}`);
      setDetailData(res.data.data);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to load company ledger'));
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/companies/${editing._id}`, form);
        showToast('success', `Company '${form.name}' updated`);
      } else {
        await api.post('/companies', form);
        showToast('success', `Company '${form.name}' added`);
      }
      setModalOpen(false);
      fetchCompanies();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to save company'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (c: Company) => {
    if (!window.confirm(`Delete company '${c.name}'?`)) return;
    try {
      await api.delete(`/companies/${c._id}`);
      showToast('success', `Company '${c.name}' deleted`);
      fetchCompanies();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Cannot delete company'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Companies & Suppliers</h1>
          <p className="text-sm text-slate-500">
            Manage supplier companies, track stock purchased, items bought, paid amounts & pending payables
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              downloadExportFile('/companies/export', { search, format: 'xlsx' }, 'companies-ledger.xlsx')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              downloadExportFile('/companies/export', { search, format: 'csv' }, 'companies-ledger.csv')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" /> Add Company
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Companies</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{summary.totalCompanies}</p>
          </div>
          <Building2 className="w-7 h-7 text-indigo-500/80" />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Stock Purchased</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{summary.totalStockPurchased} units</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Purchase Value</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{formatINR(summary.totalPurchaseAmount)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Paid Until Now</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{formatINR(summary.totalPaidAmount)}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Pending to Pay</p>
          <p className="text-xl font-bold text-amber-600 mt-1">{formatINR(summary.totalPendingAmount)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            placeholder="Search company name, contact, phone, GST..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value as typeof paymentFilter);
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="all">All Payment Statuses</option>
            <option value="has_pending">Has Pending Payment</option>
            <option value="fully_paid">Fully Paid</option>
          </select>
          <button
            onClick={() => {
              setSearch('');
              setPaymentFilter('all');
              setPage(1);
            }}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FilterX className="w-3.5 h-3.5" /> Clear Filters
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-4 py-3">
                  <SortHeader label="Company Name" field="name" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Contact</th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="SKUs" field="totalProducts" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Stock Purchased" field="totalStockPurchased" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Items Purchased</th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Total Purchase" field="totalPurchaseAmount" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Paid Until Now" field="totalPaidAmount" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Pending to Pay" field="totalPendingAmount" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    Loading companies...
                  </td>
                </tr>
              ) : companies.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No companies added yet. Click "Add Company" to create your first supplier.
                  </td>
                </tr>
              ) : (
                companies.map((c) => (
                  <tr key={c._id} className="hover:bg-slate-50/70 align-top">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => openDetail(c)}
                        className="font-semibold text-indigo-700 hover:underline text-left"
                      >
                        {c.name}
                      </button>
                      {c.gstNumber && (
                        <div className="text-[11px] font-mono text-slate-400">GST: {c.gstNumber}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{c.contactPerson || '—'}</div>
                      {c.phone && <div className="text-slate-400">{c.phone}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">{c.totalProducts ?? 0}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">
                      {c.totalStockPurchased ?? 0}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-xs">
                      {c.purchasedItems && c.purchasedItems.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {c.purchasedItems.slice(0, 4).map((it) => (
                            <span
                              key={it.mySku}
                              className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                            >
                              {it.mySku} ({it.totalQuantity})
                            </span>
                          ))}
                          {c.purchasedItems.length > 4 && (
                            <span className="text-[11px] text-indigo-600 font-medium">
                              +{c.purchasedItems.length - 4} more
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">No purchases yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">
                      {formatINR(c.totalPurchaseAmount ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-600">
                      {formatINR(c.totalPaidAmount ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">
                      <span
                        className={
                          (c.totalPendingAmount ?? 0) > 0 ? 'text-amber-600' : 'text-slate-400'
                        }
                      >
                        {formatINR(c.totalPendingAmount ?? 0)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openDetail(c)}
                          title="View Company Ledger"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => openEdit(c)}
                          title="Edit Company"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(c)}
                          title="Delete Company"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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

      {/* Add / Edit Company Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Company — ${editing.name}` : 'Add New Supplier Company'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. ABC Fashion"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Person</label>
              <input
                value={form.contactPerson}
                onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))}
                placeholder="Owner / Manager name"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="sales@company.com"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">GST Number</label>
              <input
                value={form.gstNumber}
                onChange={(e) => setForm((f) => ({ ...f, gstNumber: e.target.value.toUpperCase() }))}
                placeholder="27AABCU9603R1ZM"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Wholesale market address"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <input
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Payment terms, bank details..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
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
              {saving ? 'Saving...' : editing ? 'Update Company' : 'Add Company'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Company Ledger Detail Modal */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={detailData ? `Company Ledger — ${detailData.company.name}` : 'Company Ledger'}
        maxWidth="max-w-4xl"
      >
        {detailLoading || !detailData ? (
          <div className="py-10 text-center text-slate-400">Loading company details...</div>
        ) : (
          <div className="space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[11px] text-slate-500">Stock Purchased</div>
                <div className="text-lg font-bold text-slate-900">
                  {detailData.summary.totalStockPurchased} units
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="text-[11px] text-slate-500">Total Purchase Amount</div>
                <div className="text-lg font-bold text-slate-900">
                  {formatINR(detailData.summary.totalPurchaseAmount)}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <div className="text-[11px] text-emerald-700">Paid Until Now</div>
                <div className="text-lg font-bold text-emerald-700">
                  {formatINR(detailData.summary.totalPaidAmount)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                <div className="text-[11px] text-amber-700">Pending to Pay</div>
                <div className="text-lg font-bold text-amber-700">
                  {formatINR(detailData.summary.totalPendingAmount)}
                </div>
              </div>
            </div>

            {/* Items Purchased */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                Items Purchased from {detailData.company.name}
              </h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">MySKU</th>
                      <th className="px-3 py-2">Company SKU</th>
                      <th className="px-3 py-2 text-right">Qty Purchased</th>
                      <th className="px-3 py-2 text-right">Last Rate</th>
                      <th className="px-3 py-2 text-right">Total Spend</th>
                      <th className="px-3 py-2 text-right">Current Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailData.purchasedItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                          No items purchased from this company yet.
                        </td>
                      </tr>
                    ) : (
                      detailData.purchasedItems.map((it) => (
                        <tr key={it.mySku}>
                          <td className="px-3 py-2 font-semibold text-indigo-700">{it.mySku}</td>
                          <td className="px-3 py-2 font-mono text-slate-600">{it.companySku}</td>
                          <td className="px-3 py-2 text-right font-bold">{it.totalQuantity}</td>
                          <td className="px-3 py-2 text-right">{formatINR(it.lastRate)}</td>
                          <td className="px-3 py-2 text-right font-semibold">{formatINR(it.totalSpend)}</td>
                          <td className="px-3 py-2 text-right">{it.availableStock}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Purchase History */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                Purchase Bills & Payment History ({detailData.purchases.length})
              </h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Purchase ID</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Items</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Paid</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailData.purchases.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                          No purchase bills recorded.
                        </td>
                      </tr>
                    ) : (
                      detailData.purchases.map((p) => (
                        <tr key={p._id}>
                          <td className="px-3 py-2 font-semibold text-indigo-700">{p.purchaseId}</td>
                          <td className="px-3 py-2 text-slate-600">{formatDate(p.purchaseDate)}</td>
                          <td className="px-3 py-2">
                            {p.items.map((i) => `${i.mySku} × ${i.quantity}`).join(', ')}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatINR(p.totalPurchaseAmount)}
                          </td>
                          <td className="px-3 py-2 text-right text-emerald-700">
                            {formatINR(
                              p.paymentStatus === 'Paid'
                                ? p.totalPurchaseAmount
                                : p.paymentStatus === 'Pending'
                                ? 0
                                : p.paidAmount
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                p.paymentStatus === 'Paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : p.paymentStatus === 'Partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {p.paymentStatus}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
