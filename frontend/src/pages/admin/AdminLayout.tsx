import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../app/AuthContext'
import { Badge, Button } from '../../components/ui'

const navSections = [
  {
    title: 'Обзор',
    items: [
      { to: '/admin', label: 'Дашборд', end: true },
      { to: '/admin/audit', label: 'Журнал аудита' },
    ],
  },
  {
    title: 'Пользователи',
    items: [
      { to: '/admin/users', label: 'Пользователи' },
    ],
  },
  {
    title: 'Справочники',
    items: [
      { to: '/admin/catalog', label: 'Каталог активов' },
      { to: '/admin/corporate-actions', label: 'Корпоративные действия' },
    ],
  },
  {
    title: 'Рыночные данные',
    items: [
      { to: '/admin/market-data', label: 'Источники котировок' },
      { to: '/admin/currency-rates', label: 'Валютные курсы' },
      { to: '/admin/benchmark-rates', label: 'Benchmark-ставки' },
    ],
  },
] as const

export function AdminLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="flex min-h-full">
      <aside className="flex w-64 shrink-0 flex-col border-r border-ink-800 bg-ink-900/40">
        <div className="border-b border-ink-800 px-5 py-5">
          <div className="flex items-center gap-2">
            <p className="text-lg font-bold tracking-tight">Invest<span className="text-down">Panel</span></p>
            <Badge tone="down">ADMIN</Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-500">панель администратора</p>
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
                    end={'end' in item ? item.end : undefined}
                    className={({ isActive }) =>
                      `rounded-lg px-3 py-2 text-sm transition-colors ${
                        isActive
                          ? 'bg-down/10 font-medium text-down'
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
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-down/15 text-sm font-semibold text-down">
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
