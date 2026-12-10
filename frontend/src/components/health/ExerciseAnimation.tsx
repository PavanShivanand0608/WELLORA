import type { ExerciseAnimationKind } from '../../lib/exerciseRecommendations'

export function ExerciseAnimation({ kind, paused = false, size = 'sm' }: {
  kind: ExerciseAnimationKind
  paused?: boolean
  size?: 'sm' | 'md'
}) {
  const boxClass = size === 'md' ? 'size-28' : 'size-20'
  const animState = paused ? 'paused' : 'running'

  return (
    <div
      aria-hidden="true"
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-tile border border-line bg-cream ${boxClass}`}
    >
      <style>{`
        @keyframes wellora-bounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
        @keyframes wellora-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes wellora-sway { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
        @keyframes wellora-lift { 0%, 100% { transform: translateY(2px); } 50% { transform: translateY(-5px); } }
      `}</style>
      {kind === 'cycling' ? (
        <svg viewBox="0 0 80 80" className="size-4/5 text-ink">
          <g style={{ transformOrigin: '24px 54px', animation: `wellora-spin 1.4s linear infinite ${animState}` }}>
            <circle cx="24" cy="54" r="11" fill="none" stroke="currentColor" strokeWidth="3" />
            <line x1="24" y1="43" x2="24" y2="65" stroke="currentColor" strokeWidth="1.5" />
            <line x1="13" y1="54" x2="35" y2="54" stroke="currentColor" strokeWidth="1.5" />
          </g>
          <g style={{ transformOrigin: '56px 54px', animation: `wellora-spin 1.4s linear infinite ${animState}` }}>
            <circle cx="56" cy="54" r="11" fill="none" stroke="currentColor" strokeWidth="3" />
            <line x1="56" y1="43" x2="56" y2="65" stroke="currentColor" strokeWidth="1.5" />
            <line x1="45" y1="54" x2="67" y2="54" stroke="currentColor" strokeWidth="1.5" />
          </g>
          <path d="M24 54 L38 38 L52 38 L56 54 M38 38 L34 28" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="42" cy="22" r="5" fill="var(--color-accent)" />
        </svg>
      ) : kind === 'yoga' || kind === 'stretching' ? (
        <svg viewBox="0 0 80 80" className="size-4/5 text-ink">
          <g style={{ transformOrigin: '40px 58px', animation: `wellora-sway 2.8s ease-in-out infinite ${animState}` }}>
            <circle cx="40" cy="20" r="6" fill="var(--color-accent)" />
            <path d="M40 28 L40 48 M40 34 L22 24 M40 34 L58 24 M40 48 L26 62 M40 48 L54 62" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          </g>
        </svg>
      ) : kind === 'strength' ? (
        <svg viewBox="0 0 80 80" className="size-4/5 text-ink">
          <g style={{ animation: `wellora-lift 1.6s ease-in-out infinite ${animState}` }}>
            <rect x="14" y="28" width="6" height="16" rx="2" fill="var(--color-accent)" />
            <rect x="60" y="28" width="6" height="16" rx="2" fill="var(--color-accent)" />
            <line x1="20" y1="36" x2="60" y2="36" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          </g>
          <circle cx="40" cy="22" r="5.5" fill="currentColor" />
          <path d="M40 29 L40 50 M40 50 L30 64 M40 50 L50 64" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 80 80" className="size-4/5 text-ink">
          <g style={{ animation: `wellora-bounce 1.1s ease-in-out infinite ${animState}` }}>
            <circle cx="40" cy="20" r="6" fill="var(--color-accent)" />
            <path d="M40 27 L38 46 M39 33 L27 42 M39 33 L52 38 M38 46 L27 64 M38 46 L51 62" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
      )}
    </div>
  )
}
