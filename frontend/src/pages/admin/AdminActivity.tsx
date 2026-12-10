import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchAdminActivity } from '../../api/admin'
import { Button, Card } from '../../components/ui'
import { AdminError, AdminNotice, AdminPage, formatAdminDate } from './AdminPage'

export default function AdminActivity() {
  const [page, setPage] = useState(1)
  const query = useQuery({ queryKey: ['admin', 'activity', page], queryFn: () => fetchAdminActivity(page, 25) })
  return <AdminPage eyebrow="AUDIT TRAIL" title="Admin activity" description="History of administrator actions.">
    {query.isLoading ? <AdminNotice>Loading activity records…</AdminNotice> : null}
    {query.error ? <AdminError>Activity records could not be loaded: {query.error.message}</AdminError> : null}
    {query.data?.items.length === 0 ? <AdminNotice>No administrative activity has been recorded yet.</AdminNotice> : null}
    {query.data?.items.map((entry) => <Card key={entry.id} className="space-y-2">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold text-ink">{entry.action.replaceAll('.', ' ')}</h2><p className="mt-1 text-sm text-muted">{entry.resourceType} · {entry.resourceId}</p></div><time className="text-xs text-muted">{formatAdminDate(entry.createdAt)}</time></div>
      <p className="text-sm text-muted">Administrator: {entry.administrator?.fullName ?? 'Account unavailable'}{entry.administrator?.email ? ` · ${entry.administrator.email}` : ''}</p>
      {Object.keys(entry.metadata).length ? <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-3 text-xs">{Object.entries(entry.metadata).map(([key, value]) => <div key={key} className="flex gap-1"><dt className="capitalize text-muted">{key.replaceAll(/([A-Z])/g, ' $1')}:</dt><dd className="font-medium text-ink">{String(value)}</dd></div>)}</dl> : null}
    </Card>)}
    {query.data && query.data.pagination.totalPages > 1 ? <div className="flex items-center justify-between"><Button variant="light" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button><span className="text-sm text-muted">Page {page} of {query.data.pagination.totalPages}</span><Button variant="light" disabled={page >= query.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button></div> : null}
  </AdminPage>
}
