import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './app/AuthContext'
import { Layout } from './components/Layout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { DashboardPage } from './pages/DashboardPage'
import { AccountsPage } from './pages/AccountsPage'
import { PortfoliosPage } from './pages/PortfoliosPage'
import { PortfolioDetailPage } from './pages/PortfolioDetailPage'
import { PortfolioCreatePage } from './pages/PortfolioCreatePage'
import { CatalogPage } from './pages/CatalogPage'
import { GoalsPage } from './pages/GoalsPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { WatchlistPage } from './pages/WatchlistPage'
import { AdminRoute } from './components/AdminRoute'
import { AdminLayout } from './pages/admin/AdminLayout'
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage'
import { AdminUsersPage } from './pages/admin/AdminUsersPage'
import { AdminCatalogPage } from './pages/admin/AdminCatalogPage'
import { AdminMarketDataPage } from './pages/admin/AdminMarketDataPage'
import { AdminCurrencyRatesPage } from './pages/admin/AdminCurrencyRatesPage'
import { AdminBenchmarkRatesPage } from './pages/admin/AdminBenchmarkRatesPage'
import { AdminCorporateActionsPage } from './pages/admin/AdminCorporateActionsPage'
import { AdminAuditPage } from './pages/admin/AdminAuditPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/portfolios" element={<PortfoliosPage />} />
              <Route path="/portfolios/new" element={<PortfolioCreatePage />} />
              <Route path="/portfolios/:id" element={<PortfolioDetailPage />} />
              <Route path="/accounts" element={<AccountsPage />} />
              <Route path="/catalog" element={<CatalogPage />} />
              <Route path="/watchlist" element={<WatchlistPage />} />
              <Route path="/goals" element={<GoalsPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
            </Route>
          </Route>
          <Route element={<AdminRoute />}>
            <Route element={<AdminLayout />}>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/users" element={<AdminUsersPage />} />
              <Route path="/admin/catalog" element={<AdminCatalogPage />} />
              <Route path="/admin/market-data" element={<AdminMarketDataPage />} />
              <Route path="/admin/currency-rates" element={<AdminCurrencyRatesPage />} />
              <Route path="/admin/benchmark-rates" element={<AdminBenchmarkRatesPage />} />
              <Route path="/admin/corporate-actions" element={<AdminCorporateActionsPage />} />
              <Route path="/admin/audit" element={<AdminAuditPage />} />
            </Route>
          </Route>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
