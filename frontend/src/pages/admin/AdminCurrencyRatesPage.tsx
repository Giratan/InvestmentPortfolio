import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { CurrencyRatePage, CurrencyRateRecord } from '../../lib/types'
import { Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Table } from '../../components/ui'

export function AdminCurrencyRatesPage() {
  const [rates, setRates] = useState<CurrencyRateRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [form, setForm] = useState({ base: 'USD', quote: 'RUB', rate: '', rateDate: '' })

  const reload = useCallback(async () => {
    const body = await api.get<CurrencyRatePage>('/currency-rates?limit=200')
    setRates(body.items)
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload().catch(() => setError('Не удалось загрузить курсы.'))
  }, [reload])

  const upsert = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    try {
      await api.post('/currency-rates', {
        baseCurrencyCode: form.base.trim().toUpperCase(),
        quoteCurrencyCode: form.quote.trim().toUpperCase(),
        rate: form.rate,
        ...(form.rateDate ? { rateDate: form.rateDate } : {}),
      })
      setNotice('Курс сохранён.')
      setForm({ ...form, rate: '', rateDate: '' })
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить курс.')
    }
  }

  const sync = async () => {
    setSyncing(true)
    setError(null)
    setNotice(null)
    try {
      const res = await api.post<{ syncedCount: number; rateDate: string }>('/currency-rates/sync')
      setNotice(`Синхронизировано курсов: ${res.syncedCount} на ${res.rateDate}`)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Источник курсов недоступен.')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Валютные курсы"
        description="Курсы для переоценки позиций и операций"
        actions={<Button variant="secondary" onClick={() => void sync()} disabled={syncing}>{syncing ? 'Синхронизация…' : 'Синхронизировать с ЦБ'}</Button>}
      />

      <Card title="Ручной курс">
        <form onSubmit={upsert} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Базовая</span>
            <Input className="w-24" required maxLength={3} value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Котируемая</span>
            <Input className="w-24" required maxLength={3} value={form.quote} onChange={(e) => setForm({ ...form, quote: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Курс</span>
            <Input className="w-36" required placeholder="91.50" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Дата (опц.)</span>
            <Input type="date" value={form.rateDate} onChange={(e) => setForm({ ...form, rateDate: e.target.value })} />
          </label>
          <Button type="submit">Сохранить</Button>
          <ErrorNotice message={error} />
          {notice && <p className="text-sm text-up">{notice}</p>}
        </form>
      </Card>

      <Card title="Текущие курсы">
        {loading ? <Loading /> : rates.length === 0 ? <EmptyState text="Курсов нет — запустите синхронизацию." /> : (
          <Table head={['Пара', 'Курс', 'Дата', 'Источник']}>
            {rates.map((r) => (
              <tr key={r.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{r.baseCurrencyCode} → {r.quoteCurrencyCode}</td>
                <td className="px-3 py-2.5">{r.rate}</td>
                <td className="px-3 py-2.5 text-ink-400">{r.rateDate}</td>
                <td className="px-3 py-2.5 text-ink-400">{r.source}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
