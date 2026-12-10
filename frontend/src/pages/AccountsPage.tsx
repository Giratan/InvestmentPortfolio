import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { Account, PaymentCard } from '../lib/types'
import { Button, Card, ErrorNotice, Input, Loading } from '../components/ui'

export function AccountsPage() {
  const [account, setAccount] = useState<Account | null>(null)
  const [cards, setCards] = useState<PaymentCard[]>([])
  const [pan, setPan] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    const [acc, cardList] = await Promise.allSettled([
      api.get<{ account: Account }>('/accounts'),
      api.get<{ items: PaymentCard[] }>('/accounts/cards'),
    ])
    setAccount(acc.status === 'fulfilled' ? acc.value.account : null)
    setCards(cardList.status === 'fulfilled' ? cardList.value.items : [])
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const createAccount = async () => {
    setError(null)
    try {
      await api.post('/accounts', { currencyCode: 'RUB' })
      await reload()
    } catch {
      setError('Не удалось создать счёт.')
    }
  }

  const addCard = async () => {
    setError(null)
    try {
      await api.post('/accounts/cards', { pan })
      setPan('')
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось добавить карту.')
    }
  }

  if (loading) return <Loading />

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Счета и карты</h1>

      <Card title="Счёт">
        {account ? (
          <div className="flex items-end justify-between">
            <div>
              <p className="text-3xl font-semibold">{account.cashBalance}</p>
              <p className="text-sm text-zinc-500">{account.currencyCode}</p>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <p className="text-sm text-zinc-500">Счёт ещё не создан.</p>
            <Button onClick={createAccount}>Создать счёт (RUB)</Button>
          </div>
        )}
      </Card>

      <Card title="Платёжные карты">
        <div className="mb-4 flex gap-2">
          <Input
            placeholder="Номер карты (тестовые: 4242…4242)"
            value={pan}
            onChange={(e) => setPan(e.target.value)}
          />
          <Button variant="secondary" onClick={addCard} disabled={!pan.trim()}>
            Добавить
          </Button>
        </div>
        <ErrorNotice message={error} />
        {cards.length === 0 ? (
          <p className="text-sm text-zinc-500">Карт пока нет.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {cards.map((card) => (
              <li key={card.id} className="flex items-center justify-between rounded-lg border border-zinc-800 px-3 py-2 text-sm">
                <span>{card.maskedPan} · {card.brand}</span>
                <span className={card.status === 'ACTIVE' ? 'text-emerald-400' : 'text-zinc-500'}>{card.status}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
