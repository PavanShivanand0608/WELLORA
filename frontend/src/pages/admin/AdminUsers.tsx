import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Eye, Search, Shield, ShieldOff, UserRoundX } from 'lucide-react'
import { fetchAdminUser, fetchAdminUsers, updateAdminUserRole, updateAdminUserStatus, deleteAdminUser } from '../../api/admin'
import { useAuth } from '../../context/AuthContext'
import { Button, Card, Input } from '../../components/ui'
import { AdminError, AdminNotice, AdminPage, formatAdminDate } from './AdminPage'

export default function AdminUsers() {
  const { user: currentUser } = useAuth()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<'createdAt' | 'fullName' | 'email'>('createdAt')
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const filters = useMemo(() => ({ search: search || undefined, role: role ? role as 'user' | 'admin' : undefined, status: status ? status as 'active' | 'disabled' | 'deletion_pending' : undefined, sort, direction, page, limit: 25 }), [search, role, status, sort, direction, page])
  const query = useQuery({ queryKey: ['admin', 'users', filters], queryFn: () => fetchAdminUsers(filters) })
  const details = useQuery({ queryKey: ['admin', 'user', selectedId], queryFn: () => fetchAdminUser(selectedId!), enabled: Boolean(selectedId) })
  const invalidate = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin', 'users'] }),
    queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['admin', 'activity'] }),
  ])
  const roleMutation = useMutation({ mutationFn: ({ id, role: nextRole }: { id: string; role: 'user' | 'admin' }) => updateAdminUserRole(id, nextRole), onSuccess: invalidate })
  const statusMutation = useMutation({ mutationFn: ({ id, status: nextStatus }: { id: string; status: 'active' | 'disabled' }) => updateAdminUserStatus(id, nextStatus), onSuccess: invalidate })
  const deleteMutation = useMutation({ mutationFn: ({ id, email }: { id: string; email: string }) => deleteAdminUser(id, email), onSettled: invalidate })
  const actionError = roleMutation.error ?? statusMutation.error ?? deleteMutation.error

  function confirmDelete(target: { id: string; email: string; fullName: string }) {
    if (!window.confirm(`Permanently delete ${target.fullName} and associated meal, settings, and health records? This cannot be undone.`)) return
    const email = window.prompt(`Type ${target.email} to confirm permanent deletion.`)
    if (email === null) return
    deleteMutation.mutate({ id: target.id, email })
  }

  return (
    <AdminPage eyebrow="ACCOUNT ADMINISTRATION" title="User management" description="Search accounts, review profile details, and manage user roles and status.">
      <Card className="space-y-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <Input label="Search users" placeholder="Name or email" value={search} leadingIcon={Search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} />
          <label className="grid gap-2 text-sm font-medium text-ink">Role<select className="min-h-12 rounded-tile border border-line bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={role} onChange={(event) => { setRole(event.target.value); setPage(1) }}><option value="">All roles</option><option value="user">User</option><option value="admin">Admin</option></select></label>
          <label className="grid gap-2 text-sm font-medium text-ink">Status<select className="min-h-12 rounded-tile border border-line bg-surface px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}><option value="">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option><option value="deletion_pending">Deletion pending</option></select></label>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-2 text-sm font-medium text-ink">Sort by<select className="min-h-11 rounded-tile border border-line bg-surface px-3 text-sm" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="createdAt">Registration date</option><option value="fullName">Name</option><option value="email">Email</option></select></label>
          <Button variant="light" icon={direction === 'asc' ? ArrowUp : ArrowDown} onClick={() => setDirection((value) => value === 'asc' ? 'desc' : 'asc')}>Order: {direction}</Button>
          {query.data ? <p className="pb-3 text-xs text-muted">{query.data.pagination.total} accounts</p> : null}
        </div>
      </Card>
      {query.isLoading ? <AdminNotice>Loading user accounts…</AdminNotice> : null}
      {query.error ? <AdminError>Users could not be loaded: {query.error.message}</AdminError> : null}
      {actionError ? <AdminError>{actionError instanceof Error ? actionError.message : 'The account change could not be completed.'}</AdminError> : null}
      {deleteMutation.isSuccess ? <p role="status" className="rounded-tile border border-line bg-accent-soft/60 p-3 text-sm text-ink">User and associated records deleted.</p> : null}
      {query.data && query.data.items.length === 0 ? <AdminNotice>No accounts match these filters.</AdminNotice> : null}
      {query.data?.items.map((account) => {
        const isSelf = account.id === currentUser?.id
        return <Card key={account.id} className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2"><h2 className="truncate text-lg font-semibold text-ink">{account.fullName}</h2><span className="rounded-full bg-sand px-2.5 py-1 text-xs font-semibold capitalize text-ink">{account.role}</span><span className="rounded-full bg-cream px-2.5 py-1 text-xs font-semibold capitalize text-muted">{account.status.replaceAll('_', ' ')}</span>{isSelf ? <span className="text-xs font-semibold text-muted">You</span> : null}</div>
              <p className="mt-1 break-all text-sm text-muted">{account.email}</p>
              <p className="mt-1 text-xs text-muted">Registered {formatAdminDate(account.createdAt)}</p>
            </div>
            <Button variant="light" icon={Eye} onClick={() => setSelectedId((value) => value === account.id ? null : account.id)}>{selectedId === account.id ? 'Hide details' : 'View details'}</Button>
          </div>
          {selectedId === account.id ? <div className="rounded-tile bg-screen p-4">
            {details.isLoading ? <p className="text-sm text-muted">Loading account details…</p> : null}
            {details.error ? <p role="alert" className="text-sm text-panel">{details.error.message}</p> : null}
            {details.data ? <div className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3"><p><span className="text-muted">Age: </span>{details.data.profile.age ?? 'Not provided'}</p><p><span className="text-muted">Gender: </span>{details.data.profile.gender ?? 'Not provided'}</p><p><span className="text-muted">Height: </span>{details.data.profile.heightCm ?? 'Not provided'}{details.data.profile.heightCm ? ' cm' : ''}</p><p><span className="text-muted">Weight: </span>{details.data.profile.weightKg ?? 'Not provided'}{details.data.profile.weightKg ? ' kg' : ''}</p><p><span className="text-muted">Activity level: </span>{details.data.profile.activityLevel ?? 'Not provided'}</p><p><span className="text-muted">Updated: </span>{formatAdminDate(details.data.updatedAt)}</p></div> : null}
          </div> : null}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button variant="sand" disabled={isSelf || roleMutation.isPending || account.status === 'deletion_pending'} icon={account.role === 'admin' ? ShieldOff : Shield} onClick={() => roleMutation.mutate({ id: account.id, role: account.role === 'admin' ? 'user' : 'admin' })}>{account.role === 'admin' ? 'Remove admin role' : 'Promote to admin'}</Button>
            <Button variant="light" disabled={isSelf || statusMutation.isPending || account.status === 'deletion_pending'} onClick={() => statusMutation.mutate({ id: account.id, status: account.status === 'active' ? 'disabled' : 'active' })}>{account.status === 'active' ? 'Deactivate account' : 'Activate account'}</Button>
            <Button variant="light" disabled={isSelf || deleteMutation.isPending} icon={UserRoundX} onClick={() => confirmDelete(account)}>{account.status === 'deletion_pending' ? 'Retry deletion' : 'Delete account'}</Button>
          </div>
        </Card>
      })}
      {query.data && query.data.pagination.totalPages > 1 ? <div className="flex items-center justify-between"><Button variant="light" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button><span className="text-sm text-muted">Page {page} of {query.data.pagination.totalPages}</span><Button variant="light" disabled={page >= query.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button></div> : null}
    </AdminPage>
  )
}
