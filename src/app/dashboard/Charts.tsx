import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { WrappedStats } from '../../stats/types.ts'
import { chronotypeLine } from '../../stats/copy.ts'
import { formatDate, formatInt, formatPercent, hourLabel, plural, weekdayOf, WEEKDAY_NAMES, MONTH_NAMES } from '../fmt.ts'
import { Icon } from '../components/icons.tsx'
import { CountUp } from '../components/CountUp.tsx'
import { useInView } from '../hooks.ts'
import { Quiet, Section } from './common.tsx'
import { isEstimatedCalendar } from './calendarSource.ts'

const CELL = 12
const GAP = 3
const STEP = CELL + GAP
const LEFT = 34
const TOP = 20

interface Cell {
  index: number
  col: number
  row: number
  date: string
  count: number
  level: number
}

function describeDay(cell: Cell): string {
  const weekday = WEEKDAY_NAMES[weekdayOf(cell.date)]
  const count = cell.count === 0 ? 'No contributions' : `${formatInt(cell.count)} ${plural(cell.count, 'contribution')}`
  return `${count} on ${weekday}, ${formatDate(cell.date, 'long')}`
}

/** GitHub-style 7-row contribution calendar drawn as SVG. One tab stop; arrow keys move between days. */
export function Heatmap({ stats }: { stats: WrappedStats }) {
  const { calendar } = stats
  const cells = useMemo<Cell[]>(() => {
    const first = calendar.days[0]
    const offset = first ? weekdayOf(first.date) : 0
    return calendar.days.map((d, i) => ({
      index: i,
      col: Math.floor((i + offset) / 7),
      row: (i + offset) % 7,
      date: d.date,
      count: d.count,
      level: d.level,
    }))
  }, [calendar.days])

  const busiestIndex = useMemo(
    () => (calendar.busiestDay ? cells.findIndex((c) => c.date === calendar.busiestDay?.date) : -1),
    [cells, calendar.busiestDay],
  )
  const [active, setActive] = useState<number>(-1)
  const [keyboard, setKeyboard] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [revealRef, seen] = useInView<HTMLDivElement>({ threshold: 0.3 })
  const shown = active >= 0 ? active : busiestIndex

  const cols = cells.length ? (cells[cells.length - 1] as Cell).col + 1 : 53
  const width = LEFT + cols * STEP
  const height = TOP + 7 * STEP

  const months = useMemo(() => {
    const labels: { col: number; text: string }[] = []
    let lastCol = -10
    for (const c of cells) {
      if (c.date.slice(8, 10) === '01' || c.index === 0) {
        const month = Number(c.date.slice(5, 7)) - 1
        if (c.col - lastCol >= 3) {
          labels.push({ col: c.col, text: MONTH_NAMES[month]?.slice(0, 3) ?? '' })
          lastCol = c.col
        }
      }
    }
    return labels
  }, [cells])

  // Keep the keyboard-selected day visible in the scroll container.
  useEffect(() => {
    if (!keyboard || active < 0) return
    const cell = cells[active]
    const wrap = wrapRef.current
    if (!cell || !wrap) return
    const x = (LEFT + cell.col * STEP) * (wrap.scrollWidth / width)
    if (x < wrap.scrollLeft + 40 || x > wrap.scrollLeft + wrap.clientWidth - 40) {
      wrap.scrollLeft = Math.max(0, x - wrap.clientWidth / 2)
    }
  }, [active, keyboard, cells, width])

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta: Record<string, number> = { ArrowRight: 7, ArrowLeft: -7, ArrowDown: 1, ArrowUp: -1 }
    const step = delta[event.key]
    if (step === undefined && event.key !== 'Home' && event.key !== 'End') return
    event.preventDefault()
    setKeyboard(true)
    const from = shown >= 0 ? shown : 0
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? cells.length - 1 : Math.min(cells.length - 1, Math.max(0, from + (step ?? 0)))
    setActive(next)
  }

  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const target = event.target as SVGElement
    const idx = target.dataset?.i
    if (idx !== undefined) {
      setKeyboard(false)
      setActive(Number(idx))
    }
  }

  const readout = shown >= 0 && cells[shown] ? describeDay(cells[shown] as Cell) : 'Hover or focus a day to see its count.'

  return (
    <div ref={revealRef} className={`wr-heatmap ${seen ? 'is-seen' : ''}`}>
      <div className="wr-heatmap__head">
        <p className="wr-heatmap__total">
          <strong>
            <CountUp text={`${isEstimatedCalendar(stats) ? '≈' : ''}${formatInt(calendar.total)}`} durationMs={1400} />
          </strong>{' '}
          {plural(calendar.total, 'contribution')} in {stats.year}
        </p>
        <div className="wr-heatmap__legend" aria-hidden="true">
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className={`wr-heat wr-heat--${l}`} />
          ))}
          More
        </div>
      </div>

      <div
        ref={wrapRef}
        className="wr-heatmap__scroll"
        tabIndex={0}
        role="group"
        aria-label={`Contribution calendar for ${stats.year}. Use the arrow keys to move between days.`}
        aria-describedby="heatmap-readout"
        onKeyDown={onKey}
        onFocus={() => active < 0 && busiestIndex >= 0 && setActive(busiestIndex)}
        onBlur={() => setKeyboard(false)}
      >
        <svg
          className="wr-heatmap__svg"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          aria-hidden="true"
          onPointerOver={onPointer}
          onPointerMove={onPointer}
        >
          {months.map((m) => (
            <text key={`${m.col}-${m.text}`} x={LEFT + m.col * STEP} y={11} className="wr-heatmap__label">
              {m.text}
            </text>
          ))}
          {[1, 3, 5].map((row) => (
            <text key={row} x={0} y={TOP + row * STEP + CELL - 2} className="wr-heatmap__label">
              {WEEKDAY_NAMES[row]?.slice(0, 3)}
            </text>
          ))}
          {cells.map((c) => (
            <rect
              key={c.date}
              data-i={c.index}
              className={`wr-heatmap__cell l${c.level}${c.index === busiestIndex ? ' is-busiest' : ''}`}
              x={LEFT + c.col * STEP}
              y={TOP + c.row * STEP}
              width={CELL}
              height={CELL}
              rx={3}
              style={{ ['--c' as string]: c.col, ['--r' as string]: c.row }}
            />
          ))}
          {shown >= 0 && cells[shown] && (
            <rect
              className={`wr-heatmap__cursor ${keyboard ? 'is-keyboard' : ''}`}
              x={LEFT + (cells[shown] as Cell).col * STEP - 2}
              y={TOP + (cells[shown] as Cell).row * STEP - 2}
              width={CELL + 4}
              height={CELL + 4}
              rx={4}
            />
          )}
        </svg>
      </div>

      <p id="heatmap-readout" className="wr-heatmap__readout" aria-live="polite">
        {readout}
        {shown === busiestIndex && shown >= 0 && <span className="wr-chip wr-chip--accent"> Busiest day</span>}
      </p>
    </div>
  )
}

const chronotypeTitle = {
  'night-owl': 'Night owl',
  'early-bird': 'Early bird',
  daytime: 'Daytime coder',
  unknown: 'Still finding your rhythm',
} as const

function bandFor(hour: number): 'night' | 'morning' | 'day' {
  if (hour >= 22 || hour < 5) return 'night'
  if (hour < 9) return 'morning'
  return 'day'
}

/** 24 bars: when in the day your commits land (author-local time). */
export function HourlyChart({ stats }: { stats: WrappedStats }) {
  const { timing } = stats
  const max = Math.max(1, ...timing.hourly)
  const empty = timing.sampleSize === 0
  const peak = timing.peakHour
  const [revealRef, seen] = useInView<HTMLDivElement>({ threshold: 0.3 })

  return (
    <div ref={revealRef} className={`wr-card wr-hours ${seen ? 'is-seen' : ''}`}>
      <div className="wr-hours__head">
        <div>
          <span className="wr-hl__label">
            <Icon name={timing.chronotype === 'night-owl' ? 'moon' : 'sun'} size={14} /> Chronotype
          </span>
          <strong className="wr-hours__title">{chronotypeTitle[timing.chronotype]}</strong>
          <p className="wr-hl__sub">{chronotypeLine(stats)}</p>
        </div>
        {!empty && (
          <ul className="wr-hours__legend" aria-label="Legend">
            <li>
              <i className="band-night" /> Night
            </li>
            <li>
              <i className="band-morning" /> Early
            </li>
            <li>
              <i className="band-day" /> Day
            </li>
          </ul>
        )}
      </div>

      {empty ? (
        <Quiet>We did not find enough public commits to read your clock.</Quiet>
      ) : (
        <>
          <div
            className="wr-hours__bars"
            role="img"
            aria-label={`Commits by hour of day. Peak hour: ${peak === null ? 'unknown' : hourLabel(peak)}. ${formatPercent(timing.nightShare)} at night, ${formatPercent(timing.morningShare)} early morning.`}
          >
            {timing.hourly.map((count, hour) => (
              <span
                key={hour}
                className={`wr-hours__col band-${bandFor(hour)} ${hour === peak ? 'is-peak' : ''}`}
                title={`${hourLabel(hour)}: ${count} ${plural(count, 'commit')}`}
              >
                <i style={{ height: `${Math.max(3, (count / max) * 100)}%`, ['--i' as string]: hour }} />
              </span>
            ))}
          </div>
          <div className="wr-hours__axis" aria-hidden="true">
            {[0, 6, 12, 18].map((h) => (
              <span key={h}>{hourLabel(h)}</span>
            ))}
            <span>11 PM</span>
          </div>
          <p className="wr-hours__foot">
            Based on <CountUp text={formatInt(timing.sampleSize)} /> collected {plural(timing.sampleSize, 'commit')}, in the time zone
            you committed from.
          </p>
        </>
      )}
    </div>
  )
}

export function CalendarSection({ stats }: { stats: WrappedStats }) {
  const estimated = isEstimatedCalendar(stats)
  return (
    <Section
      id="calendar"
      eyebrow="Your year, square by square"
      title="Your contribution calendar"
      lead={
        estimated
          ? 'Every square is a day. The brighter it is, the busier you were. These squares are estimated from public GitHub search results, so quiet days may look quieter than they were.'
          : 'Every square is a day. The brighter it is, the busier you were.'
      }
    >
      <div className="wr-card wr-heatmap-card">
        <Heatmap stats={stats} />
      </div>
    </Section>
  )
}

export function RhythmSection({ stats }: { stats: WrappedStats }) {
  return (
    <Section
      id="rhythm"
      eyebrow="Rhythm"
      title="When the code happens"
      lead="Your commit clock, hour by hour. No judgement. Okay, a little admiration."
    >
      <HourlyChart stats={stats} />
    </Section>
  )
}

export function MiniBars({
  values,
  labels,
  highlight,
  caption,
}: {
  values: number[]
  labels: string[]
  highlight: number
  caption: string
}) {
  const max = Math.max(1, ...values)
  return (
    <div className="wr-mini" role="img" aria-label={caption}>
      {values.map((value, index) => (
        <span key={index} className={`wr-mini__col ${index === highlight ? 'is-peak' : ''}`}>
          <i style={{ height: `${Math.max(4, (value / max) * 100)}%`, ['--i' as string]: index }} />
          <b aria-hidden="true">{labels[index]}</b>
        </span>
      ))}
    </div>
  )
}
