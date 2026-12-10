import { useState } from 'react'
import {
  Activity,
  BrainCircuit,
  CalendarDays,
  Database,
  FileText,
  HeartPulse,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  ScrollText,
  Settings,
  ShieldCheck,
  Sprout,
  Utensils,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { IconButton } from '../ui'
import { cn } from '../ui/styles'
import { useAuth } from '../../context/AuthContext'

type SidebarMode = 'desktop' | 'drawer'

interface SidebarProps {
  mode: SidebarMode
  onNavigate?: () => void
  onClose?: () => void
}

const navigationItems: Array<{
  label: string
  to: string
  icon: LucideIcon
}> = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'Smart Meal Logger', to: '/meals', icon: Utensils },
  { label: 'Meal planning', to: '/meal-plans', icon: CalendarDays },
  { label: 'Health tracking', to: '/health', icon: HeartPulse },
  { label: 'Patterns', to: '/patterns', icon: Activity },
  { label: 'Recommendations', to: '/recommendations', icon: Lightbulb },
  { label: 'Reports', to: '/reports', icon: FileText },
  { label: 'Settings', to: '/settings', icon: Settings },
]

const adminNavigationItems: Array<{
  label: string
  to: string
  icon: LucideIcon
}> = [
  { label: 'Admin dashboard', to: '/admin/dashboard', icon: ShieldCheck },
  { label: 'User management', to: '/admin/users', icon: Users },
  { label: 'Food catalog', to: '/admin/food-catalog', icon: Database },
  { label: 'Food recognition', to: '/admin/recognition', icon: BrainCircuit },
  { label: 'System health', to: '/admin/system', icon: Activity },
  { label: 'Activity logs', to: '/admin/activity', icon: ScrollText },
]

export function Sidebar({ mode, onClose, onNavigate }: SidebarProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const isDrawer = mode === 'drawer'
  const isAdmin = user?.role === 'admin'
  const visibleItems = isAdmin ? adminNavigationItems : navigationItems
  const homePath = isAdmin ? '/admin/dashboard' : '/dashboard'
  const homeLabel = isAdmin ? 'WELLORA administrator dashboard' : 'WELLORA dashboard'

  async function handleSignOut() {
    if (isSigningOut) return
    const destination = isAdmin ? '/admin/login' : '/login'
    setIsSigningOut(true)
    try {
      await logout()
      onNavigate?.()
      navigate(destination, { replace: true })
    } finally {
      setIsSigningOut(false)
    }
  }

  return (
    <aside
      id={isDrawer ? 'mobile-sidebar' : 'app-sidebar'}
      aria-label={isAdmin ? 'Administrator navigation' : 'Main navigation'}
      className={cn(
        'fixed inset-y-0 left-0 flex flex-col border-r border-line bg-surface',
        isDrawer
          ? 'z-[60] w-72 shadow-phone md:hidden'
          : 'z-40 hidden w-20 md:flex lg:w-64',
      )}
    >
      <div
        className={cn(
          'flex h-20 shrink-0 items-center border-b border-line',
          isDrawer
            ? 'justify-between px-5'
            : 'justify-center px-3 lg:justify-start lg:px-5',
        )}
      >
        <Link
          to={homePath}
          aria-label={homeLabel}
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-3 rounded-tile focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-ink">
            <Sprout aria-hidden="true" className="size-5" />
          </span>
          <span
            className={cn(
              'text-sm font-bold tracking-[0.18em] text-ink',
              !isDrawer && 'hidden lg:inline',
            )}
          >
            WELLORA
          </span>
        </Link>
        {isDrawer ? (
          <IconButton
            aria-label="Close navigation"
            buttonSize="md"
            icon={X}
            onClick={onClose}
            type="button"
            variant="light"
          />
        ) : null}
      </div>

      <nav aria-label={isAdmin ? 'Administrator portal' : 'Application'} className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
        {isAdmin ? (
          <p className={cn('px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted', !isDrawer && 'hidden lg:block')}>
            Administration
          </p>
        ) : null}
        {visibleItems.map(({ icon: Icon, label, to }) => (
          <NavLink
            key={to}
            to={to}
            end
            aria-label={label}
            title={label}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'group flex min-h-12 items-center gap-3 rounded-tile px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
                !isDrawer && 'md:justify-center md:px-0 lg:justify-start lg:px-3',
                isActive
                  ? 'bg-accent-soft text-ink'
                  : 'text-muted hover:bg-cream hover:text-ink',
              )
            }
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            <span className={cn(!isDrawer && 'md:hidden lg:inline')}>
              {label}
            </span>
          </NavLink>
        ))}
      </nav>

      <div className="space-y-3 border-t border-line px-3 py-4">
        <button
          aria-label="Sign out"
          title="Sign out"
          className={cn(
            'flex min-h-11 w-full items-center gap-3 rounded-tile px-3 text-sm font-medium text-muted transition-colors hover:bg-cream hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-60',
            !isDrawer && 'md:justify-center md:px-0 lg:justify-start lg:px-3',
          )}
          disabled={isSigningOut}
          onClick={() => void handleSignOut()}
          type="button"
        >
          <LogOut aria-hidden="true" className="size-5 shrink-0" />
          <span className={cn(!isDrawer && 'md:hidden lg:inline')}>
            {isSigningOut ? 'Signing out…' : 'Sign out'}
          </span>
        </button>

        <p
          className={cn(
            'px-1 text-[11px] leading-relaxed text-muted',
            !isDrawer && 'hidden lg:block',
          )}
        >
          {isAdmin
            ? 'Administrator workspace · Authorized access only.'
            : 'Not medical advice; patterns are associations, not causes.'}
        </p>
      </div>
    </aside>
  )
}

export default Sidebar
