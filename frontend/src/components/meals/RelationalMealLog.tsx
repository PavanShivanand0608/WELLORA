import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, PencilLine, Utensils } from 'lucide-react'
import { Button, Card, IconButton } from '../ui'
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog'
import {
  createPostgresFoodItem,
  createPostgresMeal,
  deletePostgresMeal,
  fetchPostgresFoodItems,
  fetchPostgresMeals,
  updatePostgresMeal,
  type PostgresFoodItem,
  type PostgresFoodItemInput,
  type PostgresMeal,
  type PostgresMealInput,
  type PostgresMicronutrientKey,
} from '../../api/postgres'
import { getDateKeyInTimezone, getDateTimeBoundsInTimezone, getTimeKeyInTimezone, localDateTimeToIso } from '../../lib/date'
import { nutrientDetailFields } from '../../lib/nutrientDetails'
import type { MealCategory } from '../../types/meal'

const categories: Array<{ value: MealCategory; label: string }> = [
  { value: 'BREAKFAST', label: 'Breakfast' },
  { value: 'LUNCH', label: 'Lunch' },
  { value: 'DINNER', label: 'Dinner' },
  { value: 'SNACK', label: 'Snack' },
]

const postgresMealKeys = {
  all: ['postgres-meals'] as const,
  list: (date: string, search: string, mealType: MealCategory | 'ALL') => ['postgres-meals', 'list', date, search, mealType] as const,
  foods: (search: string) => ['postgres-meals', 'foods', search] as const,
}

function amount(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return 'Unavailable'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

function nutrientLabel(key: string) {
  const unit = key.endsWith('_ug') ? 'µg' : key.endsWith('_mg') ? 'mg' : 'g'
  const base = key.replace(/_(ug|mg|g)$/, '').replace(/^vitamin/, 'Vitamin ').replace(/([A-Z])/g, ' $1').replaceAll('_', ' ').trim()
  return { label: base, unit }
}

interface MealDraft {
  meal?: PostgresMeal
  foodId: string
  mealType: MealCategory
  date: string
  time: string
  quantity: string
  notes: string
}

function MealEditor({ draft, foods, busy, error, timeZone, onClose, onSave }: {
  draft: MealDraft
  foods: PostgresFoodItem[]
  busy: boolean
  error: string
  timeZone: string
  onClose: () => void
  onSave: (input: PostgresMealInput) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [values, setValues] = useState(draft)
  const [validationError, setValidationError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const quantity = Number(values.quantity)
    if (!values.foodId || !values.date || !values.time || !Number.isFinite(quantity) || quantity <= 0) {
      setValidationError('Choose a food, date and time, and enter a quantity greater than zero.')
      return
    }
    try {
      await onSave({
        foodId: values.foodId,
        mealType: values.mealType,
        quantity,
        loggedAt: localDateTimeToIso(values.date, values.time, timeZone),
        ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
      })
    } catch {
      // The parent displays the API error while keeping this dialog open.
    }
  }

  const controlClass = 'min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent'
  return (
    <dialog ref={dialogRef} aria-labelledby="pg-meal-dialog-title" className="m-auto max-h-[calc(100dvh-2rem)] w-[min(100%-2rem,38rem)] overflow-y-auto rounded-card border-0 bg-screen p-0 text-ink shadow-phone backdrop:bg-panel/60" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <form className="grid gap-4 p-5 sm:p-7" onSubmit={(event) => { void submit(event) }}>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Saved meal entries</p>
          <h3 id="pg-meal-dialog-title" className="mt-1 text-xl font-semibold">{draft.meal ? 'Edit structured meal' : 'Add structured meal'}</h3>
          <p className="mt-1 text-sm text-muted">Nutrition is copied from the selected catalog item and retained as a meal snapshot.</p>
        </div>
        <label className="grid gap-2 text-sm font-medium">Food item
          <select required className={controlClass} value={values.foodId} onChange={(event) => setValues((previous) => ({ ...previous, foodId: event.target.value }))}>
            <option value="">Choose catalog food</option>
            {foods.map((food) => <option key={food.foodId} value={food.foodId}>{food.name} · {food.servingLabel}</option>)}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium">Meal category
            <select className={controlClass} value={values.mealType} onChange={(event) => setValues((previous) => ({ ...previous, mealType: event.target.value as MealCategory }))}>
              {categories.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-medium">Quantity
            <input required min="0.01" step="any" type="number" className={controlClass} value={values.quantity} onChange={(event) => setValues((previous) => ({ ...previous, quantity: event.target.value }))} />
          </label>
          <label className="grid gap-2 text-sm font-medium">Date
            <input required type="date" className={controlClass} value={values.date} onChange={(event) => setValues((previous) => ({ ...previous, date: event.target.value }))} />
          </label>
          <label className="grid gap-2 text-sm font-medium">Time
            <input required type="time" className={controlClass} value={values.time} onChange={(event) => setValues((previous) => ({ ...previous, time: event.target.value }))} />
          </label>
        </div>
        <label className="grid gap-2 text-sm font-medium">Notes <span className="font-normal text-muted">Optional</span>
          <textarea rows={3} maxLength={2000} className="w-full rounded-tile border border-line bg-surface px-3 py-3 text-sm font-normal outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent" value={values.notes} onChange={(event) => setValues((previous) => ({ ...previous, notes: event.target.value }))} />
        </label>
        {validationError || error ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-3 text-sm">{validationError || error}</p> : null}
        <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <Button variant="light" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="dark" loading={busy}>{draft.meal ? 'Save changes' : 'Save meal'}</Button>
        </div>
      </form>
    </dialog>
  )
}

interface FoodDraft {
  name: string
  category: string
  servingLabel: string
  servingG: string
  calories: string
  proteinG: string
  carbsG: string
  fatG: string
  fiberG: string
  sugarG: string
  sodiumMg: string
  micronutrients: Record<PostgresMicronutrientKey, string>
}

const emptyFoodDraft = (): FoodDraft => ({
  name: '', category: '', servingLabel: '', servingG: '', calories: '', proteinG: '', carbsG: '',
  fatG: '', fiberG: '', sugarG: '', sodiumMg: '',
  micronutrients: Object.fromEntries(nutrientDetailFields.map(({ key }) => [key, ''])) as Record<PostgresMicronutrientKey, string>,
})

function FoodCatalogEditor({ busy, error, onClose, onSave }: {
  busy: boolean
  error: string
  onClose: () => void
  onSave: (input: PostgresFoodItemInput) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [values, setValues] = useState(emptyFoodDraft)
  const [validationError, setValidationError] = useState('')
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const numericFields: Array<'servingG' | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG' | 'sugarG' | 'sodiumMg'> = ['servingG', 'calories', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG', 'sodiumMg']
    const upperBounds: Record<(typeof numericFields)[number], number> = { servingG: 100_000, calories: 1_000_000, proteinG: 100_000, carbsG: 100_000, fatG: 100_000, fiberG: 100_000, sugarG: 100_000, sodiumMg: 1_000_000 }
    const invalidMicronutrient = nutrientDetailFields.some(({ key }) => {
      const value = values.micronutrients[key].trim()
      return value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100_000)
    })
    if (!values.name.trim() || values.name.length > 180 || !values.category.trim() || values.category.length > 80 || !values.servingLabel.trim() || values.servingLabel.length > 80 || numericFields.some((field) => values[field].trim() === '' || !Number.isFinite(Number(values[field])) || Number(values[field]) < 0 || Number(values[field]) > upperBounds[field]) || Number(values.servingG) <= 0 || invalidMicronutrient) {
      setValidationError('Complete the food details with a serving weight greater than zero and valid nutrition values.')
      return
    }
    const input = {
      name: values.name.trim(), category: values.category.trim(), servingLabel: values.servingLabel.trim(),
      servingG: Number(values.servingG), calories: Number(values.calories), proteinG: Number(values.proteinG),
      carbsG: Number(values.carbsG), fatG: Number(values.fatG), fiberG: Number(values.fiberG),
      sugarG: Number(values.sugarG), sodiumMg: Number(values.sodiumMg),
      micronutrients: Object.fromEntries(nutrientDetailFields
        .filter(({ key }) => values.micronutrients[key].trim() !== '')
        .map(({ key }) => [key, Number(values.micronutrients[key])])) as Partial<Record<PostgresMicronutrientKey, number>>,
    }
    try { await onSave(input) } catch { /* The parent displays the API error while keeping this dialog open. */ }
  }

  const textClass = 'min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent'
  return (
    <dialog ref={dialogRef} aria-labelledby="pg-food-dialog-title" className="m-auto max-h-[calc(100dvh-2rem)] w-[min(100%-2rem,48rem)] overflow-y-auto rounded-card border-0 bg-screen p-0 text-ink shadow-phone backdrop:bg-panel/60" onCancel={(event) => { event.preventDefault(); onClose() }}>
      <form className="grid gap-4 p-5 sm:p-7" onSubmit={(event) => { void submit(event) }}>
        <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Food catalog</p><h3 id="pg-food-dialog-title" className="mt-1 text-xl font-semibold">Add a food item</h3><p className="mt-1 text-sm text-muted">Enter per-serving values only from a label or source you have checked. Unknown values should not be guessed. This form records values as user-entered, not source-verified.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          {([['name', 'Food name'], ['category', 'Food category'], ['servingLabel', 'Serving label'], ['servingG', 'Serving weight (g)']] as const).map(([key, label]) => (
            <label key={key} className="grid gap-2 text-sm font-medium">{label}<input required type={key === 'servingG' ? 'number' : 'text'} maxLength={key === 'name' ? 180 : key === 'category' || key === 'servingLabel' ? 80 : undefined} min={key === 'servingG' ? '0.01' : undefined} max={key === 'servingG' ? '100000' : undefined} step={key === 'servingG' ? 'any' : undefined} className={textClass} value={values[key]} onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))} /></label>
          ))}
        </div>
        <fieldset className="grid gap-3"><legend className="text-sm font-semibold">Nutrition per serving</legend><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['calories', 'Calories (kcal)'], ['proteinG', 'Protein (g)'], ['carbsG', 'Carbs (g)'], ['fatG', 'Fat (g)'], ['fiberG', 'Fibre (g)'], ['sugarG', 'Sugar (g)'], ['sodiumMg', 'Sodium (mg)']] as const).map(([key, label]) => (
            <label key={key} className="grid min-w-0 gap-2 text-xs font-medium text-muted">{label}<input required type="number" min="0" max={key === 'calories' || key === 'sodiumMg' ? 1000000 : 100000} step="any" className={textClass} value={values[key]} onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))} /></label>
          ))}
        </div></fieldset>
        <details className="rounded-tile border border-line bg-screen p-3">
          <summary className="cursor-pointer text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Optional vitamins, minerals, and other nutrients</summary>
          <p className="mt-2 text-xs leading-5 text-muted">Blank stays unavailable. Add only values you can read from a nutrition label or reference; these entries remain marked user-entered.</p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {nutrientDetailFields.map(({ key, label, unit }) => <label key={key} className="grid min-w-0 gap-1 text-[11px] font-medium text-muted">{label} ({unit})<input type="number" min="0" max="100000" step="any" className={textClass} value={values.micronutrients[key]} onChange={(event) => setValues((previous) => ({ ...previous, micronutrients: { ...previous.micronutrients, [key]: event.target.value } }))} /></label>)}
          </div>
        </details>
        {validationError || error ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-3 text-sm">{validationError || error}</p> : null}
        <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:justify-end"><Button variant="light" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" variant="dark" loading={busy}>Save food item</Button></div>
      </form>
    </dialog>
  )
}

export function RelationalMealLog({ dateKey, timeZone, search, mealType }: {
  dateKey: string
  timeZone: string
  search: string
  mealType: MealCategory | 'ALL'
}) {
  const queryClient = useQueryClient()
  const [mealDraft, setMealDraft] = useState<MealDraft | null>(null)
  const [foodEditorOpen, setFoodEditorOpen] = useState(false)
  const [deletingMeal, setDeletingMeal] = useState<PostgresMeal | null>(null)
  const [actionError, setActionError] = useState('')
  const bounds = getDateTimeBoundsInTimezone(dateKey, timeZone)
  const foodsQuery = useQuery({ queryKey: postgresMealKeys.foods(''), queryFn: () => fetchPostgresFoodItems(), staleTime: 30_000 })
  const mealsQuery = useQuery({
    queryKey: postgresMealKeys.list(dateKey, search, mealType),
    queryFn: () => fetchPostgresMeals({ ...bounds, ...(search.trim() ? { search: search.trim() } : {}), ...(mealType !== 'ALL' ? { mealType } : {}), page: 1, limit: 100, sort: 'asc' }),
    staleTime: 15_000,
  })
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: postgresMealKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['settings'] }),
      queryClient.invalidateQueries({ queryKey: ['analytics'] }),
      queryClient.invalidateQueries({ queryKey: ['postgres-health'] }),
    ])
  }
  const createMealMutation = useMutation({ mutationFn: createPostgresMeal, onSuccess: refresh })
  const updateMealMutation = useMutation({ mutationFn: ({ id, input }: { id: string; input: PostgresMealInput }) => updatePostgresMeal(id, input), onSuccess: refresh })
  const deleteMealMutation = useMutation({ mutationFn: deletePostgresMeal, onSuccess: refresh })
  const createFoodMutation = useMutation({ mutationFn: createPostgresFoodItem, onSuccess: async (food) => {
    await queryClient.invalidateQueries({ queryKey: ['postgres-meals', 'foods'] })
    setFoodEditorOpen(false)
    setMealDraft({ foodId: food.foodId, mealType: 'LUNCH', date: dateKey, time: getTimeKeyInTimezone(new Date(), timeZone), quantity: '1', notes: '' })
  } })

  const meals = mealsQuery.data?.meals ?? []
  const totalFor = (field: 'calories' | 'proteinG' | 'carbsG' | 'fatG') => meals.length && meals.every((meal) => meal.nutrition[field] !== null)
    ? meals.reduce((sum, meal) => sum + (meal.nutrition[field] ?? 0), 0)
    : null
  const totals = { calories: totalFor('calories'), protein: totalFor('proteinG'), carbs: totalFor('carbsG'), fat: totalFor('fatG') }
  const saveMeal = async (input: PostgresMealInput) => {
    setActionError('')
    try {
      if (mealDraft?.meal) await updateMealMutation.mutateAsync({ id: mealDraft.meal.id, input })
      else await createMealMutation.mutateAsync(input)
      setMealDraft(null)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'We could not save this meal. Please try again.')
      throw error
    }
  }
  const saveFood = async (input: PostgresFoodItemInput) => {
    setActionError('')
    try { await createFoodMutation.mutateAsync(input) } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The food item could not be saved.')
      throw error
    }
  }
  const openMealEditor = (meal?: PostgresMeal) => setMealDraft({
    ...(meal ? { meal } : {}),
    foodId: meal?.foodId ?? '',
    mealType: meal?.mealType ?? 'LUNCH',
    date: meal ? getDateKeyInTimezone(new Date(meal.loggedAt), timeZone) : dateKey,
    time: meal ? getTimeKeyInTimezone(new Date(meal.loggedAt), timeZone) : getTimeKeyInTimezone(new Date(), timeZone),
    quantity: String(meal?.quantity ?? 1),
    notes: meal?.notes ?? '',
  })
  const deleteMeal = async () => {
    if (!deletingMeal) return
    setActionError('')
    try { await deleteMealMutation.mutateAsync(deletingMeal.id); setDeletingMeal(null) } catch (error) {
      setActionError(error instanceof Error ? error.message : 'We could not delete this meal. Please try again.')
    }
  }

  return (
    <section aria-labelledby="relational-meals-title" className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div><h2 id="relational-meals-title" className="text-lg font-semibold text-ink">Single-item catalog meals</h2></div>
        <div className="flex flex-wrap gap-2"><Button variant="light" icon={Plus} onClick={() => setFoodEditorOpen(true)}>Add food item</Button></div>
      </div>

      {actionError ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/70 p-3 text-sm text-ink">{actionError}</p> : null}
      {(mealsQuery.error || foodsQuery.error) ? <Card role="alert" className="border border-accent bg-accent-soft/50 text-sm text-ink"><p className="font-semibold">Catalog meal records are unavailable.</p><p className="mt-1">{(mealsQuery.error ?? foodsQuery.error) instanceof Error ? (mealsQuery.error ?? foodsQuery.error as Error).message : 'Please try again.'}</p></Card> : null}

      {meals.length > 0 ? (
        <Card className="p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([['Calories', totals.calories, 'kcal'], ['Protein', totals.protein, 'g'], ['Carbohydrates', totals.carbs, 'g'], ['Fat', totals.fat, 'g']] as const).map(([label, value, unit]) => <div key={label} className="rounded-tile bg-cream/70 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 font-semibold tabular-nums text-ink">{amount(value)} <span className="text-xs font-normal text-muted">{unit}</span></p></div>)}
          </div>
        </Card>
      ) : null}

      {mealsQuery.isLoading ? <Card role="status" className="p-6 text-sm text-muted">Loading catalog meals…</Card> : null}
      {!mealsQuery.isLoading && !mealsQuery.error && meals.length === 0 && (foodsQuery.data?.length ?? 0) === 0 ? <Card className="grid min-h-32 place-items-center text-center"><div><Utensils aria-hidden="true" className="mx-auto size-5 text-muted" /><p className="mt-2 text-sm text-muted">No custom catalog foods added yet.</p><Button className="mt-3" variant="light" onClick={() => setFoodEditorOpen(true)}>Add food catalog item</Button></div></Card> : null}
      {meals.map((meal) => (
        <Card key={meal.id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-ink">{meal.foodName}</h3><span className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-ink">{meal.nutrition.nutritionSource.status === 'VERIFIED_SOURCE' ? 'Verified nutrition' : 'User-entered'}</span></div><p className="mt-1 text-xs text-muted">{categories.find((category) => category.value === meal.mealType)?.label} · {new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(meal.loggedAt))} · {amount(meal.quantity)} {meal.servingUnit}</p>{meal.notes ? <p className="mt-1 text-sm text-muted">{meal.notes}</p> : null}<p className="mt-2 text-xs tabular-nums text-muted">{amount(meal.nutrition.calories)} kcal · {amount(meal.nutrition.proteinG)} g protein · {amount(meal.nutrition.carbsG)} g carbs · {amount(meal.nutrition.fatG)} g fat</p><details className="mt-2 max-w-2xl rounded-tile border border-line bg-screen p-3 text-xs"><summary className="cursor-pointer font-medium text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">Vitamins, minerals &amp; source</summary>{meal.nutrition.nutritionSource.status === 'VERIFIED_SOURCE' ? <p className="mt-2 break-words text-muted">{meal.nutrition.nutritionSource.name}{meal.nutrition.nutritionSource.license ? ` · ${meal.nutrition.nutritionSource.license}` : ''}{meal.nutrition.nutritionSource.url ? <> · <a href={meal.nutrition.nutritionSource.url} target="_blank" rel="noreferrer" className="underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">View source</a></> : null}</p> : null}<dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{Object.entries(meal.nutrition.micronutrients).map(([key, value]) => { const meta = nutrientLabel(key); return <div key={key} className="rounded bg-surface p-2"><dt className="text-muted">{meta.label}</dt><dd className="mt-0.5 font-medium text-ink">{value === null ? '—' : `${amount(value)} ${meta.unit}`}</dd></div> })}</dl></details></div>
          <div className="flex justify-end gap-1"><IconButton icon={PencilLine} aria-label={`Edit ${meal.foodName}`} buttonSize="sm" onClick={() => openMealEditor(meal)} /><IconButton icon={Trash2} aria-label={`Delete ${meal.foodName}`} buttonSize="sm" onClick={() => setDeletingMeal(meal)} /></div>
        </Card>
      ))}

      {mealDraft ? <MealEditor draft={mealDraft} foods={foodsQuery.data ?? []} busy={createMealMutation.isPending || updateMealMutation.isPending} error={actionError} timeZone={timeZone} onClose={() => setMealDraft(null)} onSave={saveMeal} /> : null}
      {foodEditorOpen ? <FoodCatalogEditor busy={createFoodMutation.isPending} error={actionError} onClose={() => setFoodEditorOpen(false)} onSave={saveFood} /> : null}
      {deletingMeal ? <ConfirmDeleteDialog mealName={deletingMeal.foodName} isDeleting={deleteMealMutation.isPending} onCancel={() => setDeletingMeal(null)} onConfirm={deleteMeal} /> : null}
    </section>
  )
}
