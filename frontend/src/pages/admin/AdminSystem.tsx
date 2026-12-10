import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleX, RefreshCw } from 'lucide-react'
import { Button, Card } from '../../components/ui'
import { fetchAdminSystemHealth } from '../../api/admin'
import { AdminError, AdminNotice, AdminPage, formatAdminDate } from './AdminPage'

const labels: Record<string, string> = { backend: 'Application service', mongodb: 'Account storage', postgresql: 'Nutrition & health records', aiService: 'Photo recognition' }

export default function AdminSystem() {
  const query = useQuery({ queryKey: ['admin', 'system-health'], queryFn: fetchAdminSystemHealth, refetchInterval: 30_000 })
  const health = query.data
  const services = health ? [
    ['backend', health.backend.status, `Active for ${health.backend.uptimeSeconds.toLocaleString()} seconds`],
    ['mongodb', health.mongodb.status, 'Sign-in and member account data'],
    ['postgresql', health.postgresql.status, health.postgresql.configured ? 'Meals, nutrition, and health tracking data' : 'Not enabled'],
    ['aiService', health.aiService.status, health.aiService.configured ? 'Food photo recognition service' : 'Not enabled'],
  ] as const : []
  return <AdminPage eyebrow="SERVICE OPERATIONS" title="System health" description="Current status of application services.">
    <div className="flex flex-wrap items-center justify-between gap-3">
      {health ? <p className="text-xs text-muted">Last checked {formatAdminDate(health.checkedAt)}</p> : <span />}
      <Button variant="light" icon={RefreshCw} onClick={() => void query.refetch()}>Refresh status</Button>
    </div>
    {query.isLoading ? <AdminNotice>Checking services…</AdminNotice> : null}
    {query.error ? <AdminError>System health could not be loaded: {query.error.message}</AdminError> : null}
    {health ? <>
      <section className="grid gap-4 sm:grid-cols-2">
        {services.map(([key, status, detail]) => {
          const online = status === 'ok' || status === 'connected' || status === 'ready'
          const Icon = online ? CircleCheck : CircleX
          return <Card key={key} className="flex items-start gap-4"><span className="grid size-11 shrink-0 place-items-center rounded-full bg-cream"><Icon className={online ? 'size-5 text-ink' : 'size-5 text-muted'} /></span><div className="min-w-0"><p className="font-semibold text-ink">{labels[key]}</p><p className="mt-1 text-sm capitalize text-muted">{status.replaceAll('_', ' ')}</p><p className="mt-2 text-xs leading-5 text-muted">{detail}</p></div></Card>
        })}
      </section>
    </> : null}
  </AdminPage>
}
