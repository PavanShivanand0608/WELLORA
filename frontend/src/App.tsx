import { lazy, Suspense } from 'react'
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { useAuth } from './context/AuthContext'
import { useHealthAssessment } from './hooks/useHealthAssessment'
import AuthPage from './pages/AuthPage'
import Landing from './pages/Landing'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const MealLog = lazy(() => import('./pages/MealLog'))
const MealPlanning = lazy(() => import('./pages/MealPlanning'))
const HealthTracking = lazy(() => import('./pages/HealthTracking'))
const Patterns = lazy(() => import('./pages/Patterns'))
const Recommendations = lazy(() => import('./pages/Recommendations'))
const Settings = lazy(() => import('./pages/Settings'))
const HealthOnboarding = lazy(() => import('./pages/HealthOnboarding'))
const Reports = lazy(() => import('./pages/Reports'))
const AdminOverview = lazy(() => import('./pages/admin/AdminOverview'))
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'))
const AdminFoodCatalog = lazy(() => import('./pages/admin/AdminFoodCatalog'))
const AdminRecognition = lazy(() => import('./pages/admin/AdminRecognition'))
const AdminSystem = lazy(() => import('./pages/admin/AdminSystem'))
const AdminActivity = lazy(() => import('./pages/admin/AdminActivity'))
const AdminLogin = lazy(() => import('./pages/AdminLogin'))
const AdminSetup = lazy(() => import('./pages/AdminSetup'))

function ProtectedAppLayout() {
  const { user, isLoading } = useAuth()
  const location = useLocation()
  if (isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted">Restoring your WELLORA session…</main>
  }
  if (!user) return <Navigate to={location.pathname.startsWith('/admin') ? '/admin/login' : '/login'} replace state={{ from: location }} />
  return <AppLayout />
}

function AssessmentRequiredLayout() {
  const { user } = useAuth()
  const assessment = useHealthAssessment()
  const location = useLocation()

  if (user?.role === 'admin') return <Navigate to="/admin/dashboard" replace />

  if (assessment.isLoading) {
    return <main className="grid min-h-[50vh] place-items-center px-6 text-center text-sm font-medium text-muted" role="status">Checking your wellness assessment…</main>
  }

  if (assessment.isError || !assessment.data) {
    return (
      <main className="mx-auto grid min-h-[50vh] max-w-xl content-center justify-items-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold text-ink">We couldn’t check your assessment</h1>
        <p className="text-sm leading-6 text-muted">Your saved information is safe. Try again to continue to your WELLORA workspace.</p>
        <button className="min-h-11 rounded-xl bg-panel px-5 text-sm font-semibold text-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => void assessment.refetch()} type="button">Try again</button>
        <Link className="text-sm font-semibold text-ink underline underline-offset-4" to="/onboarding">Open assessment</Link>
      </main>
    )
  }

  if (!assessment.data.completion.complete) {
    return <Navigate to="/onboarding" replace state={{ from: location }} />
  }

  return <Outlet />
}

function AuthPageRoute() {
  const { user, isLoading } = useAuth()
  const assessment = useHealthAssessment()

  if (isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Restoring your WELLORA session…</main>
  }

  if (!user) return <Outlet />
  if (user.role === 'admin') return <Navigate to="/admin/dashboard" replace />
  if (assessment.isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Checking your wellness assessment…</main>
  }
  if (assessment.isError || !assessment.data) {
    return (
      <main className="mx-auto grid min-h-screen max-w-xl content-center justify-items-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold text-ink">Your session is active</h1>
        <p className="text-sm leading-6 text-muted">We couldn’t verify whether your wellness assessment is complete. Retry the check, or open the assessment if you still need to finish it.</p>
        <button className="min-h-11 rounded-xl bg-panel px-5 text-sm font-semibold text-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" onClick={() => void assessment.refetch()} type="button">Try again</button>
        <Link className="text-sm font-semibold text-ink underline underline-offset-4" to="/onboarding">Open assessment</Link>
      </main>
    )
  }

  return <Navigate to={assessment.data.completion.complete ? '/dashboard' : '/onboarding'} replace />
}

function AdminLoginRoute() {
  const { user, isLoading } = useAuth()
  if (isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Restoring your WELLORA session…</main>
  }
  if (user) return <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/dashboard'} replace />
  return <Outlet />
}

function AdminSetupRoute() {
  const { user, isLoading } = useAuth()
  if (isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Restoring your WELLORA session…</main>
  }
  if (user) return <Navigate to={user.role === 'admin' ? '/admin/dashboard' : '/dashboard'} replace />
  return <Suspense fallback={<main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Loading administrator setup…</main>}><AdminSetup /></Suspense>
}

function UserOnboardingRoute() {
  const { user } = useAuth()
  if (user?.role === 'admin') return <Navigate to="/admin/dashboard" replace />
  return <HealthOnboarding />
}

function AdminRoute() {
  const { user, isLoading } = useAuth()
  const location = useLocation()
  if (isLoading) {
    return <main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Restoring your WELLORA session…</main>
  }
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location }} />
  if (user.role !== 'admin') return <Navigate to="/dashboard" replace />
  return <Outlet />
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route element={<AuthPageRoute />}>
        <Route path="/login" element={<AuthPage key="login" initialMode="sign-in" />} />
        <Route path="/register" element={<AuthPage key="register" initialMode="register" />} />
      </Route>
      <Route element={<AdminLoginRoute />}>
        <Route path="/admin/login" element={<Suspense fallback={<main className="grid min-h-screen place-items-center bg-screen px-6 text-center text-sm font-medium text-muted" role="status">Loading administrator sign-in…</main>}><AdminLogin /></Suspense>} />
      </Route>
      <Route path="/admin/setup" element={<AdminSetupRoute />} />
      <Route element={<ProtectedAppLayout />}>
        <Route path="/onboarding" element={<UserOnboardingRoute />} />
        <Route element={<AssessmentRequiredLayout />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/meals" element={<MealLog />} />
          <Route path="/meal-plans" element={<MealPlanning />} />
          <Route path="/health" element={<HealthTracking />} />
          <Route path="/quick-log" element={<Navigate to="/meals?mode=unplanned" replace />} />
          <Route path="/recognize" element={<Navigate to="/meals?mode=image" replace />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/patterns" element={<Patterns />} />
          <Route path="/recommendations" element={<Recommendations />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route element={<AdminRoute />}>
          <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="/admin/dashboard" element={<AdminOverview />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/food-catalog" element={<AdminFoodCatalog />} />
          <Route path="/admin/recognition" element={<AdminRecognition />} />
          <Route path="/admin/system" element={<AdminSystem />} />
          <Route path="/admin/activity" element={<AdminActivity />} />
        </Route>
      </Route>
    </Routes>
  )
}

export default App
