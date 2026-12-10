import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { Portfolio } from '../lib/types'
import { Card, Loading } from '../components/ui'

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
      </div>
      {items.length === 0 ? (
        <Card>
          <p className="text-sm text-zinc-500">Портфелей пока нет — создание будет добавлено на следующем шаге.</p>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((portfolio) => (
            <Link key={portfolio.id} to={`/portfolios/${portfolio.id}`}>
              <Card title={portfolio.name}>
                <p className="text-2xl font-semibold">{portfolio.investedAmount}</p>
                <p className="text-sm text-zinc-500">
                  {portfolio.baseCurrency.code} · {portfolio.positions.length} позиций
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
