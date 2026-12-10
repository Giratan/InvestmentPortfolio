import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Account, Portfolio } from '../lib/types'
import { Card, Loading } from '../components/ui'

export function DashboardPage() {
  const [account, setAccount] = useState<Account | null>(null)
  const [portfolios, setPortfolios] = useState<Portfolio[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    Promise.allSettled([
      api.get<{ account: Account }>('/accounts'),
      api.get<{ items: Portfolio[] }>('/portfolios'),
    ]).then(([acc, pf]) => {
      if (cancelled) return
      if (acc.status === 'fulfilled') setAccount(acc.value.account)
      if (pf.status === 'fulfilled') setPortfolios(pf.value.items)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) return <Loading />

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Дашборд</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Счёт">
          {account ? (
            <div className="flex flex-col gap-1">
              <p className="text-3xl font-semibold">{account.cashBalance}</p>
              <p className="text-sm text-zinc-500">{account.currencyCode} · доступно</p>
            </div>
          ) : (
            <p className="text-sm text-zinc-500">
              Счёт не создан. <Link to="/accounts" className="text-emerald-400 hover:underline">Создать →</Link>
            </p>
          )}
        </Card>
        <Card title="Портфели">
          <p className="text-3xl font-semibold">{portfolios.length}</p>
          <p className="text-sm text-zinc-500">
            <Link to="/portfolios" className="text-emerald-400 hover:underline">Открыть список →</Link>
          </p>
        </Card>
      </div>
    </div>
  )
}
