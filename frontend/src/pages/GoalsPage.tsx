import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import type { Goal, Portfolio } from '../lib/types'
import { Button, Card, EmptyState, ErrorNotice, Input, Loading, Select } from '../components/ui'

const TYPE_LABELS: Record<Goal['type'], string> = {
  PORTFOLIO_VALUE: 'Стоимость портфеля',
  MONTHLY_INCOME: 'Месячный доход',
}

export function GoalsPage() {
  const [goals, setGoals] = useState<Goal[]>([])
  const [portfolios, setPortfolios] = useState<Portfolio[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ name: '', type: 'PORTFOLIO_VALUE' as Goal['type'], targetAmount: '', targetDate: '', portfolioId: '' })

  const reload = useCallback(async () => {
    const [g, p] = await Promise.allSettled([
      api.get<{ items: Goal[] }>('/goals'),
      api.get<{ items: Portfolio[] }>('/portfolios'),
    ])
    setGoals(g.status === 'fulfilled' ? g.value.items : [])
    setPortfolios(p.status === 'fulfilled' ? p.value.items : [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    try {
      await api.post('/goals', {
        name: form.name.trim(),
        type: form.type,
        targetAmount: form.targetAmount,
        ...(form.targetDate ? { targetDate: form.targetDate } : {}),
        ...(form.portfolioId ? { portfolioId: form.portfolioId } : {}),
      })
      setForm({ name: '', type: 'PORTFOLIO_VALUE', targetAmount: '', targetDate: '', portfolioId: '' })
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать цель.')
    }
  }

  const remove = async (id: string) => {
    try {
      await api.delete(`/goals/${id}`)
      await reload()
    } catch {
      setError('Не удалось удалить цель.')
    }
  }

  if (loading) return <Loading />

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Цели</h1>

      <Card title="Новая цель">
        <form onSubmit={create} className="grid gap-3 md:grid-cols-5">
          <Input className="md:col-span-2" placeholder="Название" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Goal['type'] })}>
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </Select>
          <Input placeholder="Цель (сумма)" required value={form.targetAmount} onChange={(e) => setForm({ ...form, targetAmount: e.target.value })} />
          <Input type="date" value={form.targetDate} onChange={(e) => setForm({ ...form, targetDate: e.target.value })} />
          <Select className="md:col-span-2" value={form.portfolioId} onChange={(e) => setForm({ ...form, portfolioId: e.target.value })}>
            <option value="">Портфель (необязательно)</option>
            {portfolios.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
          <div className="md:col-span-3 flex items-center gap-3">
            <Button type="submit">Создать</Button>
            <ErrorNotice message={error} />
          </div>
        </form>
      </Card>

      <Card title="Мои цели">
        {goals.length === 0 ? (
          <EmptyState text="Целей пока нет." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {goals.map((goal) => {
              const pct = goal.progress ? Number(goal.progress.percentComplete) : 0
              return (
                <div key={goal.id} className="rounded-lg border border-ink-800 bg-ink-900/50 p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-medium">{goal.name}</p>
                      <p className="text-xs text-ink-500">{TYPE_LABELS[goal.type]}{goal.targetDate ? ` · до ${goal.targetDate}` : ''}</p>
                    </div>
                    <Button variant="ghost" className="px-2 py-1 text-xs text-down" onClick={() => void remove(goal.id)}>Удалить</Button>
                  </div>
                  <div className="mt-3">
                    <div className="flex justify-between text-xs text-ink-400">
                      <span>{goal.progress ? `${goal.progress.currentAmount} ${goal.progress.currencyCode}` : '—'}</span>
                      <span>{goal.targetAmount}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-800">
                      <div
                        className={`h-full rounded-full ${pct >= 100 ? 'bg-up' : 'bg-accent-500'}`}
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-ink-500">
                      {pct.toFixed(0)}%{goal.progress ? (goal.progress.onTrack ? ' · по плану' : ' · отстаёт') : ''}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
