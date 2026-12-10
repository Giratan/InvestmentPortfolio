import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import type { AdminUserPage, AuditEvent, AuditEventPage, CatalogAsset, MarketDataSource } from '../../lib/types'
import { Badge, Card, Loading, PageHeader, Stat } from '../../components/ui'

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const min = Math.floor(diff / 60000)
  if (min < 1) return 'только что'
  if (min < 60) return `${min} мин назад`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} ч назад`
  return `${Math.floor(h / 24)} дн назад`
}

export function AdminDashboardPage() {
  const [stats, setStats] = useState<{
    users: number
    admins: number
    activeUsers: number
    assets: number
    inactiveAssets: number
    sources: number
    enabledSources: number
    failingSources: number
  } | null>(null)
  const [recentAudit, setRecentAudit] = useState<AuditEvent[]>([])

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([
      api.get<AdminUserPage>('/users?limit=100'),
      api.get<{ items: CatalogAsset[] }>('/catalog/assets?limit=100&includeInactive=true'),
      api.get<{ items: MarketDataSource[] }>('/market-data/sources'),
      api.get<AuditEventPage>('/audit-events?limit=8'),
    ]).then(([users, assets, sources, audit]) => {
      if (cancelled) return
      const userItems = users.status === 'fulfilled' ? users.value.items : []
      const assetItems = assets.status === 'fulfilled' ? assets.value.items : []
      const sourceItems = sources.status === 'fulfilled' ? sources.value.items : []
      setStats({
        users: userItems.length,
        admins: userItems.filter((u) => u.role === 'ADMIN').length,
        activeUsers: userItems.filter((u) => u.isActive).length,
        assets: assetItems.length,
        inactiveAssets: assetItems.filter((a) => !a.isActive).length,
        sources: sourceItems.length,
        enabledSources: sourceItems.filter((s) => s.isEnabled).length,
        failingSources: sourceItems.filter((s) => s.consecutiveFailures > 0).length,
      })
      if (audit.status === 'fulfilled') setRecentAudit(audit.value.items)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!stats) return <Loading />

  const quickLinks = [
    { to: '/admin/users', title: 'Пользователи', desc: 'создание, роли, блокировки' },
    { to: '/admin/catalog', title: 'Каталог', desc: 'активы, валюты, сектора' },
    { to: '/admin/market-data', title: 'Рыночные данные', desc: 'источники, импорт котировок' },
    { to: '/admin/currency-rates', title: 'Валютные курсы', desc: 'ручной ввод и синхронизация' },
    { to: '/admin/benchmark-rates', title: 'Benchmark-ставки', desc: 'RUONIA / SOFR / ESTR' },
    { to: '/admin/corporate-actions', title: 'Корпоративные действия', desc: 'дивиденды и сплиты' },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Админ-панель" description="Управление пользователями, справочниками и рыночными данными" />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat label="Пользователей" value={String(stats.users)} hint={`активных: ${stats.activeUsers} · админов: ${stats.admins}`} />
        <Stat
          label="Активов"
          value={String(stats.assets)}
          hint={stats.inactiveAssets > 0 ? `неактивных: ${stats.inactiveAssets}` : 'все активны'}
          tone={stats.inactiveAssets > 0 ? 'down' : 'neutral'}
        />
        <Stat
          label="Источников данных"
          value={String(stats.sources)}
          hint={stats.failingSources > 0 ? `включено: ${stats.enabledSources} · ошибок: ${stats.failingSources}` : `включено: ${stats.enabledSources}`}
          tone={stats.failingSources > 0 ? 'down' : 'neutral'}
        />
        <Stat label="Событий в аудите" value={String(recentAudit.length)} hint="последние 8 записей" />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card title="Разделы" className="lg:col-span-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {quickLinks.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="group rounded-lg border border-ink-800 px-4 py-3 transition-colors hover:border-down/40 hover:bg-down/5"
              >
                <p className="text-sm font-medium text-ink-200 group-hover:text-down">{l.title}</p>
                <p className="mt-0.5 text-xs text-ink-500">{l.desc}</p>
              </Link>
            ))}
          </div>
        </Card>

        <Card
          title="Последние события аудита"
          actions={<Link to="/admin/audit" className="text-xs text-accent-400 hover:underline">Весь журнал →</Link>}
          className="lg:col-span-2"
        >
          {recentAudit.length === 0 ? (
            <p className="text-sm text-ink-500">Событий пока нет.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-ink-800/60">
              {recentAudit.map((ev) => (
                <li key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{ev.action}</p>
                    <p className="text-xs text-ink-500">{ev.entityType}{ev.entityId ? ` · ${ev.entityId.slice(0, 8)}` : ''}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone="neutral">{ev.userId ? 'user' : 'system'}</Badge>
                    <span className="text-xs text-ink-500">{timeAgo(ev.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
