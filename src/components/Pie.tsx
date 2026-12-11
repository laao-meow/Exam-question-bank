import { useState } from 'react'

export interface Slice {
  key: string
  label: string
  value: number
  color: string
  /** Extra text for the tooltip / legend, e.g. "12 marks". */
  detail?: string
}

/** Categorical palette, assigned in this fixed order (never cycled). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const OTHER = '#9ca3af'
export const TRACK = '#e5e7eb'

/** Keep at most 8 slices: the 7 largest plus "Other". Colours stay with their entity. */
export function foldSlices(slices: Slice[]): Slice[] {
  const live = slices.filter((s) => s.value > 0)
  if (live.length <= 8) return live
  const sorted = [...live].sort((a, b) => b.value - a.value)
  const rest = sorted.slice(7)
  return [
    ...sorted.slice(0, 7),
    { key: 'other', label: `Other (${rest.length})`, value: rest.reduce((n, s) => n + s.value, 0), color: OTHER },
  ]
}

/** A donut chart with a 2px surface gap between slices, hover highlight and optional centre text. */
export function Pie({ slices, size = 160, center, sub, label }: {
  slices: Slice[]
  size?: number
  center?: string
  sub?: string
  /** Accessible description of the chart. */
  label: string
}) {
  const [hover, setHover] = useState<string>()
  const total = slices.reduce((n, s) => n + s.value, 0)
  const r = size / 2
  const inner = r * 0.58
  let angle = -Math.PI / 2

  const paths = total > 0 ? slices.filter((s) => s.value > 0).map((s) => {
    const frac = s.value / total
    const a0 = angle
    const a1 = angle + frac * Math.PI * 2
    angle = a1
    return { s, d: frac >= 0.9999 ? ring(r, r, r - 1, inner) : arc(r, r, r - 1, inner, a0, a1), frac }
  }) : []
  const h = paths.find((p) => p.s.key === hover)

  return (
    <figure className="pie" style={{ width: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={label}>
        {total === 0 && <path d={ring(r, r, r - 1, inner)} fill={TRACK} fillRule="evenodd" />}
        {paths.map(({ s, d, frac }) => (
          <path
            key={s.key}
            d={d}
            fill={s.color}
            fillRule="evenodd"
            style={{ stroke: 'var(--card)' }}
            strokeWidth={2}
            strokeLinejoin="round"
            opacity={hover && hover !== s.key ? 0.45 : 1}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(undefined)}
            onClick={(e) => {
              e.stopPropagation()
              setHover(hover === s.key ? undefined : s.key)
            }}
          >
            <title>{`${s.label}: ${Math.round(frac * 100)}%${s.detail ? ` (${s.detail})` : ''}`}</title>
          </path>
        ))}
      </svg>
      <div className="pie-center" aria-hidden>
        {h ? (
          <>
            <strong>{Math.round(h.frac * 100)}%</strong>
            <span>{h.s.label}</span>
          </>
        ) : (
          <>
            {center && <strong>{center}</strong>}
            {sub && <span>{sub}</span>}
          </>
        )}
      </div>
    </figure>
  )
}

export function Legend({ slices }: { slices: Slice[] }) {
  const total = slices.reduce((n, s) => n + s.value, 0)
  return (
    <ul className="legend">
      {slices.map((s) => (
        <li key={s.key}>
          <span className="swatch" style={{ background: s.color }} />
          <span className="legend-label">{s.label}</span>
          <span className="legend-val">{total ? Math.round((s.value / total) * 100) : 0}%</span>
          {s.detail && <span className="legend-detail">{s.detail}</span>}
        </li>
      ))}
    </ul>
  )
}

function arc(cx: number, cy: number, ro: number, ri: number, a0: number, a1: number) {
  const large = a1 - a0 > Math.PI ? 1 : 0
  const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`
  return `M ${p(ro, a0)} A ${ro} ${ro} 0 ${large} 1 ${p(ro, a1)} L ${p(ri, a1)} A ${ri} ${ri} 0 ${large} 0 ${p(ri, a0)} Z`
}

function ring(cx: number, cy: number, ro: number, ri: number) {
  const circle = (rad: number) => `M ${cx - rad} ${cy} a ${rad} ${rad} 0 1 0 ${rad * 2} 0 a ${rad} ${rad} 0 1 0 ${-rad * 2} 0 Z`
  return `${circle(ro)} ${circle(ri)}`
}
