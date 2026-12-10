import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, setCsrfToken } from '../lib/api'
import type { AuthUser } from '../lib/types'

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  login: (email: string, password: string) => Promise<AuthUser>
  register: (email: string, password: string, displayName: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    api.get<{ user: AuthUser }>('/auth/me')
      .then((body) => {
        if (!cancelled) setUser(body.user)
      })
      .catch(() => {
        if (!cancelled) setUser(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (email: string, password: string): Promise<AuthUser> => {
    const body = await api.post<{ user: AuthUser; csrfToken: string }>('/auth/login', { email, password })
    setCsrfToken(body.csrfToken)
    setUser(body.user)
    return body.user
  }, [])

  const register = useCallback(async (email: string, password: string, displayName: string) => {
    await api.post('/auth/register', { email, password, displayName })
    await login(email, password)
  }, [login])

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      setCsrfToken(null)
      setUser(null)
    }
  }, [])

  const value = useMemo(
    () => ({ user, loading, login, register, logout }),
    [user, loading, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
