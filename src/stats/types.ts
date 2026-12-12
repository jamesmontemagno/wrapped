/**
 * SHARED CONTRACT. Every feature (UI, image cards, video, share) reads `WrappedStats`.
 * Collectors produce `CollectedData` (src/data/types.ts); `computeStats` turns that into `WrappedStats`.
 * Do not change shapes here without updating src/stats/sample.ts and every consumer.
 */

import type { CopilotCliUsage } from '../copilotCli/types.ts'

/** How trustworthy a number is. UI footnotes must reflect this honestly. */
export type Provenance =
  | 'exact' // authoritative count straight from GitHub
  | 'sampled' // derived from a capped sample of results
  | 'detected' // text/heuristic search (e.g. a commit trailer); may under/over count
  | 'estimated' // modelled value, always label as an estimate
  | 'unavailable' // could not be fetched (rate limit, private, plan type); value is a neutral default

export interface Stat<T> {
  value: T
  provenance: Provenance
  /** A lower bound: the real number is at least `value`. Shown with a "+". */
  atLeast?: boolean
  /** Short human note for footnotes, e.g. "Sampled 100 of 1,653 commits". */
  note?: string
}

/** ISO date `YYYY-MM-DD`. */
export type IsoDate = string

export interface ProfileInfo {
  login: string
  /** GitHub's stable numeric user ID; optional only for pre-existing saved Flashback data. */
  id?: number
  name: string | null
  avatarUrl: string
  htmlUrl: string
  bio: string | null
  company: string | null
  location: string | null
  /** ISO timestamp the account was created. */
  createdAt: string
  followers: number
  following: number
  publicRepos: number
  publicGists: number
  /** Whole years since account creation as of `through`. */
  accountAgeYears: number
  /** Set when the account's anniversary falls inside the stats year, else null. */
  anniversary: { date: IsoDate; years: number } | null
  orgs: { login: string; avatarUrl: string }[]
}

export interface DayCount {
  date: IsoDate
  count: number
  /** 0-4, GitHub heatmap level. */
  level: 0 | 1 | 2 | 3 | 4
}

export interface StreakInfo {
  days: number
  start: IsoDate | null
  end: IsoDate | null
}

export interface CalendarStats {
  /** One entry per day from Jan 1 through `through` (inclusive). */
  days: DayCount[]
  source: 'search-fallback' | 'graphql' | 'profile'
  total: number
  activeDays: number
  busiestDay: { date: IsoDate; count: number } | null
  /** month: 0-11 */
  busiestMonth: { month: number; count: number } | null
  /** weekday: 0=Sunday..6=Saturday */
  busiestWeekday: { weekday: number; count: number } | null
  /** Most productive Mon-Sun week. */
  busiestWeek: { start: IsoDate; count: number } | null
  longestStreak: StreakInfo
  currentStreak: StreakInfo
  /** Longest run of zero-contribution days (the "touch grass" stretch). */
  quietestStretch: StreakInfo
  /** length 12, index = month 0-11 */
  byMonth: number[]
  /** length 7, index = weekday 0=Sunday */
  byWeekday: number[]
  /** share of contributions on Sat/Sun, 0..1 */
  weekendShare: number
  holidayContributions: { date: IsoDate; label: string; count: number }[]
}

export interface YearOverYear {
  previousYear: number
  previousTotal: number
  /** (current - previous) / previous; null when previous is 0 */
  deltaPct: number | null
}

/** Contributions in one calendar year, used by the "Your years on GitHub" growth chart. */
export interface YearHistoryEntry {
  year: number
  total: number
}

export interface Totals {
  contributions: Stat<number>
  commits: Stat<number>
  pullRequests: Stat<number>
  pullRequestsMerged: Stat<number>
  /** 0..1, merged / opened, null when no PRs */
  mergeRate: Stat<number | null>
  issuesOpened: Stat<number>
  issuesClosed: Stat<number>
  /** PRs reviewed (GitHub search `reviewed-by:`). */
  reviews: Stat<number>
  /**
   * Issues + PRs the user commented on. GitHub search cannot count individual comments,
   * so UI copy must say "conversations joined", not "comments posted".
   */
  commentedThreads: Stat<number>
  newRepos: Stat<number>
  /** Current stars on public repos the user owns, excluding forks. */
  starsEarned: Stat<number>
  /** Older saved reports have no breakdown beyond owned originals. */
  starsOnForks?: Stat<number>
  starsOnCollaborations?: Stat<number>
  starsAcrossRepos?: Stat<number>
  /** Stars the user gave during the year. */
  starsGiven: Stat<number>
}

export interface TimingStats {
  /** Length 24, collected commit counts by local author hour. */
  hourly: number[]
  sampleSize: number
  /** 0-23, null if no sample */
  peakHour: number | null
  /** Share of collected commits 22:00-04:59. */
  nightShare: number
  /** Share of collected commits 05:00-08:59. */
  morningShare: number
  chronotype: 'night-owl' | 'early-bird' | 'daytime' | 'unknown'
}

export interface ThreadHighlight {
  title: string
  repo: string // owner/name
  number: number
  url: string
  kind: 'pr' | 'issue'
  comments: number
}

export interface PrHighlight {
  title: string
  repo: string
  number: number
  url: string
  /** hours from open to merge; for longest-lived this is open-to-close/merge (or to `through` if still open) */
  hours: number
}

export interface PrStats {
  fastestMerge: PrHighlight | null
  longestLived: PrHighlight | null
  medianHoursToMerge: number | null
  hottestThread: ThreadHighlight | null
  /** PRs to repos the user does not own (open source contributions). */
  ossPullRequests: Stat<number>
  ossRepos: Stat<number>
}

export interface TopRepo {
  fullName: string
  url: string
  /** Observed commits + authored PRs + authored issues in the selected year. */
  activity: number
  /** Absent in older reports. False or absent means the activity count is a lower bound. */
  activityComplete?: boolean
  isOwn: boolean
  language: string | null
  /** Stars (all-time) when known; 0 means "unknown" (e.g. repos the user doesn't own) and UIs must hide it. */
  stars: number
}

export interface LanguageShare {
  name: string
  /** 0..1, shares sum to ~1 across the returned list */
  share: number
  /** hex colour (GitHub language colour) */
  color: string
  repoCount: number
}

export interface CommitTextStats {
  sampleSize: number
  topWords: { word: string; count: number }[]
  topWord: string | null
  emoji: { emoji: string; count: number }[]
}

export interface Collaborator {
  login: string
  avatarUrl: string
  /** interactions (reviews + comments + co-PRs), sampled */
  interactions: number
}

export type CopilotArchetypeId =
  | 'autopilot'
  | 'pair-programmer'
  | 'reviewer-in-chief'
  | 'copilot-curious'
  // The ids below only come from a visitor's own Copilot export (see src/copilotCli/blend.ts).
  | 'app-native'
  | 'terminal-native'
  | 'editor-loyalist'
  | 'surface-hopper'
  | 'agent-wrangler'
  | 'none'

export interface CopilotStats {
  /** true when ANY Copilot signal is non-zero. Drives the zero-state. */
  detected: boolean
  codingAgentPrs: Stat<number>
  codingAgentPrsMerged: Stat<number>
  /** PRs authored by the user that Copilot code review reviewed. */
  reviewedByCopilot: Stat<number>
  /** Commits carrying a `Co-authored-by: ... Copilot` trailer. Always provenance 'detected'. */
  coAuthoredCommits: Stat<number>
  topAgentRepos: { fullName: string; count: number }[]
  /** Boost + personally billed plans only. */
  premium: {
    totalRequests: number
    favoriteModel: string | null
    byModel: { model: string; requests: number }[]
  } | null
  /**
   * Boost + personally billed plans only: tokens and cost from the AI-credit usage report. Absent when GitHub has no
   * such report for the account (organization or enterprise-managed seats), which is not an error.
   */
  credits?: {
    tokensIn: number
    tokensOut: number
    /** USD, gross. */
    cost: number
    /** Most expensive first. */
    byModel: { model: string; tokensIn: number; tokensOut: number; cost: number }[]
  } | null
  archetype: { id: CopilotArchetypeId; title: string; tagline: string }
}

export type ArchetypeId =
  | 'weekend-warrior'
  | 'the-closer'
  | 'the-reviewer'
  | 'conversationalist'
  | 'daily-driver'
  | 'polyglot'
  | 'open-source-wanderer'
  | 'the-pioneer'
  | 'the-maintainer'
  | 'steady-builder'

/** Keys into the Wider Spectrum accent set in src/brand/colors.ts */
export type AccentKey = 'green' | 'blue' | 'indigo' | 'purple' | 'pink' | 'orange' | 'yellow' | 'red'

export interface Archetype {
  id: ArchetypeId
  title: string // "The Daily Driver"
  tagline: string // playful, kind
  /** 2-3 evidence bullets referencing real stats, e.g. "38% of commits after 10pm" */
  evidence: string[]
  accent: AccentKey
}

/** Only populated when the visitor supplied a token (Boost). Everything optional. */
export interface BoostStats {
  /**
   * `false` when the run was strictly public (the visitor left "Include private contributions" off): nothing here
   * comes from private repositories. `true` when private work may be included. Absent on results from before the toggle.
   */
  includesPrivate?: boolean
  privateContributions?: number
  /** The part of `privateContributions` in repositories the sign-in cannot read, so no per-type count includes it. */
  restrictedContributions?: number
  linesAdded?: number
  linesDeleted?: number
  biggestPr?: { title: string; repo: string; url: string; additions: number; deletions: number; changedFiles: number; isPrivate?: boolean }
  reviewOutcomes?: { approved: number; changesRequested: number; commented: number }
  discussions?: { started: number; answered: number }
  reactionsReceived?: number
}

export interface WrappedStats {
  schemaVersion: 1
  username: string
  year: number
  generatedAt: string
  /** When the underlying data was fetched from GitHub (older than `generatedAt` when it came from the browser cache). */
  fetchedAt?: string
  /** true when `year` is the current year (data runs "through today"). */
  isPartialYear: boolean
  /** last day covered, `YYYY-MM-DD` */
  through: IsoDate
  mode: 'public' | 'boost'
  profile: ProfileInfo
  totals: Totals
  calendar: CalendarStats
  yearOverYear: YearOverYear | null
  /** Per-year contribution totals across the account's lifetime, oldest first; absent or null when unavailable. */
  yearHistory?: YearHistoryEntry[] | null
  timing: TimingStats
  prs: PrStats
  topRepos: TopRepo[]
  languages: LanguageShare[]
  commitText: CommitTextStats
  collaborators: Collaborator[]
  copilot: CopilotStats
  archetype: Archetype
  boost: BoostStats | null
  /**
   * The visitor's own Copilot export (app, CLI, and VS Code), blended in memory by `withLocalCopilot`. It is never
   * fetched, never part of the computed stats, and always stripped before saving or sharing.
   */
  localCopilot?: CopilotCliUsage
  /** Human-readable caveats shown on the Methodology/footnote UI (e.g. "Calendar from fallback"). */
  notes: string[]
}
