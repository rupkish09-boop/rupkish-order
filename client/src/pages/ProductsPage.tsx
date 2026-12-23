import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Download,
  Upload,
  Pencil,
  Trash2,
  FilterX,
  Package,
} from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { Product, PaginationMeta } from '../types';
import { formatINR, formatDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination, SortHeader } from '../components/UIHelpers';
import { SearchableSelect } from '../components/SearchableSelect';
import { GstComboInput } from '../components/GstComboInput';

const emptyForm = {
  mySku: '',
  companyName: '',
  companySku: '',
  purchaseRate: '',
  igstPercent: '0',
  sgstPercent: '0',
  sellingPrice: '',
  productName: '',
  category: '',
  lowStockThreshold: '5',
};

export function ProductsPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [products, setProducts] = useState<Product[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [companyOptions, setCompanyOptions] = useState<Array<{ _id: string; name: string }>>([]);
  const [quickCompanyOpen, setQuickCompanyOpen] = useState(false);
  const [quickCompanyName, setQuickCompanyName] = useState('');
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [stats, setStats] = useState({ totalProducts: 0, totalCompanies: 0, avgMargin: 0 });
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    search: searchParams.get('search') || '',
    mySku: '',
    companyName: '',
    companySku: '',
    minPurchaseRate: '',
    maxPurchaseRate: '',
    minSellingPrice: '',
    maxSellingPrice: '',
  });
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setFilters((f) => ({ ...f, search: q }));
  }, [searchParams]);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...filters, sortBy, sortOrder, page, limit: 25 });
      const [res, compRes] = await Promise.all([
        api.get(`/products?${qs}`),
        api.get('/companies/all'),
      ]);
      setProducts(res.data.data);
      setPagination(res.data.pagination);
      setStats(res.data.stats);
      setCompanies(res.data.companies || []);
      setCompanyOptions(compRes.data.data || []);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch products'));
    } finally {
      setLoading(false);
    }
  }, [filters, sortBy, sortOrder, page, showToast]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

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

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      mySku: p.mySku,
      companyName: p.companyName,
      companySku: p.companySku,
      purchaseRate: String(p.purchaseRate),
      igstPercent: String(p.igstPercent ?? 0),
      sgstPercent: String(p.sgstPercent ?? 0),
      sellingPrice: String(p.sellingPrice),
      productName: p.productName || '',
      category: p.category || '',
      lowStockThreshold: String(p.lowStockThreshold ?? 5),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        mySku: form.mySku.trim().toUpperCase(),
        companyName: form.companyName.trim(),
        companySku: form.companySku.trim(),
        purchaseRate: Number(form.purchaseRate),
        igstPercent: Number(form.igstPercent || 0),
        sgstPercent: Number(form.sgstPercent || 0),
        sellingPrice: Number(form.sellingPrice),
        productName: form.productName.trim(),
        category: form.category.trim(),
        lowStockThreshold: Number(form.lowStockThreshold || 5),
      };
      if (editing) {
        await api.put(`/products/${editing._id}`, payload);
        showToast('success', `Product ${payload.mySku} updated (historical orders preserved)`);
      } else {
        await api.post('/products', payload);
        showToast('success', `Product ${payload.mySku} added to Product Master`);
      }
      setModalOpen(false);
      fetchProducts();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to save product'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Product) => {
    if (!window.confirm(`Delete product '${p.mySku}'?`)) return;
    try {
      await api.delete(`/products/${p._id}`);
      showToast('success', `Product '${p.mySku}' deleted`);
      fetchProducts();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Cannot delete product'));
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      const res = await api.post('/products/import', fd);
      showToast('success', res.data.message);
      setImportOpen(false);
      setImportFile(null);
      fetchProducts();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Import failed'));
    } finally {
      setImporting(false);
    }
  };

  const clearFilters = () => {
    setFilters({
      search: '',
      mySku: '',
      companyName: '',
      companySku: '',
      minPurchaseRate: '',
      maxPurchaseRate: '',
      minSellingPrice: '',
      maxSellingPrice: '',
    });
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Product Master</h1>
          <p className="text-sm text-slate-500">
            Central SKU catalog mapping internal MySKU to supplier Company SKU and master rates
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
              downloadExportFile('/products/export', { ...filters, format: 'xlsx' }, 'product-master.xlsx')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              downloadExportFile('/products/export', { ...filters, format: 'csv' }, 'product-master.csv')
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shadow-xs"
          >
            <Plus className="w-4 h-4" /> Add Product
          </button>
        </div>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">Total Products</p>
            <p className="text-xl font-bold text-slate-900 mt-1">{stats.totalProducts}</p>
          </div>
          <Package className="w-8 h-8 text-indigo-500/80" />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Supplier Companies</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{stats.totalCompanies}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Avg Master Margin (Before Fees)</p>
          <p className="text-xl font-bold text-emerald-600 mt-1">{formatINR(stats.avgMargin)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <input
            type="text"
            placeholder="Search MySKU, Company..."
            value={filters.search}
            onChange={(e) => {
              setFilters((f) => ({ ...f, search: e.target.value }));
              setPage(1);
            }}
            className="xl:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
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
          <input
            type="text"
            placeholder="Company SKU"
            value={filters.companySku}
            onChange={(e) => {
              setFilters((f) => ({ ...f, companySku: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="number"
            placeholder="Min Rate ₹"
            value={filters.minPurchaseRate}
            onChange={(e) => {
              setFilters((f) => ({ ...f, minPurchaseRate: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="number"
            placeholder="Max Price ₹"
            value={filters.maxSellingPrice}
            onChange={(e) => {
              setFilters((f) => ({ ...f, maxSellingPrice: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            onClick={clearFilters}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FilterX className="w-3.5 h-3.5" /> Clear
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
                  <SortHeader label="MySKU" field="mySku" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3">
                  <SortHeader label="Company Name" field="companyName" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3">
                  <SortHeader label="Company SKU" field="companySku" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Product / Category</th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Purchase Rate" field="purchaseRate" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-right">
                  <SortHeader label="Selling Price" field="sellingPrice" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSort} align="right" />
                </th>
                <th className="px-4 py-3 text-xs font-semibold text-slate-600 uppercase">Updated</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-slate-600 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Loading products...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    No products found. Click "Add Product" to create your first SKU.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-indigo-700">{p.mySku}</td>
                    <td className="px-4 py-3 text-slate-800">{p.companyName}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.companySku}</td>
                    <td className="px-4 py-3">
                      <div className="text-slate-900 font-medium">{p.productName || '—'}</div>
                      {p.category && <div className="text-xs text-slate-400">{p.category}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">
                      <div>{formatINR(p.purchaseRate)}</div>
                      {(p.igstPercent > 0 || p.sgstPercent > 0) && (
                        <div className="text-[11px] text-slate-500">
                          +{p.igstPercent}%+{p.sgstPercent}% ={' '}
                          <strong className="text-slate-700">{formatINR(p.finalPurchaseAmount)}</strong>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatINR(p.sellingPrice)}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDate(p.updatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openEdit(p)}
                          title="Edit"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-indigo-600"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(p)}
                          title="Delete"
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

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Product — ${editing.mySku}` : 'Add New Product'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">MySKU (Unique) *</label>
              <input
                required
                value={form.mySku}
                onChange={(e) => setForm((f) => ({ ...f, mySku: e.target.value.toUpperCase() }))}
                placeholder="e.g. SHIRT001"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Company Name *</label>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCompanyName('');
                    setQuickCompanyOpen(true);
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:underline"
                >
                  + Add Company
                </button>
              </div>
              <SearchableSelect
                required
                value={form.companyName}
                onChange={(val) => setForm((f) => ({ ...f, companyName: val }))}
                options={companyOptions.map((c) => ({ value: c.name, label: c.name }))}
                placeholder="Select Company..."
                searchPlaceholder="Search company name..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company SKU *</label>
              <input
                required
                value={form.companySku}
                onChange={(e) => setForm((f) => ({ ...f, companySku: e.target.value }))}
                placeholder="e.g. ABC-101"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Low Stock Threshold</label>
              <input
                type="number"
                min="0"
                value={form.lowStockThreshold}
                onChange={(e) => setForm((f) => ({ ...f, lowStockThreshold: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Rate (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.purchaseRate}
                onChange={(e) => setForm((f) => ({ ...f, purchaseRate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">IGST (%)</label>
                <GstComboInput
                  value={form.igstPercent}
                  onChange={(val) =>
                    setForm((f) => ({ ...f, igstPercent: val, sgstPercent: val }))
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">SGST (%)</label>
                <GstComboInput
                  value={form.sgstPercent}
                  onChange={(val) => setForm((f) => ({ ...f, sgstPercent: val }))}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Final Amt (₹)</label>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-bold text-slate-900 truncate">
                  {formatINR(
                    Number(form.purchaseRate || 0) *
                      (1 + (Number(form.igstPercent || 0) + Number(form.sgstPercent || 0)) / 100)
                  )}
                </div>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Selling Price (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.sellingPrice}
                onChange={(e) => setForm((f) => ({ ...f, sellingPrice: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Product Name (Optional)</label>
              <input
                value={form.productName}
                onChange={(e) => setForm((f) => ({ ...f, productName: e.target.value }))}
                placeholder="Cotton Slim Fit Shirt"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category (Optional)</label>
              <input
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="Shirts / Kurtis / Jeans"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {editing && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
              Note: Editing Purchase Rate or Selling Price only applies to future transactions. All historical orders and purchases retain their original price snapshots.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Update Product' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Modal */}
      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Import Products (Excel / CSV)">
        <form onSubmit={handleImport} className="space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Expected Columns:</p>
            <p>
              <code>MySKU</code>, <code>Company Name</code>, <code>Company SKU</code>,{' '}
              <code>Purchase Rate</code>, <code>Selling Price</code>, and optional{' '}
              <code>Product Name</code>, <code>Category</code>.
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

      {/* Quick Add Company Modal */}
      <Modal
        open={quickCompanyOpen}
        onClose={() => setQuickCompanyOpen(false)}
        title="Quick Add Supplier Company"
        maxWidth="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await api.post('/companies', { name: quickCompanyName.trim() });
              const created = res.data.data;
              setCompanyOptions((prev) =>
                [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
              );
              setForm((f) => ({ ...f, companyName: created.name }));
              showToast('success', `Company '${created.name}' added`);
              setQuickCompanyOpen(false);
            } catch (err) {
              showToast('error', getApiErrorMessage(err, 'Failed to add company'));
            }
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name *</label>
            <input
              required
              autoFocus
              value={quickCompanyName}
              onChange={(e) => setQuickCompanyName(e.target.value)}
              placeholder="e.g. ABC Fashion"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setQuickCompanyOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Save & Select
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
