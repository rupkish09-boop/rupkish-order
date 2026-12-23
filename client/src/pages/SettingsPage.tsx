import React, { useEffect, useState } from 'react';
import { Save, Database } from 'lucide-react';
import { api } from '../services/api';
import { AppSettings } from '../types';
import { getApiErrorMessage } from '../utils/format';
import { useToast } from '../components/ToastContext';

export function SettingsPage({ onBusinessNameChange }: { onBusinessNameChange?: (name: string) => void }) {
  const { showToast } = useToast();
  const [settings, setSettings] = useState<AppSettings>({
    businessName: 'My Clothing Store',
    currencySymbol: '₹',
    allowInsufficientStockOrders: false,
    defaultLowStockThreshold: 5,
    autoMarkOrderDelivered: false,
    transactionsSupported: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/settings')
      .then((res) => setSettings(res.data.data))
      .catch((err) => showToast('error', getApiErrorMessage(err, 'Failed to load settings')))
      .finally(() => setLoading(false));
  }, [showToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/settings', {
        businessName: settings.businessName,
        currencySymbol: settings.currencySymbol,
        allowInsufficientStockOrders: settings.allowInsufficientStockOrders,
        defaultLowStockThreshold: Number(settings.defaultLowStockThreshold),
        autoMarkOrderDelivered: settings.autoMarkOrderDelivered,
      });
      setSettings(res.data.data);
      onBusinessNameChange?.(res.data.data.businessName);
      showToast('success', 'Settings saved');
    } catch (err) {
      showToast('error', getApiErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-400">Loading settings...</div>;
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">System Settings</h1>
        <p className="text-sm text-slate-500">
          Configure business defaults, inventory enforcement rules, and order lifecycle behavior
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Business Name</label>
            <input
              required
              value={settings.businessName}
              onChange={(e) => setSettings((s) => ({ ...s, businessName: e.target.value }))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Default Low Stock Threshold</label>
            <input
              type="number"
              min="0"
              value={settings.defaultLowStockThreshold}
              onChange={(e) =>
                setSettings((s) => ({ ...s, defaultLowStockThreshold: Number(e.target.value) }))
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-slate-100">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.allowInsufficientStockOrders}
              onChange={(e) =>
                setSettings((s) => ({ ...s, allowInsufficientStockOrders: e.target.checked }))
              }
              className="mt-1"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Allow Orders When Stock is Insufficient (Default Backorder Mode)
              </div>
              <p className="text-xs text-slate-500">
                When disabled (recommended), orders exceeding available stock are blocked unless explicitly confirmed with the backorder checkbox.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoMarkOrderDelivered}
              onChange={(e) =>
                setSettings((s) => ({ ...s, autoMarkOrderDelivered: e.target.checked }))
              }
              className="mt-1"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Auto-Mark New Orders as Delivered
              </div>
              <p className="text-xs text-slate-500">
                When enabled, confirmed orders move stock directly to Sold Quantity instead of Reserved Stock.
              </p>
            </div>
          </label>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex items-center gap-3 text-xs text-slate-700">
          <Database className="w-5 h-5 text-indigo-600 shrink-0" />
          <div>
            <div className="font-semibold text-slate-900">
              MongoDB Atomic Mode:{' '}
              {settings.transactionsSupported
                ? 'Replica Set ACID Transactions Active'
                : 'Standalone Atomic Conditional Guards + Idempotency Keys'}
            </div>
            <p className="text-slate-500 mt-0.5">
              All financial fields use MongoDB Decimal128 with exact decimal.js backend arithmetic.
            </p>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
