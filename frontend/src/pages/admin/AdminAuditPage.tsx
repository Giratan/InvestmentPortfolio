import { useCallback, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import type { AuditEvent, AuditEventPage } from '../../lib/types'
import { Badge, Button, Card, EmptyState, Input, Loading, PageHeader, Select, Table } from '../../components/ui'

const ACTIONS = [
  'USER_CREATED', 'USER_UPDATED',
  'CATALOG_CURRENCY_CREATED', 'CATALOG_SECTOR_CREATED', 'CATALOG_ASSET_CREATED', 'CATALOG_ASSET_STATUS_CHANGED',
  'MARKET_DATA_SOURCE_CREATED', 'MARKET_DATA_SOURCE_UPDATED', 'MARKET_DATA_HISTORICAL_QUOTES_IMPORTED',
  'PROVIDER_QUOTES_FETCH', 'QUOTE_IMPORT',
  'CURRENCY_RATE_UPSERT', 'CURRENCY_RATE_SYNC',
  'BENCHMARK_RATE_SYNC',
  'CORPORATE_ACTION_CREATE', 'CORPORATE_ACTION_DELETE',
] as const

export function AdminAuditPage() {
  const [items, setItems] = useState<AuditEvent[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [filters, setFilters] = useState({ action: '', entityType: '', userId: '', from: '', through: '' })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (cursor?: string) => {
    const params = new URLSearchParams({ limit: '50' })
    if (filters.action) params.set('action', filters.action)
    if (filters.entityType) params.set('entityType', filters.entityType)
    if (filters.userId) params.set('userId', filters.userId)
    if (filters.from) params.set('from', filters.from)
    if (filters.through) params.set('through', filters.through)
    if (cursor) params.set('cursor', cursor)
    const body = await api.get<AuditEventPage>(`/audit-events?${params}`)
    setItems((prev) => (cursor ? [...prev, ...body.items] : body.items))
    setNextCursor(body.nextCursor)
  }, [filters])

  useEffect(() => {
    setLoading(true)
    load()
      .catch(() => setError('Не удалось загрузить журнал.'))
      .finally(() => setLoading(false))
  }, [load])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Журнал аудита" description="Все изменяющие операции в системе" />

      <Card>
        <div className="mb-4 grid gap-2 md:grid-cols-5">
          <Select value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })}>
            <option value="">Все действия</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
          <Input placeholder="Entity type" value={filters.entityType} onChange={(e) => setFilters({ ...filters, entityType: e.target.value })} />
          <Input placeholder="User ID" value={filters.userId} onChange={(e) => setFilters({ ...filters, userId: e.target.value })} />
          <Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <Input type="date" value={filters.through} onChange={(e) => setFilters({ ...filters, through: e.target.value })} />
        </div>
        {error && <p className="mb-3 text-sm text-down">{error}</p>}

        {loading ? <Loading /> : items.length === 0 ? <EmptyState text="Событий нет." /> : (
          <>
            <Table head={['Время', 'Действие', 'Сущность', 'Пользователь', 'IP', 'Детали']}>
              {items.map((ev) => (
                <tr key={ev.id} className="hover:bg-ink-800/30">
                  <td className="whitespace-nowrap px-3 py-2.5 text-ink-400">{ev.createdAt.slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-3 py-2.5"><Badge tone="accent">{ev.action}</Badge></td>
                  <td className="px-3 py-2.5 text-ink-300">{ev.entityType}{ev.entityId ? ` · ${ev.entityId.slice(0, 8)}…` : ''}</td>
                  <td className="px-3 py-2.5 text-ink-400">{ev.userId ? `${ev.userId.slice(0, 8)}…` : 'system'}</td>
                  <td className="px-3 py-2.5 text-ink-500">{ev.ipAddress ?? '—'}</td>
                  <td className="max-w-56 truncate px-3 py-2.5 text-xs text-ink-500" title={ev.details ? JSON.stringify(ev.details) : ''}>
                    {ev.details ? JSON.stringify(ev.details) : '—'}
                  </td>
                </tr>
              ))}
            </Table>
            {nextCursor && (
              <Button variant="secondary" className="mt-4" onClick={() => void load(nextCursor)}>Загрузить ещё</Button>
            )}
          </>
        )}
      </Card>
    </div>
  )
}
