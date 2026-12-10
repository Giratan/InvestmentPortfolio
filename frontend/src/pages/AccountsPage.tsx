import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import type { Account, AccountTransaction, PaymentCard } from '../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, Select, Table } from '../components/ui'

const TX_LABELS: Record<string, string> = {
  DEPOSIT: 'Пополнение',
  WITHDRAWAL: 'Вывод',
  PORTFOLIO_INVEST: 'В портфель',
  PORTFOLIO_PAYOUT: 'Из портфеля',
}

export function AccountsPage() {
  const [account, setAccount] = useState<Account | null>(null)
  const [cards, setCards] = useState<PaymentCard[]>([])
  const [transactions, setTransactions] = useState<AccountTransaction[]>([])
  const [pan, setPan] = useState('')
  const [amount, setAmount] = useState('')
  const [cardId, setCardId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    const [acc, cardList, txPage] = await Promise.allSettled([
      api.get<{ account: Account }>('/accounts'),
      api.get<{ items: PaymentCard[] }>('/accounts/cards'),
      api.get<{ items: AccountTransaction[] }>('/accounts/transactions?limit=50'),
    ])
    setAccount(acc.status === 'fulfilled' ? acc.value.account : null)
    setCards(cardList.status === 'fulfilled' ? cardList.value.items : [])
    setTransactions(txPage.status === 'fulfilled' ? txPage.value.items : [])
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

  const moneyOp = async (kind: 'deposits' | 'withdrawals') => {
    setError(null)
    setNotice(null)
    try {
      await api.post(`/accounts/${kind}`, { cardId: cardId || undefined, amount }, crypto.randomUUID())
      setAmount('')
      setNotice(kind === 'deposits' ? 'Пополнение выполнено.' : 'Вывод выполнен.')
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Операция не выполнена.')
    }
  }

  const blockCard = async (id: string) => {
    setError(null)
    try {
      await api.delete(`/accounts/cards/${id}`)
      await reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось заблокировать карту.')
    }
  }

  const onMoneySubmit = (event: FormEvent) => {
    event.preventDefault()
    void moneyOp('deposits')
  }

  if (loading) return <Loading />

  const activeCards = cards.filter((c) => c.status === 'ACTIVE')

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Счета и карты</h1>

      <Card title="Счёт">
        {account ? (
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-3xl font-semibold">{account.cashBalance}</p>
              <p className="text-sm text-ink-500">{account.currencyCode} · на счёте</p>
            </div>
            <form onSubmit={onMoneySubmit} className="flex flex-wrap items-center gap-2">
              <Select value={cardId} onChange={(e) => setCardId(e.target.value)} className="w-44">
                <option value="">Без карты</option>
                {activeCards.map((c) => (
                  <option key={c.id} value={c.id}>{c.maskedPan}</option>
                ))}
              </Select>
              <Input placeholder="Сумма" className="w-32" required value={amount} onChange={(e) => setAmount(e.target.value)} />
              <Button type="submit" disabled={!amount}>Пополнить</Button>
              <Button type="button" variant="secondary" onClick={() => void moneyOp('withdrawals')} disabled={!amount}>
                Вывести
              </Button>
            </form>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <p className="text-sm text-ink-500">Счёт ещё не создан.</p>
            <Button onClick={createAccount}>Создать счёт (RUB)</Button>
          </div>
        )}
        <div className="mt-3">
          <ErrorNotice message={error} />
          {notice && <p className="mt-2 text-sm text-up">{notice}</p>}
        </div>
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
        {cards.length === 0 ? (
          <EmptyState text="Карт пока нет." />
        ) : (
          <ul className="flex flex-col gap-2">
            {cards.map((card) => (
              <li key={card.id} className="flex items-center justify-between rounded-lg border border-ink-800 px-3 py-2 text-sm">
                <span>{card.maskedPan} · {card.brand}</span>
                <span className="flex items-center gap-3">
                  {card.isTest && <Badge tone="accent">TEST</Badge>}
                  <Badge tone={card.status === 'ACTIVE' ? 'up' : 'neutral'}>{card.status}</Badge>
                  {card.status === 'ACTIVE' && (
                    <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => void blockCard(card.id)}>
                      Блок.
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Последние операции">
        <Table head={['Дата', 'Тип', 'Сумма', 'Валюта', 'Описание']}>
          {transactions.map((tx) => (
            <tr key={tx.id} className="hover:bg-ink-800/30">
              <td className="px-3 py-2.5 text-ink-400">{tx.createdAt.slice(0, 16).replace('T', ' ')}</td>
              <td className="px-3 py-2.5">{TX_LABELS[tx.type] ?? tx.type}</td>
              <td className="px-3 py-2.5 font-medium">{tx.amount}</td>
              <td className="px-3 py-2.5 text-ink-400">{tx.currencyCode}</td>
              <td className="px-3 py-2.5 text-ink-400">{tx.description ?? '—'}</td>
            </tr>
          ))}
          {transactions.length === 0 && (
            <tr><td colSpan={5}><EmptyState text="Операций пока нет." /></td></tr>
          )}
        </Table>
      </Card>
    </div>
  )
}
