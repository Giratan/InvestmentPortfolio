import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { CatalogAsset, Watchlist } from '../lib/types'
import { Button, Card, EmptyState, Input, Loading, Select, Table } from '../components/ui'

export function WatchlistPage() {
  const [watchlists, setWatchlists] = useState<Watchlist[]>([])
  const [assets, setAssets] = useState<CatalogAsset[]>([])
  const [assetId, setAssetId] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [wl, cat] = await Promise.allSettled([
      api.get<{ items: Watchlist[] }>('/watchlists'),
      api.get<{ items: CatalogAsset[] }>('/catalog/assets?limit=200'),
    ])
    setWatchlists(wl.status === 'fulfilled' ? wl.value.items : [])
    setAssets(cat.status === 'fulfilled' ? cat.value.items.filter((a) => a.isActive) : [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const ensureWatchlist = async (): Promise<Watchlist | null> => {
    if (watchlists.length > 0) return watchlists[0]!
    const created = await api.post<{ watchlist: Watchlist }>('/watchlists', { name: 'Мой watchlist' })
    return created.watchlist
  }

  const addItem = async () => {
    setError(null)
    if (!assetId) return
    try {
      const wl = await ensureWatchlist()
      if (!wl) return
      await api.post(`/watchlists/${wl.id}/items`, { assetId, ...(note ? { note } : {}) })
      setAssetId('')
      setNote('')
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить актив.')
    }
  }

  const removeItem = async (watchlistId: string, itemId: string) => {
    try {
      await api.delete(`/watchlists/${watchlistId}/items/${itemId}`)
      await reload()
    } catch {
      setError('Не удалось удалить элемент.')
    }
  }

  if (loading) return <Loading />

  const allItems = watchlists.flatMap((wl) => wl.items.map((item) => ({ wl, item })))

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Watchlist</h1>

      <Card title="Добавить актив">
        <div className="flex flex-wrap gap-2">
          <Select value={assetId} onChange={(e) => setAssetId(e.target.value)} className="min-w-64 flex-1">
            <option value="">Выберите актив…</option>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>{a.ticker} — {a.name}</option>
            ))}
          </Select>
          <Input placeholder="Заметка (опц.)" value={note} onChange={(e) => setNote(e.target.value)} className="w-48" />
          <Button onClick={() => void addItem()} disabled={!assetId}>Добавить</Button>
        </div>
        {error && <p className="mt-2 text-sm text-down">{error}</p>}
      </Card>

      <Card title="Отслеживаемые активы">
        {allItems.length === 0 ? (
          <EmptyState text="Watchlist пуст — добавьте первый актив." />
        ) : (
          <Table head={['Тикер', 'Название', 'Валюта', 'Цена', 'Дата', 'Заметка', '']}>
            {allItems.map(({ wl, item }) => (
              <tr key={item.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{item.ticker}</td>
                <td className="px-3 py-2.5 text-ink-300">{item.name}</td>
                <td className="px-3 py-2.5 text-ink-400">{item.currencyCode}</td>
                <td className="px-3 py-2.5">{item.latestPrice ?? '—'}</td>
                <td className="px-3 py-2.5 text-ink-400">{item.latestPriceDate ?? '—'}</td>
                <td className="px-3 py-2.5 text-ink-400">{item.note ?? '—'}</td>
                <td className="px-3 py-2.5">
                  <Button variant="ghost" className="px-2 py-1 text-xs text-down" onClick={() => void removeItem(wl.id, item.id)}>
                    ✕
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
