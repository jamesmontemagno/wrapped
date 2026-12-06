/**
 * Builds the standalone offline page that goes into the "Save for offline" ZIP as index.html.
 *
 * Pure: a function from stats to one string, no DOM. The page is one self-contained file that works from file://:
 * inline CSS, one tiny inline script, inline SVG, no module scripts, no fetches, no fonts or CDNs.
 *
 * Safety: stats hold user-controlled strings (repo names, bios, commit words). Everything templated goes through
 * `escapeHtml`, URLs are re-checked with `safeGithubUrl`, colours must be hex, and the JSON copy of the stats is
 * escaped so `</script>` or `<!--` can never end the data block.
 */
import { accents } from '../brand/colors.ts'
import { boostModel, yearsModel } from '../cards/mediaModel.ts'
import { weekdayOf, parseIsoDate } from '../stats/compute/dates.ts'
import {
  formatCompact,
  formatDateWithYear,
  formatDurationHours,
  formatLongDate,
  formatNumber,
  formatPercent,
  formatShortDate,
  hourLabel,
  monthName,
  plural,
  weekdayName,
} from '../stats/format.ts'
import type { Stat, WrappedStats } from '../stats/types.ts'
import { formatSavedDate, includesPrivateWork } from './savedInfo.ts'
import { safeGithubUrl, repoUrl } from './validate.ts'

export interface ViewerImage {
  /** Relative path inside the ZIP, e.g. `images/landscape-01-summary.png`. */
  path: string
  width: number
  height: number
  /** Group heading, e.g. "Landscape". */
  sizeLabel: string
  title: string
  alt: string
}

export interface ViewerOptions {
  stats: WrappedStats
  savedAt: Date | string
  siteUrl: string
  trademarkNotice: string
  images: ViewerImage[]
  /** Relative path of a video that is in the bundle, e.g. `video.mp4`. */
  video?: string | null
  publication?: { extraSection: string }
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\u2028': '&#8232;', '\u2029': '&#8233;' }

export const escapeHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"'\u2028\u2029]/g, (c) => HTML_ESCAPES[c] ?? c)

/** JSON that is safe inside a `<script>` element: `<`, `>`, `&` and the two line separators become \u escapes. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

const esc = escapeHtml
const num = formatNumber
const RELATIVE_PATH = /^[\w][\w.-]*(?:\/[\w][\w.-]*)*$/
const HEX = /^#[0-9a-f]{3,8}$/i

const relPath = (path: string): string => (RELATIVE_PATH.test(path) ? path : '')
const hex = (color: string, fallback = '#8b949e'): string => (HEX.test(color) ? color : fallback)
const clampPct = (value: number, max: number): number => (max > 0 && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, (value / max) * 100)) * 10) / 10 : 0)
const link = (href: string, text: string): string => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`
const safeNumber = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

function publicSiteUrl(value: string): string {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

// ───────── Pieces ─────────

interface Shown {
  text: string
  prov: string
}

function shown(stat: Stat<number>): Shown {
  if (stat.provenance === 'unavailable') return { text: '–', prov: 'not available' }
  return { text: num(stat.value), prov: stat.provenance === 'exact' ? '' : stat.provenance }
}

function tile(label: string, value: Shown, sub = ''): string {
  const note = [sub, value.prov].filter(Boolean).join(' · ')
  return `<li class="tile"><span class="tile-v">${esc(value.text)}</span><span class="tile-l">${esc(label)}</span>${note ? `<span class="tile-n">${esc(note)}</span>` : ''}</li>`
}

function plainTile(label: string, text: string, sub = ''): string {
  return tile(label, { text, prov: '' }, sub)
}

interface BarItem {
  label: string
  value: number
  text?: string
  strong?: boolean
}

function bars(items: BarItem[], ariaLabel: string): string {
  const max = Math.max(0, ...items.map((i) => safeNumber(i.value)))
  const rows = items
    .map(
      (i) =>
        `<li${i.strong ? ' class="strong"' : ''}><span class="bar-l">${esc(i.label)}</span><span class="bar" aria-hidden="true"><i style="width:${clampPct(i.value, max)}%"></i></span><span class="bar-v">${esc(i.text ?? num(i.value))}</span></li>`,
    )
    .join('')
  return `<ul class="bars" aria-label="${esc(ariaLabel)}">${rows}</ul>`
}

function section(id: string, title: string, lead: string, body: string, eyebrow = ''): string {
  return `<section id="${id}" aria-labelledby="h-${id}">${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ''}<h2 id="h-${id}">${esc(title)}</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}${body}</section>`
}

function accentColor(key: string): string {
  return Object.hasOwn(accents, key) ? accents[key as keyof typeof accents].main : accents.green.main
}

const CHRONOTYPE: Record<string, string> = { 'night-owl': 'Night owl', 'early-bird': 'Early bird', daytime: 'Daytime coder', unknown: '' }

// ───────── Heatmap ─────────

const CELL = 11
const STEP = 14
const LEFT = 30
const TOP = 20

function heatmap(stats: WrappedStats): string {
  const days = stats.calendar.days
  const first = days[0]
  if (!first) return '<p class="muted">No daily contribution data was saved.</p>'
  const offset = weekdayOf(first.date)
  const cols = Math.floor((offset + days.length - 1) / 7) + 1
  const width = LEFT + cols * STEP
  const height = TOP + 7 * STEP
  const cells: string[] = []
  const labels: string[] = []
  let lastLabelCol = -10
  days.forEach((day, i) => {
    const col = Math.floor((offset + i) / 7)
    const row = (offset + i) % 7
    const level = day.level >= 1 && day.level <= 4 ? Math.round(day.level) : 0
    const count = safeNumber(day.count)
    cells.push(
      `<rect class="l${level}" x="${LEFT + col * STEP}" y="${TOP + row * STEP}" width="${CELL}" height="${CELL}" rx="2" data-i="${i}"><title>${esc(formatShortDate(day.date))}: ${num(count)} ${plural(count, 'contribution')}</title></rect>`,
    )
    const parts = parseIsoDate(day.date)
    if (parts && (parts.day === 1 || i === 0) && col - lastLabelCol >= 3) {
      lastLabelCol = col
      labels.push(`<text x="${LEFT + col * STEP}" y="12" class="hm-t">${esc(monthName(parts.month - 1, true))}</text>`)
    }
  })
  const weekdays = [1, 3, 5].map((w) => `<text x="0" y="${TOP + w * STEP + 9}" class="hm-t">${esc(weekdayName(w, true))}</text>`).join('')
  const label = `Contributions per day in ${stats.year}. ${num(stats.calendar.total)} in total across ${num(stats.calendar.activeDays)} active days.`
  const legend = [0, 1, 2, 3, 4].map((l) => `<svg class="swatch" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect class="l${l}" width="12" height="12" rx="2"/></svg>`).join('')
  return `<div class="scroll" role="region" aria-label="Contributions heatmap, scrolls sideways on small screens" tabindex="0"><svg id="heatmap" class="heatmap" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}">${labels.join('')}${weekdays}${cells.join('')}</svg></div>
<p id="heat-readout" class="readout" aria-live="polite">Hover or tap a square to see that day.</p>
<p class="legend" aria-hidden="true"><span>Less</span>${legend}<span>More</span></p>`
}

// ───────── Sections ─────────

function heroSection(stats: WrappedStats): string {
  const { profile, totals } = stats
  const name = profile.name?.trim() || stats.username
  const initial = (stats.username.trim().charAt(0) || '?').toUpperCase()
  const meta = [profile.location, profile.company].filter((v): v is string => !!v && v.trim() !== '')
  const through = stats.isPartialYear ? `<p class="muted">Counted through ${esc(formatDateWithYear(stats.through))}.</p>` : ''
  const merged = totals.pullRequestsMerged.provenance === 'unavailable' ? '' : `${num(totals.pullRequestsMerged.value)} merged`
  const tiles = [
    tile('Contributions', shown(totals.contributions)),
    tile('Commits', shown(totals.commits)),
    tile('Pull requests', shown(totals.pullRequests), merged),
    tile('Reviews', shown(totals.reviews)),
    tile('Issues opened', shown(totals.issuesOpened)),
    tile('Stars earned', shown(totals.starsEarned)),
  ].join('')
  return `<section class="hero" aria-labelledby="h-hero">
<div class="who"><span class="mono" aria-hidden="true">${esc(initial)}</span><div>
<p class="eyebrow">${esc(String(stats.year))} on GitHub</p>
<h1 id="h-hero">${esc(name)}’s ${esc(String(stats.year))} Wrapped</h1>
<p class="handle">@${esc(stats.username)}${meta.length ? ` · ${esc(meta.join(' · '))}` : ''}</p>
${profile.bio ? `<p class="bio">${esc(profile.bio)}</p>` : ''}${through}
</div></div>
<p class="big"><strong>${esc(num(stats.calendar.total))}</strong> ${esc(plural(stats.calendar.total, 'contribution'))} across <strong>${esc(num(stats.calendar.activeDays))}</strong> active ${esc(plural(stats.calendar.activeDays, 'day'))}.</p>
<ul class="tiles" aria-label="Year totals">${tiles}</ul>
</section>`
}

function archetypeSection(stats: WrappedStats): string {
  const { archetype } = stats
  const evidence = archetype.evidence.length ? `<ul class="evidence">${archetype.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''
  const body = `<div class="card accent" style="--accent:${accentColor(archetype.accent)}"><p class="arch-title">${esc(archetype.title)}</p><p class="arch-tag">${esc(archetype.tagline)}</p>${evidence}</div>`
  return section('archetype', 'Your coding archetype', '', body, 'Who you were this year')
}

function calendarSection(stats: WrappedStats): string {
  const { calendar } = stats
  const facts: string[] = []
  if (calendar.busiestDay) facts.push(plainTile('Busiest day', formatLongDate(calendar.busiestDay.date), `${num(calendar.busiestDay.count)} ${plural(calendar.busiestDay.count, 'contribution')}`))
  if (calendar.busiestMonth) facts.push(plainTile('Busiest month', monthName(calendar.busiestMonth.month), `${num(calendar.busiestMonth.count)} ${plural(calendar.busiestMonth.count, 'contribution')}`))
  if (calendar.busiestWeekday) facts.push(plainTile('Busiest day of the week', weekdayName(calendar.busiestWeekday.weekday), `${num(calendar.busiestWeekday.count)} ${plural(calendar.busiestWeekday.count, 'contribution')}`))
  if (calendar.busiestWeek) facts.push(plainTile('Busiest week', `Week of ${formatLongDate(calendar.busiestWeek.start)}`, `${num(calendar.busiestWeek.count)} ${plural(calendar.busiestWeek.count, 'contribution')}`))
  facts.push(plainTile('Weekend share', formatPercent(calendar.weekendShare), 'of your contributions'))

  const range = (s: { start: string | null; end: string | null }) => (s.start && s.end ? `${formatShortDate(s.start)} to ${formatShortDate(s.end)}` : '')
  const streaks = [
    plainTile('Longest streak', `${num(calendar.longestStreak.days)} ${plural(calendar.longestStreak.days, 'day')}`, range(calendar.longestStreak)),
    plainTile('Current streak', `${num(calendar.currentStreak.days)} ${plural(calendar.currentStreak.days, 'day')}`, range(calendar.currentStreak)),
    plainTile('Quietest stretch', `${num(calendar.quietestStretch.days)} ${plural(calendar.quietestStretch.days, 'day')}`, range(calendar.quietestStretch)),
  ].join('')

  const months = bars(
    calendar.byMonth.map((value, i) => ({ label: monthName(i, true), value, strong: calendar.busiestMonth?.month === i })),
    'Contributions by month',
  )
  const weekdays = bars(
    calendar.byWeekday.map((value, i) => ({ label: weekdayName(i, true), value, strong: calendar.busiestWeekday?.weekday === i })),
    'Contributions by day of the week',
  )
  const body = `${heatmap(stats)}
<ul class="tiles" aria-label="Busiest times">${facts.join('')}</ul>
<h3>Streaks</h3><ul class="tiles" aria-label="Streaks">${streaks}</ul>
<div class="two"><div><h3>By month</h3>${months}</div><div><h3>By day</h3>${weekdays}</div></div>`
  return section('calendar', 'Your year in squares', 'Every square is a day. Darker green means a busier day.', body, 'Calendar')
}

function rhythmSection(stats: WrappedStats): string | null {
  const { timing } = stats
  if (timing.sampleSize <= 0) return null
  const max = Math.max(0, ...timing.hourly.map(safeNumber))
  const W = 24 * 16
  const H = 110
  const columns = timing.hourly
    .map((v, h) => {
      const bh = max > 0 ? Math.max(v > 0 ? 2 : 0, Math.round((safeNumber(v) / max) * 90)) : 0
      return `<rect class="${timing.peakHour === h ? 'hr peak' : 'hr'}" x="${h * 16 + 2}" y="${90 - bh}" width="12" height="${bh}" rx="2"><title>${esc(hourLabel(h))}: ${num(v)} ${plural(v, 'commit')}</title></rect>`
    })
    .join('')
  const ticks = [0, 6, 12, 18].map((h) => `<text x="${h * 16 + 2}" y="106" class="hm-t">${esc(hourLabel(h))}</text>`).join('')
  const peak = timing.peakHour === null ? '' : ` Busiest hour: ${hourLabel(timing.peakHour)}.`
  const chart = `<div class="scroll"><svg class="hours" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Commits by hour of the day.${peak}`)}">${columns}${ticks}</svg></div>`
  const type = CHRONOTYPE[timing.chronotype] ?? ''
  const facts = [
    type ? plainTile('Your rhythm', type) : '',
    timing.peakHour === null ? '' : plainTile('Busiest hour', hourLabel(timing.peakHour)),
    plainTile('After 10pm', formatPercent(timing.nightShare)),
    plainTile('Before 9am', formatPercent(timing.morningShare)),
  ].join('')
  const body = `${chart}<ul class="tiles" aria-label="Rhythm facts">${facts}</ul><p class="muted">Based on a sample of ${esc(num(timing.sampleSize))} ${esc(plural(timing.sampleSize, 'commit'))}, in the time zone each commit was made.</p>`
  return section('rhythm', 'When you code', 'The hours your commits land.', body, 'Rhythm')
}

function workSection(stats: WrappedStats): string | null {
  const parts: string[] = []
  if (stats.languages.length) {
    const top = stats.languages.slice(0, 8)
    const stack = top.map((l) => `<span style="width:${clampPct(safeNumber(l.share), 1)}%;background:${hex(l.color)}"></span>`).join('')
    const names = top.map((l) => `${l.name} ${formatPercent(l.share)}`).join(', ')
    const rows = top
      .map((l) => `<li><span class="dot" style="background:${hex(l.color)}" aria-hidden="true"></span><span class="lang">${esc(l.name)}</span><span class="muted">${esc(formatPercent(l.share))}</span></li>`)
      .join('')
    parts.push(`<h3>Top languages</h3><div class="stack" role="img" aria-label="${esc(`Language share: ${names}`)}">${stack}</div><ul class="langs">${rows}</ul>`)
  }
  if (stats.topRepos.length) {
    const rows = stats.topRepos
      .slice(0, 8)
      .map((r) => {
        const detail = [r.isOwn ? 'Yours' : 'Contributed to', r.language, r.stars > 0 ? `${formatCompact(r.stars)} stars` : ''].filter(Boolean).join(' · ')
        return `<li>${link(safeGithubUrl(r.url, repoUrl(r.fullName)), r.fullName)}<span class="muted">${esc(detail)}</span></li>`
      })
      .join('')
    parts.push(`<h3>Top repositories</h3><ol class="repos">${rows}</ol>`)
  }
  const { prs, totals } = stats
  const highlights: string[] = []
  const pr = (title: string, h: { title: string; repo: string; number: number; url: string; hours: number }) =>
    `<li class="card"><p class="mini">${esc(title)}</p><p class="h-title">${link(safeGithubUrl(h.url, repoUrl(h.repo)), h.title)}</p><p class="muted">${esc(h.repo)} #${esc(String(h.number))} · ${esc(formatDurationHours(h.hours))}</p></li>`
  if (prs.fastestMerge) highlights.push(pr('Fastest merge', prs.fastestMerge))
  if (prs.longestLived) highlights.push(pr('Longest-lived pull request', prs.longestLived))
  if (prs.hottestThread) {
    const t = prs.hottestThread
    highlights.push(
      `<li class="card"><p class="mini">Hottest conversation</p><p class="h-title">${link(safeGithubUrl(t.url, repoUrl(t.repo)), t.title)}</p><p class="muted">${esc(t.repo)} #${esc(String(t.number))} · ${esc(num(t.comments))} ${esc(plural(t.comments, 'comment'))}</p></li>`,
    )
  }
  const facts = [
    totals.mergeRate.value !== null && totals.mergeRate.provenance !== 'unavailable' ? plainTile('Merge rate', formatPercent(totals.mergeRate.value)) : '',
    prs.medianHoursToMerge !== null ? plainTile('Median time to merge', formatDurationHours(prs.medianHoursToMerge)) : '',
    totals.commentedThreads.provenance !== 'unavailable' ? tile('Conversations joined', shown(totals.commentedThreads)) : '',
    prs.ossRepos.provenance !== 'unavailable' && prs.ossRepos.value > 0 ? tile('Open source projects', shown(prs.ossRepos)) : '',
  ].join('')
  if (facts) parts.push(`<h3>Pull request habits</h3><ul class="tiles" aria-label="Pull request habits">${facts}</ul>`)
  if (highlights.length) parts.push(`<ul class="grid3" aria-label="Pull request highlights">${highlights.join('')}</ul>`)
  const people = stats.collaborators.slice(0, 8)
  if (people.length) {
    parts.push(`<h3>People you worked with most</h3><ul class="chips">${people.map((p) => `<li>${link(safeGithubUrl(`https://github.com/${p.login}`), `@${p.login}`)}</li>`).join('')}</ul>`)
  }
  return parts.length ? section('work', 'What you worked on', '', parts.join('\n'), 'Work') : null
}

function voiceSection(stats: WrappedStats): string | null {
  const { commitText } = stats
  const words = commitText.topWords.slice(0, 12)
  const emoji = commitText.emoji.slice(0, 8)
  if (!words.length && !emoji.length) return null
  const parts: string[] = []
  if (commitText.topWord) parts.push(`<p class="big">Your favourite commit word was <strong>${esc(commitText.topWord)}</strong>.</p>`)
  if (words.length) parts.push(`<h3>Top commit words</h3><ul class="chips">${words.map((w) => `<li>${esc(w.word)} <span class="muted">${esc(num(w.count))}</span></li>`).join('')}</ul>`)
  if (emoji.length) parts.push(`<h3>Emoji in commits</h3><ul class="chips">${emoji.map((e) => `<li>${esc(e.emoji)} <span class="muted">${esc(num(e.count))}</span></li>`).join('')}</ul>`)
  return section('voice', 'How you write commits', `Based on a sample of ${num(commitText.sampleSize)} ${plural(commitText.sampleSize, 'commit message')}.`, parts.join('\n'), 'Voice')
}

function copilotSection(stats: WrappedStats): string | null {
  const { copilot } = stats
  if (!copilot.detected) return null
  const parts: string[] = [
    `<div class="card accent" style="--accent:${accents.purple.main}"><p class="arch-title">${esc(copilot.archetype.title)}</p><p class="arch-tag">${esc(copilot.archetype.tagline)}</p></div>`,
    `<ul class="tiles" aria-label="Copilot numbers">${[
      tile('Coding agent pull requests', shown(copilot.codingAgentPrs), copilot.codingAgentPrsMerged.provenance === 'unavailable' ? '' : `${num(copilot.codingAgentPrsMerged.value)} merged`),
      tile('Reviewed by Copilot', shown(copilot.reviewedByCopilot)),
      tile('Co-authored commits', shown(copilot.coAuthoredCommits)),
    ].join('')}</ul>`,
  ]
  if (copilot.topAgentRepos.length) {
    parts.push(`<h3>Where the coding agent helped</h3><ul class="chips">${copilot.topAgentRepos.slice(0, 6).map((r) => `<li>${esc(r.fullName)} <span class="muted">${esc(num(r.count))}</span></li>`).join('')}</ul>`)
  }
  if (copilot.premium) {
    const p = copilot.premium
    parts.push(
      `<h3>Premium requests</h3><ul class="tiles" aria-label="Premium requests">${plainTile('Requests', num(p.totalRequests))}${p.favoriteModel ? plainTile('Favorite model', p.favoriteModel) : ''}</ul>`,
    )
    if (p.byModel.length) parts.push(bars(p.byModel.slice(0, 6).map((m) => ({ label: m.model, value: m.requests })), 'Premium requests by model'))
  }
  if (copilot.credits) {
    const c = copilot.credits
    parts.push(
      `<h3>AI credits</h3><ul class="tiles" aria-label="AI credits">${plainTile('Tokens in', formatCompact(c.tokensIn))}${plainTile('Tokens out', formatCompact(c.tokensOut))}${plainTile('Cost', `$${safeNumber(c.cost).toFixed(2)}`)}</ul>`,
    )
  }
  return section('copilot', 'Your Copilot chapter', 'How GitHub Copilot showed up in your year.', parts.join('\n'), 'Copilot')
}

function yearsSection(stats: WrappedStats): string | null {
  const model = yearsModel(stats)
  if (!model) return null
  const chart = bars(
    model.entries.map((e) => ({ label: String(e.year), value: e.total, strong: e.year === stats.year })),
    'Contributions per year',
  )
  const facts = [
    plainTile('Years on GitHub', num(model.count)),
    plainTile('Biggest year', String(model.peak.year), `${num(model.peak.total)} contributions`),
    plainTile('Lifetime', formatCompact(model.lifetime), 'contributions'),
  ].join('')
  return section('years', 'Your years on GitHub', 'Contributions in every year of your account.', `<ul class="tiles" aria-label="Years facts">${facts}</ul>${chart}`, 'Years')
}

function boostSection(stats: WrappedStats): string | null {
  const model = boostModel(stats)
  if (!model || model.sections === 0) return null
  const tiles: string[] = []
  if (model.privateContributions !== null) tiles.push(plainTile('Private contributions', num(model.privateContributions)))
  if (model.lines) {
    if (model.lines.added !== null) tiles.push(plainTile('Lines added', num(model.lines.added)))
    if (model.lines.deleted !== null) tiles.push(plainTile('Lines deleted', num(model.lines.deleted)))
  }
  if (model.reviews) {
    const r = model.reviews
    tiles.push(plainTile('Reviews given', num(r.total), [r.approved !== null ? `${num(r.approved)} approved` : '', r.changesRequested !== null ? `${num(r.changesRequested)} asked for changes` : ''].filter(Boolean).join(' · ')))
  }
  if (model.discussions) tiles.push(plainTile('Discussions', num((model.discussions.started ?? 0) + (model.discussions.answered ?? 0)), `${num(model.discussions.started ?? 0)} started · ${num(model.discussions.answered ?? 0)} answered`))
  if (model.reactions !== null) tiles.push(plainTile('Reactions received', num(model.reactions)))
  const parts = [`<ul class="tiles" aria-label="Boost numbers">${tiles.join('')}</ul>`]
  if (model.pr) {
    const where = stats.boost?.biggestPr?.isPrivate === true ? 'Private repository' : model.pr.repo
    parts.push(
      `<div class="card"><p class="mini">Biggest pull request</p><p class="h-title">${esc(model.pr.title)}</p><p class="muted">${esc(where)} · +${esc(num(model.pr.additions))} / -${esc(num(model.pr.deletions))} across ${esc(num(model.pr.changedFiles))} ${esc(plural(model.pr.changedFiles, 'file'))}</p></div>`,
    )
  }
  const privacy = includesPrivateWork(stats) ? 'These numbers can include private repositories, so share this file with care.' : 'These numbers came from public activity only.'
  return section('boost', 'The extra numbers', privacy, parts.join('\n'), 'Boost')
}

function galleryHtml(images: ViewerImage[], video: string | null): string | null {
  const groups = new Map<string, ViewerImage[]>()
  for (const image of images) {
    if (!relPath(image.path)) continue
    const group = groups.get(image.sizeLabel)
    if (group) group.push(image)
    else groups.set(image.sizeLabel, [image])
  }
  const parts: string[] = []
  if (video) {
    const path = relPath(video)
    if (path) {
      parts.push(
        `<div class="video"><h3>Your video</h3><video controls preload="none" src="${esc(path)}">Your browser can’t play this video here.</video><p><a href="${esc(path)}" download="${esc(path.split('/').pop() ?? path)}">Download the video</a></p></div>`,
      )
    }
  }
  let first = true
  for (const [label, group] of groups) {
    const figures = group
      .map((image) => {
        const file = image.path.split('/').pop() ?? image.path
        return `<figure><img src="${esc(image.path)}" width="${Math.round(image.width)}" height="${Math.round(image.height)}" alt="${esc(image.alt)}" loading="lazy"><figcaption><span>${esc(image.title)}</span> <a href="${esc(image.path)}" download="${esc(file)}">Download<span class="sr"> ${esc(image.title)} (${esc(label)}) PNG</span></a></figcaption></figure>`
      })
      .join('')
    parts.push(`<details class="gal"${first ? ' open' : ''}><summary>${esc(label)} <span class="muted">${group.length} ${plural(group.length, 'card')}</span></summary><div class="figs">${figures}</div></details>`)
    first = false
  }
  if (!parts.length) return null
  return section('cards', 'Your share cards', 'The same images you can post. They sit next to this page in the images folder.', parts.join('\n'), 'Cards')
}

function aboutSection(stats: WrappedStats): string {
  const notes = stats.notes.length ? `<ul class="notes">${stats.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''
  const privacy = includesPrivateWork(stats) ? '<p><strong>Includes private work.</strong> This copy can include numbers from private repositories. Share it with care.</p>' : ''
  return section(
    'about',
    'About these numbers',
    '',
    `<p>Numbers labelled sampled, detected or estimated are not exact counts. They come from what GitHub would share on the day this copy was made.</p>${privacy}${notes}`,
    'Good to know',
  )
}

// ───────── Page ─────────

const GITHUB_MARK = `<svg class="mark" width="32" height="32" viewBox="0 0 98 96" role="img" aria-label="GitHub" xmlns="http://www.w3.org/2000/svg"><path fill="#fff" d="M41.4395 69.3848C28.8066 67.8535 19.9062 58.7617 19.9062 46.9902C19.9062 42.2051 21.6289 37.0371 24.5 33.5918C23.2559 30.4336 23.4473 23.7344 24.8828 20.959C28.7109 20.4805 33.8789 22.4902 36.9414 25.2656C40.5781 24.1172 44.4062 23.543 49.0957 23.543C53.7852 23.543 57.6133 24.1172 61.0586 25.1699C64.0254 22.4902 69.2891 20.4805 73.1172 20.959C74.457 23.543 74.6484 30.2422 73.4043 33.4961C76.4668 37.1328 78.0937 42.0137 78.0937 46.9902C78.0937 58.7617 69.1934 67.6621 56.3691 69.2891C59.623 71.3945 61.8242 75.9883 61.8242 81.252L61.8242 91.2051C61.8242 94.0762 64.2168 95.7031 67.0879 94.5547C84.4102 87.9512 98 70.6289 98 49.1914C98 22.1074 75.9883 6.69539e-07 48.9043 4.309e-07C21.8203 1.92261e-07 -1.9479e-07 22.1074 -4.3343e-07 49.1914C-6.20631e-07 70.4375 13.4941 88.0469 31.6777 94.6504C34.2617 95.6074 36.75 93.8848 36.75 91.3008L36.75 83.6445C35.4102 84.2188 33.6875 84.6016 32.1562 84.6016C25.8398 84.6016 22.1074 81.1563 19.4277 74.7441C18.375 72.1602 17.2266 70.6289 15.0254 70.3418C13.877 70.2461 13.4941 69.7676 13.4941 69.1934C13.4941 68.0449 15.4082 67.1836 17.3223 67.1836C20.0977 67.1836 22.4902 68.9063 24.9785 72.4473C26.8926 75.2227 28.9023 76.4668 31.2949 76.4668C33.6875 76.4668 35.2187 75.6055 37.4199 73.4043C39.0469 71.7773 40.291 70.3418 41.4395 69.3848Z"/></svg>`

const STYLE = `
:root{color-scheme:dark;--bg:#0d1117;--surface:#161b22;--raised:#1c2128;--line:#30363d;--text:#e6edf3;--muted:#9da7b3;--green:#3fb950;--green-d:#238636;--link:#58a6ff;--accent:#3fb950}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-text-size-adjust:100%}
a{color:var(--link)}
a:hover{text-decoration:none}
:focus-visible{outline:2px solid var(--link);outline-offset:2px;border-radius:4px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:8px;top:-60px;background:var(--green-d);color:#fff;padding:8px 12px;border-radius:6px;z-index:5}
.skip:focus{top:8px}
.wrap{max-width:1040px;margin:0 auto;padding:0 20px}
.top{border-bottom:1px solid var(--line);background:var(--surface)}
.top .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px;padding-top:12px;padding-bottom:12px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600}
.mark{display:block}
.pill{border:1px solid var(--green-d);color:var(--green);border-radius:999px;padding:2px 10px;font-size:13px;font-weight:600}
nav ul{display:flex;flex-wrap:wrap;gap:4px 14px;list-style:none;margin:0;padding:0}
nav a{color:var(--muted);text-decoration:none;font-size:14px;padding:4px 2px}
nav a:hover{color:var(--text);text-decoration:underline}
main{padding:28px 0 48px}
section{margin:0 0 44px;scroll-margin-top:16px}
h1{font-size:clamp(28px,5vw,44px);line-height:1.15;margin:0 0 6px}
h2{font-size:clamp(22px,3.4vw,30px);line-height:1.2;margin:0 0 6px}
h3{font-size:16px;margin:26px 0 10px;color:var(--text)}
p{margin:0 0 10px}
.eyebrow{color:var(--green);font-weight:700;font-size:13px;letter-spacing:.06em;text-transform:uppercase;margin:0 0 4px}
.lead,.muted,.tile-n,.handle,.legend,.readout{color:var(--muted)}
.lead{margin:0 0 16px;font-size:17px}
.muted{font-size:.95em}
.hero{background:linear-gradient(160deg,#0e4429 0%,var(--surface) 55%);border:1px solid var(--line);border-radius:16px;padding:clamp(18px,4vw,32px)}
.who{display:flex;gap:16px;align-items:center;margin-bottom:12px}
.mono{flex:none;display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:var(--green-d);color:#fff;font-size:30px;font-weight:700}
.handle{margin:0}
.bio{margin:8px 0 0}
.big{font-size:clamp(18px,2.6vw,22px);margin:12px 0 16px}
.big strong{color:var(--green)}
.tiles{list-style:none;margin:0 0 8px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:2px;min-width:0}
.hero .tile{background:rgba(13,17,23,.6)}
.tile-v{font-size:clamp(20px,3vw,26px);font-weight:700;line-height:1.2;overflow-wrap:anywhere}
.tile-l{font-weight:600;font-size:14px}
.tile-n{font-size:13px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.card.accent{border-left:6px solid var(--accent)}
.arch-title{font-size:clamp(22px,3.6vw,30px);font-weight:700;margin:0 0 4px;color:var(--accent)}
.arch-tag{font-size:18px;margin:0}
.evidence{margin:12px 0 0;padding-left:20px;color:var(--muted)}
.mini{font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin:0 0 4px}
.h-title{font-weight:600;margin:0 0 4px;overflow-wrap:anywhere}
.scroll{overflow-x:auto;padding:4px 0}
.scroll:focus-visible{outline-offset:-2px}
.heatmap{display:block;min-width:700px;max-width:100%;height:auto}
.hm-t{fill:#9da7b3;font-size:10px}
.l0{fill:#161b22;stroke:#30363d;stroke-width:1}
.l1{fill:#0e4429}.l2{fill:#006d32}.l3{fill:#26a641}.l4{fill:#39d353}
.hr{fill:#238636}.hr.peak{fill:#39d353}
.hours{display:block;min-width:520px;width:100%;height:auto}
.readout{min-height:1.5em;margin:6px 0 0;font-size:14px}
.legend{display:flex;align-items:center;gap:4px;font-size:13px;margin:4px 0 12px}
.swatch{display:block}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:8px 32px}
.bars{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.bars li{display:grid;grid-template-columns:minmax(40px,auto) 1fr auto;gap:10px;align-items:center;font-size:14px}
.bar-l{min-width:44px;color:var(--muted)}
.bar{display:block;height:10px;background:var(--raised);border-radius:5px;overflow:hidden}
.bar i{display:block;height:100%;background:var(--green-d);border-radius:5px}
.bars .strong .bar i{background:var(--green)}
.bars .strong .bar-l,.bars .strong .bar-v{color:var(--text);font-weight:700}
.bar-v{font-variant-numeric:tabular-nums;min-width:3ch;text-align:right}
.stack{display:flex;height:14px;border-radius:7px;overflow:hidden;background:var(--raised);margin-bottom:10px}
.stack span{display:block;height:100%}
.langs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:6px 18px}
.langs li{display:flex;align-items:center;gap:8px}
.lang{font-weight:600;overflow-wrap:anywhere}
.dot{width:12px;height:12px;border-radius:50%;flex:none}
.repos{margin:0;padding:0;list-style:none;display:grid;gap:6px;counter-reset:r}
.repos li{counter-increment:r;display:flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:10px 14px}
.repos li::before{content:counter(r);color:var(--green);font-weight:700;min-width:1.4em}
.repos a{font-weight:600;overflow-wrap:anywhere}
.grid3{list-style:none;margin:14px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.chips{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.chips li{background:var(--surface);border:1px solid var(--line);border-radius:999px;padding:4px 12px;overflow-wrap:anywhere}
.gal{border:1px solid var(--line);border-radius:12px;background:var(--surface);margin:0 0 12px}
.gal summary{cursor:pointer;padding:12px 16px;font-weight:600}
.figs{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;padding:6px 16px 16px}
figure{margin:0}
figure img{display:block;width:100%;height:auto;border-radius:8px;border:1px solid var(--line);background:var(--raised)}
figcaption{display:flex;justify-content:space-between;gap:8px;font-size:14px;margin-top:6px}
.video video{display:block;width:100%;max-width:420px;border-radius:10px;background:#000}
.notes{color:var(--muted);padding-left:20px}
footer{border-top:1px solid var(--line);background:var(--surface);color:var(--muted);font-size:14px}
footer .wrap{padding-top:20px;padding-bottom:28px}
footer p{margin:0 0 6px}
@media (max-width:560px){.who{align-items:flex-start}.mono{width:48px;height:48px;font-size:22px}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{body{background:#fff;color:#000}.top nav,.skip{display:none}}
`

const SCRIPT = `(function(){
var el=document.getElementById('wrapped-data');if(!el)return;
var data;try{data=JSON.parse(el.textContent||'')}catch(e){return}
var days=data&&data.calendar&&data.calendar.days;var out=document.getElementById('heat-readout');var svg=document.getElementById('heatmap');
if(!days||!out||!svg)return;
var M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function show(t){var i=t&&t.getAttribute&&t.getAttribute('data-i');if(i===null||i===undefined)return;var d=days[+i];if(!d)return;
var p=String(d.date).split('-');out.textContent=M[(+p[1])-1]+' '+(+p[2])+', '+p[0]+': '+d.count+(d.count===1?' contribution':' contributions')}
svg.addEventListener('mouseover',function(e){show(e.target)});
svg.addEventListener('click',function(e){show(e.target)});
})();`

export function buildViewerHtml(options: ViewerOptions): string {
  const { stats } = options
  const name = stats.profile.name?.trim() || stats.username
  const savedOn = formatSavedDate(options.savedAt)
  const siteUrl = publicSiteUrl(options.siteUrl)
  const video = options.video ? relPath(options.video) : ''

  const sections = [
    archetypeSection(stats),
    calendarSection(stats),
    rhythmSection(stats),
    workSection(stats),
    voiceSection(stats),
    copilotSection(stats),
    options.publication?.extraSection ?? null,
    yearsSection(stats),
    boostSection(stats),
    galleryHtml(options.images, video || null),
    aboutSection(stats),
  ].filter((s): s is string => s !== null)

  const nav: [string, string][] = [
    ['archetype', 'Archetype'],
    ['calendar', 'Calendar'],
    ['rhythm', 'Rhythm'],
    ['work', 'Work'],
    ['voice', 'Voice'],
    ['copilot', 'Copilot'],
    ['local-ai', 'Local AI usage'],
    ['years', 'Years'],
    ['boost', 'Extra numbers'],
    ['cards', 'Cards'],
    ['about', 'About'],
  ]
  const navItems = nav
    .filter(([id]) => sections.some((s) => s.startsWith(`<section id="${id}"`)))
    .map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`)
    .join('')

  const footerSite = options.publication && siteUrl
    ? `<p><a href="${esc(siteUrl)}" rel="noopener noreferrer">Make your own Wrapped</a></p>`
    : siteUrl
    ? `<p>Want the full interactive version? Open <a href="${esc(siteUrl)}" rel="noopener noreferrer">GitHub Wrapped</a> and choose “Open a saved Wrapped”.</p>`
    : ''

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file: data:; media-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${esc(name)}’s ${esc(String(stats.year))} GitHub Wrapped${options.publication ? '' : ' (saved copy)'}</title>
${options.publication ? `<meta property="og:title" content="${esc(name)}'s ${stats.year} GitHub Wrapped">
<meta property="og:description" content="A personal snapshot of a year on GitHub.">
<meta name="twitter:card" content="summary">` : ''}
<style>${STYLE}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top"><div class="wrap">
<div class="brand">${GITHUB_MARK}<span>GitHub Wrapped</span><span class="pill">${options.publication ? 'Published snapshot' : 'Saved copy'}</span></div>
${options.publication ? footerSite : ''}
<nav aria-label="Sections"><ul>${navItems}</ul></nav>
</div></header>
<main id="main" class="wrap" tabindex="-1">
${heroSection(stats)}
${sections.join('\n')}
</main>
<footer><div class="wrap">
<p>${options.publication ? 'Published snapshot created' : 'Saved'} on ${esc(savedOn)} from GitHub Wrapped.</p>
${footerSite}
<p>${esc(options.trademarkNotice)}</p>
</div></footer>
<script type="application/json" id="wrapped-data">${jsonForScript(stats)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`
}
