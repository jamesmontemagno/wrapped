/** Profile tracks. The road runs on project time; instruments, type, and data reveals use local time. */
import { brandConfig } from '../../brand/brand.config.ts'
import { drive, flashback as ink, sunsetInks, twilightInks } from '../../brand/colors.ts'
import { boostModel, yearsModel } from '../../cards/mediaModel.ts'
import { drawYearsChart } from '../../cards/yearsChart.ts'
import { localHighlights, usageBrand } from '../../copilotCli/blend.ts'
import { chronotype, hourTotals, peakSlot, weekendShare } from '../../copilotCli/derive.ts'
import { activeSurfaces, modelsModel } from '../../copilotCli/mediaModel.ts'
import {
  drawDonut,
  drawHeatmap,
  drawProgressRing,
  drawText,
  drawTextBlock,
  easeOutCubic,
  progress,
  splitRect,
  withAlpha,
  type ImageSource,
  type Rect,
} from '../../render/index.ts'
import { drawMascot } from '../../render/mascot.ts'
import { chronotypeLine, commentedThreadsLabel, formatStatNumber } from '../../stats/copy.ts'
import {
  formatCompact,
  formatDurationHours,
  formatLongDate,
  formatNumber,
  formatPercent,
  formatRepoActivity,
  formatShortDate,
  hourLabel,
  monthName,
  plural,
  weekdayName,
} from '../../stats/format.ts'
import type { WrappedStats } from '../../stats/types.ts'
import { equalizer, speedType } from '../../render/sunset.ts'
import { band, dials, enter, line, titleShot, trackTitle, type Dial, type DriveFrame } from '../drive.ts'
import type { SceneId, VideoKind } from './cues.ts'

interface SceneCtx extends DriveFrame {
  stats: WrappedStats
  weekly: readonly number[]
  avatar: ImageSource | null
  kind: VideoKind
}

const estimate = (stats: WrappedStats) => (stats.calendar.source === 'search-fallback' ? '≈' : '')
const percent = (n: number) => formatPercent(n, n > 0 && n < 0.1 ? 1 : 0)
const signed = (n: number) => `${n < 0 ? '−' : '+'}${formatPercent(Math.abs(n))}`

function intro(c: SceneCtx) {
  const { stats, avatar, kind } = c
  const usage = kind === 'copilot' ? stats.localCopilot : undefined
  const high = usage && localHighlights(usage)
  const through = stats.isPartialYear ? `Through ${formatLongDate(stats.through)}` : ''
  titleShot(c, {
    year: stats.year,
    name: `@${stats.username}`,
    avatar,
    title: usage ? usageBrand(usage) : 'Flashback',
    sub: high
      ? [`${formatNumber(high.prompts)} prompts`, `${formatCompact(high.tokens)} tokens`, through].filter(Boolean).join('  ·  ')
      : through,
  })
}

function totals(c: SceneCtx) {
  const { env, stats, L, lt } = c
  const t = stats.totals
  const b = trackTitle(c, 'Contributions', ink.cyan)
  const wide = L.orientation === 'landscape'
  const [counter, breakdown] = splitRect(b, wide ? [0.78, 1] : [0.94, 1], 18, wide ? 'x' : 'y')
  const p = easeOutCubic(progress(lt, 0.45, 1.9))
  const value = formatStatNumber({ ...t.contributions, value: Math.round(t.contributions.value * p) })
  speedType(env, value, band(counter, 0, 0.65), Math.min(225, counter.h * 0.7), ink.gold)
  equalizer(env, c.weekly, band(counter, 0.72, 0.25), p)
  const days = stats.calendar.activeDays
  dials(
    c,
    [
      { value: formatStatNumber(t.commits), label: 'commits' },
      { value: formatStatNumber(t.pullRequests), label: 'pull requests' },
      { value: formatStatNumber(t.issuesOpened), label: 'issues opened' },
      { value: formatStatNumber(t.reviews), label: 'reviews' },
      { value: formatStatNumber(t.commentedThreads), label: commentedThreadsLabel() },
      { value: `${estimate(stats)}${formatNumber(days)}`, label: 'active days' },
    ],
    breakdown,
    3,
    1.55,
    0.21,
  )
}

function busiest(c: SceneCtx) {
  const { env, stats, lt, seed } = c
  const cal = stats.calendar
  const day = cal.busiestDay
  const b = trackTitle(c, 'Busiest day', ink.pink)
  if (!day || !day.count) {
    speedType(env, 'A quiet year', band(b, 0.16, 0.4), 148)
    line(c, 'Every great story has a slow chapter.', band(b, 0.62, 0.16), 44)
    return
  }
  const wide = b.w / b.h > 3
  const [peak, art] = splitRect(b, wide ? [0.67, 1] : [0.84, 1], 18, wide ? 'x' : 'y')
  const count = Math.round(day.count * easeOutCubic(progress(lt, 0.4, 1.4)))
  speedType(env, formatLongDate(day.date), band(peak, 0, 0.49), Math.min(132, peak.h * 0.52))
  line(c, `${estimate(stats)}${formatNumber(count)} ${plural(day.count, 'contribution')}`, band(peak, 0.6, 0.32), 60, ink.paper, 760)
  drawHeatmap(env, cal.days, band(art, 0, 0.7), {
    seed,
    gap: 0.21,
    radius: 0.1,
    progress: progress(lt, 0.3, 1.6),
    highlight: { date: day.date, color: ink.cyan, progress: progress(lt, 1.6, 2) },
  })
  const labels = [
    cal.busiestMonth && `Peak month: ${monthName(cal.busiestMonth.month)}`,
    cal.busiestWeekday && `Peak day: ${weekdayName(cal.busiestWeekday.weekday)}`,
  ]
  enter(c, 2.3, () => line(c, labels.filter(Boolean).join('   /   '), band(art, 0.75, 0.24), 35, ink.cyan))
}

function rhythm(c: SceneCtx, ai = false) {
  const { stats, env, lt } = c
  const usage = ai ? stats.localCopilot : undefined
  const b = trackTitle(c, usage ? `Your ${usageBrand(usage)} rhythm` : 'Your rhythm', ink.cyan)
  const tone = usage ? chronotype(usage.hours).kind : stats.timing.chronotype
  const title =
    tone === 'night-owl' ? 'Night owl' : tone === 'early-bird' ? 'Early bird' : tone === 'daytime' ? 'Daytime coder' : 'Finding your rhythm'
  const hourly = usage ? hourTotals(usage.hours) : stats.timing.hourly
  const hasClock = hourly.some((v) => v > 0)
  const days = stats.calendar.byWeekday
  const series = hasClock ? hourly : days
  const peak = usage && peakSlot(usage.hours)
  const weekend = usage ? weekendShare(usage.hours) : stats.calendar.weekendShare
  const detail = peak ? `Peak prompts: ${weekdayName(peak.weekday)}s around ${hourLabel(peak.hour)}` : chronotypeLine(stats)
  speedType(env, title, band(b, 0, 0.24), Math.min(151, b.h * 0.25), ink.paper)
  line(c, detail, band(b, 0.27, 0.1), 37, drive.haze)
  equalizer(env, series, band(b, 0.41, 0.29), progress(lt, 0.37, 1.52), [ink.lilac, ink.pink, ink.coral, ink.gold, ink.cyan, ink.lilac])
  const labels = hasClock ? ['12am', '4am', '8am', '12pm', '4pm', '8pm'] : days.map((_, i) => weekdayName(i, true))
  labels.forEach((label, i) => line(c, label, { ...band(b, 0.72, 0.08), x: b.x + (b.w * i) / labels.length, w: b.w / labels.length }, 26))
  const sample = !usage && hasClock ? `   /   ${formatNumber(stats.timing.sampleSize)} timestamped commits` : ''
  enter(c, 2.36, () =>
    line(
      c,
      `${usage ? '' : estimate(stats)}${percent(weekend)} of ${usage ? 'prompts' : 'contributions'} on weekends${sample}`,
      band(b, 0.86, 0.13),
      34,
      ink.gold,
    ),
  )
}

interface Level {
  label: string
  value: string
  fraction: number
}

function levels(c: SceneCtx, items: Level[], rect: Rect, colors: readonly string[] = sunsetInks) {
  if (!items.length) return
  const rows = c.L.rows(items.length, 9, rect)
  items.forEach(({ label, value, fraction }, i) => {
    const color = colors[i % colors.length]
    const { x, y, w, h } = rows[i]
    const size = Math.min(45, h * 0.58)
    const { ctx } = c.env
    enter(
      c,
      0.46 + i * 0.31,
      (p) => {
        line(c, label, { x, y, w: w * 0.7, h: h * 0.78 }, size, ink.paper, 720)
        drawText(
          c.env,
          value,
          x + w,
          y + h * 0.39,
          { size, color, weight: 780, align: 'right', baseline: 'middle' },
          { maxWidth: w * 0.28, minSize: 18 },
        )
        const height = Math.min(14, h * 0.14)
        ctx.fillStyle = withAlpha(color, 0.18)
        ctx.fillRect(x, y + h - height, w, height)
        ctx.fillStyle = color
        ctx.fillRect(x, y + h - height, w * fraction * p, height)
      },
      0.8,
    )
  })
}

function languages(c: SceneCtx) {
  const { env, stats, lt } = c
  const b = trackTitle(c, 'Top language', ink.pink)
  const list = stats.languages
  speedType(env, list[0].name, band(b, 0, 0.25), Math.min(162, b.h * 0.27), ink.gold)
  const [dial, key] = splitRect(band(b, 0.32, 0.67), [0.7, 1], 32, 'x')
  const radius = Math.min(dial.w, dial.h) * 0.48
  const x = dial.x + dial.w / 2,
    y = dial.y + dial.h / 2
  drawDonut(
    env,
    list.map((l, i) => ({ value: l.share, color: sunsetInks[i % sunsetInks.length] })),
    x,
    y,
    radius,
    { progress: progress(lt, 0.3, 1.64), thickness: radius * 0.23, roundCaps: false, gap: 3 },
  )
  enter(c, 1.28, () =>
    drawText(
      env,
      percent(list[0].share),
      x,
      y,
      { size: radius * 0.51, weight: 830, color: ink.gold, align: 'center', baseline: 'middle' },
      { maxWidth: radius * 1.3 },
    ),
  )
  levels(
    c,
    list.slice(0, 5).map((l) => ({ label: l.name, fraction: l.share, value: percent(l.share) })),
    key,
  )
}

function repos(c: SceneCtx) {
  const { stats, L } = c
  const b = trackTitle(c, 'Where you shipped', ink.gold)
  const list = stats.topRepos.slice(0, L.orientation === 'square' ? 3 : 4)
  const max = Math.max(1, ...list.map((repo) => repo.activity))
  const people = stats.collaborators.slice(0, c.side ? 4 : 5)
  const oss = stats.prs.ossPullRequests
  const top = list.length ? 0.65 : 0.1
  levels(
    c,
    list.map((repo) => ({
      label: [repo.fullName, repo.language].filter(Boolean).join(' · '),
      fraction: repo.activity / max,
      value: formatRepoActivity(repo),
    })),
    band(b, 0, top),
  )
  const hasOss = oss.provenance !== 'unavailable' && oss.value > 0
  const meta = [
    list.length ? list.every((repo) => repo.activityComplete) ? 'Collected activity' : 'Observed activity; more may exist' : '',
    hasOss ? `${formatStatNumber(oss)} open source PRs` : '',
    hasOss && stats.prs.ossRepos.provenance !== 'unavailable' ? `${formatStatNumber(stats.prs.ossRepos)} repos` : '',
  ]
  enter(c, 1.92, () => line(c, meta.filter(Boolean).join('  /  '), band(b, top + 0.02, 0.1), 30, ink.cyan))
  if (people.length)
    enter(c, 2.38, () => {
      const rect = band(b, top + 0.14, list.length ? 0.21 : 0.54)
      drawTextBlock(
        c.env,
        `Top collaborators: ${people.map((p) => `@${p.login}`).join('  ·  ')}`,
        rect,
        { size: list.length ? 35 : 57, color: ink.paper, weight: 650 },
        { minSize: 19, maxLines: 4, valign: 'middle' },
      )
    })
}

function streak(c: SceneCtx) {
  const { env, stats, lt } = c
  const b = trackTitle(c, 'Longest streak', ink.coral)
  const cal = stats.calendar
  const { days, start, end } = cal.longestStreak
  if (days === 0) {
    speedType(env, 'Day one awaits', band(b, 0.1, 0.31), 125)
    line(c, 'Your next contribution starts the clock.', band(b, 0.54, 0.18), 43)
    return
  }
  const [meter, text] = splitRect(band(b, 0, 0.73), [1, 1.1], 30, 'x')
  const x = meter.x + meter.w / 2,
    y = meter.y + meter.h / 2,
    r = Math.min(meter.w, meter.h) * 0.47
  const p = progress(lt, 0.35, 1.65)
  drawProgressRing(env, days / Math.max(days, cal.activeDays), x, y, r, { thickness: r * 0.11, progress: p, color: ink.pink, glow: false })
  for (let i = 0; i < 40; i++) {
    const a = (i * Math.PI) / 20
    const tick = i % 5 === 0 ? 7 : 3
    env.ctx.fillStyle = i % 5 === 0 ? ink.gold : ink.paper
    env.ctx.fillRect(x + r * 0.8 * Math.cos(a) - tick / 2, y + r * 0.8 * Math.sin(a) - tick / 2, tick, tick)
  }
  drawText(
    env,
    `${estimate(stats)}${Math.round(days * easeOutCubic(p))}`,
    x,
    y,
    { size: r * 0.87, weight: 830, align: 'center', baseline: 'middle', color: ink.gold },
    { maxWidth: r * 1.32 },
  )
  line(c, `${plural(days, 'day')} in a row`, band(text, 0.07, 0.24), 72, ink.paper, 780)
  if (start && end) line(c, `${formatShortDate(start)} – ${formatShortDate(end)}`, band(text, 0.37, 0.17), 42)
  line(c, `of ${estimate(stats)}${formatNumber(cal.activeDays)} active days`, band(text, 0.62, 0.17), 36, ink.cyan)
  const yoy = stats.yearOverYear
  const caption = [
    cal.quietestStretch.days ? `Longest break: ${estimate(stats)}${cal.quietestStretch.days} days` : '',
    yoy?.deltaPct != null ? `Contributions: ${signed(yoy.deltaPct)} vs ${yoy.previousYear}` : '',
  ]
  enter(c, 2.4, () => line(c, caption.filter(Boolean).join('   /   '), band(b, 0.82, 0.15), 32, drive.haze))
}

function years(c: SceneCtx) {
  const { stats, lt, env } = c
  const m = yearsModel(stats)
  if (!m) return
  const b = trackTitle(c, `${m.count} years on GitHub`, ink.cyan)
  line(c, `${formatNumber(m.lifetime)} contributions since ${m.firstYear}`, band(b, 0, 0.19), 61, ink.gold, 810)
  drawYearsChart(env, m, band(b, 0.22, 0.61), {
    labelSize: 24,
    unit: 1,
    progress: progress(lt, 0.31, 1.72),
    callouts: progress(lt, 1.74, 2.15),
  })
  const delta = m.delta ? `   /   ${stats.year}: ${signed(m.delta.pct)} vs ${m.delta.previousYear}` : ''
  enter(c, 2.16, () => line(c, `Biggest year: ${m.peak.year} · ${formatNumber(m.peak.total)}${delta}`, band(b, 0.87, 0.12), 35))
}

function prs(c: SceneCtx) {
  const b = trackTitle(c, 'Pull request facts', ink.pink)
  const { prs: p, totals: t, commitText } = c.stats
  const items: Dial[] = []
  if (p.fastestMerge)
    items.push({
      value: formatDurationHours(p.fastestMerge.hours),
      label: 'Fastest merge',
      detail: `${p.fastestMerge.repo}#${p.fastestMerge.number}`,
    })
  if (p.longestLived)
    items.push({
      value: formatDurationHours(p.longestLived.hours),
      label: 'Longest-lived PR',
      detail: `${p.longestLived.repo}#${p.longestLived.number}`,
    })
  if (p.hottestThread)
    items.push({
      value: `${formatNumber(p.hottestThread.comments)} comments`,
      label: 'Hottest thread',
      detail: `${p.hottestThread.repo}#${p.hottestThread.number}`,
    })
  if (t.mergeRate.value != null && t.mergeRate.provenance !== 'unavailable') {
    const approx = t.mergeRate.provenance === 'exact' ? '' : '≈'
    items.push({
      value: approx + percent(t.mergeRate.value),
      label: 'Merge rate',
      detail: `${formatStatNumber(t.pullRequestsMerged)} of ${formatStatNumber(t.pullRequests)} merged`,
    })
  }
  if (commitText.topWord) items.push({ value: `“${commitText.topWord}”`, label: 'Favourite commit word' })
  else if (commitText.emoji[0])
    items.push({
      value: commitText.emoji[0].emoji,
      label: 'Favourite commit emoji',
      detail: `${formatNumber(commitText.emoji[0].count)} commits`,
    })
  dials(c, items.slice(0, 4), band(b, 0.04, 0.79), Math.min(2, items.length), 0.4, 0.53)
  if (p.fastestMerge) enter(c, 2.3, () => line(c, 'Merge times run from PR open to merge.', band(b, 0.87, 0.12), 32, drive.haze))
}

function boost(c: SceneCtx) {
  const model = boostModel(c.stats)
  if (!model) return
  const { privateContributions, lines, reviews, reactions, discussions, pr } = model
  const b = trackTitle(c, 'Boost  /  The exact numbers', ink.cyan)
  const items: Dial[] = []
  if (lines?.added != null) items.push({ label: 'lines added', value: `+${formatNumber(lines.added)}` })
  if (lines?.deleted != null) items.push({ label: 'lines removed', value: `−${formatNumber(lines.deleted)}` })
  if (reviews) items.push({ label: 'reviews', value: formatNumber(reviews.total) })
  if (privateContributions != null) items.push({ label: 'private contributions', value: formatNumber(privateContributions) })
  if (reactions != null) items.push({ label: 'reactions received', value: formatNumber(reactions) })
  if (discussions?.answered) items.push({ label: 'discussions answered', value: formatNumber(discussions.answered) })
  else if (discussions?.started) items.push({ label: 'discussions started', value: formatNumber(discussions.started) })
  if (items.length) dials(c, items, band(b, 0, pr ? 0.55 : 0.88), Math.min(3, items.length), 0.35)
  if (pr)
    enter(c, 2.03, () => {
      const privatePr = c.stats.boost?.biggestPr?.isPrivate
      const box = items.length ? band(b, 0.61, 0.38) : b
      const repo = privatePr ? 'Private repository' : pr.repo
      line(c, ['Biggest PR', repo].filter(Boolean).join(' · '), band(box, 0, 0.27), 36, ink.gold)
      if (!privatePr) line(c, pr.title, band(box, 0.3, 0.34), 48, ink.paper, 750)
      line(
        c,
        `+${formatNumber(pr.additions)}   −${formatNumber(pr.deletions)}   /   ${formatNumber(pr.changedFiles)} files`,
        band(box, 0.7, 0.27),
        32,
        ink.cyan,
      )
    })
}

function copilot(c: SceneCtx) {
  const { env, stats, lt } = c
  const cp = stats.copilot
  const usage = stats.localCopilot
  const high = usage && localHighlights(usage)
  const b = trackTitle(c, 'Your year with Copilot', ink.lilac)
  const [type, mark] = splitRect(band(b, 0, 0.42), [4.2, 1], 12, 'x')
  const size = Math.min(mark.w, mark.h) * 0.94
  drawMascot(env, 'pearl', mark.x + mark.w / 2, mark.y + mark.h / 2, size, { t: lt, glow: 0.12 })
  speedType(env, cp.archetype.title, band(type, 0, 0.52), Math.min(105, type.h * 0.53), ink.paper)
  drawTextBlock(
    env,
    cp.archetype.tagline,
    band(type, 0.59, 0.41),
    { size: 35, color: drive.haze },
    { minSize: 22, maxLines: 2, valign: 'middle' },
  )
  const items: Dial[] = high
    ? [
        { value: formatNumber(high.prompts), label: 'prompts' },
        { value: formatNumber(high.sessions), label: 'sessions' },
        { value: formatCompact(high.tokens), label: 'tokens' },
        { value: formatNumber(high.modelCalls), label: 'model calls' },
      ]
    : [
        { value: formatStatNumber(cp.codingAgentPrs), label: 'agent PRs' },
        { value: formatStatNumber(cp.codingAgentPrsMerged), label: 'agent PRs merged' },
        { value: formatStatNumber(cp.reviewedByCopilot), label: 'PRs reviewed' },
        { value: formatStatNumber(cp.coAuthoredCommits), label: 'co-authored commits' },
      ]
  dials(c, items, band(b, 0.46, 0.42), 2, 0.84, 0.49)
  const detail = usage ? `From your local ${usageBrand(usage)} export` : 'Co-authorship detected from commit trailers'
  const extra = !usage && cp.premium ? ` · ${formatNumber(cp.premium.totalRequests)} premium requests` : ''
  enter(c, 2.6, () => line(c, detail + extra, band(b, 0.91, 0.09), 28, ink.lilac))
}

function copilotSurfaces(c: SceneCtx) {
  const usage = c.stats.localCopilot
  if (!usage) return
  const surfaces = activeSurfaces(usage)
  const home = surfaces[0]
  const b = trackTitle(c, 'Your home base', ink.lilac)
  speedType(c.env, home.label, band(b, 0, 0.23), Math.min(150, b.h * 0.26), ink.paper)
  line(c, `${formatNumber(home.prompts)} prompts   /   ${formatNumber(home.sessions)} sessions`, band(b, 0.25, 0.1), 37)
  levels(
    c,
    surfaces.map((s) => ({ label: s.label, value: percent(s.share), fraction: s.share })),
    band(b, 0.38, 0.47),
    twilightInks,
  )
  enter(c, 2.1, () =>
    line(
      c,
      `${formatCompact(surfaces.reduce((sum, s) => sum + s.tokens, 0))} tokens across ${surfaces.length} surfaces`,
      band(b, 0.9, 0.1),
      34,
      ink.cyan,
    ),
  )
}

function copilotModels(c: SceneCtx) {
  const usage = c.stats.localCopilot
  const m = usage && modelsModel(usage)
  if (!m) return
  const b = trackTitle(c, 'Your go-to model', ink.lilac)
  speedType(c.env, m.top.label, band(b, 0, 0.21), Math.min(138, b.h * 0.22), ink.paper)
  line(c, `${percent(m.top.share)} of ${formatNumber(m.calls)} model calls`, band(b, 0.22, 0.1), 36)
  levels(
    c,
    m.rows.map((r) => ({ label: r.label, value: formatNumber(r.calls), fraction: r.share })),
    band(b, 0.32, 0.56),
    twilightInks,
  )
  enter(c, 2.2, () =>
    line(c, `${formatCompact(m.tokens)} tokens   /   ${m.count} ${plural(m.count, 'model')}`, band(b, 0.9, 0.1), 32, ink.cyan),
  )
}

function archetype(c: SceneCtx) {
  const { env, stats, lt } = c
  const a = stats.archetype
  const b = trackTitle(c, 'You are', ink.cyan)
  equalizer(env, c.weekly, band(b, 0, 0.17), progress(lt, 0.2, 1.6))
  enter(c, 1.13, () => speedType(env, a.title, band(b, 0.2, 0.27), Math.min(165, b.h * 0.32)))
  enter(c, 1.61, () =>
    drawTextBlock(
      env,
      a.tagline,
      band(b, 0.49, 0.17),
      { size: 40, color: ink.paper, weight: 680 },
      { minSize: 22, maxLines: 2, valign: 'middle' },
    ),
  )
  a.evidence.slice(0, 3).forEach((item, i) =>
    enter(
      c,
      2.02 + i * 0.36,
      () => {
        const r = band(b, 0.68 + i * 0.105, 0.1)
        line(c, `${String(i + 1).padStart(2, '0')}  /  ${item}`, r, 32, sunsetInks[i + 2])
      },
      0.4,
    ),
  )
}

function outro(c: SceneCtx) {
  const { env, stats, kind, body: b } = c
  const usage = kind === 'copilot' ? stats.localCopilot : undefined
  const high = usage && localHighlights(usage)
  const items: Dial[] =
    high && usage
      ? [
          { label: 'prompts', value: formatNumber(high.prompts) },
          { label: 'tokens', value: formatCompact(high.tokens) },
          { label: 'models used', value: formatNumber(usage.models.filter((m) => m.requests > 0).length) },
          { label: 'active days', value: formatNumber(high.activeDays) },
        ]
      : [
          { label: 'contributions', value: formatStatNumber(stats.totals.contributions) },
          { label: 'commits', value: formatStatNumber(stats.totals.commits) },
          { label: 'best streak', value: `${estimate(stats)}${stats.calendar.longestStreak.days}d` },
          { label: 'top language', value: stats.languages[0]?.name ?? 'n/a' },
        ]
  speedType(env, `${stats.year} Flashback`, band(b, 0, 0.24), Math.min(144, b.h * 0.28))
  dials(c, items, band(b, 0.29, 0.5), 2, 0.37)
  enter(c, 1.38, () => line(c, `Get yours  /  ${brandConfig.siteLabel}`, band(b, 0.84, 0.13), 37, ink.cyan))
}

export const SCENE_DRAW: Record<SceneId, (c: SceneCtx) => void> = {
  intro,
  totals,
  busiest,
  rhythm,
  languages,
  repos,
  streak,
  years,
  prs,
  boost,
  copilot,
  archetype,
  outro,
  copilotOpen: intro,
  copilotSurfaces,
  copilotModels,
  copilotRhythm: (c) => rhythm(c, true),
}
