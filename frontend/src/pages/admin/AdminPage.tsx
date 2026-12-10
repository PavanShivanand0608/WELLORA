import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui'
import { cn } from '../../components/ui/styles'

export function AdminPage({ eyebrow, title, description, children }: {
  eyebrow: string
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <main className="space-y-6">
      <header className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">{eyebrow}</p>
        <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h1>
        <p className="max-w-3xl text-sm leading-6 text-muted sm:text-base">{description}</p>
      </header>
      <nav aria-label="Administrator pages" className="flex flex-wrap gap-2">
        {[
          ['Dashboard', '/admin/dashboard'], ['Users', '/admin/users'], ['Food catalog', '/admin/food-catalog'],
          ['Recognition', '/admin/recognition'], ['System health', '/admin/system'], ['Activity', '/admin/activity'],
        ].map(([label, to]) => (
          <Link key={to} to={to} className="rounded-full border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </main>
  )
}

export function AdminError({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-4 text-sm text-ink">{children}</p>
}

export function AdminNotice({ children }: { children: ReactNode }) {
  return <p role="status" className="rounded-tile border border-line bg-surface p-4 text-sm text-muted">{children}</p>
}

export function AdminMetric({ label, value, note, className }: { label: string; value: string | number; note?: string; className?: string }) {
  return (
    <Card className={cn('min-w-0', className)}>
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-3 break-words text-3xl font-semibold tracking-tight text-ink">{value}</p>
      {note ? <p className="mt-2 text-xs leading-5 text-muted">{note}</p> : null}
    </Card>
  )
}

export function formatAdminDate(value: string): string {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date) : 'Date unavailable'
}
