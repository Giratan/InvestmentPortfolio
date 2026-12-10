import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { BenchmarkRatePage, BenchmarkRateObservation } from '../../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Select, Table } from '../../components/ui'

const CURRENCIES = ['RUB', 'USD', 'EUR'] as const
const today = () => new Date().toISOString().slice(0, 10)
const yearAgo = () => {
  const d = new Date()
  d.setFullYear(d.getFullYear() - 1)
  return d.toISOString().slice(0, 10)
}

export function AdminBenchmarkRatesPage() {
  const [currency, setCurrency] = useState<string>('RUB')
  const [from, setFrom] = useState(yearAgo())
  const [through, setThrough] = useState(today())
  const [items, setItems] = useState<BenchmarkRateObservation[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const body = await api.get<BenchmarkRatePage>(`/market-data/benchmark-rates/${currency}?from=${from}&through=${through}`)
      setItems(body.items)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить ставки.')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [currency, from, through])

  useEffect(() => {
    void load()
  }, [load])

  const sync = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    try {
      const res = await api.post<{ items: BenchmarkRateObservation[] }>(`/market-data/benchmark-rates/${currency}/sync`, { from, through })
      setNotice(`Синхронизировано ставок: ${res.items.length}`)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Источник ставок недоступен.')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Benchmark-ставки" description="Официальные ставки для сравнения доходности портфеля" />

      <Card title="Период и валюта">
        <form onSubmit={sync} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Валюта</span>
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-28">
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">С</span>
            <Input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">По</span>
            <Input type="date" required value={through} onChange={(e) => setThrough(e.target.value)} />
          </label>
          <Button type="submit">Синхронизировать</Button>
          <Button type="button" variant="secondary" onClick={() => void load()}>Обновить</Button>
          <ErrorNotice message={error} />
          {notice && <p className="text-sm text-up">{notice}</p>}
        </form>
      </Card>

      <Card title={`Ставки ${currency} (${items.length})`}>
        {loading ? <Loading /> : items.length === 0 ? <EmptyState text="Ставок за период нет." /> : (
          <Table head={['Дата', 'Ставка, %', 'Источник', 'Загружено']}>
            {items.map((r) => (
              <tr key={r.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{r.effectiveDate}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={Number(r.annualRatePercent) > 0 ? 'up' : 'neutral'}>{r.annualRatePercent}%</Badge>
                </td>
                <td className="px-3 py-2.5 text-ink-400">{r.sourceCode}</td>
                <td className="px-3 py-2.5 text-ink-400">{r.fetchedAt.slice(0, 10)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
