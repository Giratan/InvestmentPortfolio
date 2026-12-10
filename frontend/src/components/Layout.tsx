import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { Button } from './ui'

const navItems = [
  { to: '/dashboard', label: 'Дашборд' },
  { to: '/portfolios', label: 'Портфели' },
  { to: '/accounts', label: 'Счета и карты' },
  { to: '/catalog', label: 'Каталог активов' },
  { to: '/goals', label: 'Цели' },
  { to: '/notifications', label: 'Уведомления' },
] as const

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="flex min-h-full">
      <aside className="flex w-56 flex-col border-r border-zinc-800 bg-zinc-900/40 p-4">
        <div className="mb-8 px-2">
          <p className="text-lg font-bold tracking-tight">InvestPortfolio</p>
          <p className="text-xs text-zinc-500">личный инвестиционный кабинет</p>
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive ? 'bg-emerald-500/10 text-emerald-400' : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-zinc-800 pt-4">
          <p className="mb-2 truncate px-2 text-xs text-zinc-500">{user?.email}</p>
          <Button variant="secondary" className="w-full" onClick={handleLogout}>
            Выйти
          </Button>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto p-8">
        <Outlet />
      </main>
    </div>
  )
}
