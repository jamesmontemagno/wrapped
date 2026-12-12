/**
 * SHARED CONTRACT for the data layer. The collector (src/data/collect.ts) produces `CollectedData`;
 * `computeStats` (src/stats/compute) turns it into `WrappedStats`. All fields are plain JSON so the
 * whole object can be cached in IndexedDB/localStorage.
 */
import type { DayCount, IsoDate } from '../stats/types.ts'
import type { GitHubRequestCoordinator } from './client.ts'

export interface CommitSearchProgress {
  checked: number
  /** Raw search matches, known only once every date range has reported a consistent total. */
  totalMatches: number | null
  distinct: number
  state: 'counting' | 'complete' | 'partial' | 'unavailable'
}

export interface CollectProgress {
  /** stable machine id of the step, e.g. 'profile', 'calendar', 'commits', 'copilot' */
  step: string
  /** playful, user-facing label for the loading screen, e.g. "Counting your commits..." */
  label: string
  /** steps completed so far (monotonic) */
  done: number
  /** total planned steps (may grow slightly if fallbacks kick in) */
  total: number
  /** optional status line, e.g. "Rate limit: waiting 12s" */
  message?: string
  commitSearch?: CommitSearchProgress
}

export interface CollectOptions {
  username: string
  year: number
  /** Optional GitHub sign-in token (Boost). Memory only, never persisted or logged. */
  token?: string
  /**
   * Only meaningful with a token. Off (the default) keeps the run strictly public: searches are limited to public
   * repositories and nothing derived from private repositories is collected. On adds private contribution counts,
   * lines changed, review outcomes, and so on.
   */
  includePrivate?: boolean
  /** Publishing uses public searches and a credential-free calendar, never viewer-specific results. */
  forPublicShare?: boolean
  /**
   * Token runs only: the token owner's login. Boost results are saved under it and only ever served back to that
   * same account; without it a token run neither reads nor saves results.
   */
  viewer?: string | null
  /** Optional run-scoped scheduler for comparing profiles on the same GitHub budget. */
  coordinator?: GitHubRequestCoordinator
  /** Skip a saved result and fetch again. A saved one is still the fallback if GitHub's rate limit gets in the way. */
  refresh?: boolean
  signal?: AbortSignal
  onProgress?: (p: CollectProgress) => void
  /** Called after a successful live collection, never for a saved or stale-fallback result. */
  onFresh?: () => void
  /** Injectable clock for tests. */
  now?: Date
}

/** A count that may have failed (rate limit) or be truncated (search 1000-result cap). */
export interface Counted {
  total: number
  /** false => could not fetch; compute must report provenance 'unavailable' */
  ok: boolean
  /** True for a partial response, including timeouts, failed pages, and paging caps. */
  incomplete: boolean
}

export interface RawProfile {
  login: string
  id: number
  name: string | null
  avatarUrl: string
  htmlUrl: string
  bio: string | null
  company: string | null
  location: string | null
  createdAt: string
  followers: number
  following: number
  publicRepos: number
  publicGists: number
  type: 'User' | 'Organization'
}

export interface RawRepo {
  fullName: string
  url: string
  stars: number
  language: string | null
  createdAt: string
  pushedAt: string | null
  fork: boolean
  archived: boolean
}

export interface RawPr {
  number: number
  title: string
  /** owner/name */
  repo: string
  url: string
  createdAt: string
  closedAt: string | null
  mergedAt: string | null
  state: 'open' | 'closed'
  comments: number
  /** login of the PR author */
  author: string
}

export interface RawIssue {
  number: number
  title: string
  repo: string
  url: string
  createdAt: string
  closedAt: string | null
  state: 'open' | 'closed'
  comments: number
  author: string
}

export interface RawCommit {
  sha: string
  repo: string
  url: string
  /** Full commit message (subject + body). */
  message: string
  /**
   * `commit.author.date` exactly as GitHub returns it, INCLUDING the author's UTC offset
   * (e.g. "2026-03-11T23:15:00.000-07:00"). Local hour = characters 11-13. Do NOT convert to UTC.
   */
  authoredAt: string
}

/** An issue/PR the user commented on or reviewed (from search), used for collaborators + hottest thread. */
export interface RawThread {
  number: number
  title: string
  repo: string
  url: string
  kind: 'pr' | 'issue'
  comments: number
  /** login of the thread author */
  author: string
  authorAvatarUrl: string
  /** GitHub says the author is a bot or app account (absent in caches written before this was recorded). */
  authorIsBot?: boolean
  createdAt: string
}

export interface RawCopilot {
  /** PRs by the Copilot coding agent that involve the user. */
  codingAgentPrs: Counted
  codingAgentPrsMerged: Counted
  /** sampled agent PRs (<=100) for top-repos */
  codingAgentSample: RawPr[]
  /** PRs authored by the user that were reviewed by Copilot code review. */
  reviewedByCopilot: Counted
  /** Commit search for the `Co-authored-by: Copilot` trailer. Text search => 'detected'. */
  coAuthoredCommits: Counted
}

/** Boost figures that can rest on only part of the data (capped paging, or items GitHub hid behind SAML SSO). */
export type RawBoostCoverageKey = 'privateContributions' | 'pullRequests' | 'reviewOutcomes' | 'discussions' | 'reactionsReceived'

/** Exact numbers only available with a token (Boost). Everything optional. */
export interface RawBoost {
  /**
   * True when this run was allowed to include private contributions. When false (strictly public) every figure
   * below was read from public repositories only and the private-only fields are absent.
   */
  includesPrivate?: boolean
  privateContributions?: number
  /**
   * The part of `privateContributions` in repositories the token cannot read (GitHub's `restrictedContributionsCount`).
   * GitHub only shares it as one total, so no commit, pull request, issue, or review count includes it.
   */
  restrictedContributions?: number
  linesAdded?: number
  linesDeleted?: number
  /** `isPrivate` is true when the PR lives in a private repository (keep its name off shareable surfaces). */
  biggestPr?: {
    title: string
    repo: string
    url: string
    additions: number
    deletions: number
    changedFiles: number
    isPrivate?: boolean
  }
  reviewOutcomes?: { approved: number; changesRequested: number; commented: number }
  discussions?: { started: number; answered: number }
  reactionsReceived?: number
  /** Premium request usage for personally billed plans; null when unavailable (org-billed seat, 403/404). */
  copilotPremium?: {
    totalRequests: number
    byModel: { model: string; requests: number }[]
  } | null
  /**
   * AI credit usage (tokens and cost per model) for personally billed Copilot plans. Best effort: null or absent
   * when unavailable (org or enterprise-managed seats), which is a quiet, normal case.
   */
  copilotCredits?: {
    tokensIn: number
    tokensOut: number
    cost: number
    byModel: { model: string; tokensIn: number; tokensOut: number; cost: number }[]
  } | null
  /**
   * GraphQL contributionsCollection totals. Commits, issues, and reviews are compared with search and the larger is
   * shown as a lower bound. Pull requests are not collected: search counts both opened and merged.
   */
  exactCounts?: Partial<{
    contributions: number
    commits: number
    issues: number
    reviews: number
  }>
  /** The exact contribution calendar (Jan 1..through, private contributions included) from GraphQL. */
  calendarDays?: DayCount[]
  /** Full-year contribution total for `year - 1` from GraphQL, for year-over-year. */
  previousYearTotal?: number
  /** Figures that rest on only part of the data: `of` items were read out of `total`. Absent means complete. */
  partial?: Partial<Record<RawBoostCoverageKey, { of: number; total: number }>>
}

export interface CollectedData {
  username: string
  year: number
  /** ISO timestamp of collection */
  fetchedAt: string
  /** last day covered; today (UTC) for the current year, else Dec 31 */
  through: IsoDate
  profile: RawProfile
  orgs: { login: string; avatarUrl: string }[]
  /** Own public, non-fork-filtered list is NOT applied here: include forks, mark with `fork`. */
  repos: RawRepo[]
  /** GitHub byte-level language breakdowns for up to 8 most-active repositories, keyed by lower-cased owner/name. */
  repoLanguages?: Record<string, Record<string, number>>
  calendar: {
    /** every day Jan 1..through */
    days: DayCount[]
    /** `profile`: the public graph on the GitHub profile (github.com/<login>.contribs), only when it covers the year. */
    source: 'search-fallback' | 'graphql' | 'profile'
    /** total for year-1 (full year) when available, for year-over-year */
    previousYearTotal: number | null
  }
  counts: {
    commits: Counted
    pullRequests: Counted
    pullRequestsMerged: Counted
    issuesOpened: Counted
    issuesClosed: Counted
    reviews: Counted
    commentedThreads: Counted
    /** PRs opened to repos not owned by the user */
    ossPullRequests: Counted
    /** repos created in `year` by the user */
    newRepos: Counted
  }
  /** Current stars on other people's public repos where GitHub lists this account as a member. */
  collaboratorStars: Counted
  starsGiven: Counted
  /** All searchable commits, authored pull requests, and authored issues were retained for the selected year. */
  activityComplete?: boolean
  samples: {
    /** Authored PRs in the selected year; all available results signed in, up to 300 signed out. */
    pullRequests: RawPr[]
    /** Authored issues in the selected year; all available results signed in, up to 200 signed out. */
    issues: RawIssue[]
    /** Distinct commits in the selected year; all available results signed in, up to 300 signed out. */
    commits: RawCommit[]
    /** threads commented on / reviewed in the year (sampled) */
    commentedThreads: RawThread[]
    reviewedThreads: RawThread[]
  }
  copilot: RawCopilot
  boost: RawBoost | null
  /** Signed-in GraphQL yearly totals. Compute aligns the selected year with the report's calendar. */
  history?: { year: number; total: number }[] | null
  /** Non-fatal problems ("calendar fallback used", "search rate limited for X"). Shown in Methodology. */
  warnings: string[]
  rateLimit: {
    /** Core (REST) budget, the one that limits repeat visits for unauthenticated users. */
    remaining: number | null
    limit: number | null
    /** epoch seconds when the window resets */
    resetAt: number | null
    requestsMade: number
    /** Search API budget (10/min unauthenticated, 30/min with a token), when observed. */
    search?: { remaining: number | null; limit: number | null; resetAt: number | null }
  }
}
