import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { AppNotification } from '../lib/types'
import { Badge, Button, Card, EmptyState, Loading } from '../components/ui'

const TYPE_TONES: Record<string, 'neutral' | 'up' | 'down' | 'accent'> = {
  DIVIDEND_UPCOMING: 'up',
  PRICE_MOVE: 'accent',
  ANALYSIS_READY: 'accent',
  GOAL_PROGRESS: 'up',
  SYSTEM: 'neutral',
}

export function NotificationsPage() {
  const [items, setItems] = useState<AppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    try {
      const body = await api.get<{ items: AppNotification[]; unreadCount: number }>('/notifications')
      setItems(body.items)
      setUnread(body.unreadCount)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const generate = async () => {
    await api.post('/notifications/generate')
    await reload()
  }

  const markRead = async (id: string) => {
    await api.post(`/notifications/${id}/read`)
    await reload()
  }

  const markAll = async () => {
    await api.post('/notifications/read-all')
    await reload()
  }

  if (loading) return <Loading />

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">
          Уведомления {unread > 0 && <Badge tone="accent">{unread} новых</Badge>}
        </h1>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => void generate()}>Сгенерировать</Button>
          {unread > 0 && <Button variant="ghost" onClick={() => void markAll()}>Прочитать все</Button>}
        </div>
      </div>
      <Card>
        {items.length === 0 ? (
          <EmptyState text="Уведомлений нет." />
        ) : (
          <ul className="flex flex-col divide-y divide-ink-800/60">
            {items.map((n) => (
              <li key={n.id} className={`flex items-start justify-between gap-4 py-3 ${n.readAt ? 'opacity-60' : ''}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge tone={TYPE_TONES[n.type] ?? 'neutral'}>{n.type}</Badge>
                    <p className="text-sm font-medium">{n.title}</p>
                  </div>
                  <p className="mt-1 text-sm text-ink-400">{n.body}</p>
                  <p className="mt-1 text-xs text-ink-500">{n.createdAt.slice(0, 16).replace('T', ' ')}</p>
                </div>
                {!n.readAt && (
                  <Button variant="ghost" className="shrink-0 px-2 py-1 text-xs" onClick={() => void markRead(n.id)}>
                    Прочитано
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
