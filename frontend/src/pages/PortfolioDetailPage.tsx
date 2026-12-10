import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import type {
  Portfolio,
  PortfolioTrade,
  PortfolioValuation,
  RebalancePlan,
} from '../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, Select, Stat, Table } from '../components/ui'

function fmt(value: string | undefined | null, digits = 2): string {
  if (value === undefined || value === null || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return value
  return n.toLocaleString('ru-RU', { maximumFractionDigits: digits })
}

function pnlTone(value: string | undefined): 'up' | 'down' | 'neutral' {
  if (!value) return 'neutral'
  const n = Number(value)
  if (n > 0) return 'up'
  if (n < 0) return 'down'
  return 'neutral'
}

export function PortfolioDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null)
  const [valuation, setValuation] = useState<PortfolioValuation | null>(null)
  const [rebalance, setRebalance] = useState<RebalancePlan | null>(null)
  const [trades, setTrades] = useState<PortfolioTrade[]>([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'positions' | 'trades' | 'rebalance'>('positions')

  const [tradeForm, setTradeForm] = useState({ assetId: '', side: 'BUY' as 'BUY' | 'SELL', quantity: '', price: '', fee: '' })
  const [tradePending, setTradePending] = useState(false)
  const [tradeError, setTradeError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!id) return
    const [pf, val, rb, tr] = await Promise.allSettled([
      api.get<{ item: Portfolio }>(`/portfolios/${id}`),
      api.get<PortfolioValuation>(`/portfolios/${id}/valuation`),
      api.get<RebalancePlan>(`/portfolios/${id}/rebalancing`),
      api.get<{ items: PortfolioTrade[] }>(`/portfolios/${id}/trades?limit=50`),
    ])
    if (pf.status === 'fulfilled') setPortfolio(pf.value.item)
    if (val.status === 'fulfilled') setValuation(val.value)
    if (rb.status === 'fulfilled') setRebalance(rb.value)
    if (tr.status === 'fulfilled') setTrades(tr.value.items)
    setLoading(false)
  }, [id])

  useEffect(() => {
    setLoading(true)
    void reload()
  }, [reload])

  const submitTrade = async (event: FormEvent) => {
    event.preventDefault()
    if (!id || !tradeForm.assetId) return
    setTradeError(null)
    setTradePending(true)
    try {
      await api.post(`/portfolios/${id}/trades`, {
        assetId: tradeForm.assetId,
        side: tradeForm.side,
        quantity: tradeForm.quantity,
        price: tradeForm.price,
        ...(tradeForm.fee ? { fee: tradeForm.fee } : {}),
      })
      setTradeForm({ assetId: '', side: 'BUY', quantity: '', price: '', fee: '' })
      await reload()
    } catch (err) {
      setTradeError(err instanceof Error ? err.message : 'Сделка не выполнена.')
    } finally {
      setTradePending(false)
    }
  }

  if (loading) return <Loading />
  if (!portfolio || !valuation) {
    return <ErrorNotice message="Портфель не найден." />
  }

  const currency = valuation.portfolioCurrencyCode
  const tabs = [
    { key: 'positions' as const, label: `Позиции (${valuation.positions.length})` },
    { key: 'trades' as const, label: `Сделки (${trades.length})` },
    { key: 'rebalance' as const, label: 'Ребалансинг' },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between">
        <div>
          <Link to="/portfolios" className="text-xs text-ink-500 hover:text-ink-300">← Портфели</Link>
          <h1 className="mt-1 text-2xl font-bold">{portfolio.name}</h1>
          <p className="text-sm text-ink-500">{currency} · инвестировано {fmt(valuation.investedAmount)}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat label="Рыночная стоимость" value={fmt(valuation.totals.marketValuePortfolioCurrency)} hint={currency} />
        <Stat
          label="Нереализованный P&L"
          value={fmt(valuation.totals.unrealizedProfitLoss)}
          tone={pnlTone(valuation.totals.unrealizedProfitLoss)}
          hint={valuation.totals.unrealizedProfitLoss ? `${currency}` : undefined}
        />
        <Stat label="Всего" value={fmt(valuation.totals.totalPortfolioValue)} hint={currency} />
        <Stat label="Себестоимость" value={fmt(valuation.totals.costBasisPortfolioCurrency)} hint={currency} />
      </div>

      {valuation.unpricedPositions > 0 && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          {valuation.unpricedPositions} позиций без актуальной котировки — оценка неполная.
        </p>
      )}

      <div className="flex gap-1 border-b border-ink-800">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`cursor-pointer px-4 py-2 text-sm transition-colors ${
              tab === t.key ? 'border-b-2 border-accent-500 font-medium text-accent-300' : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'positions' && (
        <Card>
          <Table head={['Тикер', 'Название', 'Кол-во', 'Цена', 'Вес', 'Рын. стоимость', 'P&L']}>
            {valuation.positions.map((p) => (
              <tr key={p.positionId} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{p.ticker}</td>
                <td className="px-3 py-2.5 text-ink-400">{p.name}</td>
                <td className="px-3 py-2.5">{fmt(p.quantity, 6)}</td>
                <td className="px-3 py-2.5">
                  {fmt(p.latestPrice)}
                  {p.latestTradeDate && <span className="ml-1 text-xs text-ink-500">{p.latestTradeDate}</span>}
                </td>
                <td className="px-3 py-2.5">{fmt(p.weight, 1)}%</td>
                <td className="px-3 py-2.5">{fmt(p.marketValuePortfolioCurrency)}</td>
                <td className={`px-3 py-2.5 ${pnlTone(p.unrealizedProfitLoss) === 'up' ? 'text-up' : pnlTone(p.unrealizedProfitLoss) === 'down' ? 'text-down' : ''}`}>
                  {fmt(p.unrealizedProfitLoss)}
                </td>
              </tr>
            ))}
            {valuation.positions.length === 0 && (
              <tr><td colSpan={7}><EmptyState text="В портфеле нет позиций." /></td></tr>
            )}
          </Table>
        </Card>
      )}

      {tab === 'trades' && (
        <div className="flex flex-col gap-4">
          <Card title="Новая сделка">
            <form onSubmit={submitTrade} className="grid gap-3 md:grid-cols-6">
              <Select
                className="md:col-span-2"
                required
                value={tradeForm.assetId}
                onChange={(e) => setTradeForm({ ...tradeForm, assetId: e.target.value })}
              >
                <option value="">Актив…</option>
                {valuation.positions.map((p) => (
                  <option key={p.assetId} value={p.assetId}>
                    {p.ticker} — {p.name}
                  </option>
                ))}
              </Select>
              <Select value={tradeForm.side} onChange={(e) => setTradeForm({ ...tradeForm, side: e.target.value as 'BUY' | 'SELL' })}>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </Select>
              <Input placeholder="Кол-во" required value={tradeForm.quantity} onChange={(e) => setTradeForm({ ...tradeForm, quantity: e.target.value })} />
              <Input placeholder="Цена" required value={tradeForm.price} onChange={(e) => setTradeForm({ ...tradeForm, price: e.target.value })} />
              <Input placeholder="Комиссия (опц.)" value={tradeForm.fee} onChange={(e) => setTradeForm({ ...tradeForm, fee: e.target.value })} />
              <div className="md:col-span-6 flex items-center gap-3">
                <Button type="submit" disabled={tradePending || !tradeForm.assetId}>
                  {tradePending ? 'Выполнение…' : 'Исполнить'}
                </Button>
                <ErrorNotice message={tradeError} />
              </div>
            </form>
          </Card>

          <Card title="История сделок">
            <Table head={['Дата', 'Сторона', 'Актив', 'Кол-во', 'Цена', 'Сумма', 'P&L']}>
              {trades.map((t) => (
                <tr key={t.id} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5 text-ink-400">{t.executedAt.slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={t.side === 'BUY' ? 'up' : 'down'}>{t.side}</Badge>
                  </td>
                  <td className="px-3 py-2.5 font-medium">{t.asset.ticker}</td>
                  <td className="px-3 py-2.5">{fmt(t.quantity, 6)}</td>
                  <td className="px-3 py-2.5">{fmt(t.price)}</td>
                  <td className="px-3 py-2.5">{fmt(t.settledAmount)}</td>
                  <td className={`px-3 py-2.5 ${pnlTone(t.realizedProfitLoss) === 'up' ? 'text-up' : pnlTone(t.realizedProfitLoss) === 'down' ? 'text-down' : ''}`}>
                    {fmt(t.realizedProfitLoss)}
                  </td>
                </tr>
              ))}
              {trades.length === 0 && (
                <tr><td colSpan={7}><EmptyState text="Сделок пока нет." /></td></tr>
              )}
            </Table>
          </Card>
        </div>
      )}

      {tab === 'rebalance' && (
        <Card title="Предложения по ребалансингу">
          {rebalance && rebalance.suggestions.length > 0 ? (
            <Table head={['Тикер', 'Текущий вес', 'Целевой', 'Дрейф', 'Сторона', 'Кол-во', 'Сумма']}>
              {rebalance.suggestions.map((s) => (
                <tr key={s.positionId} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5 font-medium">{s.ticker}</td>
                  <td className="px-3 py-2.5">{fmt(s.currentWeight, 1)}%</td>
                  <td className="px-3 py-2.5">{fmt(s.targetWeight, 1)}%</td>
                  <td className="px-3 py-2.5">{fmt(s.drift, 1)}%</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={s.suggestedSide === 'BUY' ? 'up' : s.suggestedSide === 'SELL' ? 'down' : 'neutral'}>
                      {s.suggestedSide}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5">{fmt(s.suggestedQuantity, 6)}</td>
                  <td className="px-3 py-2.5">{fmt(s.estimatedAmountPortfolioCurrency)}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState text="Портфель сбалансирован или данных для ребалансинга недостаточно." />
          )}
        </Card>
      )}
    </div>
  )
}
