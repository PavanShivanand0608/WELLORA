import { useQuery } from '@tanstack/react-query'
import { ScanSearch } from 'lucide-react'
import { Card } from '../../components/ui'
import { fetchAdminSystemHealth } from '../../api/admin'
import { AdminError, AdminMetric, AdminNotice, AdminPage } from './AdminPage'

export default function AdminRecognition() {
  const query = useQuery({ queryKey: ['admin', 'system-health'], queryFn: fetchAdminSystemHealth, refetchInterval: 30_000 })
  const ai = query.data?.aiService
  return <AdminPage eyebrow="PHOTO RECOGNITION" title="Food recognition" description="Check photo recognition availability and supported food items.">
    {query.isLoading ? <AdminNotice>Checking recognition service…</AdminNotice> : null}
    {query.error ? <AdminError>Recognition service status could not be loaded: {query.error.message}</AdminError> : null}
    {ai ? <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <AdminMetric label="Service status" value={ai.status.replaceAll('_', ' ')} />
        <AdminMetric label="Recognition engine" value={ai.configured ? 'Configured' : 'Unavailable'} />
        <AdminMetric label="Supported foods" value={ai.numClasses ?? '—'} />
      </section>
      <Card className="space-y-2">
        <div className="flex items-center gap-3"><ScanSearch className="size-5 text-accent" /><h2 className="text-lg font-semibold text-ink">Usage summary</h2></div>
        <p className="text-sm leading-6 text-muted">Historical photo scan counts are not stored.</p>
      </Card>
    </> : null}
  </AdminPage>
}
