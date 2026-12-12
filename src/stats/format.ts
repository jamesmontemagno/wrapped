/**
 * Number/date/word formatting used by every surface (UI, cards, video, share text).
 * Dates are `YYYY-MM-DD` calendar strings parsed by parts: no `Date` parsing of local time, so no timezone/DST drift.
 */
import { parseIsoDate, weekdayOf } from './compute/dates.ts'
import type { TopRepo } from './types.ts'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const listFormat = new Intl.ListFormat('en-US')

/** English prose: “commits and PRs” or “commits, PRs, and reviews”. */
export function formatList(items: readonly string[]): string {
  return listFormat.format(items)
}

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0
}

/** "12,345" (en-US grouping, rounded to a whole number). */
export function formatNumber(n: number): string {
  const rounded = Math.round(finite(n))
  return numberFormat.format(rounded === 0 ? 0 : rounded)
}

export function formatRepoActivity(repo: Pick<TopRepo, 'activity' | 'activityComplete'>): string {
  return `${formatNumber(repo.activity)}${repo.activityComplete ? '' : '+'}`
}

const COMPACT_UNITS = [
  { size: 1e9, suffix: 'B' },
  { size: 1e6, suffix: 'M' },
  { size: 1e3, suffix: 'K' },
] as const

/** "950", "1.2K", "12K", "3.4M". One decimal below 10 of a unit, none above; trailing ".0" dropped. */
export function formatCompact(n: number): string {
  const value = finite(n)
  const sign = value < 0 ? '-' : ''
  const abs = Math.abs(value)
  if (abs < 1000) return `${sign}${formatNumber(abs)}`
  for (let i = 0; i < COMPACT_UNITS.length; i++) {
    const unit = COMPACT_UNITS[i] as (typeof COMPACT_UNITS)[number]
    if (abs < unit.size) continue
    const scaled = abs / unit.size
    const rounded = scaled < 10 ? Math.round(scaled * 10) / 10 : Math.round(scaled)
    // 999.95K rounds up to 1000K: promote to the next unit ("1M").
    const larger = COMPACT_UNITS[i - 1]
    if (rounded >= 1000 && larger) return `${sign}1${larger.suffix}`
    return `${sign}${rounded}${unit.suffix}`
  }
  return `${sign}${formatNumber(abs)}`
}

/** `x` is a 0..1 ratio: formatPercent(0.342) -> "34%", formatPercent(0.3333, 1) -> "33.3%". */
export function formatPercent(x: number, digits = 0): string {
  const places = Math.max(0, Math.min(6, Math.floor(digits)))
  const factor = 10 ** places
  const pct = Math.round(finite(x) * 100 * factor + 1e-9) / factor
  return `${pct.toFixed(places)}%`
}

/** "March 14" */
export function formatLongDate(iso: string): string {
  const p = parseIsoDate(iso)
  return p ? `${MONTHS[p.month - 1]} ${p.day}` : iso
}

/** "Mar 14" */
export function formatShortDate(iso: string): string {
  const p = parseIsoDate(iso)
  return p ? `${(MONTHS[p.month - 1] as string).slice(0, 3)} ${p.day}` : iso
}

/** "March 14, 2026" */
export function formatDateWithYear(iso: string): string {
  const p = parseIsoDate(iso)
  return p ? `${MONTHS[p.month - 1]} ${p.day}, ${p.year}` : iso
}

/** "Saturday, March 14" */
export function formatWeekdayDate(iso: string): string {
  return parseIsoDate(iso) ? `${weekdayName(weekdayOf(iso))}, ${formatLongDate(iso)}` : iso
}

/** 0 = Sunday .. 6 = Saturday */
export function weekdayName(index: number, short = false): string {
  const name = WEEKDAYS[((Math.trunc(index) % 7) + 7) % 7] as string
  return short ? name.slice(0, 3) : name
}

/** 0 = January .. 11 = December */
export function monthName(index: number, short = false): string {
  const name = MONTHS[((Math.trunc(index) % 12) + 12) % 12] as string
  return short ? name.slice(0, 3) : name
}

/** 0 -> "12am", 13 -> "1pm", 23 -> "11pm" */
export function hourLabel(hour: number): string {
  const h = ((Math.trunc(hour) % 24) + 24) % 24
  const suffix = h < 12 ? 'am' : 'pm'
  const twelve = h % 12 === 0 ? 12 : h % 12
  return `${twelve}${suffix}`
}

function roundForDisplay(value: number): number {
  return value < 10 ? Math.round(value * 10) / 10 : Math.round(value)
}

/** "under a minute", "12 min", "4.2 hours", "5 hours", "3 days". */
export function formatDurationHours(hours: number): string {
  const h = Math.max(0, finite(hours))
  const minutes = h * 60
  if (minutes < 1) return 'under a minute'
  if (minutes < 59.5) return `${Math.round(minutes)} min`
  if (h < 23.5) {
    const value = roundForDisplay(h)
    return `${value} ${plural(value, 'hour')}`
  }
  const value = roundForDisplay(h / 24)
  return `${value} ${plural(value, 'day')}`
}

/** The word form only: plural(1, 'commit') -> 'commit', plural(2, 'commit') -> 'commits', plural(2, 'person', 'people'). */
export function plural(n: number, one: string, many?: string): string {
  return n === 1 ? one : (many ?? `${one}s`)
}

/** 1 -> "1st", 2 -> "2nd", 11 -> "11th", 112 -> "112th" */
export function ordinal(n: number): string {
  const value = Math.trunc(finite(n))
  const abs = Math.abs(value)
  const lastTwo = abs % 100
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`
  switch (abs % 10) {
    case 1:
      return `${value}st`
    case 2:
      return `${value}nd`
    case 3:
      return `${value}rd`
    default:
      return `${value}th`
  }
}
