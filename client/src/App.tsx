import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { ToastProvider } from './components/ToastContext';
import { AuthProvider, useAuth } from './components/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProductsPage } from './pages/ProductsPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { OrdersPage } from './pages/OrdersPage';
import { StockPage } from './pages/StockPage';
import { ReturnsPage } from './pages/ReturnsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { api } from './services/api';

function AuthenticatedApp() {
  const { user, loading } = useAuth();
  const [businessName, setBusinessName] = useState('ClothFlow ERP');

  useEffect(() => {
    if (!user) return;
    api
      .get('/settings')
      .then((res) => {
        if (res.data?.data?.businessName) {
          setBusinessName(res.data.data.businessName);
        }
      })
      .catch(() => {});
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Layout businessName={businessName}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/companies" element={<CompaniesPage />} />
        <Route path="/purchases" element={<PurchasesPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/stock" element={<StockPage />} />
        <Route path="/returns" element={<ReturnsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route
          path="/settings"
          element={<SettingsPage onBusinessNameChange={setBusinessName} />}
        />
      </Routes>
    </Layout>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <AuthenticatedApp />
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
