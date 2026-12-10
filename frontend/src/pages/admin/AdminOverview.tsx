import { useQuery } from '@tanstack/react-query'
import { Activity, Users } from 'lucide-react'
import { Card } from '../../components/ui'
import { fetchAdminDashboard } from '../../api/admin'
import { AdminError, AdminMetric, AdminNotice, AdminPage, formatAdminDate } from './AdminPage'

export default function AdminOverview() {
  const query = useQuery({ queryKey: ['admin', 'dashboard'], queryFn: fetchAdminDashboard, refetchInterval: 60_000 })
  const data = query.data
  return (
    <AdminPage eyebrow="ADMINISTRATION" title="Admin dashboard" description="Platform totals, recent accounts, and service status.">
      {query.isLoading ? <AdminNotice>Loading admin dashboard…</AdminNotice> : null}
      {query.error ? <AdminError>Admin dashboard could not be loaded: {query.error.message}</AdminError> : null}
      {data ? <>
        <section aria-label="System totals" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <AdminMetric label="Registered users" value={data.totals.registeredUsers} />
          <AdminMetric label="Active accounts" value={data.totals.activeAccounts} />
          <AdminMetric label="Food catalog items" value={data.foodCatalog.totalItems ?? '—'} note={data.foodCatalog.status.replaceAll('_', ' ')} />
          <AdminMetric label="Photo recognition" value={data.services.aiService.status.replaceAll('_', ' ')} note={data.services.aiService.numClasses ? `${data.services.aiService.numClasses} foods` : undefined} />
        </section>
        <section className="grid gap-4 xl:grid-cols-2">
          <Card>
            <div className="flex items-center gap-3"><Users aria-hidden="true" className="size-5 text-accent" /><h2 className="text-lg font-semibold text-ink">Recent registrations</h2></div>
            {data.recentRegistrations.length ? <ul className="mt-4 divide-y divide-line">
              {data.recentRegistrations.map((user) => <li key={user.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="min-w-0"><span className="block truncate font-semibold text-ink">{user.fullName}</span><span className="block truncate text-xs text-muted">{user.email}</span></span>
                <span className="text-xs text-muted">{formatAdminDate(user.createdAt)}</span>
              </li>)}
            </ul> : <p className="mt-4 text-sm text-muted">No registrations yet.</p>}
          </Card>
          <Card>
            <div className="flex items-center gap-3"><Activity aria-hidden="true" className="size-5 text-accent" /><h2 className="text-lg font-semibold text-ink">Service status</h2></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                ['Application', data.services.backend.status], ['Account storage', data.services.mongodb.status],
                ['Nutrition & health records', data.services.postgresql.status], ['Photo recognition', data.services.aiService.status],
              ].map(([label, status]) => <div key={label} className="rounded-tile border border-line bg-screen p-3">
                <p className="text-xs text-muted">{label}</p><p className="mt-1 font-semibold capitalize text-ink">{status.replaceAll('_', ' ')}</p>
              </div>)}
            </div>
          </Card>
        </section>
      </> : null}
    </AdminPage>
  )
}
