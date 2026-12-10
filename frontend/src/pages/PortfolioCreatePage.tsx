import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import type { CatalogAsset, CatalogCurrency, Portfolio } from '../lib/types'
import { Button, Card, ErrorNotice, Input, Loading, Select } from '../components/ui'

interface PositionRow {
  assetId: string
  quantity: string
  weight: string
  purchasePrice: string
}

const emptyRow: PositionRow = { assetId: '', quantity: '', weight: '', purchasePrice: '' }

export function PortfolioCreatePage() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [currencyId, setCurrencyId] = useState('')
  const [rows, setRows] = useState<PositionRow[]>([{ ...emptyRow }])
  const [currencies, setCurrencies] = useState<CatalogCurrency[]>([])
  const [assets, setAssets] = useState<CatalogAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      api.get<{ items: CatalogCurrency[] }>('/catalog/currencies'),
      api.get<{ items: CatalogAsset[] }>('/catalog/assets?limit=200'),
    ])
      .then(([cur, ast]) => {
        if (cancelled) return
        setCurrencies(cur.items)
        setAssets(ast.items.filter((a) => a.isActive))
        if (cur.items.length > 0) setCurrencyId(cur.items[0]!.id)
        setLoading(false)
      })
      .catch(() => setLoading(false))
    return () => {
      cancelled = true
    }
  }, [])

  const updateRow = (index: number, patch: Partial<PositionRow>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const positions = rows
      .filter((r) => r.assetId)
      .map((r) => ({
        assetId: r.assetId,
        quantity: r.quantity || '0',
        weight: r.weight || '0',
        purchasePrice: r.purchasePrice || '0',
      }))
    if (positions.length === 0) {
      setError('Добавьте хотя бы один актив.')
      return
    }
    setPending(true)
    try {
      const body = await api.post<{ item: Portfolio }>('/portfolios', {
        name: name.trim(),
        baseCurrencyId: currencyId,
        positions,
      })
      navigate(`/portfolios/${body.item.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать портфель.')
    } finally {
      setPending(false)
    }
  }

  if (loading) return <Loading />

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold">Новый портфель</h1>
      <Card>
        <form onSubmit={onSubmit} className="flex flex-col gap-5">
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-400">Название</span>
              <Input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="Мой портфель" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ink-400">Базовая валюта</span>
              <Select required value={currencyId} onChange={(e) => setCurrencyId(e.target.value)}>
                {currencies.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
                ))}
              </Select>
            </label>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-medium text-ink-300">Позиции</p>
              <Button type="button" variant="secondary" onClick={() => setRows((p) => [...p, { ...emptyRow }])}>
                + Актив
              </Button>
            </div>
            <div className="flex flex-col gap-3">
              {rows.map((row, i) => (
                <div key={i} className="grid gap-2 rounded-lg border border-ink-800 bg-ink-900/50 p-3 md:grid-cols-5">
                  <Select
                    className="md:col-span-2"
                    value={row.assetId}
                    onChange={(e) => updateRow(i, { assetId: e.target.value })}
                  >
                    <option value="">Выберите актив…</option>
                    {assets.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.ticker} — {a.name} ({a.currency.code})
                      </option>
                    ))}
                  </Select>
                  <Input placeholder="Кол-во" value={row.quantity} onChange={(e) => updateRow(i, { quantity: e.target.value })} />
                  <Input placeholder="Вес %" value={row.weight} onChange={(e) => updateRow(i, { weight: e.target.value })} />
                  <div className="flex gap-2">
                    <Input placeholder="Цена покупки" value={row.purchasePrice} onChange={(e) => updateRow(i, { purchasePrice: e.target.value })} />
                    {rows.length > 1 && (
                      <Button type="button" variant="ghost" onClick={() => setRows((p) => p.filter((_, j) => j !== i))}>
                        ✕
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <ErrorNotice message={error} />
          <div className="flex gap-3">
            <Button type="submit" disabled={pending}>{pending ? 'Создание…' : 'Создать портфель'}</Button>
            <Button type="button" variant="secondary" onClick={() => navigate('/portfolios')}>Отмена</Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
