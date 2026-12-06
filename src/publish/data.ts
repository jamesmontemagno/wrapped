import { withoutLocalCopilot, withLocalCopilot } from '../copilotCli/blend.ts'
import { validateCopilotCliUsage } from '../copilotCli/parse.ts'
import { COPILOT_USAGE_SCHEMA, type CopilotCliUsage } from '../copilotCli/types.ts'
import { publicationStats } from '../offline/validate.ts'
import type { WrappedStats } from '../stats/types.ts'

export interface PublishChoices {
  privateCounts: boolean
  localAi: boolean
  billing: boolean
}

export const defaultPublishChoices: PublishChoices = { privateCounts: false, localAi: false, billing: false }

export function hasPrivateCounts(stats: WrappedStats): boolean {
  return stats.boost?.includesPrivate === true || (stats.mode === 'boost' && stats.boost?.includesPrivate !== false)
}

function localUsage(usage: CopilotCliUsage, billing: boolean): CopilotCliUsage {
  const result = validateCopilotCliUsage({
    schema: COPILOT_USAGE_SCHEMA,
    year: usage.year,
    generatedAt: usage.generatedAt,
    surfaces: Object.fromEntries(usage.surfaces.map((s) => [s.id, {
      totals: { ...s.totals, premiumRequests: billing ? s.totals.premiumRequests : 0 },
      days: Object.fromEntries(s.days.map((d) => [d.date, { sessions: d.sessions, turns: d.turns, tokens: d.tokens }])),
      hours: s.hours,
      models: Object.fromEntries(s.models.map((m) => [m.name, {
        requests: m.requests, tokens: m.tokens, premiumRequests: billing ? m.premiumRequests : 0,
      }])),
      tools: Object.fromEntries(s.tools.map((t) => [t.name, t.count])),
      initiators: s.initiators,
      longestSession: s.longestSession,
      premiumTracked: billing && s.premiumTracked,
    }])),
  })
  if (!result.ok) throw new Error(`Cannot publish local AI usage: ${result.errors.join(' ')}`)
  return result.usage
}

/** Every output is rendered from this copy, never from the live dashboard or its cached videos. */
export function preparePublication(input: WrappedStats, choices: PublishChoices): WrappedStats {
  if ([choices.privateCounts, choices.localAi, choices.billing].some((value) => typeof value !== 'boolean')) {
    throw new Error('Choose each publication privacy option explicitly.')
  }
  const base = withoutLocalCopilot(input)
  if (hasPrivateCounts(base) && !choices.privateCounts) {
    throw new Error('This report includes private counts. Start over with private contributions off to publish public stats only, or explicitly include private counts.')
  }
  let stats = publicationStats(base)
  if (!choices.billing) {
    stats.copilot.premium = null
    delete stats.copilot.credits
    // Billing-only detection must not keep an otherwise empty Copilot chapter visible.
    stats.copilot.detected = [stats.copilot.codingAgentPrs, stats.copilot.reviewedByCopilot, stats.copilot.coAuthoredCommits]
      .some((s) => s.value > 0)
    stats.notes = stats.notes.filter((note) => !/premium|billing|credits|cost/i.test(note))
  }
  if (choices.localAi) {
    if (!input.localCopilot) throw new Error('Add a local AI usage export before including it.')
    const usage = localUsage(input.localCopilot, choices.billing)
    if (usage.year !== stats.year) throw new Error('The local AI export must match the Wrapped year.')
    stats = withLocalCopilot(stats, usage)
  }
  const json = JSON.stringify(stats)
  if (/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/.test(json)) {
    throw new Error('The selected report contains text resembling a GitHub credential. Remove it before publishing.')
  }
  return stats
}
