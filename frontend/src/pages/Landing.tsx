import { useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  Check,
  ClipboardCheck,
  HeartPulse,
  Menu,
  Scale,
  Sparkles,
  Sprout,
  Target,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { FoodArt } from '../components/FoodArt'

const features = [
  {
    icon: ClipboardCheck,
    title: 'Personalized Wellness Assessment',
    description: 'Start with your own profile, preferences, and goals so your wellness view has useful context.',
  },
  {
    icon: Target,
    title: 'Lean, Bulk and Maintain Goals',
    description: 'Choose the direction that fits your aims, with room to review and adjust your preferences.',
  },
  {
    icon: HeartPulse,
    title: 'Daily Calorie Estimation',
    description: 'See a transparent estimate based on the information you provide, with assumptions clearly explained.',
  },
  {
    icon: BarChart3,
    title: 'Nutrition and Macro Tracking',
    description: 'Organize recorded meals and follow available calorie and macronutrient information over time.',
  },
  {
    icon: Scale,
    title: 'Weekly Weight Check-ins',
    description: 'Keep a dated record of your measurements and decide how often you want to check in.',
  },
  {
    icon: BarChart3,
    title: 'Progress Charts and Analytics',
    description: 'Explore trends from the records you save, with clear empty states when history is limited.',
  },
  {
    icon: Sparkles,
    title: 'Personalized Recommendations',
    description: 'Review practical suggestions grounded in your recorded preferences and available history.',
  },
]

const navItems = [
  { label: 'Home', href: '#home' },
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'About', href: '#about' },
  { label: 'Contact', href: '#contact' },
]

const copyrightYear = new Date().getFullYear()

function Landing() {
  const [menuOpen, setMenuOpen] = useState(false)

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <main className="min-h-screen overflow-hidden bg-screen text-ink">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-screen/95 backdrop-blur">
        <div className="mx-auto flex min-h-[76px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:px-10">
          <a aria-label="WELLORA home" className="flex shrink-0 items-center gap-3" href="#home" onClick={closeMenu}>
            <span className="grid size-10 place-items-center rounded-full bg-accent text-ink shadow-soft">
              <Sprout aria-hidden="true" className="size-5" />
            </span>
            <span className="text-sm font-extrabold tracking-[0.2em]">WELLORA</span>
          </a>

          <nav aria-label="Main navigation" className="hidden items-center gap-7 lg:flex">
            {navItems.map((item) => (
              <a key={item.href} className="text-sm font-medium text-muted transition-colors hover:text-ink" href={item.href}>
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-3 lg:flex">
            <Link className="rounded-xl px-4 py-3 text-sm font-semibold transition-colors hover:bg-sand" to="/login">Login</Link>
            <Link className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-panel px-5 text-sm font-semibold text-surface transition hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2" to="/register">
              Get Started <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          <button
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="grid size-11 place-items-center rounded-xl border border-line lg:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            onClick={() => setMenuOpen((open) => !open)}
            type="button"
          >
            {menuOpen ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
          </button>
        </div>

        {menuOpen ? (
          <nav aria-label="Mobile navigation" className="border-t border-line bg-screen px-5 py-4 lg:hidden">
            <div className="mx-auto grid max-w-7xl gap-1">
              {navItems.map((item) => (
                <a key={item.href} className="rounded-lg px-3 py-3 text-sm font-medium text-muted hover:bg-cream hover:text-ink" href={item.href} onClick={closeMenu}>
                  {item.label}
                </a>
              ))}
              <div className="mt-2 grid grid-cols-2 gap-3 border-t border-line pt-4">
                <Link className="grid min-h-11 place-items-center rounded-xl border border-line px-4 text-sm font-semibold" onClick={closeMenu} to="/login">Login</Link>
                <Link className="grid min-h-11 place-items-center rounded-xl bg-panel px-4 text-sm font-semibold text-surface" onClick={closeMenu} to="/register">Get Started</Link>
              </div>
            </div>
          </nav>
        ) : null}
      </header>

      <section className="relative" id="home">
        <div className="pointer-events-none absolute -right-32 top-10 size-96 rounded-full bg-accent-soft/60 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-14 sm:px-8 sm:pb-20 sm:pt-20 lg:grid-cols-[1.02fr_.98fr] lg:gap-8 lg:px-10 lg:pb-24 lg:pt-24">
          <div className="max-w-2xl">
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-[11px] font-bold uppercase tracking-[0.16em] text-muted shadow-soft">
              <span className="size-2 rounded-full bg-accent" /> A more thoughtful wellness routine
            </p>
            <h1 className="max-w-[13ch] text-[clamp(2.7rem,7vw,5.6rem)] font-semibold leading-[0.99] tracking-[-0.065em] text-ink">
              Your Health. Your Goals. Your <span className="text-accent">WELLORA.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Bring your meals, personal goals, and wellness progress into one considered space. WELLORA helps you understand your routines and make informed choices at your own pace.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link className="inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-panel px-7 text-sm font-semibold text-surface shadow-soft transition duration-200 hover:-translate-y-0.5 hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2" to="/register">
                Get Started <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <a className="inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl border border-line bg-surface px-7 text-sm font-semibold transition duration-200 hover:-translate-y-0.5 hover:border-backdrop focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2" href="#features">
                Explore Features <ArrowDown aria-hidden="true" className="size-4" />
              </a>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-xs font-medium text-muted">
              <span className="inline-flex items-center gap-2"><Check aria-hidden="true" className="size-4 text-ink" /> Your goals, your pace</span>
              <span className="inline-flex items-center gap-2"><Check aria-hidden="true" className="size-4 text-ink" /> Estimates explained clearly</span>
            </div>
          </div>

          <div aria-label="Illustration of a balanced meal and wellness tracking" className="relative mx-auto w-full max-w-[560px]">
            <div className="absolute inset-8 rounded-[2.5rem] bg-backdrop/65 rotate-[-5deg]" />
            <div className="relative overflow-hidden rounded-[2.25rem] border border-white/70 bg-cream p-5 shadow-soft sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">A steady approach</p>
                  <p className="mt-1 text-sm font-semibold">Small choices add up</p>
                </div>
                <span className="grid size-11 place-items-center rounded-2xl bg-surface text-[#bd6844] shadow-soft"><Sparkles aria-hidden="true" className="size-5" /></span>
              </div>
              <div className="relative mt-5 grid min-h-[285px] place-items-center overflow-hidden rounded-[1.75rem] bg-[#e8ded2] sm:min-h-[330px]">
                <div className="absolute size-64 rounded-full border border-white/50 sm:size-80" />
                <div className="absolute size-48 rounded-full border border-white/50 sm:size-64" />
                <div className="absolute right-[12%] top-[12%] size-14 rounded-full bg-accent sm:size-[4.5rem]" />
                <FoodArt className="relative z-10 w-[75%] max-w-[300px] drop-shadow-[0_16px_18px_rgba(30,30,30,0.12)]" variant="bowl" bowlVariant="rainbow" title="A colorful meal bowl illustration" />
                <div className="absolute bottom-4 left-4 rounded-2xl border border-white/70 bg-surface/95 px-4 py-3 shadow-soft sm:bottom-6 sm:left-6">
                  <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-muted">Your routine</p>
                  <p className="mt-1 text-xs font-semibold">Built around you</p>
                </div>
                <div className="absolute right-4 top-5 rounded-2xl border border-white/70 bg-surface/95 px-4 py-3 shadow-soft sm:right-6 sm:top-7">
                  <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-muted">Progress</p>
                  <p className="mt-1 text-xs font-semibold">One day at a time</p>
                </div>
              </div>
              <p className="mt-4 text-xs leading-5 text-muted">A visual preview of WELLORA’s approach—not personal health data.</p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="features-title" className="bg-cream py-16 sm:py-20 lg:py-24" id="features">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold uppercase tracking-[0.19em] text-ink">Wellness, in context</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl" id="features-title">A clearer picture of your everyday</h2>
            <p className="mt-4 text-sm leading-6 text-muted sm:text-base">Practical tools to help you record, reflect, and make sense of your own wellness journey.</p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, description }, index) => (
              <article className={`group rounded-[1.5rem] border border-line bg-surface p-6 shadow-soft transition duration-200 hover:-translate-y-1 hover:shadow-phone ${index === 6 ? 'sm:col-span-2 lg:col-span-1' : ''}`} key={title}>
              <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-ink transition-colors group-hover:bg-accent">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
                <h3 className="mt-5 text-base font-semibold tracking-[-0.02em]">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-20 lg:py-24" id="how-it-works">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-[.8fr_1.2fr] lg:items-center lg:gap-20 lg:px-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.19em] text-ink">How it works</p>
            <h2 className="mt-3 max-w-lg text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">A personal starting point, then steady progress.</h2>
            <p className="mt-4 max-w-lg text-sm leading-7 text-muted sm:text-base">WELLORA brings your own information and recorded habits together, so you can review your progress with useful context.</p>
            <Link className="mt-7 inline-flex min-h-12 items-center gap-2 rounded-xl bg-panel px-5 text-sm font-semibold text-surface transition hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2" to="/register">Create your account <ArrowRight aria-hidden="true" className="size-4" /></Link>
          </div>
          <ol className="grid gap-4 sm:grid-cols-2">
            {[
              ['01', 'Create your account', 'Set up a private account to keep your wellness records together.'],
              ['02', 'Complete your assessment', 'Share the profile details and preferences you want WELLORA to use.'],
              ['03', 'Review your estimates', 'See personalized targets with their assumptions explained. They are estimates, not medical advice.'],
              ['04', 'Track and reflect', 'Record meals and check-ins to build a view of your progress over time.'],
            ].map(([number, title, description]) => (
              <li className="rounded-[1.5rem] border border-line bg-surface p-6 shadow-soft" key={number}>
                <span className="text-xs font-bold tracking-[0.15em] text-ink">{number}</span>
                <h3 className="mt-4 text-base font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-panel py-16 text-surface sm:py-20 lg:py-24" id="about">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 sm:px-8 lg:grid-cols-[1fr_auto] lg:items-center lg:px-10">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.19em] text-accent">About WELLORA</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Personal, thoughtful, and grounded in what you record.</h2>
            <p className="mt-5 text-sm leading-7 text-surface/70 sm:text-base">WELLORA is a nutrition and wellness management project designed to help people organize food, goals, and progress in one place. Calculations are estimates based on the information provided; they do not diagnose conditions or replace guidance from a qualified health professional.</p>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-surface/15 bg-surface/5 p-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-ink"><Sprout aria-hidden="true" className="size-6" /></span>
            <div><p className="text-sm font-semibold">Wellness, in context</p><p className="mt-1 text-xs text-surface/65">A little more awareness, each day.</p></div>
          </div>
        </div>
      </section>

      <section className="bg-accent-soft/55 py-14 sm:py-16" id="contact">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-5 sm:px-8 md:flex-row md:items-center lg:px-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink">Your next step</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.035em] sm:text-3xl">Start with the goals that matter to you.</h2>
          </div>
          <Link className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-panel px-6 text-sm font-semibold text-surface transition hover:bg-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-panel focus-visible:ring-offset-2" to="/register">Get Started <ArrowRight aria-hidden="true" className="size-4" /></Link>
        </div>
      </section>

      <footer className="bg-screen">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 sm:px-8 md:grid-cols-[1fr_auto] lg:px-10">
          <div className="max-w-md">
            <a aria-label="WELLORA home" className="flex items-center gap-3" href="#home">
              <span className="grid size-9 place-items-center rounded-full bg-accent text-ink"><Sprout aria-hidden="true" className="size-5" /></span>
              <span className="text-xs font-extrabold tracking-[0.2em]">WELLORA</span>
            </a>
            <p className="mt-4 text-xs leading-5 text-muted">Personalized nutrition and wellness management. Estimates and educational information are not medical advice.</p>
          </div>
          <nav aria-label="Footer navigation" className="flex flex-wrap content-start gap-x-5 gap-y-3 text-xs font-medium text-muted">
            {navItems.map((item) => <a className="hover:text-ink" href={item.href} key={item.href}>{item.label}</a>)}
            <Link className="hover:text-ink" to="/login">Login</Link>
            <Link className="hover:text-ink" to="/register">Register</Link>
            <Link className="hover:text-ink" to="/admin/login">Administrator login</Link>
          </nav>
          <p className="border-t border-line pt-5 text-[11px] text-muted md:col-span-2">© {copyrightYear} WELLORA · Personalized Nutrition &amp; Wellness Management System</p>
        </div>
      </footer>
    </main>
  )
}

export default Landing
