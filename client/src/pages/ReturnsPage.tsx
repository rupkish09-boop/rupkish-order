import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Download, FilterX, CheckCircle2, AlertOctagon, Trash2 } from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { ReturnRecord, Order, PaginationMeta } from '../types';
import { formatINR, formatDate, toInputDate, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';
import { Modal, Pagination } from '../components/UIHelpers';
import { SearchableSelect } from '../components/SearchableSelect';

export function ReturnsPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();

  const [returns, setReturns] = useState<ReturnRecord[]>([]);
  const [eligibleOrders, setEligibleOrders] = useState<Order[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [summary, setSummary] = useState({
    totalReturns: 0,
    customerCount: 0,
    rtoCount: 0,
    pendingReceiptCount: 0,
    restoredGoodQty: 0,
    damagedQty: 0,
  });
  const [loading, setLoading] = useState(true);

  const [filters, setFilters] = useState({
    search: searchParams.get('search') || '',
    returnId: '',
    orderId: '',
    mySku: '',
    companyName: '',
    returnType: '',
    receiptStatus: '',
    startDate: '',
    endDate: '',
  });
  const [page, setPage] = useState(1);

  // Create Return Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    returnId: '',
    orderId: '',
    returnDate: toInputDate(new Date()),
    returnType: 'Customer' as 'Customer' | 'RTO',
    isWrongReturn: false,
    returnedQuantity: '1',
    returnReason: '',
    refundedCommission: '0',
    refundedShippingCharge: '0',
    refundedFixedFee: '0',
    returnPenaltyCharge: '0',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  // Receive Physical Item Modal
  const [receiveTarget, setReceiveTarget] = useState<ReturnRecord | null>(null);
  const [receiveCondition, setReceiveCondition] = useState<'Good' | 'Damaged'>('Good');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiving, setReceiving] = useState(false);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setFilters((f) => ({ ...f, search: q }));
  }, [searchParams]);

  const fetchReturns = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString({ ...filters, page, limit: 25 });
      const [retRes, ordRes] = await Promise.all([
        api.get(`/returns?${qs}`),
        api.get('/orders?limit=200'),
      ]);
      setReturns(retRes.data.data);
      setPagination(retRes.data.pagination);
      setSummary(retRes.data.summary);
      setCompanies(retRes.data.companies || []);
      const ordersList: Order[] = ordRes.data.data || [];
      setEligibleOrders(
        ordersList.filter((o) => o.orderStatus !== 'Cancelled' && o.returnedQuantity < o.quantity)
      );
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to fetch returns'));
    } finally {
      setLoading(false);
    }
  }, [filters, page, showToast]);

  useEffect(() => {
    fetchReturns();
  }, [fetchReturns]);

  const handleOrderSelect = (orderId: string) => {
    const ord = eligibleOrders.find((o) => o.orderId === orderId);
    setForm((f) => ({
      ...f,
      orderId,
      returnId: ord ? `RET-${ord.orderId}-${ord.returnedQuantity + 1}` : f.returnId,
      returnedQuantity: ord ? String(ord.quantity - ord.returnedQuantity) : '1',
      refundedCommission: ord ? String(ord.commission) : '0',
      refundedFixedFee: ord ? String(ord.fixedFee) : '0',
    }));
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/returns', {
        ...form,
        returnedQuantity: Number(form.returnedQuantity),
        refundedCommission: Number(form.refundedCommission || 0),
        refundedShippingCharge: Number(form.refundedShippingCharge || 0),
        refundedFixedFee: Number(form.refundedFixedFee || 0),
        returnPenaltyCharge: Number(form.returnPenaltyCharge || 0),
      });
      showToast('success', `Return ${form.returnId} recorded (Awaiting physical receipt)`);
      setCreateOpen(false);
      fetchReturns();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to record return'));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveTarget) return;
    setReceiving(true);
    try {
      await api.post(`/returns/${receiveTarget._id}/receive`, {
        condition: receiveCondition,
        notes: receiveNotes,
      });
      showToast(
        'success',
        receiveCondition === 'Good'
          ? `Restored ${receiveTarget.returnedQuantity} units of ${receiveTarget.mySku} to Available Stock`
          : `Moved ${receiveTarget.returnedQuantity} units of ${receiveTarget.mySku} to Damaged Inventory`
      );
      setReceiveTarget(null);
      fetchReturns();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to process physical receipt'));
    } finally {
      setReceiving(false);
    }
  };

  const handleDeleteReturn = async (r: ReturnRecord) => {
    const msg = r.stockProcessed
      ? `Delete return '${r.returnId}'? This will revert the order profit calculation AND deduct ${r.returnedQuantity} units back from ${
          r.receiptStatus === 'RestoredToAvailable' ? 'Available Stock' : 'Damaged Stock'
        }.`
      : `Delete return '${r.returnId}'? This will revert order '${r.orderId}' back to Confirmed status and restore its original profit calculation.`;
    if (!window.confirm(msg)) return;
    try {
      await api.delete(`/returns/${r._id}`);
      showToast('success', `Return '${r.returnId}' deleted & calculations reverted`);
      fetchReturns();
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to delete return'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Returns & RTO Management</h1>
          <p className="text-sm text-slate-500">
            Track Customer & RTO returns, verify physical receipt, and safely restore sellable or damaged stock
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => downloadExportFile('/returns/export', { ...filters, format: 'xlsx' }, 'returns.xlsx')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() => downloadExportFile('/returns/export', { ...filters, format: 'csv' }, 'returns.csv')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={() => {
              setForm({
                returnId: '',
                orderId: '',
                returnDate: toInputDate(new Date()),
                returnType: 'Customer',
                isWrongReturn: false,
                returnedQuantity: '1',
                returnReason: '',
                refundedCommission: '0',
                refundedShippingCharge: '0',
                refundedFixedFee: '0',
                returnPenaltyCharge: '0',
                notes: '',
              });
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 shadow-xs"
          >
            <Plus className="w-4 h-4" /> Record Return / RTO
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Total Returns</p>
          <p className="text-lg font-bold text-slate-900 mt-0.5">{summary.totalReturns}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Customer Returns</p>
          <p className="text-lg font-bold text-indigo-600 mt-0.5">{summary.customerCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">RTO Returns</p>
          <p className="text-lg font-bold text-amber-600 mt-0.5">{summary.rtoCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Pending Receipt</p>
          <p className="text-lg font-bold text-blue-600 mt-0.5">{summary.pendingReceiptCount}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Restored Good Units</p>
          <p className="text-lg font-bold text-emerald-600 mt-0.5">{summary.restoredGoodQty}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Damaged Units</p>
          <p className="text-lg font-bold text-rose-600 mt-0.5">{summary.damagedQty}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-3">
          <input
            type="text"
            placeholder="Search Return ID, Order..."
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
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={filters.returnType}
            onChange={(e) => {
              setFilters((f) => ({ ...f, returnType: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Return Types</option>
            <option value="Customer">Customer</option>
            <option value="RTO">RTO</option>
          </select>
          <select
            value={filters.receiptStatus}
            onChange={(e) => {
              setFilters((f) => ({ ...f, receiptStatus: e.target.value }));
              setPage(1);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
          >
            <option value="">All Receipt Status</option>
            <option value="PendingReceipt">Pending Receipt</option>
            <option value="RestoredToAvailable">Restored to Available</option>
            <option value="MovedToDamaged">Moved to Damaged</option>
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
              onClick={() => {
                setFilters({ search: '', returnId: '', orderId: '', mySku: '', companyName: '', returnType: '', receiptStatus: '', startDate: '', endDate: '' });
                setPage(1);
              }}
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
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                <th className="px-4 py-3">Return ID</th>
                <th className="px-4 py-3">Order ID</th>
                <th className="px-4 py-3">Return Date</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">MySKU / Company</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Refunds / Penalty</th>
                <th className="px-4 py-3">Physical Receipt</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">Loading returns...</td></tr>
              ) : returns.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-slate-400">No returns recorded yet.</td></tr>
              ) : (
                returns.map((r) => (
                  <tr key={r._id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-indigo-700">{r.returnId}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-800">{r.orderId}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">{formatDate(r.returnDate)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          r.returnType === 'RTO'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {r.returnType}
                      </span>
                      {r.isWrongReturn && (
                        <div className="mt-1">
                          <span className="inline-flex rounded-full bg-rose-100 text-rose-800 px-2 py-0.5 text-[10px] font-semibold">
                            Wrong Return
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{r.mySku}</div>
                      <div className="text-xs text-slate-500">{r.companyName}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{r.returnedQuantity}</td>
                    <td className="px-4 py-3 text-right text-xs">
                      <div
                        className={`font-bold ${
                          (r.orderRealizedNetProfit ?? 0) < 0 ? 'text-rose-600' : 'text-slate-800'
                        }`}
                      >
                        Net Impact: {formatINR(r.orderRealizedNetProfit ?? 0)}
                      </div>
                      {(r.refundedCommission + r.refundedShippingCharge + r.refundedFixedFee) > 0 && (
                        <div className="text-[11px] text-rose-600">
                          Fee Refunded: -{formatINR(r.refundedCommission + r.refundedShippingCharge + r.refundedFixedFee)}
                        </div>
                      )}
                      {r.isWrongReturn && (r.orderPurchaseRate ?? 0) > 0 && (
                        <div className="text-[11px] text-rose-600">
                          Product Loss: -{formatINR((r.orderPurchaseRate ?? 0) * r.returnedQuantity)}
                        </div>
                      )}
                      {r.returnPenaltyCharge > 0 && (
                        <div className="text-[11px] text-rose-600">
                          Penalty: -{formatINR(r.returnPenaltyCharge)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r.receiptStatus === 'PendingReceipt' ? (
                        <span className="inline-flex rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-semibold">
                          Pending Receipt
                        </span>
                      ) : r.receiptStatus === 'RestoredToAvailable' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Restored (Good)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 text-xs font-semibold">
                          <AlertOctagon className="w-3.5 h-3.5" /> Damaged Stock
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {!r.stockProcessed ? (
                          <button
                            onClick={() => {
                              setReceiveTarget(r);
                              setReceiveCondition('Good');
                              setReceiveNotes('');
                            }}
                            className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Verify & Receive
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Processed {r.stockProcessedAt ? formatDate(r.stockProcessedAt) : ''}
                          </span>
                        )}
                        <button
                          onClick={() => handleDeleteReturn(r)}
                          title="Delete Return & Revert Calculation"
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Create Return Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record Customer or RTO Return">
        <form onSubmit={handleCreateReturn} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Select Order *</label>
              <SearchableSelect
                required
                value={form.orderId}
                onChange={(val) => handleOrderSelect(val)}
                options={eligibleOrders.map((o) => ({
                  value: o.orderId,
                  label: `${o.orderId} — ${o.mySku}`,
                  subLabel: `Ret: ${o.quantity - o.returnedQuantity}`,
                }))}
                placeholder="Choose Order ID..."
                searchPlaceholder="Search Order ID or MySKU..."
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return ID *</label>
              <input
                required
                value={form.returnId}
                onChange={(e) => setForm((f) => ({ ...f, returnId: e.target.value.toUpperCase() }))}
                placeholder="RET-1001"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Date *</label>
              <input
                type="date"
                required
                value={form.returnDate}
                onChange={(e) => setForm((f) => ({ ...f, returnDate: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Status *</label>
              <select
                value={form.returnType}
                onChange={(e) => setForm((f) => ({ ...f, returnType: e.target.value as 'Customer' | 'RTO' }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="Customer">Customer</option>
                <option value="RTO">RTO</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Returned Quantity *</label>
              <input
                type="number"
                min="1"
                required
                value={form.returnedQuantity}
                onChange={(e) => setForm((f) => ({ ...f, returnedQuantity: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Commission (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.refundedCommission}
                onChange={(e) => setForm((f) => ({ ...f, refundedCommission: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Shipping (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.refundedShippingCharge}
                onChange={(e) => setForm((f) => ({ ...f, refundedShippingCharge: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Refunded Fixed Fee (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.refundedFixedFee}
                onChange={(e) => setForm((f) => ({ ...f, refundedFixedFee: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Penalty / Reverse Ship (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.returnPenaltyCharge}
                onChange={(e) => setForm((f) => ({ ...f, returnPenaltyCharge: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Return Reason (Optional)</label>
              <input
                value={form.returnReason}
                onChange={(e) => setForm((f) => ({ ...f, returnReason: e.target.value }))}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <label className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isWrongReturn}
              onChange={(e) => setForm((f) => ({ ...f, isWrongReturn: e.target.checked }))}
              className="mt-0.5"
            />
            <div>
              <span className="font-semibold">Wrong Return</span> — Original product was NOT received back (deducts original product Purchase Rate from order profit).
            </div>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-amber-600 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Return'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Verify Physical Receipt Modal */}
      <Modal
        open={Boolean(receiveTarget)}
        onClose={() => setReceiveTarget(null)}
        title={`Physical Receipt Verification — ${receiveTarget?.returnId}`}
        maxWidth="max-w-md"
      >
        {receiveTarget && (
          <form onSubmit={handleConfirmReceipt} className="space-y-4">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
              <div><strong>Order:</strong> {receiveTarget.orderId} ({receiveTarget.returnType})</div>
              <div><strong>MySKU:</strong> {receiveTarget.mySku}</div>
              <div><strong>Quantity Received:</strong> {receiveTarget.returnedQuantity} units</div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Item Condition *</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setReceiveCondition('Good')}
                  className={`rounded-xl border p-3 text-left text-xs font-semibold ${
                    receiveCondition === 'Good'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Good Condition
                  <div className="font-normal text-[11px] mt-0.5">Restore to Available Stock</div>
                </button>
                <button
                  type="button"
                  onClick={() => setReceiveCondition('Damaged')}
                  className={`rounded-xl border p-3 text-left text-xs font-semibold ${
                    receiveCondition === 'Damaged'
                      ? 'border-rose-500 bg-rose-50 text-rose-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Damaged / Unsellable
                  <div className="font-normal text-[11px] mt-0.5">Move to Damaged Stock</div>
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Inspection Notes</label>
              <input
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                placeholder="Packaging intact / torn / stain..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReceiveTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={receiving}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {receiving ? 'Processing...' : 'Accept & Update Stock'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
