import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { ApiError } from '../lib/api'
import { Button, Card, ErrorNotice, Input } from '../components/ui'

export function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      await register(email.trim(), password, displayName.trim())
      navigate('/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось зарегистрироваться.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-8">
      <Card title="Регистрация">
        <form onSubmit={onSubmit} className="flex w-80 flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-zinc-400">Имя</span>
            <Input required maxLength={100} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-zinc-400">Email</span>
            <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-zinc-400">Пароль (мин. 12 символов)</span>
            <Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <ErrorNotice message={error} />
          <Button type="submit" disabled={pending}>
            {pending ? 'Создание…' : 'Создать аккаунт'}
          </Button>
          <p className="text-center text-sm text-zinc-500">
            Уже есть аккаунт?{' '}
            <Link to="/login" className="text-emerald-400 hover:underline">
              Войти
            </Link>
          </p>
        </form>
      </Card>
    </div>
  )
}
