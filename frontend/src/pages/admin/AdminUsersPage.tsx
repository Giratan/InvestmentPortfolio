import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import type { AdminUser, AdminUserPage } from '../../lib/types'
import { Badge, Button, Card, EmptyState, ErrorNotice, Input, Loading, PageHeader, Select, Table } from '../../components/ui'

export function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState({ email: '', displayName: '', password: '', role: 'INVESTOR' as 'INVESTOR' | 'ADMIN' })
  const [showForm, setShowForm] = useState(false)

  const load = useCallback(async (cursor?: string) => {
    const params = new URLSearchParams({ limit: '50' })
    if (search) params.set('search', search)
    if (roleFilter) params.set('role', roleFilter)
    if (cursor) params.set('cursor', cursor)
    const body = await api.get<AdminUserPage>(`/users?${params}`)
    setUsers((prev) => (cursor ? [...prev, ...body.items] : body.items))
    setNextCursor(body.nextCursor)
  }, [search, roleFilter])

  useEffect(() => {
    setLoading(true)
    load()
      .catch(() => setError('Не удалось загрузить пользователей.'))
      .finally(() => setLoading(false))
  }, [load])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setNotice(null)
    try {
      await api.post('/users', {
        email: form.email.trim(),
        displayName: form.displayName.trim(),
        password: form.password,
        role: form.role,
      })
      setNotice('Пользователь создан.')
      setForm({ email: '', displayName: '', password: '', role: 'INVESTOR' })
      setShowForm(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать пользователя.')
    }
  }

  const patch = async (id: string, body: Record<string, unknown>) => {
    setError(null)
    try {
      await api.patch(`/users/${id}`, body)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось обновить пользователя.')
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Пользователи"
        description="Аккаунты инвесторов и администраторов"
        actions={<Button onClick={() => setShowForm(!showForm)}>{showForm ? 'Скрыть форму' : 'Создать пользователя'}</Button>}
      />

      {showForm && (
        <Card title="Новый пользователь">
          <form onSubmit={create} className="grid gap-3 md:grid-cols-5">
            <Input placeholder="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input placeholder="Имя" required value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
            <Input placeholder="Пароль (12+ символов)" type="password" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as 'INVESTOR' | 'ADMIN' })}>
              <option value="INVESTOR">INVESTOR</option>
              <option value="ADMIN">ADMIN</option>
            </Select>
            <Button type="submit">Создать</Button>
          </form>
        </Card>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input placeholder="Поиск по email/имени…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
          <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="w-40">
            <option value="">Все роли</option>
            <option value="INVESTOR">INVESTOR</option>
            <option value="ADMIN">ADMIN</option>
          </Select>
          <ErrorNotice message={error} />
          {notice && <p className="self-center text-sm text-up">{notice}</p>}
        </div>

        {loading ? <Loading /> : users.length === 0 ? <EmptyState text="Пользователи не найдены." /> : (
          <>
            <Table head={['Email', 'Имя', 'Роль', 'Статус', 'Действия']}>
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-ink-800/30">
                  <td className="px-3 py-2.5">{u.email}</td>
                  <td className="px-3 py-2.5 text-ink-300">{u.displayName}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.role === 'ADMIN' ? 'down' : 'neutral'}>{u.role}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={u.isActive ? 'up' : 'down'}>{u.isActive ? 'активен' : 'заблокирован'}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex gap-2">
                      <Select
                        value={u.role}
                        onChange={(e) => void patch(u.id, { role: e.target.value })}
                        className="w-32 px-2 py-1 text-xs"
                      >
                        <option value="INVESTOR">INVESTOR</option>
                        <option value="ADMIN">ADMIN</option>
                      </Select>
                      <Button
                        variant={u.isActive ? 'danger' : 'secondary'}
                        className="px-2 py-1 text-xs"
                        onClick={() => void patch(u.id, { isActive: !u.isActive })}
                      >
                        {u.isActive ? 'Блокировать' : 'Разблокировать'}
                      </Button>
                    </div>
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
