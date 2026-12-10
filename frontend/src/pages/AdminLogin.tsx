import { useState, type FormEvent } from 'react'
import { ArrowLeft, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sprout } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError } from '../api/client'
import { Button, IconButton, Input } from '../components/ui'
import { useAuth } from '../context/AuthContext'

type AdminLoginField = 'email' | 'password'
type AdminLoginErrors = Partial<Record<AdminLoginField, string>>

export default function AdminLogin() {
  const navigate = useNavigate()
  const location = useLocation()
  const { adminLogin } = useAuth()
  const administratorSetupCompleted = (location.state as { administratorSetupCompleted?: boolean } | null)?.administratorSetupCompleted === true
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<AdminLoginErrors>({})
  const [requestError, setRequestError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  function validate(): boolean {
    const nextErrors: AdminLoginErrors = {}
    const normalizedEmail = email.trim()

    if (!normalizedEmail) nextErrors.email = 'Enter your email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) nextErrors.email = 'Enter a valid email address.'
    if (!password) nextErrors.password = 'Enter your password.'
    else if (new TextEncoder().encode(password).length > 72) nextErrors.password = 'Password must fit within 72 UTF-8 bytes.'

    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting || !validate()) return

    setIsSubmitting(true)
    setRequestError('')
    try {
      await adminLogin({ email: email.trim(), password })
      const requestedPath = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname
      const destination = requestedPath && requestedPath.startsWith('/admin') && requestedPath !== '/admin/login'
        ? (requestedPath === '/admin' ? '/admin/dashboard' : requestedPath)
        : '/admin/dashboard'
      navigate(destination, { replace: true })
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'ADMIN_ACCESS_REQUIRED') {
        setRequestError('This account is not authorized to access the administrator portal.')
      } else if (error instanceof ApiRequestError && error.code === 'ACCOUNT_INACTIVE') {
        setRequestError(error.message)
      } else if (error instanceof ApiRequestError && error.code === 'INVALID_CREDENTIALS') {
        setRequestError('Email or password is incorrect.')
      } else if (error instanceof ApiRequestError && error.code === 'RATE_LIMITED') {
        setRequestError(error.message)
      } else {
        setRequestError('Administrator sign-in could not be completed. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  function updateEmail(value: string) {
    setEmail(value)
    setErrors((current) => ({ ...current, email: undefined }))
    setRequestError('')
  }

  function updatePassword(value: string) {
    setPassword(value)
    setErrors((current) => ({ ...current, password: undefined }))
    setRequestError('')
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
            <ShieldCheck aria-hidden="true" className="size-4 text-ink" /> Secure administrator access
          </span>
          <h1 className="max-w-[12ch] text-5xl font-semibold leading-[1.03] tracking-[-0.06em] xl:text-6xl">A thoughtful space to manage WELLORA.</h1>
          <p className="mt-5 max-w-lg text-base leading-7 text-panel/75">Use your authorized administrator account to access platform management tools and service information.</p>
        </div>
        <p className="relative z-10 text-xs text-muted">Administrator access is restricted to authorized accounts.</p>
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
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">Administrator Login</h2>
            <p className="mt-3 text-sm leading-6 text-muted">Sign in with an existing administrator account. This page does not create accounts or grant roles.</p>
            {administratorSetupCompleted ? (
              <p className="mt-4 rounded-tile border border-line bg-accent-soft/40 px-4 py-3 text-sm leading-5 text-ink" role="status">
                The first administrator account was created. Sign in with your administrator credentials.
              </p>
            ) : null}

            <form className="mt-7 grid gap-5" noValidate onSubmit={handleSubmit}>
              <Input
                autoComplete="username"
                disabled={isSubmitting}
                error={errors.email}
                label="Email"
                leadingIcon={Mail}
                name="email"
                onChange={(event) => updateEmail(event.target.value)}
                placeholder="admin@example.com"
                required
                type="email"
                value={email}
                variant="light"
              />
              <Input
                autoComplete="current-password"
                disabled={isSubmitting}
                error={errors.password}
                label="Password"
                leadingIcon={LockKeyhole}
                name="password"
                onChange={(event) => updatePassword(event.target.value)}
                placeholder="Enter your password"
                required
                trailingAction={
                  <IconButton
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    buttonSize="md"
                    disabled={isSubmitting}
                    icon={showPassword ? EyeOff : Eye}
                    onClick={() => setShowPassword((visible) => !visible)}
                    type="button"
                    variant="light"
                  />
                }
                type={showPassword ? 'text' : 'password'}
                value={password}
                variant="light"
              />

              {requestError ? <p aria-live="polite" className="rounded-tile border border-accent/60 bg-accent-soft/60 px-4 py-3 text-sm leading-5 text-ink" role="alert">{requestError}</p> : null}

              <Button className="mt-1 min-h-12 w-full" loading={isSubmitting} type="submit" variant="dark">
                {isSubmitting ? 'Verifying access…' : 'Sign in to admin'}
              </Button>
            </form>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 text-center">
            <Link className="inline-flex min-h-11 items-center gap-2 rounded-tile px-3 text-sm font-semibold text-ink hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/">
              <ArrowLeft aria-hidden="true" className="size-4" /> Return to homepage
            </Link>
            <Link className="min-h-10 rounded-tile px-3 py-2 text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/login">Looking for regular user sign-in?</Link>
            <Link className="min-h-10 rounded-tile px-3 py-2 text-xs font-medium text-muted underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" to="/admin/setup">First-time administrator setup</Link>
          </div>
        </div>

        <p className="mx-auto w-full max-w-md text-center text-xs leading-5 text-muted">For security, administrator sessions are time-limited and protected automatically.</p>
      </section>
    </main>
  )
}
