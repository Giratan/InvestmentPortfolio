import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { CatalogAsset, MarketDataSource } from '../../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Select, Table, Textarea } from '../../components/ui'

const AUTH_TYPES = ['NONE', 'BEARER_TOKEN_ENV', 'API_KEY_HEADER_ENV', 'API_KEY_QUERY_ENV'] as const

export function AdminMarketDataPage() {
  const [sources, setSources] = useState<MarketDataSource[]>([])
  const [assets, setAssets] = useState<CatalogAsset[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const [form, setForm] = useState({
    code: '', name: '', endpointTemplate: '', authType: 'NONE' as (typeof AUTH_TYPES)[number],
    credentialEnvKey: '', credentialHeaderName: '', priority: '100', pollIntervalSeconds: '60',
  })
  const [importForm, setImportForm] = useState({ sourceId: '', assetId: '', from: '', through: '' })
  const [mappingSourceId, setMappingSourceId] = useState('')
  const [mappingSample, setMappingSample] = useState('')
  const [mappingResult, setMappingResult] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [s, a] = await Promise.allSettled([
      api.get<{ items: MarketDataSource[] }>('/market-data/sources'),
      api.get<{ items: CatalogAsset[] }>('/catalog/assets?limit=100'),
    ])
    if (s.status === 'fulfilled') setSources(s.value.items)
    if (a.status === 'fulfilled') setAssets(a.value.items.filter((x) => x.isActive))
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError(null)
    setNotice(null)
    try {
      await fn()
      setNotice(ok)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Операция не удалась.')
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await api.post('/market-data/sources', {
        code: form.code.trim(),
        name: form.name.trim(),
        endpointTemplate: form.endpointTemplate.trim(),
        authType: form.authType,
        ...(form.credentialEnvKey ? { credentialEnvKey: form.credentialEnvKey.trim() } : {}),
        ...(form.credentialHeaderName ? { credentialHeaderName: form.credentialHeaderName.trim() } : {}),
        priority: Number(form.priority) || 100,
        pollIntervalSeconds: Number(form.pollIntervalSeconds) || 60,
      })
      setShowCreate(false)
      setForm({ code: '', name: '', endpointTemplate: '', authType: 'NONE', credentialEnvKey: '', credentialHeaderName: '', priority: '100', pollIntervalSeconds: '60' })
    }, 'Источник создан.')
  }

  const toggle = (s: MarketDataSource) =>
    void run(() => api.patch(`/market-data/sources/${s.id}`, { isEnabled: !s.isEnabled }), s.isEnabled ? 'Источник выключен.' : 'Источник включён.')

  const suggestMapping = async () => {
    setError(null)
    setMappingResult(null)
    try {
      const sample = JSON.parse(mappingSample)
      const res = await api.post<{ suggestion: unknown }>(`/market-data/sources/${mappingSourceId}/mapping-suggestions`, { sample })
      setMappingResult(JSON.stringify(res.suggestion, null, 2))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось построить маппинг.')
    }
  }

  const importQuotes = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const res = await api.post<{ item: { importedCount: number } }>(`/market-data/sources/${importForm.sourceId}/historical-quotes/import`, {
        assetId: importForm.assetId,
        from: importForm.from,
        through: importForm.through,
      })
      setNotice(`Импортировано котировок: ${res.item.importedCount}`)
    }, '')
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Источники рыночных данных"
        description="Провайдеры котировок, исторический импорт и маппинг ответов"
        actions={<Button onClick={() => setShowCreate(!showCreate)}>{showCreate ? 'Скрыть форму' : 'Добавить источник'}</Button>}
      />

      {showCreate && (
        <Card title="Новый источник">
          <form onSubmit={create} className="grid gap-3 md:grid-cols-4">
            <Input placeholder="Код (MOEX)" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <Input placeholder="Название" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input placeholder="Endpoint template (https://…)" required value={form.endpointTemplate} onChange={(e) => setForm({ ...form, endpointTemplate: e.target.value })} className="md:col-span-2" />
            <Select value={form.authType} onChange={(e) => setForm({ ...form, authType: e.target.value as typeof form.authType })}>
              {AUTH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
            <Input placeholder="ENV-ключ креда (опц.)" value={form.credentialEnvKey} onChange={(e) => setForm({ ...form, credentialEnvKey: e.target.value })} />
            <Input placeholder="Header (опц.)" value={form.credentialHeaderName} onChange={(e) => setForm({ ...form, credentialHeaderName: e.target.value })} />
            <Input placeholder="Приоритет" type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} />
            <Input placeholder="Интервал опроса, сек" type="number" value={form.pollIntervalSeconds} onChange={(e) => setForm({ ...form, pollIntervalSeconds: e.target.value })} />
            <div className="md:col-span-4"><Button type="submit">Создать источник</Button></div>
          </form>
        </Card>
      )}

      <Card>
        <div className="mb-4 flex items-center gap-3">
          <ErrorNotice message={error} />
          {notice && <p className="text-sm text-up">{notice}</p>}
        </div>
        {loading ? <Loading /> : sources.length === 0 ? <EmptyState text="Источники не настроены." /> : (
          <Table head={['Код', 'Название', 'Приоритет', 'Интервал', 'Статус', 'Последний опрос', 'Ошибки', '']}>
            {sources.map((s) => (
              <tr key={s.id} className="hover:bg-ink-800/30">
                <td className="px-3 py-2.5 font-medium">{s.code}</td>
                <td className="px-3 py-2.5 text-ink-300">{s.name}</td>
                <td className="px-3 py-2.5 text-ink-400">{s.priority}</td>
                <td className="px-3 py-2.5 text-ink-400">{s.pollIntervalSeconds}s</td>
                <td className="px-3 py-2.5">
                  <Badge tone={s.isEnabled ? 'up' : 'down'}>{s.isEnabled ? 'вкл' : 'выкл'}</Badge>
                  {s.lastErrorCode && <Badge tone="down">{s.lastErrorCode}</Badge>}
                </td>
                <td className="px-3 py-2.5 text-ink-400">{s.lastPolledAt ? s.lastPolledAt.slice(0, 16).replace('T', ' ') : '—'}</td>
                <td className="px-3 py-2.5 text-ink-400">{s.consecutiveFailures || '—'}</td>
                <td className="px-3 py-2.5">
                  <Button variant={s.isEnabled ? 'danger' : 'secondary'} className="px-2 py-1 text-xs" onClick={() => toggle(s)}>
                    {s.isEnabled ? 'Выключить' : 'Включить'}
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Импорт исторических котировок">
          <form onSubmit={importQuotes} className="grid gap-3">
            <Select required value={importForm.sourceId} onChange={(e) => setImportForm({ ...importForm, sourceId: e.target.value })}>
              <option value="">Источник…</option>
              {sources.filter((s) => s.isEnabled).map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
            <Select required value={importForm.assetId} onChange={(e) => setImportForm({ ...importForm, assetId: e.target.value })}>
              <option value="">Актив…</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.ticker} — {a.name}</option>)}
            </Select>
            <div className="flex gap-2">
              <Input type="date" required value={importForm.from} onChange={(e) => setImportForm({ ...importForm, from: e.target.value })} />
              <Input type="date" required value={importForm.through} onChange={(e) => setImportForm({ ...importForm, through: e.target.value })} />
            </div>
            <Button type="submit" disabled={!importForm.sourceId || !importForm.assetId}>Импортировать</Button>
          </form>
        </Card>

        <Card title="Подбор mapping-профиля">
          <div className="grid gap-3">
            <Select value={mappingSourceId} onChange={(e) => setMappingSourceId(e.target.value)}>
              <option value="">Источник…</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
            </Select>
            <Textarea
              rows={6}
              placeholder='Пример JSON-ответа провайдера, например {"data":{"last":123.4}}'
              value={mappingSample}
              onChange={(e) => setMappingSample(e.target.value)}
            />
            <Button variant="secondary" onClick={() => void suggestMapping()} disabled={!mappingSourceId || !mappingSample.trim()}>
              Предложить маппинг
            </Button>
            {mappingResult && (
              <pre className="overflow-x-auto rounded-lg bg-ink-950 p-3 text-xs text-ink-300">{mappingResult}</pre>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
