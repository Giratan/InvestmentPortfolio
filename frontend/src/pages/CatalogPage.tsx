import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { CatalogAsset } from '../lib/types'
import { Badge, Card, EmptyState, Input, Loading, Table } from '../components/ui'

export function CatalogPage() {
  const [items, setItems] = useState<CatalogAsset[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (query: string) => {
    setLoading(true)
    const params = new URLSearchParams({ limit: '100' })
    if (query.trim()) params.set('search', query.trim())
    try {
      const body = await api.get<{ items: CatalogAsset[] }>(`/catalog/assets?${params}`)
      setItems(body.items)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => void load(search), 250)
    return () => clearTimeout(timer)
  }, [search, load])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Каталог активов</h1>
        <Input
          placeholder="Поиск по тикеру или названию…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-72"
        />
      </div>
      <Card>
        {loading ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState text="Активы не найдены." />
        ) : (
          <Table head={['Тикер', 'Название', 'Тип', 'Валюта', 'Сектор', 'Статус']}>
            {items.map((asset) => (
              <tr key={asset.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{asset.ticker}</td>
                <td className="px-3 py-2.5 text-ink-300">{asset.name}</td>
                <td className="px-3 py-2.5 text-ink-400">{asset.assetType.name}</td>
                <td className="px-3 py-2.5 text-ink-400">{asset.currency.code}</td>
                <td className="px-3 py-2.5 text-ink-400">{asset.sector?.name ?? '—'}</td>
                <td className="px-3 py-2.5">
                  <Badge tone={asset.isActive ? 'up' : 'neutral'}>{asset.isActive ? 'активен' : 'неактивен'}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  )
}
