import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { AssetType, CatalogAsset, CatalogCurrency, CatalogSector } from '../../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Select, Table } from '../../components/ui'

type Tab = 'assets' | 'currencies' | 'sectors'

const TABS: { id: Tab; label: string; desc: string }[] = [
  { id: 'assets', label: 'Активы', desc: 'Ценные бумаги и фонды, доступные для инвестиций' },
  { id: 'currencies', label: 'Валюты', desc: 'Справочник валют для счетов, портфелей и курсов' },
  { id: 'sectors', label: 'Сектора', desc: 'Отраслевая классификация активов' },
]

export function AdminCatalogPage() {
  const [tab, setTab] = useState<Tab>('assets')
  const [assets, setAssets] = useState<CatalogAsset[]>([])
  const [currencies, setCurrencies] = useState<CatalogCurrency[]>([])
  const [sectors, setSectors] = useState<CatalogSector[]>([])
  const [assetTypes, setAssetTypes] = useState<AssetType[]>([])
  const [includeInactive, setIncludeInactive] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [assetForm, setAssetForm] = useState({ ticker: '', name: '', externalCode: '', assetType: 'STOCK', currencyId: '', sectorId: '' })
  const [currencyForm, setCurrencyForm] = useState({ code: '', name: '' })
  const [sectorForm, setSectorForm] = useState({ name: '' })
  const [showAssetForm, setShowAssetForm] = useState(false)
  const [showCurrencyForm, setShowCurrencyForm] = useState(false)
  const [showSectorForm, setShowSectorForm] = useState(false)

  const reload = useCallback(async () => {
    const params = new URLSearchParams({ limit: '100' })
    if (search) params.set('search', search)
    if (includeInactive) params.set('includeInactive', 'true')
    params.set('limit', '200')
    const [a, c, s, t] = await Promise.allSettled([
      api.get<{ items: CatalogAsset[] }>(`/catalog/assets?${params}`),
      api.get<{ items: CatalogCurrency[] }>('/catalog/currencies'),
      api.get<{ items: CatalogSector[] }>('/catalog/sectors'),
      api.get<{ items: AssetType[] }>('/catalog/asset-types'),
    ])
    if (a.status === 'fulfilled') setAssets(a.value.items)
    if (c.status === 'fulfilled') setCurrencies(c.value.items)
    if (s.status === 'fulfilled') setSectors(s.value.items)
    if (t.status === 'fulfilled') setAssetTypes(t.value.items)
    setLoading(false)
  }, [search, includeInactive])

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

  const createAsset = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await api.post('/catalog/assets', {
        ticker: assetForm.ticker.trim(),
        name: assetForm.name.trim(),
        ...(assetForm.externalCode ? { externalCode: assetForm.externalCode.trim() } : {}),
        assetType: assetForm.assetType,
        currencyId: assetForm.currencyId,
        ...(assetForm.sectorId ? { sectorId: assetForm.sectorId } : {}),
      })
      setAssetForm({ ticker: '', name: '', externalCode: '', assetType: 'STOCK', currencyId: '', sectorId: '' })
      setShowAssetForm(false)
    }, 'Актив создан.')
  }

  const toggleAsset = (id: string, isActive: boolean) =>
    void run(() => api.patch(`/catalog/assets/${id}/active`, { isActive: !isActive }), isActive ? 'Актив деактивирован.' : 'Актив активирован.')

  const createCurrency = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await api.post('/catalog/currencies', { code: currencyForm.code.trim().toUpperCase(), name: currencyForm.name.trim() })
      setCurrencyForm({ code: '', name: '' })
      setShowCurrencyForm(false)
    }, 'Валюта создана.')
  }

  const createSector = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      await api.post('/catalog/sectors', { name: sectorForm.name.trim() })
      setSectorForm({ name: '' })
      setShowSectorForm(false)
    }, 'Сектор создан.')
  }

  const activeTab = TABS.find((t) => t.id === tab)!

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Справочники" description="Каталогные данные, доступные всем пользователям" />

      <div className="flex gap-1 border-b border-ink-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`cursor-pointer px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === t.id
                ? 'border-b-2 border-down text-down'
                : 'text-ink-400 hover:text-ink-200'
            }`}
          >
            {t.label}
            <span className="ml-2 text-xs text-ink-500">
              {t.id === 'assets' ? assets.length : t.id === 'currencies' ? currencies.length : sectors.length}
            </span>
          </button>
        ))}
      </div>
      <p className="-mt-4 text-sm text-ink-500">{activeTab.desc}</p>

      <div className="flex items-center gap-3">
        <ErrorNotice message={error} />
        {notice && <p className="text-sm text-up">{notice}</p>}
      </div>

      {tab === 'assets' && (
        <Card
          title="Активы"
          actions={<Button onClick={() => setShowAssetForm(!showAssetForm)}>{showAssetForm ? 'Скрыть форму' : 'Добавить актив'}</Button>}
        >
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Input placeholder="Поиск по тикеру/названию…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
            <label className="flex items-center gap-2 text-sm text-ink-300">
              <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} className="accent-accent-500" />
              Показывать неактивные
            </label>
          </div>

          {showAssetForm && (
            <form onSubmit={createAsset} className="mb-5 grid gap-2 rounded-lg border border-ink-800 bg-ink-900/50 p-3 md:grid-cols-7">
              <Input placeholder="Тикер *" required value={assetForm.ticker} onChange={(e) => setAssetForm({ ...assetForm, ticker: e.target.value })} />
              <Input placeholder="Название *" required value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} />
              <Input placeholder="Внешний код" value={assetForm.externalCode} onChange={(e) => setAssetForm({ ...assetForm, externalCode: e.target.value })} />
              <Select value={assetForm.assetType} onChange={(e) => setAssetForm({ ...assetForm, assetType: e.target.value })}>
                {(assetTypes.length > 0 ? assetTypes.map((t) => t.name) : ['STOCK', 'BOND', 'ETF', 'FUND', 'OTHER']).map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
              <Select required value={assetForm.currencyId} onChange={(e) => setAssetForm({ ...assetForm, currencyId: e.target.value })}>
                <option value="">Валюта *</option>
                {currencies.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
              </Select>
              <Select value={assetForm.sectorId} onChange={(e) => setAssetForm({ ...assetForm, sectorId: e.target.value })}>
                <option value="">Сектор</option>
                {sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
              <Button type="submit">Создать</Button>
            </form>
          )}

          {loading ? <Loading /> : assets.length === 0 ? <EmptyState text="Активы не найдены." /> : (
            <Table head={['Тикер', 'Название', 'Тип', 'Валюта', 'Сектор', 'Статус', '']}>
              {assets.map((a) => (
                <tr key={a.id} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5 font-medium">{a.ticker}</td>
                  <td className="px-3 py-2.5 text-ink-300">{a.name}</td>
                  <td className="px-3 py-2.5 text-ink-400">{a.assetType.name}</td>
                  <td className="px-3 py-2.5 text-ink-400">{a.currency.code}</td>
                  <td className="px-3 py-2.5 text-ink-400">{a.sector?.name ?? '—'}</td>
                  <td className="px-3 py-2.5"><Badge tone={a.isActive ? 'up' : 'down'}>{a.isActive ? 'активен' : 'неактивен'}</Badge></td>
                  <td className="px-3 py-2.5">
                    <Button variant={a.isActive ? 'danger' : 'secondary'} className="px-2 py-1 text-xs" onClick={() => toggleAsset(a.id, a.isActive)}>
                      {a.isActive ? 'Выключить' : 'Включить'}
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === 'currencies' && (
        <Card
          title="Валюты"
          actions={<Button onClick={() => setShowCurrencyForm(!showCurrencyForm)}>{showCurrencyForm ? 'Скрыть форму' : 'Добавить валюту'}</Button>}
        >
          {showCurrencyForm && (
            <form onSubmit={createCurrency} className="mb-4 flex flex-wrap gap-2 rounded-lg border border-ink-800 bg-ink-900/50 p-3">
              <Input placeholder="Код (например GBP)" required maxLength={3} value={currencyForm.code} onChange={(e) => setCurrencyForm({ ...currencyForm, code: e.target.value })} className="w-36" />
              <Input placeholder="Название (Pound Sterling)" required value={currencyForm.name} onChange={(e) => setCurrencyForm({ ...currencyForm, name: e.target.value })} className="min-w-56 flex-1" />
              <Button type="submit">Создать</Button>
            </form>
          )}
          {loading ? <Loading /> : currencies.length === 0 ? <EmptyState text="Валют нет." /> : (
            <Table head={['Код', 'Название']}>
              {currencies.map((c) => (
                <tr key={c.id} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5 font-medium">{c.code}</td>
                  <td className="px-3 py-2.5 text-ink-300">{c.name}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}

      {tab === 'sectors' && (
        <Card
          title="Сектора"
          actions={<Button onClick={() => setShowSectorForm(!showSectorForm)}>{showSectorForm ? 'Скрыть форму' : 'Добавить сектор'}</Button>}
        >
          {showSectorForm && (
            <form onSubmit={createSector} className="mb-4 flex gap-2 rounded-lg border border-ink-800 bg-ink-900/50 p-3">
              <Input placeholder="Название сектора" required value={sectorForm.name} onChange={(e) => setSectorForm({ ...sectorForm, name: e.target.value })} className="flex-1" />
              <Button type="submit">Создать</Button>
            </form>
          )}
          {loading ? <Loading /> : sectors.length === 0 ? <EmptyState text="Секторов нет." /> : (
            <Table head={['Название']}>
              {sectors.map((s) => (
                <tr key={s.id} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5 text-ink-300">{s.name}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </div>
  )
}
