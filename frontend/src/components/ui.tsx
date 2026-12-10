import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

const buttonVariants = {
  primary: 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400 disabled:opacity-50',
  secondary: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700 disabled:opacity-50',
  danger: 'bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-50',
} as const

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonVariants }) {
  return (
    <button
      className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${buttonVariants[variant]} ${className}`}
      {...props}
    />
  )
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-emerald-500 ${className}`}
      {...props}
    />
  )
}

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      {(title || actions) && (
        <header className="mb-4 flex items-center justify-between">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function ErrorNotice({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400">{message}</p>
}

export function Loading() {
  return <p className="text-sm text-zinc-500">Загрузка…</p>
}
