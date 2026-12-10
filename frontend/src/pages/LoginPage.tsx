import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthContext'
import { ApiError } from '../lib/api'
import { Button, Card, ErrorNotice, Input } from '../components/ui'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const from = (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? '/dashboard'

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setPending(true)
    try {
      const result = await login(email.trim(), password)
      const target = result?.role === 'ADMIN' && !location.state ? '/admin' : from
      navigate(target, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось войти. Попробуйте ещё раз.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-8">
      <Card title="Вход" >
        <form onSubmit={onSubmit} className="flex w-80 flex-col gap-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Email</span>
            <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-ink-400">Пароль</span>
            <Input type="password" autoComplete="current-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <ErrorNotice message={error} />
          <Button type="submit" disabled={pending}>
            {pending ? 'Вход…' : 'Войти'}
          </Button>
          <p className="text-center text-sm text-ink-500">
            Нет аккаунта?{' '}
            <Link to="/register" className="text-emerald-400 hover:underline">
              Регистрация
            </Link>
          </p>
        </form>
      </Card>
    </div>
  )
}
