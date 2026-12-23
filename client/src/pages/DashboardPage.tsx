import { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  ShoppingCart,
  CheckCircle,
  RotateCcw,
  IndianRupee,
  TrendingUp,
  Wallet,
  Boxes,
  Truck,
  Percent,
  Receipt,
  AlertTriangle,
  FilterX,
} from 'lucide-react';
import { api, buildQueryString } from '../services/api';
import { formatINR, getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';

interface DashboardData {
  stats: {
    totalOrders: number;
    confirmedOrders: number;
    returnedOrders: number;
    cancelledOrders: number;
    rtoReturnOrders: number;
    customerReturnOrders: number;
    totalSales: number;
    totalPurchaseCost: number;
    totalMarketplaceCommission: number;
    totalShippingCharges: number;
    totalFixedFees: number;
    totalReturnPenalties: number;
    grossProfit: number;
    netProfit: number;
    totalAvailableStock: number;
    totalInventoryValue: number;
    totalPurchaseAmount: number;
    pendingReturnReceipts: number;
  };
  charts: {
    monthlySales: Array<{ month: string; sales: number; orders: number }>;
    monthlyProfitLoss: Array<{
      month: string;
      sales: number;
      purchaseCost: number;
      charges: number;
      netProfit: number;
    }>;
    companyWisePurchases: Array<{ companyName: string; amount: number; units: number }>;
    skuWiseSales: Array<{ mySku: string; companyName: string; units: number; sales: number; netProfit: number }>;
    confirmedVsReturned: Array<{ name: string; count: number }>;
    stockOverview: Array<{ mySku: string; available: number; reserved: number; sold: number; damaged: number }>;
  };
  filterOptions: {
    companies: string[];
    skus: string[];
  };
  lowStockAlerts: Array<{
    mySku: string;
    companyName: string;
    availableStock: number;
    threshold: number;
    purchaseRate: number;
  }>;
}

const PIE_COLORS = ['#10b981', '#f59e0b', '#ef4444', '#64748b'];

const initialFilters = {
  datePreset: 'all',
  startDate: '',
  endDate: '',
  companyName: '',
  mySku: '',
  companySku: '',
  orderStatus: '',
  returnStatus: '',
};

export function DashboardPage() {
  const { showToast } = useToast();
  const [filters, setFilters] = useState(initialFilters);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, unknown> = { ...filters };
      if (filters.datePreset === 'all') {
        delete params.datePreset;
      }
      const qs = buildQueryString(params);
      const res = await api.get(`/dashboard${qs ? `?${qs}` : ''}`);
      setData(res.data);
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to load dashboard'));
    } finally {
      setLoading(false);
    }
  }, [filters, showToast]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const s = data?.stats;

  const statCards = [
    { label: 'Total Orders', value: s ? String(s.totalOrders) : '—', icon: ShoppingCart, tone: 'indigo' },
    { label: 'Confirmed Orders', value: s ? String(s.confirmedOrders) : '—', icon: CheckCircle, tone: 'emerald' },
    {
      label: 'Returned Orders',
      value: s ? `${s.returnedOrders} (RTO: ${s.rtoReturnOrders} | Cust: ${s.customerReturnOrders})` : '—',
      icon: RotateCcw,
      tone: 'amber',
    },
    { label: 'Total Sales (Realized)', value: s ? formatINR(s.totalSales) : '—', icon: IndianRupee, tone: 'blue' },
    { label: 'Total Purchase Cost', value: s ? formatINR(s.totalPurchaseCost) : '—', icon: Wallet, tone: 'slate' },
    { label: 'Marketplace Commission', value: s ? formatINR(s.totalMarketplaceCommission) : '—', icon: Percent, tone: 'purple' },
    { label: 'Shipping Charges', value: s ? formatINR(s.totalShippingCharges) : '—', icon: Truck, tone: 'orange' },
    { label: 'Fixed Fees', value: s ? formatINR(s.totalFixedFees) : '—', icon: Receipt, tone: 'pink' },
    {
      label: 'Gross Profit',
      value: s ? formatINR(s.grossProfit) : '—',
      icon: TrendingUp,
      tone: s && s.grossProfit < 0 ? 'rose' : 'teal',
    },
    {
      label: 'Net Profit',
      value: s ? formatINR(s.netProfit) : '—',
      icon: TrendingUp,
      tone: s && s.netProfit < 0 ? 'rose' : 'emerald',
    },
    { label: 'Available Stock (Units)', value: s ? String(s.totalAvailableStock) : '—', icon: Boxes, tone: 'cyan' },
    { label: 'Total Inventory Value', value: s ? formatINR(s.totalInventoryValue) : '—', icon: Boxes, tone: 'indigo' },
    { label: 'Total Purchase Amount', value: s ? formatINR(s.totalPurchaseAmount) : '—', icon: Wallet, tone: 'slate' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Business Dashboard</h1>
          <p className="text-sm text-slate-500">
            Real-time sales, profitability, purchases, and inventory insights
          </p>
        </div>
        <button
          onClick={() => setFilters(initialFilters)}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FilterX className="w-4 h-4" /> Clear Filters
        </button>
      </div>

      {/* Filters Panel */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'All Time' },
            { id: 'today', label: 'Today' },
            { id: 'yesterday', label: 'Yesterday' },
            { id: 'this_week', label: 'This Week' },
            { id: 'this_month', label: 'This Month' },
            { id: 'previous_month', label: 'Previous Month' },
            { id: 'custom', label: 'Custom Range' },
          ].map((p) => (
            <button
              key={p.id}
              onClick={() =>
                setFilters((f) => ({
                  ...f,
                  datePreset: p.id,
                  ...(p.id !== 'custom' ? { startDate: '', endDate: '' } : {}),
                }))
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                filters.datePreset === p.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {filters.datePreset === 'custom' && (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start Date</label>
                <input
                  type="date"
                  value={filters.startDate}
                  onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">End Date</label>
                <input
                  type="date"
                  value={filters.endDate}
                  onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Company Name</label>
            <select
              value={filters.companyName}
              onChange={(e) => setFilters((f) => ({ ...f, companyName: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">All Companies</option>
              {data?.filterOptions.companies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">MySKU</label>
            <input
              type="text"
              placeholder="e.g. SHIRT001"
              value={filters.mySku}
              onChange={(e) => setFilters((f) => ({ ...f, mySku: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Company SKU</label>
            <input
              type="text"
              placeholder="e.g. ABC-101"
              value={filters.companySku}
              onChange={(e) => setFilters((f) => ({ ...f, companySku: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Order Status</label>
            <select
              value={filters.orderStatus}
              onChange={(e) => setFilters((f) => ({ ...f, orderStatus: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">All</option>
              <option value="Confirm">Confirm</option>
              <option value="Return">Return</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Return Status</label>
            <select
              value={filters.returnStatus}
              onChange={(e) => setFilters((f) => ({ ...f, returnStatus: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="">All</option>
              <option value="Customer">Customer</option>
              <option value="RTO">RTO</option>
            </select>
          </div>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 gap-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          const isNegative = card.value.startsWith('-₹');
          return (
            <div
              key={card.label}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p
                  className={`mt-1.5 text-lg font-bold truncate ${
                    isNegative ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  {loading && !data ? '...' : card.value}
                </p>
              </div>
              <div className="rounded-xl bg-indigo-50 p-2.5 text-indigo-600 shrink-0">
                <Icon className="w-4 h-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Low Stock / Pending Return Alerts */}
      {data && (data.lowStockAlerts.length > 0 || data.stats.pendingReturnReceipts > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.lowStockAlerts.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm mb-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Low / Out of Stock Alerts ({data.lowStockAlerts.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {data.lowStockAlerts.map((item) => (
                  <span
                    key={item.mySku}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-200 px-2.5 py-1 text-xs font-medium text-amber-900"
                  >
                    <strong>{item.mySku}</strong> ({item.companyName}):{' '}
                    <span className={item.availableStock === 0 ? 'text-rose-600 font-bold' : ''}>
                      {item.availableStock} left
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {data.stats.pendingReturnReceipts > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="font-semibold text-sm text-blue-900">
                  Pending Physical Return Receipts: {data.stats.pendingReturnReceipts}
                </div>
                <p className="text-xs text-blue-700 mt-0.5">
                  Returned items awaiting physical inspection before stock restoration.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6 Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Monthly Sales */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Monthly Sales (₹)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.monthlySales || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Bar dataKey="sales" name="Sales" fill="#4f46e5" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. Monthly Profit & Loss */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Monthly Profit & Loss (₹)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data?.charts.monthlyProfitLoss || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Legend />
                <Line type="monotone" dataKey="sales" name="Revenue" stroke="#4f46e5" strokeWidth={2} />
                <Line type="monotone" dataKey="purchaseCost" name="Purchase Cost" stroke="#64748b" strokeWidth={2} />
                <Line type="monotone" dataKey="netProfit" name="Net Profit" stroke="#10b981" strokeWidth={2.5} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 3. Company-wise Purchases */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Company-wise Purchases (₹)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.companyWisePurchases || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="companyName" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Bar dataKey="amount" name="Purchase Amount" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. SKU-wise Sales */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">SKU-wise Sales & Profit (₹)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.skuWiseSales || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="mySku" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Legend />
                <Bar dataKey="sales" name="Sales" fill="#6366f1" radius={[4, 4, 0, 0]} />
                <Bar dataKey="netProfit" name="Net Profit" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 5. Confirmed vs Returned Orders */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Confirmed vs Returned Orders</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data?.charts.confirmedVsReturned || []}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={85}
                  label
                >
                  {(data?.charts.confirmedVsReturned || []).map((_, index) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 6. Stock Overview */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-4">Stock Overview (Units)</h3>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.charts.stockOverview || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="mySku" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="available" name="Available" stackId="a" fill="#10b981" />
                <Bar dataKey="reserved" name="Reserved" stackId="a" fill="#f59e0b" />
                <Bar dataKey="damaged" name="Damaged" stackId="a" fill="#ef4444" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
