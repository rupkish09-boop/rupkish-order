import { useEffect, useState, useCallback } from 'react';
import { Download, FilterX, FileSpreadsheet } from 'lucide-react';
import { api, buildQueryString, downloadExportFile } from '../services/api';
import { formatINR, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';

const REPORT_LIST = [
  { id: 'daily-orders', label: 'Daily Order Report' },
  { id: 'monthly-orders', label: 'Monthly Order Report' },
  { id: 'company-purchases', label: 'Company-wise Purchase Report' },
  { id: 'sku-sales', label: 'SKU-wise Sales Report' },
  { id: 'sku-profit', label: 'SKU-wise Profit Report' },
  { id: 'returns', label: 'Return Report' },
  { id: 'rto-returns', label: 'RTO Report' },
  { id: 'customer-returns', label: 'Customer Return Report' },
  { id: 'inventory', label: 'Inventory Report' },
  { id: 'stock-movements', label: 'Stock Movement Report' },
  { id: 'profit-loss', label: 'Profit & Loss Report' },
  { id: 'pending-payments', label: 'Pending Payment Report' },
];

const CURRENCY_KEYS = new Set([
  'RealizedSales',
  'Commission',
  'Shipping',
  'ShippingCharges',
  'FixedFee',
  'FixedFees',
  'PurchaseCost',
  'NetProfit',
  'GrossProfit',
  'TotalPurchaseAmount',
  'PaidAmount',
  'PendingAmount',
  'MarketplaceCharges',
  'RefundedCommission',
  'RefundedShipping',
  'RefundedFixedFee',
  'ReturnPenalty',
  'ReturnPenalties',
  'PurchaseRate',
  'InventoryValue',
  'TotalAmount',
  'BalanceDue',
]);

export function ReportsPage() {
  const { showToast } = useToast();
  const [selectedReport, setSelectedReport] = useState('daily-orders');
  const [filters, setFilters] = useState({ startDate: '', endDate: '', mySku: '', companyName: '' });
  const [companies, setCompanies] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [title, setTitle] = useState('Daily Order Report');
  const [loading, setLoading] = useState(true);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString(filters);
      const [repRes, prodRes] = await Promise.all([
        api.get(`/reports/${selectedReport}${qs ? `?${qs}` : ''}`),
        api.get('/products?limit=1'),
      ]);
      setRows(repRes.data.data || []);
      setTitle(repRes.data.title || selectedReport);
      setCompanies(prodRes.data.companies || []);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to load report'));
    } finally {
      setLoading(false);
    }
  }, [selectedReport, filters, showToast]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Business Reports</h1>
          <p className="text-sm text-slate-500">
            12 real-time operational & financial reports with date, SKU, company filters and Excel/CSV export
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() =>
              downloadExportFile(`/reports/${selectedReport}`, { ...filters, export: 'xlsx' }, `${selectedReport}.xlsx`)
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export Excel
          </button>
          <button
            onClick={() =>
              downloadExportFile(`/reports/${selectedReport}`, { ...filters, export: 'csv' }, `${selectedReport}.csv`)
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      {/* Report Selector Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
        {REPORT_LIST.map((r) => (
          <button
            key={r.id}
            onClick={() => setSelectedReport(r.id)}
            className={`text-left rounded-xl px-3 py-2.5 text-xs font-semibold border transition-colors ${
              selectedReport === r.id
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start Date</label>
            <input
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">End Date</label>
            <input
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">MySKU</label>
            <input
              type="text"
              placeholder="Filter by MySKU"
              value={filters.mySku}
              onChange={(e) => setFilters((f) => ({ ...f, mySku: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Company Name</label>
            <select
              value={filters.companyName}
              onChange={(e) => setFilters((f) => ({ ...f, companyName: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs bg-white"
            >
              <option value="">All Companies</option>
              {companies.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <button
              onClick={() => setFilters({ startDate: '', endDate: '', mySku: '', companyName: '' })}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FilterX className="w-3.5 h-3.5" /> Clear Filters
            </button>
          </div>
        </div>
      </div>

      {/* Report Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
            <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
            {title}
          </div>
          <span className="text-xs text-slate-500">{rows.length} rows</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase">
                {columns.map((col) => (
                  <th
                    key={col}
                    className={`px-4 py-3 whitespace-nowrap ${
                      CURRENCY_KEYS.has(col) || typeof rows[0]?.[col] === 'number' ? 'text-right' : ''
                    }`}
                  >
                    {col.replace(/([A-Z])/g, ' $1').trim()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr><td colSpan={Math.max(1, columns.length)} className="px-4 py-10 text-center text-slate-400">Generating report...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={Math.max(1, columns.length)} className="px-4 py-10 text-center text-slate-400">No matching records for this report.</td></tr>
              ) : (
                rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70">
                    {columns.map((col) => {
                      const val = row[col];
                      const isCurrency = CURRENCY_KEYS.has(col);
                      const isNum = typeof val === 'number';
                      const isProfit = col === 'NetProfit' || col === 'GrossProfit';
                      return (
                        <td
                          key={col}
                          className={`px-4 py-3 whitespace-nowrap text-xs ${
                            isCurrency || isNum ? 'text-right font-medium' : 'text-slate-700'
                          } ${
                            isProfit && isNum
                              ? val < 0
                                ? 'text-rose-600 font-bold'
                                : 'text-emerald-600 font-bold'
                              : ''
                          }`}
                        >
                          {isCurrency && isNum ? formatINR(val) : String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
