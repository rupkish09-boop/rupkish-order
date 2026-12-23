import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  Building2,
  ShoppingBag,
  ClipboardList,
  Boxes,
  RotateCcw,
  BarChart3,
  Settings,
  Search,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { useAuth } from './AuthContext';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/products', label: 'Product Master', icon: Package },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/purchases', label: 'Purchase Management', icon: ShoppingBag },
  { to: '/orders', label: 'Order Management', icon: ClipboardList },
  { to: '/stock', label: 'Stock Management', icon: Boxes },
  { to: '/returns', label: 'Returns Management', icon: RotateCcw },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({
  children,
  businessName = 'ClothFlow ERP',
}: {
  children: React.ReactNode;
  businessName?: string;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchTarget, setSearchTarget] = useState<'orders' | 'products' | 'purchases' | 'stock' | 'returns'>('orders');
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim();
    const pathMap = {
      orders: '/orders',
      products: '/products',
      purchases: '/purchases',
      stock: '/stock',
      returns: '/returns',
    };
    navigate(`${pathMap[searchTarget]}${q ? `?search=${encodeURIComponent(q)}` : ''}`);
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-100 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center justify-between px-5 h-16 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-500 flex items-center justify-center font-bold text-white text-sm">
              CF
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white truncate max-w-[150px]">
                {businessName}
              </div>
              <div className="text-[11px] text-slate-400">Clothing ERP</div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          {user && (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{user.name}</div>
                <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
              </div>
              <button
                onClick={logout}
                title="Sign Out"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-rose-400"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
          <div className="text-[11px] text-slate-500">Currency: INR (₹) • MERN</div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <button
            onClick={() => setSidebarOpen(true)}
            className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
          >
            <Menu className="w-5 h-5" />
          </button>

          <form onSubmit={handleGlobalSearch} className="flex-1 max-w-2xl flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Global search by SKU, Order ID, Company, Return ID..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <select
              value={searchTarget}
              onChange={(e) =>
                setSearchTarget(
                  e.target.value as 'orders' | 'products' | 'purchases' | 'stock' | 'returns'
                )
              }
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              <option value="orders">Orders</option>
              <option value="products">Products</option>
              <option value="purchases">Purchases</option>
              <option value="stock">Stock</option>
              <option value="returns">Returns</option>
            </select>
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Search
            </button>
          </form>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
