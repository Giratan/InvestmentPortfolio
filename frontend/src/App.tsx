import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './app/AuthContext'
import { Layout } from './components/Layout'
import { ProtectedRoute } from './components/ProtectedRoute'
import { LoginPage } from './pages/LoginPage'
import { RegisterPage } from './pages/RegisterPage'
import { DashboardPage } from './pages/DashboardPage'
import { AccountsPage } from './pages/AccountsPage'
import { PortfoliosPage } from './pages/PortfoliosPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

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
              <Route
                path="/portfolios/:id"
                element={<PlaceholderPage title="Портфель" description="Детали портфеля: позиции, оценка, сделки — следующий шаг." />}
              />
              <Route path="/accounts" element={<AccountsPage />} />
              <Route
                path="/catalog"
                element={<PlaceholderPage title="Каталог активов" description="Бумаги, валюты и типы активов из каталога." />}
              />
              <Route
                path="/goals"
                element={<PlaceholderPage title="Цели" description="Финансовые цели и прогресс." />}
              />
              <Route
                path="/notifications"
                element={<PlaceholderPage title="Уведомления" description="In-app уведомления: дивиденды, цели, отчёты." />}
              />
            </Route>
          </Route>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
