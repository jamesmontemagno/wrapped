import { boostModel, yearsModel } from '../../cards/mediaModel.ts'
import { localHighlights, usageBrand } from '../../copilotCli/blend.ts'
import { chronotype, peakSlot, weekendShare } from '../../copilotCli/derive.ts'
import { activeSurfaces, modelsModel } from '../../copilotCli/mediaModel.ts'
import { chronotypeLine, commentedThreadsLabel, formatStatNumber } from '../../stats/copy.ts'
import { formatDurationHours, formatLongDate, formatNumber, formatPercent, formatRepoActivity, hourLabel, monthName, weekdayName } from '../../stats/format.ts'
import type { VideoAspectId } from '../../render/types.ts'
import type { WrappedStats } from '../../stats/types.ts'
import type { SceneId, VideoKind } from './cues.ts'

/** Text and values visible in each finished scene, excluding decorative chart axes. */
export function sceneText(stats: WrappedStats, id: SceneId, kind: VideoKind, aspect: VideoAspectId): string[] {
  const t = stats.totals
  const usage = stats.localCopilot
  switch (id) {
    case 'intro':
      return [`@${stats.username}`, `${stats.year} Flashback`, stats.isPartialYear ? `Through ${formatLongDate(stats.through)}` : '']
    case 'totals':
      return [
        `${formatStatNumber(t.contributions)} contributions`, `${formatStatNumber(t.commits)} commits`,
        `${formatStatNumber(t.pullRequests)} pull requests`, `${formatStatNumber(t.issuesOpened)} issues opened`,
        `${formatStatNumber(t.reviews)} reviews`, `${formatStatNumber(t.commentedThreads)} ${commentedThreadsLabel()}`,
        `${stats.calendar.activeDays} active days`,
      ]
    case 'busiest': {
      const cal = stats.calendar
      return [cal.busiestDay ? `Busiest day ${cal.busiestDay.count} contributions on ${formatLongDate(cal.busiestDay.date)}` : 'A quiet year. Every great story has a slow chapter', cal.busiestMonth ? `Busiest month ${monthName(cal.busiestMonth.month)}` : '', cal.busiestWeekday ? `Busiest day ${weekdayName(cal.busiestWeekday.weekday, false)}` : '']
    }
    case 'rhythm':
      return ['Your rhythm', stats.timing.chronotype.replaceAll('-', ' '), chronotypeLine(stats), `${formatPercent(stats.calendar.weekendShare)} of contributions on weekends`, stats.timing.sampleSize > 0 ? `${formatNumber(stats.timing.sampleSize)} timestamped commits` : '']
    case 'languages':
      return ['Top language', stats.languages[0]?.name ?? '', ...stats.languages.slice(0, 5).map((l) => `${l.name} ${formatPercent(l.share, 0)}`)]
    case 'repos': {
      const oss = stats.prs.ossPullRequests.value
      return ['Where you shipped', ...stats.topRepos.slice(0, aspect === 'square' ? 3 : 4).map((r) => `${r.fullName} ${r.language ?? ''} ${formatRepoActivity(r)}`),
        stats.topRepos.length ? stats.topRepos.every((repo) => repo.activityComplete) ? 'Collected activity' : 'Observed activity; more may exist' : '', oss > 0 ? `${oss} open source PRs ${formatStatNumber(stats.prs.ossRepos)} repos` : '',
        ...(stats.collaborators.length ? ['Top collaborators', ...stats.collaborators.slice(0, aspect === 'landscape' ? 4 : 5).map((p) => p.login)] : [])]
    }
    case 'streak': {
      const streak = stats.calendar.longestStreak
      const quiet = stats.calendar.quietestStretch
      if (!streak.days) return ['Longest streak', 'Day one awaits', 'Your next contribution starts the clock.']
      return ['Longest streak', `${streak.days} days in a row`, `of ${stats.calendar.activeDays} active days`,
        streak.start && streak.end ? `${formatLongDate(streak.start)} ${formatLongDate(streak.end)}` : '',
        stats.yearOverYear?.deltaPct != null ? `Contributions: ${formatPercent(Math.abs(stats.yearOverYear.deltaPct))} vs ${stats.yearOverYear.previousYear}` : '',
        quiet.days > 0 ? `Longest break: ${quiet.days} days` : '']
    }
    case 'years': {
      const m = yearsModel(stats)
      return m ? ['Your years on GitHub', `${m.count} years on GitHub`, `since ${m.firstYear} ${m.lifetime} contributions`, 'Contributions per year', `Biggest year ${m.peak.year} ${m.peak.total}`, m.delta ? `${stats.year} ${formatPercent(Math.abs(m.delta.pct), 0)} vs ${m.delta.previousYear}` : m.selected >= 0 && stats.year !== m.peak.year ? `${stats.year} ${m.entries[m.selected]?.total}` : ''] : []
    }
    case 'prs': {
      const p = stats.prs
      const facts = [
        p.fastestMerge && `Fastest merge ${formatDurationHours(p.fastestMerge.hours)} ${p.fastestMerge.repo} ${p.fastestMerge.number}`,
        p.longestLived && `Longest-lived PR ${formatDurationHours(p.longestLived.hours)} ${p.longestLived.repo} ${p.longestLived.number}`,
        p.hottestThread && `Hottest thread ${p.hottestThread.comments} comments ${p.hottestThread.repo}`,
        t.mergeRate.value != null && `Merge rate ${formatPercent(t.mergeRate.value, 0)} ${t.pullRequestsMerged.value} merged`,
        stats.commitText.topWord ? `Favourite commit word ${stats.commitText.topWord}` : stats.commitText.emoji[0] && `Favourite commit emoji ${stats.commitText.emoji[0].emoji} ${stats.commitText.emoji[0].count} commits`,
      ].filter((fact): fact is string => typeof fact === 'string').slice(0, 4)
      return ['Pull request facts', ...facts, p.fastestMerge ? 'Merge times are measured from PR open to merge' : '']
    }
    case 'boost': {
      const b = boostModel(stats)
      if (!b) return []
      return ['Boost / The exact numbers', b.privateContributions !== null ? `Private contributions ${b.privateContributions}` : '',
        b.lines?.added != null ? `${b.lines.added} lines added` : '', b.lines?.deleted != null ? `${b.lines.deleted} lines removed` : '',
        b.pr ? `Biggest PR ${b.pr.title} ${b.pr.repo} ${b.pr.additions} ${b.pr.deletions} ${b.pr.changedFiles} files` : '',
        b.reviews ? `${b.reviews.total} reviews` : '', b.reactions !== null ? `${b.reactions} reactions received` : '',
        b.discussions ? `${b.discussions.answered || b.discussions.started} discussions ${b.discussions.answered ? 'answered' : 'started'}` : '']
    }
    case 'copilot': {
      const cp = stats.copilot
      const high = usage ? localHighlights(usage) : null
      return ['Your year with Copilot', cp.archetype.title, cp.archetype.tagline, ...(high ? [
        `${high.prompts} prompts ${high.sessions} sessions`, `${high.tokens} tokens ${high.modelCalls} model calls`, `From your local ${usageBrand(usage)} export`,
      ] : [
        `${formatStatNumber(cp.codingAgentPrs)} agent PRs ${formatStatNumber(cp.codingAgentPrsMerged)} agent PRs merged`,
        `${formatStatNumber(cp.reviewedByCopilot)} PRs reviewed`, `${formatStatNumber(cp.coAuthoredCommits)} co-authored commits`,
        cp.premium ? `${cp.premium.totalRequests} premium requests` : '', 'Co-authorship detected from commit trailers',
      ])]
    }
    case 'copilotOpen':
      return usage ? [`@${stats.username}`, `Your ${stats.year} with ${usageBrand(usage)}`, `${localHighlights(usage).prompts} prompts ${localHighlights(usage).tokens} tokens`] : []
    case 'copilotSurfaces': {
      const surfaces = usage ? activeSurfaces(usage) : []
      return surfaces.length ? ['Your home base', surfaces[0].label, `${surfaces[0].prompts} prompts ${surfaces[0].sessions} sessions`, ...surfaces.map((s) => `${s.label} ${formatPercent(s.share, 0)}`), `${surfaces.reduce((sum, s) => sum + s.tokens, 0)} tokens across ${surfaces.length} surfaces`] : []
    }
    case 'copilotModels': {
      const m = usage ? modelsModel(usage, 5) : null
      return m ? ['Your go-to model', m.top.label, `${formatPercent(m.top.share, 0)} of ${m.calls} model calls`, `${m.count} models in your rotation`, ...m.rows.map((r) => `${r.label} ${r.calls}`), `${m.tokens} tokens moved through your models`] : []
    }
    case 'copilotRhythm': {
      if (!usage) return []
      const tone = chronotype(usage.hours)
      const peak = peakSlot(usage.hours)
      const title = tone.kind === 'night-owl' ? 'Night owl' : tone.kind === 'early-bird' ? 'Early bird' : tone.kind === 'daytime' ? 'Daytime coder' : 'Still finding your rhythm'
      return [`Your ${usageBrand(usage)} rhythm`, title, `${formatPercent(weekendShare(usage.hours))} of prompts on weekends`,
        peak ? `Peak prompts: ${weekdayName(peak.weekday)}s around ${hourLabel(peak.hour)}` : '']
    }
    case 'archetype':
      return ['You are', stats.archetype.title, stats.archetype.tagline, ...stats.archetype.evidence.slice(0, 3)]
    case 'outro':
      return ['GitHub Flashback', `@${stats.username}`, 'Get yours', ...(kind === 'copilot' && usage ? [`${localHighlights(usage).prompts} prompts`, `${localHighlights(usage).tokens} tokens`, 'models used', `${localHighlights(usage).activeDays} active days`] : [`${formatStatNumber(t.contributions)} contributions`, `${formatStatNumber(t.commits)} commits`, `${stats.calendar.longestStreak.days} best streak`, `${stats.languages[0]?.name ?? ''} top language`])]
  }
}
