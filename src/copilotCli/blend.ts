import { copilotArchetypeFor } from '../stats/compute/copilot.ts'
import type { CopilotArchetypeId, CopilotStats, WrappedStats } from '../stats/types.ts'
import { formatCompact, formatInt, plural } from '../app/fmt.ts'
import { modelLabel } from './derive.ts'
import { isCopilotSurface, surfaceLabel } from './types.ts'
import type { CopilotCliUsage, CopilotSurfaceId, CopilotSurfaceUsage, SurfaceId } from './types.ts'

/**
 * Blends the visitor's own Copilot export into computed stats, in memory only.
 *
 * The export never changes what GitHub reported: `withLocalCopilot` returns a copy that carries the export as
 * `localCopilot`, marks the Copilot chapter as detected and swaps in an archetype read from the export. The video,
 * the cards and the dashboard all read that copy. `withoutLocalCopilot` hands the original back, which is what saving
 * and hosted sharing use. The separate personal Pages exporter can explicitly opt into normalized local aggregates
 * after a publication review; it does not change the offline or hosted-sharing defaults.
 */

export const LOCAL_ARCHETYPE_THRESHOLDS = {
  /** A year needs at least this many prompts before the surface split says anything. */
  minPrompts: 20,
  /** A surface counts as "used" at this share of all prompts. */
  usedShare: 0.2,
  /** Surface hopper: this many main surfaces (app, CLI, VS Code) are each used. */
  hopperSurfaces: 3,
  /** Agent wrangler: model calls per prompt typed. */
  wranglerCallsPerPrompt: 20,
  /** A surface owns the year when it holds at least this share of prompts... */
  dominantShare: 0.4,
  /** ...and leads the next surface by at least this much, so a near tie reads as hopping rather than a coin toss. */
  leadMargin: 0.1,
} as const

const MAIN_SURFACES: readonly CopilotSurfaceId[] = ['app', 'cli', 'vscode']

export interface SurfaceShare {
  id: SurfaceId
  label: string
  prompts: number
  sessions: number
  /** Fraction of all prompts, 0-1. */
  share: number
  surface: CopilotSurfaceUsage
}

/** Surfaces with activity, busiest first, with each one's share of all prompts. */
export function surfaceShares(usage: CopilotCliUsage): SurfaceShare[] {
  const total = usage.surfaces.reduce((sum, s) => sum + s.totals.turns, 0)
  return usage.surfaces
    .filter((s) => s.totals.turns > 0 || s.totals.sessions > 0)
    .map((surface) => ({
      id: surface.id,
      label: surfaceLabel(surface.id),
      prompts: surface.totals.turns,
      sessions: surface.totals.sessions,
      share: total > 0 ? surface.totals.turns / total : 0,
      surface,
    }))
    .sort((a, b) => b.prompts - a.prompts || (a.id < b.id ? -1 : 1))
}

const bySurface: Record<'app' | 'cli' | 'vscode', CopilotArchetypeId> = {
  app: 'app-native',
  cli: 'terminal-native',
  vscode: 'editor-loyalist',
}

function isActive(surface: CopilotSurfaceUsage): boolean {
  return surface.totals.turns > 0 || surface.totals.sessions > 0
}

/** True when the export has Copilot activity at all, so it can speak for the Copilot chapter. */
export function hasCopilotActivity(usage: CopilotCliUsage): boolean {
  return usage.surfaces.some((s) => isCopilotSurface(s.id) && isActive(s))
}

/**
 * The word for the visitor's own usage in copy: "Copilot" when every surface with activity is a Copilot one, otherwise
 * "AI", so prompts from Claude Code, Codex and other agents are never called Copilot prompts.
 */
export function usageBrand(usage: CopilotCliUsage | null | undefined): 'Copilot' | 'AI' {
  if (!usage) return 'AI'
  return usage.surfaces.every((s) => isCopilotSurface(s.id) || !isActive(s)) ? 'Copilot' : 'AI'
}

/**
 * The Copilot archetype for a person who supplied their own export: where they work and how much they delegate. Only
 * the Copilot surfaces count; other agents in the same export never shape the Copilot archetype.
 */
export function classifyLocalCopilot(usage: CopilotCliUsage): CopilotStats['archetype'] {
  const t = LOCAL_ARCHETYPE_THRESHOLDS
  const copilot = usage.surfaces.filter((s) => isCopilotSurface(s.id))
  const turns = copilot.reduce((sum, s) => sum + s.totals.turns, 0)
  const modelCalls = copilot.reduce((sum, s) => sum + s.totals.modelCalls, 0)
  if (turns < t.minPrompts) return copilotArchetypeFor('copilot-curious')

  // Unlabeled sessions are app or CLI without saying which, so they can't vote for a surface: judge shares without them.
  const unlabeledTurns = copilot.find((s) => s.id === 'unlabeled')?.totals.turns ?? 0
  const unlabeled = unlabeledTurns / turns
  const labeledTurns = turns - unlabeledTurns
  const main = copilot
    .filter((s): s is CopilotSurfaceUsage & { id: 'app' | 'cli' | 'vscode' } => (MAIN_SURFACES as readonly SurfaceId[]).includes(s.id))
    .filter(isActive)
    .map((s) => ({ id: s.id, share: labeledTurns > 0 ? s.totals.turns / labeledTurns : 0 }))
    .sort((a, b) => b.share - a.share || (a.id < b.id ? -1 : 1))
  if (main.filter((s) => s.share >= t.usedShare).length >= t.hopperSurfaces) return copilotArchetypeFor('surface-hopper')
  if (modelCalls / turns >= t.wranglerCallsPerPrompt) return copilotArchetypeFor('agent-wrangler')
  if (main.length === 0 && unlabeled > 0) return copilotArchetypeFor('pair-programmer')
  const top = main[0]
  const lead = top ? top.share - (main[1]?.share ?? 0) : 0
  if (top && top.share >= t.dominantShare && lead >= t.leadMargin) return copilotArchetypeFor(bySurface[top.id])
  return copilotArchetypeFor(main.length > 1 ? 'surface-hopper' : 'copilot-curious')
}

export interface LocalHighlights {
  prompts: number
  sessions: number
  activeDays: number
  /** Input plus output tokens, all surfaces. */
  tokens: number
  modelCalls: number
  premiumRequests: number
  /** True when the export carries a premium count (the CLI and app record one). */
  premiumKnown: boolean
  /** True when a surface that records no premium count ran too, so the premium total is a floor. */
  premiumAtLeast: boolean
  topModel: { id: string; label: string; requests: number } | null
  surfaces: SurfaceShare[]
}

export function localHighlights(usage: CopilotCliUsage): LocalHighlights {
  const { totals } = usage
  const top = usage.models[0]
  return {
    prompts: totals.turns,
    sessions: totals.sessions,
    activeDays: totals.activeDays,
    tokens: totals.inputTokens + totals.outputTokens,
    modelCalls: totals.modelCalls,
    premiumRequests: totals.premiumRequests,
    premiumKnown: usage.premiumTracked,
    premiumAtLeast: usage.premiumTracked && usage.surfaces.some((s) => !s.premiumTracked && s.totals.turns > 0),
    topModel: top ? { id: top.name, label: modelLabel(top.name), requests: top.requests } : null,
    surfaces: surfaceShares(usage),
  }
}

/** Short sentences about the visitor's own Copilot export, for the Copilot chapter, the cards and alt text. */
export function localCopilotLines(usage: CopilotCliUsage): string[] {
  const high = localHighlights(usage)
  const lines: string[] = []
  if (high.prompts > 0) {
    const names = high.surfaces.map((s) => s.label)
    const where = names.length === 0 ? '' : names.length === 1 ? ` in ${names[0]}` : ` across ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    const brand = usageBrand(usage)
    lines.push(`${formatInt(high.prompts)} ${brand} ${plural(high.prompts, 'prompt')}${where}`)
  }
  if (high.tokens > 0) lines.push(`${formatCompact(high.tokens)} tokens moved through your models`)
  if (high.topModel) lines.push(`${high.topModel.label} was your most-used model`)
  return lines
}

const BASES = new WeakMap<WrappedStats, WrappedStats>()

export function hasLocalCopilot(stats: WrappedStats): stats is WrappedStats & { localCopilot: CopilotCliUsage } {
  return stats.localCopilot !== undefined
}

/** The stats exactly as GitHub reported them, with no local Copilot data. */
export function withoutLocalCopilot(stats: WrappedStats): WrappedStats {
  const base = BASES.get(stats)
  if (base) return base
  if (stats.localCopilot === undefined) return stats
  const copy = { ...stats }
  delete copy.localCopilot
  return copy
}

/** A copy of `stats` with the visitor's export blended in. Returns the plain stats when the export is for another year or empty. */
export function withLocalCopilot(stats: WrappedStats, usage: CopilotCliUsage): WrappedStats {
  const base = withoutLocalCopilot(stats)
  if (usage.year !== base.year || (usage.totals.turns <= 0 && usage.totals.sessions <= 0)) return base
  const blended: WrappedStats = {
    ...base,
    localCopilot: usage,
    // An export from other agents only leaves the Copilot chapter as GitHub reported it.
    copilot: hasCopilotActivity(usage) ? { ...base.copilot, detected: true, archetype: classifyLocalCopilot(usage) } : base.copilot,
  }
  BASES.set(blended, base)
  return blended
}

export type DashboardMode = 'live' | 'demo' | 'saved'

/**
 * Whether an export should be blended into a dashboard. A live Wrapped only uses a real file (never the made-up
 * example), a demo uses anything so people can see the result, and a saved copy never does.
 */
export function shouldBlend(mode: DashboardMode, source: 'file' | 'example' | 'saved' | null): boolean {
  if (source === null || mode === 'saved') return false
  return mode === 'demo' || source === 'file' || source === 'saved'
}
