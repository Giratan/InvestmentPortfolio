import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

const buttonVariants = {
  primary: 'bg-accent-500 text-ink-950 hover:bg-accent-400 disabled:opacity-50',
  secondary: 'bg-ink-800 text-ink-100 hover:bg-ink-700 border border-ink-700 disabled:opacity-50',
  ghost: 'text-ink-300 hover:bg-ink-800 hover:text-ink-100 disabled:opacity-50',
  danger: 'bg-down/10 text-down hover:bg-down/20 border border-down/30 disabled:opacity-50',
} as const

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonVariants }) {
  return (
    <button
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed ${buttonVariants[variant]} ${className}`}
      {...props}
    />
  )
}

const fieldClass =
  'w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-2 text-sm text-ink-100 placeholder-ink-500 outline-none transition-colors focus:border-accent-500'

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${fieldClass} ${className}`} {...props} />
}

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${fieldClass} ${className}`} {...props} />
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${fieldClass} ${className}`} {...props} />
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-ink-500">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ title, children, actions, className = '' }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[var(--radius-card)] border border-ink-800 bg-ink-900/60 ${className}`}>
      {(title || actions) && (
        <header className="flex items-center justify-between border-b border-ink-800/70 px-5 py-3.5">
          {title && <h2 className="text-sm font-semibold text-ink-200">{title}</h2>}
          {actions}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  )
}

export function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'up' | 'down' | 'neutral' }) {
  const toneClass = tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : 'text-ink-300'
  return (
    <div className="rounded-[var(--radius-card)] border border-ink-800 bg-ink-900/60 p-5">
      <p className="text-xs font-medium uppercase tracking-wider text-ink-400">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${toneClass}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'up' | 'down' | 'accent' }) {
  const tones = {
    neutral: 'bg-ink-800 text-ink-300 border-ink-700',
    up: 'bg-up/10 text-up border-up/30',
    down: 'bg-down/10 text-down border-down/30',
    accent: 'bg-accent-500/10 text-accent-300 border-accent-500/30',
  } as const
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {children}
    </span>
  )
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-ink-800 text-left text-xs font-medium uppercase tracking-wider text-ink-400">
            {head.map((cell, i) => (
              <th key={i} className="px-3 py-2.5">{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-800/60">{children}</tbody>
      </table>
    </div>
  )
}

export function ErrorNotice({ message }: { message: string | null }) {
  if (!message) return null
  return <p className="rounded-lg border border-down/30 bg-down/10 px-3 py-2 text-sm text-down">{message}</p>
}

export function Loading() {
  return <p className="text-sm text-ink-500">Загрузка…</p>
}

export function EmptyState({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-ink-500">{text}</p>
}
