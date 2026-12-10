import { useEffect, useRef, useState } from 'react'
import { Bell, LogOut, Menu } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useSettings } from '../../context/SettingsContext'
import { useHealthAssessment } from '../../hooks/useHealthAssessment'
import { useSmartMealsForDate } from '../../hooks/useSmartMeals'
import { getDateKeyInTimezone } from '../../lib/date'
import { IconButton } from '../ui'

export interface TopbarProps {
  mobileNavOpen: boolean
  onMenuClick: () => void
}

interface TopbarNotification {
  id: string
  title: string
  detail: string
  to: string
}

interface TopbarChromeProps extends TopbarProps {
  spaceLabel: string
  headline: string
  displayName: string
  email: string
  showNotifications?: boolean
  notifications?: TopbarNotification[]
}

function TopbarChrome({
  mobileNavOpen,
  onMenuClick,
  spaceLabel,
  headline,
  displayName,
  email,
  showNotifications = true,
  notifications = [],
}: TopbarChromeProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const notificationContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!notificationsOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setNotificationsOpen(false)
    }
    function handleMouseDown(event: MouseEvent) {
      if (notificationContainerRef.current && !notificationContainerRef.current.contains(event.target as Node)) {
        setNotificationsOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('mousedown', handleMouseDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('mousedown', handleMouseDown)
    }
  }, [notificationsOpen])

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('') || 'W'

  async function handleSignOut() {
    if (isSigningOut) return
    const destination = user?.role === 'admin' ? '/admin/login' : '/login'
    setIsSigningOut(true)
    try {
      await logout()
      navigate(destination, { replace: true })
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line bg-screen/95 px-4 backdrop-blur sm:h-20 sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <IconButton
          aria-label={mobileNavOpen ? 'Navigation is open' : 'Open navigation'}
          aria-controls="mobile-sidebar"
          aria-expanded={mobileNavOpen}
          buttonSize="md"
          className="md:hidden"
          icon={Menu}
          onClick={onMenuClick}
          type="button"
          variant="light"
        />
        <div className="min-w-0">
          <p className="hidden text-[10px] font-semibold uppercase tracking-[0.18em] text-muted sm:block">
            {spaceLabel}
          </p>
          <p className="truncate text-sm font-semibold text-ink sm:mt-1">
            {headline}
          </p>
        </div>
      </div>

      <div className="ml-3 flex shrink-0 items-center gap-2 sm:gap-4">
        {showNotifications ? (
          <div className="relative inline-flex" ref={notificationContainerRef}>
            <IconButton
              aria-expanded={notificationsOpen}
              aria-haspopup="dialog"
              aria-label="Notifications"
              buttonSize="md"
              icon={Bell}
              onClick={() => setNotificationsOpen((open) => !open)}
              type="button"
              variant="light"
            />
            {notifications.length > 0 ? (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-2 size-2 rounded-full border-2 border-screen bg-accent"
              />
            ) : null}
            {notificationsOpen ? (
              <div
                aria-label="Notifications"
                className="absolute right-0 top-12 z-40 w-72 rounded-card border border-line bg-surface p-3 shadow-soft sm:w-80"
                role="dialog"
              >
                <p className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">Updates</p>
                {notifications.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {notifications.map((item) => (
                      <li key={item.id}>
                        <button
                          className="w-full rounded-tile border border-line bg-screen p-2.5 text-left transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          onClick={() => {
                            setNotificationsOpen(false)
                            navigate(item.to)
                          }}
                          type="button"
                        >
                          <p className="text-xs font-semibold text-ink">{item.title}</p>
                          <p className="mt-0.5 text-[11px] leading-4 text-muted">{item.detail}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 rounded-tile bg-screen p-3 text-xs leading-5 text-muted">
                    You&apos;re all caught up. Your assessment is complete and today&apos;s meals are tracked.
                  </p>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <div
          className="flex items-center gap-2.5 border-l border-line pl-3 sm:gap-3 sm:pl-4"
          aria-label={`Signed in as ${displayName}`}
        >
          <span
            aria-hidden="true"
            className="grid size-9 place-items-center rounded-full bg-sand text-xs font-semibold text-ink sm:size-10"
          >
            {initials}
          </span>
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-36 truncate text-sm font-semibold text-ink">
              {displayName}
            </span>
            <span className="mt-0.5 block max-w-36 truncate text-xs text-muted">{email}</span>
          </span>
        </div>

        <button
          aria-label="Sign out"
          className="inline-flex min-h-10 items-center gap-2 rounded-tile border border-line bg-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60 sm:px-3"
          disabled={isSigningOut}
          onClick={() => void handleSignOut()}
          type="button"
        >
          <LogOut aria-hidden="true" className="size-4 shrink-0" />
          <span className="hidden sm:inline">{isSigningOut ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>
    </header>
  )
}

function UserTopbar(props: TopbarProps) {
  const { settings, isLoading: settingsLoading } = useSettings()
  const { user } = useAuth()
  const assessment = useHealthAssessment()
  const timezone = settings.applicationPreferences.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const todayKey = getDateKeyInTimezone(new Date(), timezone)
  const todayMeals = useSmartMealsForDate(todayKey, timezone, !settingsLoading)
  const displayName = settings.profile.fullName || user?.fullName || 'WELLORA member'
  const email = settings.profile.email || user?.email || ''

  const notifications: TopbarNotification[] = []
  if (assessment.data && !assessment.data.completion.complete) {
    notifications.push({
      id: 'assessment-incomplete',
      title: 'Complete your wellness assessment',
      detail: 'Finish your health profile to unlock daily calorie and nutrition targets.',
      to: '/onboarding',
    })
  }
  if (!todayMeals.isLoading && !todayMeals.error && (todayMeals.data?.meals.length ?? 0) === 0) {
    notifications.push({
      id: 'no-meals-today',
      title: 'No meals logged today',
      detail: 'Add a meal to track your daily calories, protein, carbs, and fat.',
      to: '/meals',
    })
  }

  return (
    <TopbarChrome
      {...props}
      displayName={displayName}
      email={email}
      headline="A thoughtful view of today"
      notifications={notifications}
      spaceLabel="WELLORA member space"
    />
  )
}

function AdminTopbar(props: TopbarProps) {
  const { user } = useAuth()
  const displayName = user?.fullName || 'WELLORA administrator'
  const email = user?.email || ''

  return (
    <TopbarChrome
      {...props}
      displayName={displayName}
      email={email}
      headline="Platform administration & health"
      showNotifications={false}
      spaceLabel="WELLORA administrator portal"
    />
  )
}

export function Topbar(props: TopbarProps) {
  const { user } = useAuth()
  return user?.role === 'admin' ? <AdminTopbar {...props} /> : <UserTopbar {...props} />
}

export default Topbar
