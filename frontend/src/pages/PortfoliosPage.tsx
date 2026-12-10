import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Portfolio } from '../lib/types'
import { Button, Card, EmptyState, Loading } from '../components/ui'

function fmt(value: string): string {
  const n = Number(value)
  return Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) : value
}

export function PortfoliosPage() {
  const [items, setItems] = useState<Portfolio[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    api.get<{ items: Portfolio[] }>('/portfolios')
      .then((body) => {
        if (!cancelled) setItems(body.items)
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) return <Loading />

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Портфели</h1>
        <Link to="/portfolios/new">
          <Button>+ Новый портфель</Button>
        </Link>
      </div>
      {items.length === 0 ? (
        <Card>
          <EmptyState text="Портфелей пока нет — создайте первый." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((portfolio) => (
            <Link key={portfolio.id} to={`/portfolios/${portfolio.id}`} className="group">
              <Card className="h-full transition-colors group-hover:border-accent-500/40">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold">{portfolio.name}</p>
                    <p className="mt-1 text-xs text-ink-500">{portfolio.baseCurrency.code}</p>
                  </div>
                  <p className="text-xl font-semibold">{fmt(portfolio.investedAmount)}</p>
                </div>
                <p className="mt-3 text-xs text-ink-500">{portfolio.positions.length} позиций</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
