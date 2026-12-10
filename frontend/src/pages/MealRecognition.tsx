import { useEffect, useState, type ChangeEvent } from 'react'
import { ArrowRight, Camera, Check, ImagePlus, RotateCcw, ScanSearch, ShieldCheck, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ApiRequestError } from '../api/client'
import type { FoodClassPrediction } from '../api/recognition'
import type { PostgresFoodItem } from '../api/postgres'
import { Button, Card } from '../components/ui'
import { useFoodCatalogSearch } from '../hooks/useHybridUnplannedMeals'
import { useFoodRecognition } from '../hooks/useFoodRecognition'

const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const imageTypes = new Set(['image/jpeg', 'image/png'])

function displayClassName(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function FoodRecognition() {
  const navigate = useNavigate()
  const recognition = useFoodRecognition()
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [selectedPrediction, setSelectedPrediction] = useState<FoodClassPrediction | null>(null)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [selectedFood, setSelectedFood] = useState<PostgresFoodItem | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [error, setError] = useState('')
  const [showResults, setShowResults] = useState(false)
  const catalogQuery = useFoodCatalogSearch(catalogSearch.trim(), catalogSearch.trim().length >= 2)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    if (recognition.isPending) return
    const nextFile = event.target.files?.[0] ?? null
    event.target.value = ''
    setError('')
    recognition.reset()
    setShowResults(false)
    setSelectedPrediction(null)
    setSelectedFood(null)
    setCatalogSearch('')
    setConsent(false)
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    if (!nextFile) {
      setFile(null)
      setPreviewUrl(null)
      return
    }
    if (!imageTypes.has(nextFile.type)) {
      setFile(null)
      setPreviewUrl(null)
      setError('Choose a JPEG or PNG image.')
      return
    }
    if (nextFile.size === 0) {
      setFile(null)
      setPreviewUrl(null)
      setError('The selected file is empty. Choose another image.')
      return
    }
    if (nextFile.size > MAX_IMAGE_BYTES) {
      setFile(null)
      setPreviewUrl(null)
      setError('Images must be 10 MB or smaller.')
      return
    }
    setFile(nextFile)
    setPreviewUrl(URL.createObjectURL(nextFile))
  }

  async function analyzeImage() {
    if (!file) {
      setError('Choose a food photo first.')
      return
    }
    if (!consent) {
      setError('Confirm that you want to send this image to the configured PNWMS classifier.')
      return
    }
    setError('')
    setShowResults(false)
    setSelectedPrediction(null)
    setSelectedFood(null)
    try {
      await recognition.mutateAsync(file)
      setShowResults(true)
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : 'Food recognition could not be completed. Try again.')
    }
  }

  function choosePrediction(prediction: FoodClassPrediction) {
    setSelectedPrediction(prediction)
    setCatalogSearch(displayClassName(prediction.food_name))
    setSelectedFood(null)
    setError('')
  }

  const predictions = recognition.data?.topPredictions ?? []
  const parsedQuantity = Number(quantity)
  const quantityIsValid = Number.isFinite(parsedQuantity) && parsedQuantity >= 0.5 && parsedQuantity <= 100_000 && Number.isInteger(parsedQuantity * 2)
  const canContinue = Boolean(selectedFood && quantityIsValid)

  return (
    <main className="mx-auto min-w-0 max-w-5xl space-y-5 sm:space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.17em] text-muted">Photo-assisted food logging</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-0.04em] text-ink sm:text-4xl">Recognize a meal photo</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">The classifier suggests food classes only. Review or correct its result, then choose a matching catalog item and inspect its source status before nutrition can be logged.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.78fr)]">
        <Card className="space-y-5 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-accent-soft text-panel"><Camera aria-hidden="true" className="size-5" /></span>
            <div><h2 className="font-semibold text-ink">Choose a photo</h2><p className="mt-1 text-sm leading-5 text-muted">JPEG or PNG, up to 10 MB. On a mobile device, the camera option may open the rear camera.</p></div>
          </div>

          {previewUrl ? <div className="relative overflow-hidden rounded-card border border-line bg-screen">
            <img src={previewUrl} alt="Selected meal preview" className="max-h-[22rem] w-full object-contain" />
            <div className="absolute right-3 top-3 flex gap-2">
              <label className={`grid size-10 place-items-center rounded-full bg-surface text-ink shadow-soft focus-within:ring-2 focus-within:ring-accent ${recognition.isPending ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`} aria-label="Replace selected image">
                <RotateCcw aria-hidden="true" className="size-4" />
                <input className="sr-only" disabled={recognition.isPending} type="file" accept="image/jpeg,image/png" capture="environment" onChange={chooseFile} />
              </label>
              <Button type="button" variant="light" disabled={recognition.isPending} className="size-10 min-h-10 p-0" aria-label="Remove selected image" onClick={() => {
                if (previewUrl) URL.revokeObjectURL(previewUrl)
                setPreviewUrl(null); setFile(null); setShowResults(false); setConsent(false); setSelectedFood(null); setSelectedPrediction(null); recognition.reset()
              }}><Trash2 aria-hidden="true" className="size-4" /></Button>
            </div>
          </div> : <label className={`flex min-h-48 flex-col items-center justify-center gap-3 rounded-card border border-dashed border-backdrop bg-screen px-5 py-8 text-center transition-colors hover:border-accent focus-within:ring-2 focus-within:ring-accent ${recognition.isPending ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
            <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-panel"><ImagePlus aria-hidden="true" className="size-5" /></span>
            <span className="font-semibold text-ink">Choose or take a food photo</span>
            <span className="text-xs text-muted">JPEG and PNG · maximum 10 MB</span>
            <input className="sr-only" disabled={recognition.isPending} type="file" accept="image/jpeg,image/png" capture="environment" onChange={chooseFile} />
          </label>}

          {file ? <p className="truncate text-xs text-muted">Selected: {file.name} · {(file.size / 1024).toFixed(0)} KB</p> : null}
          <label className="flex cursor-pointer items-start gap-3 rounded-tile border border-line bg-screen p-3 text-sm leading-5 text-ink">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
            <span>I agree to send this photo for food identification. Photos are not stored, and suggested foods do not estimate portions or nutrition.</span>
          </label>
          {error ? <p role="alert" className="rounded-tile border border-accent bg-accent-soft/60 p-3 text-sm text-ink">{error}</p> : null}
          {recognition.isPending ? <p role="status" aria-live="polite" className="text-sm text-muted">Analyzing image… This can take a few moments.</p> : null}
          <Button type="button" variant="dark" disabled={!file || !consent || recognition.isPending} loading={recognition.isPending} onClick={() => void analyzeImage()}><ScanSearch aria-hidden="true" className="size-4" />Analyze image</Button>
        </Card>

        <Card className="space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-cream text-panel"><ShieldCheck aria-hidden="true" className="size-5" /></span>
            <div><h2 className="font-semibold text-ink">Review the suggestion</h2><p className="mt-1 text-sm leading-5 text-muted">Photo recognition provides possible matches only. Recognition confidence is not a guarantee of accuracy.</p></div>
          </div>
          {!showResults ? <div className="rounded-tile border border-line bg-screen p-4 text-sm leading-6 text-muted">After analysis, choose one of the returned classes or ignore the suggestions and search the catalog manually.</div> : predictions.length === 0 ? <div className="rounded-tile border border-line bg-screen p-4 text-sm text-muted">No class suggestions were returned. Search the catalog for the food you want to log.</div> : (
            <div className="space-y-2" aria-label="Top food class suggestions">
              {predictions.map((item) => {
                const active = selectedPrediction?.class_index === item.class_index
                return <button key={item.class_index} type="button" aria-pressed={active} onClick={() => choosePrediction(item)} className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-tile border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${active ? 'border-accent bg-accent-soft/60' : 'border-line bg-surface hover:bg-screen'}`}>
                  <span><span className="block text-sm font-semibold text-ink">{displayClassName(item.food_name)}</span><span className="text-xs text-muted">Candidate · {item.confidence_percent.toFixed(1)}% recognition confidence</span></span>
                  {active ? <Check aria-hidden="true" className="size-4 shrink-0 text-panel" /> : null}
                </button>
              })}
            </div>
          )}
        </Card>
      </div>

      <Card className="space-y-4 p-4 sm:p-6">
        <div><h2 className="font-semibold text-ink">Choose a catalog food</h2><p className="mt-1 text-sm leading-5 text-muted">A prediction label is not a nutrition record. Search and select the matching catalog item; if a label is wrong or absent, search manually.</p></div>
        <label className="grid gap-2 text-sm font-medium text-ink">Food catalog search
          <input value={catalogSearch} onChange={(event) => { setCatalogSearch(event.target.value); setSelectedFood(null) }} placeholder="Search available catalog foods" className="min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" />
        </label>
        {catalogSearch.trim().length >= 2 && catalogQuery.isLoading ? <p role="status" className="text-sm text-muted">Searching the catalog…</p> : null}
        {catalogQuery.error ? <p role="alert" className="text-sm text-ink">Catalog search could not be completed: {catalogQuery.error.message}</p> : null}
        {catalogSearch.trim().length >= 2 && catalogQuery.isSuccess && catalogQuery.data.length === 0 ? <p className="rounded-tile bg-screen p-3 text-sm text-muted">No catalog match was found. Try another term or add a catalog item from Meal Log before continuing.</p> : null}
        {catalogQuery.data?.length ? <div className="grid gap-2 sm:grid-cols-2">
          {catalogQuery.data.slice(0, 8).map((food) => <button key={food.publicId} type="button" aria-pressed={selectedFood?.publicId === food.publicId} onClick={() => setSelectedFood(food)} className={`min-h-16 rounded-tile border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${selectedFood?.publicId === food.publicId ? 'border-accent bg-accent-soft/60' : 'border-line bg-surface hover:bg-screen'}`}>
            <span className="block text-sm font-semibold text-ink">{food.name}</span><span className="mt-1 block text-xs text-muted">{food.servingLabel} · {food.calories ?? 'Unavailable'} kcal · P {food.proteinG ?? 'Unavailable'} g · C {food.carbsG ?? 'Unavailable'} g · F {food.fatG ?? 'Unavailable'} g</span>
          </button>)}
        </div> : null}

        {selectedFood ? <div className="grid gap-4 rounded-card border border-line bg-screen p-4 sm:grid-cols-[1fr_10rem] sm:items-end">
          <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">Selected catalog item · {selectedFood.servingLabel}</p><h3 className="mt-1 font-semibold text-ink">{selectedFood.name}</h3><p className="mt-1 text-sm text-muted">Per catalog serving: {selectedFood.calories ?? 'Unavailable'} kcal · protein {selectedFood.proteinG ?? 'Unavailable'} g · carbohydrates {selectedFood.carbsG ?? 'Unavailable'} g · fat {selectedFood.fatG ?? 'Unavailable'} g · fibre {selectedFood.fiberG ?? 'Unavailable'} g</p><p className="mt-2 text-xs text-muted">Nutrition status: {selectedFood.nutritionSource.status.replaceAll('_', ' ').toLowerCase()}. Values come from saved food data, not from the photo scan.</p>{selectedFood.nutritionSource.status === 'VERIFIED_SOURCE' ? <p className="mt-1 break-words text-xs text-muted">Source: {selectedFood.nutritionSource.name} · {selectedFood.nutritionSource.license}{selectedFood.nutritionSource.url ? <> · <a className="underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" href={selectedFood.nutritionSource.url} target="_blank" rel="noreferrer">View source</a></> : null}</p> : <p className="mt-1 text-xs text-muted">This entry is not marked as source-verified. Treat the displayed values as general reference information.</p>}</div>
          <label className="grid gap-2 text-sm font-medium text-ink">Serving quantity<input type="number" min="0.5" max="100000" step="0.5" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="min-h-12 w-full rounded-tile border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent" /></label>
          {quantityIsValid && selectedFood.calories !== null && selectedFood.proteinG !== null && selectedFood.carbsG !== null && selectedFood.fatG !== null ? <p className="text-sm text-ink sm:col-span-2">At {parsedQuantity} servings: {Math.round(selectedFood.calories * parsedQuantity)} kcal · protein {(selectedFood.proteinG * parsedQuantity).toFixed(1)} g · carbohydrates {(selectedFood.carbsG * parsedQuantity).toFixed(1)} g · fat {(selectedFood.fatG * parsedQuantity).toFixed(1)} g</p> : quantityIsValid ? <p className="text-sm text-muted sm:col-span-2">Nutrition is unavailable for this item. Select another item or continue without a fabricated estimate.</p> : <p role="alert" className="text-sm text-ink sm:col-span-2">Enter at least 0.5 servings in half-serving steps, up to 100,000.</p>}
        </div> : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="accent" disabled={!canContinue} onClick={() => selectedFood && navigate('/quick-log', { state: { catalogFood: selectedFood, quantity: parsedQuantity } })}>Continue to Quick Log <ArrowRight aria-hidden="true" className="size-4" /></Button>
          <span className="text-xs text-muted">Quick Log will ask you to confirm meal type, date, time, and cue before saving.</span>
        </div>
      </Card>

      <p className="text-xs leading-5 text-muted">This version classifies one food image at a time. It does not detect separate items in a mixed plate, estimate a physical portion, or provide micronutrients. For multiple foods, log each confirmed catalog food as its own entry until meal grouping is supported.</p>
    </main>
  )
}

export default FoodRecognition
