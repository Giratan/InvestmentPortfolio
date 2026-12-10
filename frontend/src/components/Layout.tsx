import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { Button } from './ui'

const navSections = [
  {
    title: 'Обзор',
    items: [
      { to: '/dashboard', label: 'Дашборд' },
      { to: '/portfolios', label: 'Портфели' },
    ],
  },
  {
    title: 'Деньги',
    items: [
      { to: '/accounts', label: 'Счета и карты' },
    ],
  },
  {
    title: 'Рынок',
    items: [
      { to: '/catalog', label: 'Каталог активов' },
      { to: '/watchlist', label: 'Watchlist' },
    ],
  },
  {
    title: 'Планирование',
    items: [
      { to: '/goals', label: 'Цели' },
      { to: '/notifications', label: 'Уведомления' },
    ],
  },
] as const

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  if (user?.role === 'ADMIN') {
    return <Navigate to="/admin" replace />
  }

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="flex min-h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-ink-800 bg-ink-900/40">
        <div className="border-b border-ink-800 px-5 py-5">
          <p className="text-lg font-bold tracking-tight">Invest<span className="text-accent-400">Portfolio</span></p>
          <p className="mt-0.5 text-xs text-ink-500">инвестиционный кабинет</p>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {navSections.map((section) => (
            <div key={section.title} className="mb-5">
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-widest text-ink-500">
                {section.title}
              </p>
              <div className="flex flex-col gap-0.5">
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `rounded-lg px-3 py-2 text-sm transition-colors ${
                        isActive
                          ? 'bg-accent-500/10 font-medium text-accent-300'
                          : 'text-ink-400 hover:bg-ink-800/60 hover:text-ink-200'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-ink-800 p-4">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-500/15 text-sm font-semibold text-accent-300">
              {(user?.displayName ?? '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{user?.displayName}</p>
              <p className="truncate text-xs text-ink-500">{user?.email}</p>
            </div>
          </div>
          <Button variant="secondary" className="w-full" onClick={handleLogout}>
            Выйти
          </Button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl p-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
