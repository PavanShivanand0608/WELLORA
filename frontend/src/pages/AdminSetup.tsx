import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Eye, EyeOff, KeyRound, LockKeyhole, Mail, ShieldCheck, Sprout, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiRequestError } from '../api/client'
import { Button, IconButton, Input } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import type { FirstAdminSetupStatus, RegisterCredentials } from '../types/auth'

type SetupField = keyof RegisterCredentials | 'setupSecret'
type SetupErrors = Partial<Record<SetupField, string>>

function passwordIssues(password: string): string[] {
  const issues: string[] = []
  if (Array.from(password).length < 7) issues.push('Use at least 7 characters.')
  if (new TextEncoder().encode(password).length > 72) issues.push('Password must fit within 72 UTF-8 bytes.')
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/]
  if (classes.filter((pattern) => pattern.test(password)).length < 3) {
    issues.push('Use at least three of these: lowercase, uppercase, number, and symbol.')
  }
  return issues
}

export default function AdminSetup() {
  const navigate = useNavigate()
  const { getFirstAdminSetupStatus, setupFirstAdmin } = useAuth()
  const [values, setValues] = useState<RegisterCredentials>({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [setupSecret, setSetupSecret] = useState('')
  const [errors, setErrors] = useState<SetupErrors>({})
  const [requestError, setRequestError] = useState('')
  const [notice, setNotice] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [setupStatus, setSetupStatus] = useState<FirstAdminSetupStatus | null>(null)
  const [statusError, setStatusError] = useState('')
  const [isCheckingStatus, setIsCheckingStatus] = useState(true)

  useEffect(() => {
    let active = true
    void getFirstAdminSetupStatus()
      .then((status) => {
        if (active) setSetupStatus(status)
      })
      .catch(() => {
        if (active) setStatusError('Setup status could not be checked right now. Please reload the page.')
      })
      .finally(() => {
        if (active) setIsCheckingStatus(false)
      })
    return () => { active = false }
  }, [getFirstAdminSetupStatus])

  function updateField(field: keyof RegisterCredentials, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setRequestError('')
  }

  function validate(): boolean {
    const nextErrors: SetupErrors = {}
    if (!values.fullName.trim()) nextErrors.fullName = 'Enter the administrator name.'
    if (!values.email.trim()) nextErrors.email = 'Enter an email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) nextErrors.email = 'Enter a valid email address.'
    for (const issue of passwordIssues(values.password)) nextErrors.password ??= issue
    if (values.password !== values.confirmPassword) nextErrors.confirmPassword = 'Passwords do not match.'
    if (!setupSecret) nextErrors.setupSecret = 'Enter the setup key.'

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting || !setupStatus?.setupAvailable || !validate()) return

    setIsSubmitting(true)
    setRequestError('')
    setNotice('')
    try {
      await setupFirstAdmin({ ...values, fullName: values.fullName.trim(), email: values.email.trim() }, setupSecret)
      setSetupSecret('')
      setNotice('Administrator setup is complete. Redirecting to administrator login…')
      window.setTimeout(() => {
        navigate('/admin/login', { replace: true, state: { administratorSetupCompleted: true } })
      }, 900)
    } catch (error) {
      if (error instanceof ApiRequestError) {
        setRequestError(error.message)
        if (error.code === 'ADMIN_SETUP_ALREADY_COMPLETED') {
          void getFirstAdminSetupStatus().then((status) => setSetupStatus(status)).catch(() => {})
        }
      } else {
        setRequestError('Administrator setup could not be completed. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-cream text-ink lg:grid lg:grid-cols-[1fr_minmax(420px,520px)]">
      <section className="relative hidden min-h-screen overflow-hidden border-r border-line bg-backdrop px-10 py-10 lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div aria-hidden="true" className="absolute -left-40 top-1/4 size-[28rem] rounded-full border border-surface/30" />
        <div aria-hidden="true" className="absolute -left-20 top-[31%] size-[20rem] rounded-full border border-surface/30" />
        <Link aria-label="WELLORA home" className="relative z-10 flex w-fit items-center gap-3 rounded-tile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink" to="/">
          <span className="grid size-11 place-items-center rounded-full bg-accent text-ink shadow-soft"><Sprout aria-hidden="true" className="size-5" /></span>
          <span className="text-sm font-extrabold tracking-[0.2em]">WELLORA</span>
        </Link>
        <div className="relative z-10 max-w-xl pb-16">
          <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-surface/60 bg-surface/60 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
            <ShieldCheck aria-hidden="true" className="size-4 text-ink" /> One-time secure setup
          </span>
          <h1 className="max-w-[12ch] text-5xl font-semibold leading-[1.03] tracking-[-0.06em] xl:text-6xl">Set up WELLORA’s first administrator.</h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-panel/75">A one-time setup key is required. Setup closes permanently after the first administrator is created.</p>
        </div>
        <p className="relative z-10 text-xs text-muted">Your setup key is verified securely and never stored on this device.</p>
      </section>

      <section className="flex min-h-screen flex-col px-5 py-6 sm:px-8 sm:py-9 lg:justify-center lg:px-10 xl:px-14">
        <header className="mx-auto flex w-full max-w-md items-center justify-between lg:hidden">
          <Link aria-label="WELLORA home" className="flex items-center gap-3 rounded-tile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/">
            <span className="grid size-10 place-items-center rounded-full bg-accent text-ink"><Sprout aria-hidden="true" className="size-5" /></span>
            <span className="text-sm font-extrabold tracking-[0.2em]">WELLORA</span>
          </Link>
          <ShieldCheck aria-hidden="true" className="size-5 text-muted" />
        </header>

        <div className="mx-auto my-auto w-full max-w-md py-10 lg:my-0 lg:py-0">
          <div className="rounded-card border border-line bg-surface p-6 shadow-soft sm:p-8">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-muted">WELLORA administration</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">First administrator setup</h2>
            <p className="mt-3 text-sm leading-6 text-muted">Create the initial administrator account. This setup closes automatically after completion.</p>

            {isCheckingStatus ? <p className="mt-6 rounded-tile border border-line bg-cream px-4 py-3 text-sm leading-5 text-muted" role="status">Checking first-administrator setup status…</p> : null}
            {statusError ? (
              <div className="mt-6 rounded-tile border border-accent/60 bg-accent-soft/60 px-4 py-3 text-sm leading-5 text-ink" role="alert">
                <p>{statusError}</p>
                <button className="mt-2 font-semibold underline underline-offset-4" onClick={() => window.location.reload()} type="button">Reload setup status</button>
              </div>
            ) : null}
            {!isCheckingStatus && !statusError && setupStatus && !setupStatus.setupAvailable ? (
              <div className="mt-6 rounded-tile border border-line bg-cream px-4 py-3 text-sm leading-5 text-ink" role="status">
                <p>{setupStatus.message}</p>
                {setupStatus.setupCompleted ? <Link className="mt-2 inline-flex font-semibold underline underline-offset-4" to="/admin/login">Continue to administrator login</Link> : null}
              </div>
            ) : null}

            {!isCheckingStatus && !statusError && setupStatus?.setupAvailable ? <form className="mt-7 grid gap-5" noValidate onSubmit={handleSubmit}>
              <Input
                autoComplete="name"
                disabled={isSubmitting}
                error={errors.fullName}
                label="Administrator name"
                leadingIcon={UserRound}
                name="fullName"
                onChange={(event) => updateField('fullName', event.target.value)}
                placeholder="Your name"
                required
                value={values.fullName}
                variant="light"
              />
              <Input
                autoComplete="email"
                disabled={isSubmitting}
                error={errors.email}
                label="Email address"
                leadingIcon={Mail}
                name="email"
                onChange={(event) => updateField('email', event.target.value)}
                placeholder="admin@example.com"
                required
                type="email"
                value={values.email}
                variant="light"
              />
              <Input
                autoComplete="new-password"
                disabled={isSubmitting}
                error={errors.password}
                label="Password"
                leadingIcon={LockKeyhole}
                name="password"
                onChange={(event) => updateField('password', event.target.value)}
                placeholder="Create a strong password"
                required
                trailingAction={
                  <IconButton
                    aria-label={showPasswords ? 'Hide password' : 'Show password'}
                    buttonSize="md"
                    disabled={isSubmitting}
                    icon={showPasswords ? EyeOff : Eye}
                    onClick={() => setShowPasswords((visible) => !visible)}
                    type="button"
                    variant="light"
                  />
                }
                type={showPasswords ? 'text' : 'password'}
                value={values.password}
                variant="light"
              />
              <Input
                autoComplete="new-password"
                disabled={isSubmitting}
                error={errors.confirmPassword}
                label="Confirm password"
                leadingIcon={LockKeyhole}
                name="confirmPassword"
                onChange={(event) => updateField('confirmPassword', event.target.value)}
                placeholder="Enter your password again"
                required
                type={showPasswords ? 'text' : 'password'}
                value={values.confirmPassword}
                variant="light"
              />
              <Input
                autoComplete="off"
                disabled={isSubmitting}
                error={errors.setupSecret}
                label="One-time setup key"
                leadingIcon={KeyRound}
                name="setupSecret"
                onChange={(event) => {
                  setSetupSecret(event.target.value)
                  setErrors((current) => ({ ...current, setupSecret: undefined }))
                  setRequestError('')
                }}
                placeholder="Enter one-time setup key"
                required
                type="password"
                value={setupSecret}
                variant="light"
              />

              {requestError ? <p aria-live="polite" className="rounded-tile border border-accent/60 bg-accent-soft/60 px-4 py-3 text-sm leading-5 text-ink" role="alert">{requestError}</p> : null}
              {notice ? <p aria-live="polite" className="rounded-tile border border-line bg-accent-soft/40 px-4 py-3 text-sm leading-5 text-ink" role="status">{notice}</p> : null}

              <Button className="mt-1 min-h-12 w-full" disabled={isSubmitting} loading={isSubmitting} type="submit" variant="dark">
                {isSubmitting ? 'Creating administrator…' : 'Create first administrator'}
              </Button>
            </form> : null}
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 text-center">
            <Link className="inline-flex min-h-11 items-center gap-2 rounded-tile px-3 text-sm font-semibold text-ink hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/admin/login">
              <ArrowLeft aria-hidden="true" className="size-4" /> Administrator sign in
            </Link>
            <Link className="min-h-10 rounded-tile px-3 py-2 text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/">Return to homepage</Link>
          </div>
        </div>

        <p className="mx-auto w-full max-w-md text-center text-xs leading-5 text-muted">Your password is stored securely, and your setup key is never saved in this browser.</p>
      </section>
    </main>
  )
}
