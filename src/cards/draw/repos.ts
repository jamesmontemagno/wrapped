import { type Layout, type Rect, type RenderEnv, drawBigNumber, drawChip, drawText, formatNumber, splitRect } from '../../render/index.ts'
import { formatList, formatRepoActivity } from '../../stats/format.ts'
import type { TopRepo, WrappedStats } from '../../stats/types.ts'
import { type ChipSpec, type Frame, type RankRow, beginFrame, drawRankRows, eyebrow, panel, starPath } from './kit.ts'

const split = (full: string): { owner: string; name: string } => {
  const i = full.indexOf('/')
  return i < 0 ? { owner: '', name: full } : { owner: full.slice(0, i), name: full.slice(i + 1) }
}

function tagFor(fr: Frame, repo: TopRepo): ChipSpec {
  return repo.isOwn ? { text: 'Your repo', dot: fr.theme.chart[0] ?? fr.theme.accent } : { text: 'Open source', dot: fr.theme.chart[2] ?? fr.theme.accent }
}

function heroCard(fr: Frame, repo: TopRepo | undefined, rect: Rect, numSize: number): void {
  const { env, theme, f } = fr
  panel(fr, rect, f(36))
  const pad = Math.min(f(36), rect.w * 0.07)
  const x = rect.x + pad
  const w = rect.w - pad * 2
  eyebrow(fr, 'Most active repo', x, rect.y + pad + f(10), w)
  if (!repo) {
    drawText(env, 'No repos yet', x, rect.y + rect.h * 0.5, { size: f(56), weight: 760, color: theme.textMuted }, { maxWidth: w })
    return
  }
  const { owner, name } = split(repo.fullName)
  let y = rect.y + pad + f(56)
  if (owner) {
    y += f(26)
    drawText(env, `${owner} /`, x, y, { size: f(30), weight: 560, color: theme.textMuted }, { maxWidth: w, minSize: f(18) })
  }
  y += f(26) + f(64)
  drawText(env, name, x, y, { size: f(78), weight: 780 }, { maxWidth: w, minSize: f(30) })
  const numTop = rect.y + rect.h - pad - f(54)
  const base = Math.min(Math.max(y + f(30) + numSize * 0.85, numTop - f(10)), numTop)
  const num = drawBigNumber(env, repo.activity, x, base, { size: numSize, weight: 800, gradient: true, tabular: false, maxWidth: w * 0.62, format: () => formatRepoActivity(repo) })
  drawText(env, 'activity', x + num.rect.w + f(16), base, { size: f(28), weight: 560, color: theme.textMuted })
  const metaY = rect.y + rect.h - pad - f(24) * 0.9
  let cx = x
  const tag = drawChip(env, tagFor(fr, repo).text, cx, metaY - f(22) * 0.9, { size: f(22), dot: tagFor(fr, repo).dot, weight: 600, maxWidth: w })
  cx += tag.w + f(12)
  if (repo.language) {
    const lang = drawChip(env, repo.language, cx, metaY - f(22) * 0.9, { size: f(22), dot: theme.chart[1], weight: 600, maxWidth: Math.max(0, x + w - cx) })
    cx += lang.w + f(12)
  }
  if (repo.stars > 0 && cx + f(110) < x + w) {
    env.ctx.fillStyle = theme.accent
    starPath(env.ctx, cx + f(14), metaY, f(14))
    env.ctx.fill()
    drawText(env, formatNumber(repo.stars), cx + f(36), metaY, { size: f(26), weight: 650, baseline: 'middle' })
  }
}

export function drawRepos(env: RenderEnv, stats: WrappedStats, L: Layout): void {
  const fr = beginFrame(env, stats, L)
  const { body, f, theme } = fr
  const repos = stats.topRepos.slice(0, 5)
  const maxA = Math.max(...repos.map((r) => r.activity), 1)
  const toRow = (r: TopRepo, i: number): RankRow => ({
    label: r.fullName,
    value: formatRepoActivity(r),
    frac: r.activity / maxA,
    color: theme.fx ? theme.chart[i + 1] : theme.chart[r.isOwn ? 0 : 2] ?? theme.accent,
  })
  const rest = repos.slice(1)
  if (fr.landscape) {
    const [left, right] = splitRect(body, [0.5, 0.5], f(30), 'x') as [Rect, Rect]
    heroCard(fr, repos[0], left, f(120))
    drawRankRows(fr, rest.map(toRow), { x: right.x, y: right.y + f(6), w: right.w, h: right.h - f(12) }, { numbered: true, startRank: 2 })
    return
  }
  const gap = f(26)
  const heroH = body.h * (L.tall ? 0.44 : L.orientation === 'square' ? 0.5 : 0.43)
  heroCard(fr, repos[0], { x: body.x, y: body.y, w: body.w, h: heroH }, f(L.orientation === 'square' ? 110 : 150))
  drawRankRows(fr, rest.map(toRow), { x: body.x, y: body.y + heroH + gap, w: body.w, h: body.h - heroH - gap }, { numbered: true, startRank: 2 })
}

export function reposAlt(stats: WrappedStats): string {
  const r = stats.topRepos.slice(0, 5)
  if (!r.length) return `Top repositories for @${stats.username} in ${stats.year}: none yet.`
  const repos = r.map((x, i) => `${i + 1}. ${x.fullName} (${x.isOwn ? 'own' : 'open source'})`)
  return `Top repositories for @${stats.username} in ${stats.year}: ${formatList(repos)}.`
}
