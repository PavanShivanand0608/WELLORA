import { useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Trash2 } from 'lucide-react'
import { createAdminFoodItem, deleteAdminFoodItem, fetchAdminFoodItems, updateAdminFoodItem, type AdminFoodFilters, type FoodItemInput } from '../../api/admin'
import type { AdminFoodItem } from '../../types/admin'
import { Button, Card, Input } from '../../components/ui'
import { AdminError, AdminNotice, AdminPage } from './AdminPage'

type FoodForm = Record<keyof FoodItemInput, string>
const blankForm: FoodForm = {
  name: '', category: '', servingLabel: '', servingG: '', calories: '', proteinG: '', carbsG: '', fatG: '',
  fiberG: '', sugarG: '', sodiumMg: '',
}
const fields: Array<{ key: keyof FoodForm; label: string; numeric?: boolean; min?: string }> = [
  { key: 'name', label: 'Food name' }, { key: 'category', label: 'Category' }, { key: 'servingLabel', label: 'Serving label' },
  { key: 'servingG', label: 'Serving weight (g)', numeric: true, min: '0.01' }, { key: 'calories', label: 'Calories', numeric: true, min: '0' },
  { key: 'proteinG', label: 'Protein (g)', numeric: true, min: '0' }, { key: 'carbsG', label: 'Carbohydrates (g)', numeric: true, min: '0' },
  { key: 'fatG', label: 'Fat (g)', numeric: true, min: '0' }, { key: 'fiberG', label: 'Fibre (g)', numeric: true, min: '0' },
  { key: 'sugarG', label: 'Sugar (g)', numeric: true, min: '0' }, { key: 'sodiumMg', label: 'Sodium (mg)', numeric: true, min: '0' },
]

function formForItem(item?: AdminFoodItem): FoodForm {
  if (!item) return { ...blankForm }
  return Object.fromEntries(fields.map(({ key }) => [key, String(item[key as keyof Omit<AdminFoodItem, 'publicId' | 'catalogScope'>])])) as FoodForm
}

function parseForm(form: FoodForm): FoodItemInput {
  return {
    name: form.name.trim(), category: form.category.trim(), servingLabel: form.servingLabel.trim(),
    servingG: Number(form.servingG), calories: Number(form.calories), proteinG: Number(form.proteinG),
    carbsG: Number(form.carbsG), fatG: Number(form.fatG), fiberG: Number(form.fiberG),
    sugarG: Number(form.sugarG), sodiumMg: Number(form.sodiumMg),
  }
}

export default function AdminFoodCatalog() {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [scope, setScope] = useState<AdminFoodFilters['scope']>('all')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<AdminFoodItem | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<FoodForm>({ ...blankForm })
  const [formError, setFormError] = useState('')
  const [success, setSuccess] = useState('')
  const filters = useMemo(() => ({ search: search || undefined, category: category || undefined, scope, page, limit: 25, sort: 'asc' as const }), [search, category, scope, page])
  const query = useQuery({ queryKey: ['admin', 'food-items', filters], queryFn: () => fetchAdminFoodItems(filters) })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['admin', 'food-items'] })
  const saveMutation = useMutation({
    mutationFn: async (payload: FoodItemInput) => editing ? updateAdminFoodItem(editing.publicId, payload) : createAdminFoodItem(payload),
    onSuccess: async (item) => { setSuccess(`${item.name} was saved to the shared food catalog.`); setEditing(null); setFormOpen(false); setForm({ ...blankForm }); setFormError(''); await Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] })]) },
  })
  const deleteMutation = useMutation({ mutationFn: deleteAdminFoodItem, onSuccess: async () => { setSuccess('Food catalog item deleted.'); await Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] })]) } })

  function beginEdit(item?: AdminFoodItem) { setEditing(item ?? null); setForm(formForItem(item)); setFormOpen(true); setFormError(''); setSuccess('') }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload = parseForm(form)
    if (!payload.name || !payload.category || !payload.servingLabel || fields.filter((field) => field.numeric).some(({ key }) => form[key].trim() === '' || !Number.isFinite(payload[key as keyof FoodItemInput] as number))) {
      setFormError('Complete every catalog field with a valid value. Do not estimate missing values; this form does not record source provenance.')
      return
    }
    if (payload.servingG <= 0 || Object.entries(payload).some(([key, value]) => key !== 'servingG' && typeof value === 'number' && value < 0)) {
      setFormError('Serving weight must be greater than zero. Nutrition values cannot be negative.')
      return
    }
    setFormError('')
    setSuccess('')
    saveMutation.mutate(payload)
  }

  return (
    <AdminPage eyebrow="CATALOG ADMINISTRATION" title="Food catalog" description="Search, add, edit, and remove shared food catalog items.">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold text-ink">Catalog items</h2><Button icon={Plus} onClick={() => beginEdit()}>Add food item</Button></div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_12rem]">
          <Input label="Search food items" leadingIcon={Search} placeholder="Food name" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} />
          <Input label="Filter by category" placeholder="Category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1) }} />
          <label className="grid gap-2 text-sm font-medium text-ink">Catalog scope<select value={scope} onChange={(event) => { setScope(event.target.value as AdminFoodFilters['scope']); setPage(1) }} className="min-h-12 rounded-tile border border-line bg-surface px-3 text-sm"><option value="all">All items</option><option value="shared">Shared</option><option value="user">User-owned</option></select></label>
        </div>
      </Card>
      {query.isLoading ? <AdminNotice>Loading food catalog…</AdminNotice> : null}
      {query.error ? <AdminError>Food catalog could not be loaded: {query.error.message}</AdminError> : null}
      {formError ? <AdminError>{formError}</AdminError> : null}
      {saveMutation.error ? <AdminError>{saveMutation.error.message}</AdminError> : null}
      {deleteMutation.error ? <AdminError>{deleteMutation.error.message}</AdminError> : null}
      {success ? <p role="status" className="rounded-tile border border-line bg-accent-soft/60 p-3 text-sm text-ink">{success}</p> : null}
      {formOpen ? <Card>
        <form className="space-y-4" onSubmit={submit}>
          <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold text-ink">{editing ? `Edit ${editing.name}` : 'New shared food item'}</h2><button className="text-sm font-semibold text-muted underline" type="button" onClick={() => setForm({ ...blankForm })}>Clear</button></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {fields.map(({ key, label, numeric, min }) => <Input key={key} label={label} required type={numeric ? 'number' : 'text'} min={min} step={numeric ? 'any' : undefined} value={form[key]} onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))} variant="light" />)}
          </div>
          <p className="text-xs leading-5 text-muted">Enter verified nutrition amounts per serving.</p>
          <div className="flex flex-wrap gap-2"><Button type="submit" loading={saveMutation.isPending}>{editing ? 'Save changes' : 'Create catalog item'}</Button><Button variant="light" onClick={() => { setFormOpen(false); setEditing(null); setForm({ ...blankForm }) }}>Cancel</Button></div>
        </form>
      </Card> : null}
      {query.data?.items.length === 0 ? <AdminNotice>No food items match the current filters.</AdminNotice> : null}
      {query.data?.items.map((item) => <Card key={item.publicId} className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-base font-semibold text-ink">{item.name}</h3><span className="rounded-full bg-sand px-2 py-1 text-xs capitalize text-ink">{item.catalogScope}</span><span className="rounded-full bg-cream px-2 py-1 text-xs text-muted">{item.category}</span></div><p className="mt-1 text-sm text-muted">{item.servingLabel} · {item.servingG} g</p><p className="mt-3 text-xs leading-5 text-muted">{item.calories} kcal · Protein {item.proteinG} g · Carbs {item.carbsG} g · Fat {item.fatG} g · Fibre {item.fiberG} g</p></div>
        <div className="flex gap-2"><Button variant="sand" onClick={() => beginEdit(item)}>Edit</Button><Button variant="light" icon={Trash2} onClick={() => { if (window.confirm(`Delete ${item.name}? Items referenced by meals cannot be removed.`)) deleteMutation.mutate(item.publicId) }}>Delete</Button></div>
      </Card>)}
      {query.data && query.data.pagination.totalPages > 1 ? <div className="flex items-center justify-between"><Button variant="light" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button><span className="text-sm text-muted">Page {page} of {query.data.pagination.totalPages}</span><Button variant="light" disabled={page >= query.data.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button></div> : null}
    </AdminPage>
  )
}
