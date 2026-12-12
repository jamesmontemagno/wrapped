/**
 * `collectAll`: gathers everything the Flashback stats need from public GitHub data, entirely in the browser.
 *
 * Flow: validate -> (usable saved result and no refresh? done) -> profile (fails fast, saves search budget) -> fan out the
 * repos/orgs, stars, and the Search plan concurrently -> assemble `CollectedData`. Prefer a complete signed-in
 * GraphQL calendar, then the public profile graph. Dated search results are the last resort.
 * Every request goes to api.github.com, except the credential-free profile graph read from github.com.
 *
 * Failure policy: only an unknown user, an unsupported account, a bad token, cancellation, or a rate limit that
 * hits before anything useful was fetched rejects. Every other problem degrades the affected stat
 * (`Counted.ok = false`) and adds a human-readable entry to `warnings`.
 */
import { getSharedCache, type ResultScope, type StoredResult, type WrappedCache } from './cache.ts'
import { GitHubClient, type ClientOptions } from './client.ts'
import { collectBoost, reconcileBoost } from './collectors/boost.ts'
import { fallbackDays } from './collectors/calendar.ts'
import {
  collectCommits,
  collectCommunity,
  collectIssues,
  collectPullRequests,
  collectReviews,
  countNewRepos,
} from './collectors/activity.ts'
import { attempt, isFatal, makeContext } from './collectors/context.ts'
import { fetchAccountBundle } from './collectors/account.ts'
import { collectCopilot } from './collectors/copilot.ts'
import { fetchYearHistory } from './collectors/history.ts'
import { collectRepoLanguages } from './collectors/languages.ts'
import { fetchOrgs, fetchProfile } from './collectors/profile.ts'
import { fetchProfileGraph, graphCanCover, type ProfileGraph } from './collectors/profileGraph.ts'
import { fetchCollaboratorStars, fetchRepos } from './collectors/repos.ts'
import { fetchStarsGiven } from './collectors/starred.ts'
import { throughFor, yearStart } from './dates.ts'
import { assessFreshness, isRetained } from './freshness.ts'
import { AbortedError, RateLimitError, UserNotFoundError } from './errors.ts'
import { ProgressTracker } from './progress.ts'
import type { CollectedData, CollectOptions, RawBoost } from './types.ts'

/** Test seams. None of these are needed in the browser. */
export interface CollectDeps {
  fetch?: typeof fetch
  /** `null` disables caching entirely. Defaults to the shared IndexedDB-backed cache. */
  cache?: WrappedCache | null
  sleep?: ClientOptions['sleep']
  /** Epoch-millisecond clock used for rate-limit maths. */
  clock?: () => number
}

const USERNAME_PATTERN = /^[A-Za-z0-9-]{1,39}$/
const MAX_LISTED_REPOS = 200

/** Number of stats that are missing or degraded; used to decide whether a stale cached result is the better answer. */
function degradedStats(data: CollectedData): number {
  const entries: { ok: boolean }[] = [
    ...Object.values(data.counts),
    data.collaboratorStars,
    data.starsGiven,
    data.copilot.codingAgentPrs,
    data.copilot.codingAgentPrsMerged,
    data.copilot.reviewedByCopilot,
    data.copilot.coAuthoredCommits,
  ]
  return entries.filter((entry) => !entry.ok).length
}

function staleResult(stored: StoredResult): CollectedData {
  const saved = new Date(stored.storedAt).toISOString().slice(0, 10)
  const warning = `GitHub's rate limit was reached, so these stats are the ones we saved on ${saved}.`
  return { ...stored.data, warnings: [...stored.data.warnings, warning] }
}

/** Swallows a failed optional fast path (so the REST fallback runs), but never a cancel or a rejected token. */
function unlessFatal(error: unknown): null {
  if (isFatal(error)) throw error
  return null
}

export async function collectAll(options: CollectOptions, deps: CollectDeps = {}): Promise<CollectedData> {
  const { year, signal } = options
  const now = options.now ?? new Date()
  const login = options.username.trim().replace(/^@/, '')
  if (!USERNAME_PATTERN.test(login)) throw new UserNotFoundError(options.username)
  const through = throughFor(year, now)
  const span = { from: yearStart(year), to: through }
  if (signal?.aborted) throw new AbortedError()

  const authenticated = Boolean(options.token?.trim())
  // A published copy can use the signed-in request budget, but never the viewer's calendar or history.
  const signedInStats = authenticated && !options.forPublicShare
  const includePrivate = signedInStats && options.includePrivate === true
  const viewer = authenticated ? options.viewer?.trim() || null : null
  const shared = deps.cache === undefined ? getSharedCache() : deps.cache
  // Token results are saved apart from public ones, per mode and per token owner; with no known owner, not at all.
  const scope: ResultScope = authenticated ? { mode: includePrivate ? 'boost-private' : 'boost', viewer } : { mode: 'public' }
  const results = options.forPublicShare || (authenticated && !viewer) ? null : (shared?.results ?? null)
  const progress = new ProgressTracker(options.onProgress, { boost: signedInStats })
  progress.start()

  const saved = await results?.get(login, year, scope).catch(() => undefined)
  const stored = saved && isRetained(saved.storedAt, now) ? saved : undefined
  if (stored && !options.refresh && assessFreshness({ year, through: stored.data.through, storedAt: stored.storedAt }, now).usable) {
    progress.complete()
    return stored.data
  }

  const client = new GitHubClient({
    token: options.token,
    signal,
    fetch: deps.fetch,
    sleep: deps.sleep,
    now: deps.clock,
    coordinator: options.coordinator,
    // ETag responses are only ever shared for token-less requests (the client enforces this too).
    cache: authenticated ? null : shared?.http,
    onWait: (notice) => progress.wait(notice),
  })

  const warnings: string[] = []
  let rateLimited = false

  try {
    // Token runs try the one-query GraphQL bundle; REST stays the fallback and the source of user-facing errors.
    const bundle = authenticated ? await fetchAccountBundle(client, login).catch(unlessFatal) : null
    const profile = bundle?.profile ?? (await fetchProfile(client, login))
    progress.finish('profile')

    const ctx = makeContext(client, profile.login, year, span, {
      warn: (message) => {
        if (!warnings.includes(message)) warnings.push(message)
      },
      noteRateLimited: () => {
        rateLimited = true
      },
      publicOnly: authenticated && !includePrivate,
      graphqlSearch: authenticated,
      viewer,
    })
    const tracked = <T>(step: string, work: Promise<T>): Promise<T> =>
      work.then((value) => {
        progress.finish(step)
        return value
      })

    // Search work goes first and in priority order: it is serial and throttled, everything else runs beside it.
    const commitsWork = tracked('commits', collectCommits(ctx, 'commits', (search) => progress.updateCommitSearch(search)))
    const prsWork = tracked('prs', collectPullRequests(ctx))
    const issuesWork = tracked('issues', collectIssues(ctx))
    const reviewsWork = tracked('reviews', collectReviews(ctx))
    const copilotWork = tracked('copilot', collectCopilot(ctx))
    const communityWork = tracked('community', collectCommunity(ctx))

    // Per-year totals need GraphQL, so only a token run can chart "Your years on GitHub".
    const historyWork = signedInStats
      ? tracked(
          'history',
          attempt(ctx, 'your contribution history', () => fetchYearHistory(ctx, profile.createdAt)),
        )
      : Promise.resolve(null)
    const boostWork: Promise<RawBoost | null> = signedInStats
      ? tracked('boost', attempt(ctx, 'your exact numbers', () => collectBoost(ctx)))
      : Promise.resolve(null)
    const reposListWork = attempt(ctx, 'your repositories', () => (bundle ? bundle.repos() : fetchRepos(client, profile.login)))
    const orgsWork = attempt(ctx, 'your organizations', () => fetchOrgs(client, profile.login))
    const reposWork = tracked(
      'repos',
      Promise.all([reposListWork, orgsWork, fetchCollaboratorStars(ctx)]).then(async ([listed, orgs, collaboratorStars]) => ({
        listed,
        orgs,
        collaboratorStars,
        newRepos: await countNewRepos(ctx, listed),
      })),
    )
    const starsWork = tracked('stars', bundle ? bundle.starsGiven(ctx) : fetchStarsGiven(ctx))
    const repoLanguagesWork = Promise.all([commitsWork, prsWork, issuesWork]).then(async ([commits, prs, issues]) => {
      const samples: CollectedData['samples'] = {
        commits: commits.sample,
        pullRequests: prs.sample,
        issues: issues.sample,
        reviewedThreads: [],
        commentedThreads: [],
      }
      if (samples.commits.length + samples.pullRequests.length + samples.issues.length === 0) {
        const [reviews, community] = await Promise.all([reviewsWork, communityWork])
        samples.reviewedThreads = reviews.sample
        samples.commentedThreads = community.commented.sample
      }
      return collectRepoLanguages(ctx, samples)
    }).then((languages) => {
      progress.finish('languages')
      return languages
    })

    const apiWork = Promise.all([
      commitsWork,
      prsWork,
      issuesWork,
      reviewsWork,
      copilotWork,
      communityWork,
      historyWork,
      boostWork,
      reposWork,
      starsWork,
      repoLanguagesWork,
    ])
    const readProfileGraph = async (): Promise<ProfileGraph | null> => {
      if (!graphCanCover(span, now.toISOString().slice(0, 10))) return null
      if (signedInStats) {
        const [boost, years] = await Promise.all([boostWork, historyWork])
        if (boost?.calendarDays || years?.calendar) return null
      }
      return attempt(ctx, 'the public contribution graph', () =>
        fetchProfileGraph(deps.fetch ?? fetch, profile.login, span, signal, apiWork),
      )
    }
    const [apiResults, graph] = await Promise.all([apiWork, readProfileGraph()])
    const [commits, prs, issues, reviews, copilot, community, years, boost, repoBundle, starsGiven, repoLanguages] = apiResults
    const history = years?.history ?? null

    if (repoBundle.listed && !repoBundle.listed.complete) {
      ctx.warn(`You have more than ${MAX_LISTED_REPOS} public repositories; repository stats use the ${MAX_LISTED_REPOS} most recently pushed.`)
    }

    const exact = reconcileBoost(boost)
    const signedIn = exact.calendar ?? years?.calendar
    const previousYearTotal = signedIn?.previousYearTotal ?? boost?.previousYearTotal ?? history?.find((entry) => entry.year === year - 1)?.total ?? null
    let calendar: CollectedData['calendar']
    if (signedIn) {
      calendar = { ...signedIn, previousYearTotal }
    } else if (graph) {
      calendar = { days: graph.days, source: 'profile', previousYearTotal }
    } else {
      const observed = [
        ...commits.dates,
        ...prs.sample.map((pr) => pr.createdAt),
        ...issues.sample.map((issue) => issue.createdAt),
      ]
      calendar = { days: fallbackDays(span, observed), source: 'search-fallback', previousYearTotal: null }
    }

    const data: CollectedData = {
      username: profile.login,
      year,
      fetchedAt: now.toISOString(),
      through,
      profile,
      orgs: repoBundle.orgs ?? [],
      repos: repoBundle.listed?.repos ?? [],
      repoLanguages,
      calendar,
      counts: {
        commits: commits.counted,
        pullRequests: prs.opened,
        pullRequestsMerged: prs.merged,
        issuesOpened: issues.opened,
        issuesClosed: issues.closed,
        reviews: reviews.counted,
        commentedThreads: community.commented.counted,
        ossPullRequests: community.oss,
        newRepos: repoBundle.newRepos,
      },
      collaboratorStars: repoBundle.collaboratorStars,
      starsGiven,
      activityComplete: [
        { count: commits.counted, read: commits.sample.length },
        { count: prs.opened, read: prs.sample.length },
        { count: issues.opened, read: issues.sample.length },
      ].every(({ count, read }) => count.ok && !count.incomplete && count.total === read),
      samples: {
        pullRequests: prs.sample,
        issues: issues.sample,
        commits: commits.sample,
        commentedThreads: community.commented.sample,
        reviewedThreads: reviews.sample,
      },
      copilot,
      boost: exact.boost,
      history,
      warnings,
      rateLimit: client.rateLimit(),
    }

    if (rateLimited && stored && degradedStats(data) > degradedStats(stored.data)) {
      progress.complete()
      return staleResult(stored)
    }
    if (results && !rateLimited && degradedStats(data) === 0 && (!authenticated || data.activityComplete)) {
      await results.set(data, now.getTime(), scope).catch(() => undefined)
    }
    options.onFresh?.()
    progress.complete()
    return data
  } catch (error) {
    if (error instanceof RateLimitError && stored) {
      progress.complete()
      return staleResult(stored)
    }
    throw error
  }
}
