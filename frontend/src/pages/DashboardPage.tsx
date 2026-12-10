import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Account, AppNotification, Portfolio } from '../lib/types'
import { Card, Loading, Stat } from '../components/ui'

function fmt(value: string | undefined): string {
  if (!value) return '—'
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) : value
}

export function DashboardPage() {
  const [account, setAccount] = useState<Account | null>(null)
  const [portfolios, setPortfolios] = useState<Portfolio[]>([])
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([
      api.get<{ account: Account }>('/accounts'),
      api.get<{ items: Portfolio[] }>('/portfolios'),
      api.get<{ items: AppNotification[]; unreadCount: number }>('/notifications'),
    ]).then(([acc, pf, nt]) => {
      if (cancelled) return
      if (acc.status === 'fulfilled') setAccount(acc.value.account)
      if (pf.status === 'fulfilled') setPortfolios(pf.value.items)
      if (nt.status === 'fulfilled') setNotifications(nt.value.items.slice(0, 5))
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) return <Loading />

  const totalInvested = portfolios.reduce((sum, p) => sum + Number(p.investedAmount || 0), 0)

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Дашборд</h1>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="На счёте"
          value={account ? `${fmt(account.cashBalance)} ${account.currencyCode}` : '—'}
          hint={account ? undefined : 'счёт не создан'}
        />
        <Stat label="Портфелей" value={String(portfolios.length)} />
        <Stat label="Инвестировано" value={fmt(String(totalInvested))} hint="суммарно по портфелям" />
        <Stat
          label="Уведомления"
          value={String(notifications.length)}
          hint="последние события"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Портфели"
          actions={<Link to="/portfolios" className="text-xs text-accent-400 hover:underline">Все →</Link>}
        >
          {portfolios.length === 0 ? (
            <p className="text-sm text-ink-500">
              Портфелей нет. <Link to="/portfolios/new" className="text-accent-400 hover:underline">Создать первый →</Link>
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-ink-800/60">
              {portfolios.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link to={`/portfolios/${p.id}`} className="flex items-center justify-between py-2.5 hover:bg-ink-800/30 -mx-2 px-2 rounded">
                    <span className="text-sm font-medium">{p.name}</span>
                    <span className="text-sm text-ink-400">{fmt(p.investedAmount)} {p.baseCurrency.code}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Уведомления"
          actions={<Link to="/notifications" className="text-xs text-accent-400 hover:underline">Все →</Link>}
        >
          {notifications.length === 0 ? (
            <p className="text-sm text-ink-500">Пока тихо.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-ink-800/60">
              {notifications.map((n) => (
                <li key={n.id} className="py-2.5">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-ink-400">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
