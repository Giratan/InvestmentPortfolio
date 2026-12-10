import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { CatalogAsset, CorporateAction, CorporateActionPage } from '../../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Select, Table } from '../../components/ui'

export function AdminCorporateActionsPage() {
  const [items, setItems] = useState<CorporateAction[]>([])
  const [assets, setAssets] = useState<CatalogAsset[]>([])
  const [typeFilter, setTypeFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState({ assetId: '', type: 'DIVIDEND' as 'DIVIDEND' | 'SPLIT', amountPerShare: '', splitRatio: '', exDate: '', payDate: '' })

  const reload = useCallback(async () => {
    const params = new URLSearchParams({ limit: '200' })
    if (typeFilter) params.set('type', typeFilter)
    const [ca, a] = await Promise.allSettled([
      api.get<CorporateActionPage>(`/corporate-actions?${params}`),
      api.get<{ items: CatalogAsset[] }>('/catalog/assets?limit=100'),
    ])
    if (ca.status === 'fulfilled') setItems(ca.value.items)
    if (a.status === 'fulfilled') setAssets(a.value.items.filter((x) => x.isActive))
    setLoading(false)
  }, [typeFilter])

  useEffect(() => {
    void reload()
  }, [reload])

  const create = (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    void (async () => {
      try {
        await api.post('/corporate-actions', {
          assetId: form.assetId,
          type: form.type,
          ...(form.type === 'DIVIDEND' && form.amountPerShare ? { amountPerShare: form.amountPerShare } : {}),
          ...(form.type === 'SPLIT' && form.splitRatio ? { splitRatio: form.splitRatio } : {}),
          exDate: form.exDate,
          ...(form.payDate ? { payDate: form.payDate } : {}),
        })
        setNotice('Корпоративное действие создано.')
        setForm({ assetId: '', type: 'DIVIDEND', amountPerShare: '', splitRatio: '', exDate: '', payDate: '' })
        await reload()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось создать действие.')
      }
    })()
  }

  const remove = async (id: string) => {
    setError(null)
    try {
      await api.delete(`/corporate-actions/${id}`)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось удалить.')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Корпоративные действия" description="Дивиденды и сплиты — влияют на позиции и доходность пользователей" />

      <Card title="Новое действие">
        <form onSubmit={create} className="grid gap-3 md:grid-cols-6">
          <Select required value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })} className="md:col-span-2">
            <option value="">Актив…</option>
            {assets.map((a) => <option key={a.id} value={a.id}>{a.ticker} — {a.name}</option>)}
          </Select>
          <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as 'DIVIDEND' | 'SPLIT' })}>
            <option value="DIVIDEND">Дивиденд</option>
            <option value="SPLIT">Сплит</option>
          </Select>
          {form.type === 'DIVIDEND' ? (
            <Input placeholder="На акцию" required value={form.amountPerShare} onChange={(e) => setForm({ ...form, amountPerShare: e.target.value })} />
          ) : (
            <Input placeholder="Коэффициент (2:1 → 2)" required value={form.splitRatio} onChange={(e) => setForm({ ...form, splitRatio: e.target.value })} />
          )}
          <Input type="date" required value={form.exDate} onChange={(e) => setForm({ ...form, exDate: e.target.value })} />
          <Input type="date" value={form.payDate} onChange={(e) => setForm({ ...form, payDate: e.target.value })} />
          <div className="md:col-span-6 flex items-center gap-3">
            <Button type="submit">Создать</Button>
            <ErrorNotice message={error} />
            {notice && <p className="text-sm text-up">{notice}</p>}
          </div>
        </form>
      </Card>

      <Card title="Существующие">
        <div className="mb-4 flex items-center gap-3">
          <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="w-40">
            <option value="">Все типы</option>
            <option value="DIVIDEND">Дивиденды</option>
            <option value="SPLIT">Сплиты</option>
          </Select>
        </div>
        {loading ? <Loading /> : items.length === 0 ? <EmptyState text="Корпоративных действий нет." /> : (
          <Table head={['Актив', 'Тип', 'Значение', 'Ex-date', 'Pay-date', 'Источник', '']}>
            {items.map((a) => (
              <tr key={a.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{a.asset ? `${a.asset.ticker} — ${a.asset.name}` : a.assetId}</td>
                <td className="px-3 py-2.5"><Badge tone={a.type === 'DIVIDEND' ? 'up' : 'accent'}>{a.type === 'DIVIDEND' ? 'дивиденд' : 'сплит'}</Badge></td>
                <td className="px-3 py-2.5">{a.type === 'DIVIDEND' ? `${a.amountPerShare ?? '—'}/акц` : `×${a.splitRatio ?? '—'}`}</td>
                <td className="px-3 py-2.5 text-ink-400">{a.exDate}</td>
                <td className="px-3 py-2.5 text-ink-400">{a.payDate ?? '—'}</td>
                <td className="px-3 py-2.5 text-ink-400">{a.source}</td>
                <td className="px-3 py-2.5">
                  <Button variant="danger" className="px-2 py-1 text-xs" onClick={() => void remove(a.id)}>Удалить</Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
