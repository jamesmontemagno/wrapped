import { describe, expect, it, vi } from 'vitest'
import { createWrappedCache, type WrappedCache } from './cache.ts'
import { collectAll, type CollectDeps } from './collect.ts'
import { GitHubRequestCoordinator } from './client.ts'
import {
  AbortedError,
  InvalidTokenError,
  InvalidYearError,
  RateLimitError,
  UnsupportedAccountError,
  UserNotFoundError,
} from './errors.ts'
import type { CollectedData, CollectOptions, CollectProgress, Counted } from './types.ts'
import {
  createFakeClock,
  createMockGitHub,
  jsonResponse,
  searchBody,
  USERNAME,
  type MockGitHub,
  type MockOptions,
  type RecordedCall,
} from './__fixtures__/mockGitHub.ts'
import repoFixtures from './__fixtures__/repos.json'
import { createBoostFake, DEFAULT_EXPECTED, type BoostFakeOptions } from './__fixtures__/boostGraphql.ts'
import { profileGraphBody } from './__fixtures__/profileGraph.ts'

const NOW = '2026-03-12T12:00:00Z'
const query = (call: RecordedCall) => call.url.searchParams.get('q') ?? ''
const unprocessable = () => jsonResponse({ message: 'Validation Failed' }, { status: 422 })

interface RunOptions {
  options?: Partial<CollectOptions>
  mock?: MockOptions
  deps?: CollectDeps
  start?: string
}

function setup({ options, mock, deps, start = NOW }: RunOptions = {}) {
  const clock = createFakeClock(start)
  const github = createMockGitHub({ clock: clock.now, ...mock })
  const progress: CollectProgress[] = []
  const collect = (override: Partial<CollectOptions> = {}) =>
    collectAll(
      {
        username: USERNAME,
        year: 2025,
        now: new Date(start),
        onProgress: (p) => progress.push(p),
        ...options,
        ...override,
      },
      { fetch: github.fetch, cache: null, sleep: clock.sleep, clock: clock.now, ...deps },
    )
  return { github, clock, progress, collect }
}

/** `setup` plus a synthetic GraphQL/billing fake that answers the Boost calls; everything else hits the REST mock. */
function setupBoost(fakeOptions: BoostFakeOptions = {}, run: RunOptions = {}) {
  const fake = createBoostFake(fakeOptions)
  const wrapped = setup({
    ...run,
    deps: {
      ...run.deps,
      fetch: (async (input, init) => (await fake.handle(input, init)) ?? wrapped.github.fetch(input, init)) as typeof fetch,
    },
  })
  return { ...wrapped, fake }
}

const commitSearches = (github: MockGitHub) =>
  github.calls.filter((call) => call.url.pathname === '/search/commits' && !query(call).includes('Co-authored-by'))

/** Responds 422 to every search whose query matches, so exactly one stat degrades. */
const failQueries = (when: (q: string) => boolean): MockOptions['respond'] => (call) =>
  call.url.pathname.startsWith('/search/') && when(query(call)) ? unprocessable() : undefined

describe('collectAll: happy path', () => {
  it('assembles the full CollectedData for a past year', async () => {
    const { collect, github } = setup()
    const data = await collect()

    expect(data).toMatchObject({
      username: 'MonaLisa',
      year: 2025,
      through: '2025-12-31',
      fetchedAt: NOW.replace('Z', '.000Z'),
      boost: null,
      warnings: [],
    })
    expect(data.profile).toMatchObject({ login: 'MonaLisa', id: 583231, type: 'User', followers: 120, publicRepos: 3 })
    expect(data.orgs.map((org) => org.login)).toEqual(['github', 'octo-org'])
    expect(data.repos).toHaveLength(3)
    expect(data.repos.find((repo) => repo.fullName === 'MonaLisa/forked-thing')?.fork).toBe(true)

    expect(data.counts).toEqual({
      commits: { total: 2, ok: true, incomplete: false },
      pullRequests: { total: 28, ok: true, incomplete: false },
      pullRequestsMerged: { total: 4, ok: true, incomplete: false },
      issuesOpened: { total: 6, ok: true, incomplete: false },
      issuesClosed: { total: 2, ok: true, incomplete: false },
      reviews: { total: 12, ok: true, incomplete: false },
      commentedThreads: { total: 12, ok: true, incomplete: false },
      ossPullRequests: { total: 5, ok: true, incomplete: false },
      newRepos: { total: 1, ok: true, incomplete: false },
    })
    expect(data.collaboratorStars).toEqual({ total: 123, ok: true, incomplete: false })
    expect(data.starsGiven).toEqual({ total: 3, ok: true, incomplete: false })
    expect(data.copilot).toMatchObject({
      codingAgentPrs: { total: 4, ok: true },
      codingAgentPrsMerged: { total: 3, ok: true },
      reviewedByCopilot: { total: 2, ok: true },
      coAuthoredCommits: { total: 1, ok: true },
    })
    expect(data.copilot.codingAgentSample).toHaveLength(1)

    expect(data.samples.pullRequests.map((pr) => pr.number)).toEqual([12, 31])
    expect(data.samples.pullRequests[0]).toMatchObject({
      repo: 'MonaLisa/wrapped-demo',
      mergedAt: '2025-03-10T14:30:00Z',
      state: 'closed',
      author: 'MonaLisa',
    })
    expect(data.samples.pullRequests[1].mergedAt).toBeNull()
    expect(data.samples.issues).toHaveLength(1)
    expect(data.samples.reviewedThreads.map((thread) => thread.kind)).toEqual(['issue', 'pr'])
    expect(data.samples.commentedThreads[0]).toMatchObject({ author: 'hubot', comments: 87, repo: 'octo-org/platform' })

    // 19 Search calls, 5 base core calls, and at most 8 language breakdowns.
    expect(github.searches()).toHaveLength(19)
    const languageCalls = github.calls.filter((call) => call.url.pathname.endsWith('/languages'))
    expect(languageCalls.length).toBeLessThanOrEqual(8)
    expect(Object.keys(data.repoLanguages ?? {})).toHaveLength(languageCalls.length)
    expect(github.apiCalls()).toHaveLength(24 + languageCalls.length)
    expect(data.rateLimit.requestsMade).toBe(24 + languageCalls.length)
    expect(data.rateLimit.search).toBeDefined()
    expect(data.rateLimit.limit).toBe(60)
  })

  it('uses byte-level language data from active repos and degrades cleanly when unavailable', async () => {
    const { collect } = setup({
      mock: {
        respond: (call) =>
          call.url.pathname.endsWith('/languages') ? jsonResponse({}, { status: 500 }) : undefined,
      },
    })

    const data = await collect()

    expect(data.repoLanguages).toEqual({})
    expect(data.warnings).toContain(
      "Couldn't get language breakdowns for your most active repositories: GitHub answered with HTTP 500.",
    )
  })

  it('keeps the commit author-date UTC offset exactly as GitHub returns it', async () => {
    const { collect } = setup()
    const { samples } = await collect()
    expect(samples.commits.map((commit) => commit.authoredAt)).toEqual([
      '2025-03-11T23:15:00.000-07:00',
      '2025-01-02T06:30:00.000+09:00',
    ])
    expect(samples.commits[0].authoredAt.slice(11, 13)).toBe('23')
    expect(samples.commits[0]).toMatchObject({ repo: 'MonaLisa/wrapped-demo', sha: expect.stringMatching(/^a1b2c3/) })
  })

  it('searches the commit year in four chunks that tile the year exactly', async () => {
    const { collect, github } = setup()
    await collect()
    const ranges = commitSearches(github).map((call) => /author-date:(\S+)/.exec(query(call))?.[1])
    expect(ranges).toHaveLength(4)
    expect(ranges[0]?.startsWith('2025-01-01..')).toBe(true)
    expect(ranges.at(-1)?.endsWith('..2025-12-31')).toBe(true)
  })

  it('treats an @-prefixed username as the username', async () => {
    const { collect } = setup()
    await expect(collect({ username: ' @MonaLisa ' })).resolves.toMatchObject({ username: 'MonaLisa' })
  })
})

describe('collectAll: distinct commits', () => {
  const hit = (index: number, repo = 'demo') => ({
    sha: index.toString(16).padStart(40, '0'),
    repository: { full_name: `octo-org/${repo}` },
    commit: { author: { date: '2025-01-07T12:00:00Z' }, message: 'Add widget' },
  })

  it('counts a SHA only once across repositories and pages, including the calendar and Copilot sample', async () => {
    const hits = Array.from({ length: 904 }, (_, i) => hit(i % 261, `copy-${Math.floor(i / 261)}`))
    const { collect, github, progress } = setup({ mock: { respond: (call) => {
      if (call.url.pathname !== '/search/commits') return undefined
      if (query(call).includes('Co-authored-by')) return jsonResponse(searchBody(2, [hit(1), hit(1, 'mirror')]))
      if (!query(call).includes('author-date:2025-01-01')) return jsonResponse(searchBody(0))
      const page = Number(call.url.searchParams.get('page'))
      return jsonResponse(searchBody(hits.length, hits.slice((page - 1) * 100, page * 100)))
    } } })
    const data = await collect()
    expect(commitSearches(github)).toHaveLength(13)
    const live = progress.map((entry) => entry.commitSearch)
    expect(live).toContainEqual({ checked: 100, totalMatches: null, distinct: 100, state: 'counting' })
    expect(live).toContainEqual({ checked: 300, totalMatches: 904, distinct: 261, state: 'counting' })
    expect(live).toContainEqual({ checked: 400, totalMatches: 904, distinct: 261, state: 'counting' })
    expect(live.at(-1)).toEqual({ checked: 904, totalMatches: 904, distinct: 261, state: 'complete' })
    expect(data.counts.commits).toEqual({ total: 261, ok: true, incomplete: false })
    expect(data.samples.commits).toHaveLength(261)
    expect(data.calendar.days[6].count).toBe(261)
    expect(data.copilot.coAuthoredCommits).toEqual({ total: 1, ok: true, incomplete: false })
  })

  it.each(['cap', 'failed page', 'incomplete', 'overlap'])('keeps only observed SHAs on a %s', async (problem) => {
    const { collect, github, progress } = setup({ mock: { respond: (call) => {
      if (call.url.pathname !== '/search/commits' || query(call).includes('Co-authored-by')) return undefined
      if (!query(call).includes('author-date:2025-01-01')) return jsonResponse(searchBody(0))
      const page = Number(call.url.searchParams.get('page'))
      if (problem === 'failed page' && page === 2) return unprocessable()
      const first = problem === 'overlap' ? 0 : (page - 1) * 100
      return jsonResponse(searchBody(problem === 'cap' ? 2000 : 200, Array.from({ length: 100 }, (_, i) => hit(first + i)), problem === 'incomplete'))
    } } })
    const data = await collect()
    const total = problem === 'cap' ? 1000 : problem === 'incomplete' ? 200 : 100
    expect(data.counts.commits).toEqual({ total, ok: true, incomplete: true })
    expect(progress.at(-1)?.commitSearch).toMatchObject({ distinct: total, state: 'partial' })
    if (problem === 'incomplete') expect(progress.at(-1)?.commitSearch?.totalMatches).toBeNull()
    expect(data.samples.commits).toHaveLength(Math.min(300, total))
    expect(data.calendar.days[6].count).toBe(total)
    expect(commitSearches(github).every((call) => Number(call.url.searchParams.get('page')) <= 10)).toBe(true)
  })
})

describe('collectAll: date range', () => {
  it('stops at today (UTC) for the current year', async () => {
    const { collect, github } = setup()
    const data = await collect({ year: 2026 })

    expect(data.through).toBe('2026-03-12')
    expect(data.calendar.days).toHaveLength(31 + 28 + 12)
    expect(data.calendar.days.at(0)?.date).toBe('2026-01-01')
    expect(data.calendar.days.at(-1)?.date).toBe('2026-03-12')
    // A 71-day span only needs two commit chunks.
    expect(commitSearches(github)).toHaveLength(2)
    expect(github.searches().every((call) => !query(call).includes('2026-12-31'))).toBe(true)
    expect(github.searches('created:2026-01-01..2026-03-12').length).toBeGreaterThan(0)
  })

  it('covers the whole year for past years, including leap years', async () => {
    const { collect } = setup()
    const data = await collect({ year: 2024 })
    expect(data.through).toBe('2024-12-31')
    expect(data.calendar.days).toHaveLength(366)
  })

  it('rejects years GitHub could not have', async () => {
    const { collect, github } = setup()
    await expect(collect({ year: 2007 })).rejects.toBeInstanceOf(InvalidYearError)
    await expect(collect({ year: 2027 })).rejects.toBeInstanceOf(InvalidYearError)
    expect(github.calls).toHaveLength(0)
  })
})

describe('collectAll: calendar', () => {
  it('only talks to api.github.com for past years, and says the anonymous calendar is estimated', async () => {
    const { collect, github } = setup()
    const { calendar, warnings, history } = await collect()

    expect(github.calls.every((call) => call.url.hostname === 'api.github.com')).toBe(true)
    expect(calendar.source).toBe('search-fallback')
    expect(calendar.previousYearTotal).toBeNull()
    expect(history).toBeNull()
    expect(calendar.days).toHaveLength(365)
    expect(warnings).toEqual([])
  })

  it('rebuilds the default calendar from real dated events, nothing invented', async () => {
    const { collect } = setup()
    const { calendar } = await collect()

    const active = calendar.days.filter((day) => day.count > 0)
    // Two commits, two PRs, and one issue: nothing invented, nothing spread out.
    expect(active.map((day) => [day.date, day.count])).toEqual([
      ['2025-01-01', 1],
      ['2025-03-10', 1],
      ['2025-03-12', 1],
      ['2025-04-02', 1],
      ['2025-08-01', 1],
    ])
    expect(active.every((day) => day.level >= 1 && day.level <= 4)).toBe(true)
    expect(calendar.days.filter((day) => day.count === 0).every((day) => day.level === 0)).toBe(true)
  })

  it('falls back to the public graph without a token if the signed-in calendar is incomplete', async () => {
    const profileGraph = profileGraphBody('2026-03-12', { '2025-12-30': 500, '2026-01-05': 40, '2026-03-12': 2 })
    const { collect, github } = setupBoost({
      viewer: 'other-person',
      respond: ({ document }) => document === 'calendar'
        ? jsonResponse({ data: { user: { y2026: { contributionCalendar: { totalContributions: 0, weeks: [] } } } } })
        : undefined,
    }, { options: { year: 2026 }, mock: { graphql: true, profileGraph } })
    const { calendar } = await collect({ token: 'ghp_profile_secret', viewer: 'other-person' })

    expect(calendar.source).toBe('profile')
    expect(calendar.days).toHaveLength(71)
    expect(calendar.days.reduce((sum, day) => sum + day.count, 0)).toBe(42)
    const graphCalls = github.calls.filter((call) => call.url.hostname === 'github.com')
    // The profile's own login, not what was typed.
    expect(graphCalls.map((call) => call.url.href)).toEqual(['https://github.com/MonaLisa.contribs'])
    expect(graphCalls[0].headers.has('authorization')).toBe(false)
  })

  it.each([USERNAME, 'other-person'])('prefers the signed-in calendar for %s without enabling private details', async (viewer) => {
    const profileGraph = profileGraphBody('2026-03-12', { '2025-12-31': 500, '2026-03-12': 42 })
    const run = { options: { year: 2026 }, mock: { graphql: true, profileGraph } }
    const anonymous = await setup(run).collect()
    const { collect, github, fake } = setupBoost({ viewer, previousYearTotal: 100, yearTotals: { 2025: 100 }, dayCount: () => 1 }, run)
    const signed = await collect({ token: 'test', viewer })

    expect(anonymous.calendar.source).toBe('profile')
    expect(anonymous.calendar.days.at(-1)?.count).toBe(42)
    expect(signed.calendar).toMatchObject({ source: 'graphql', previousYearTotal: 100 })
    expect(signed.calendar.days).toHaveLength(71)
    expect(signed.calendar.days.at(-1)).toEqual({ date: '2026-03-12', count: 1, level: 1 })
    expect(github.calls.some((call) => call.url.hostname === 'github.com')).toBe(false)
    expect(fake.ofDocument('private')).toHaveLength(0)
    if (viewer === USERNAME) {
      expect(signed.boost?.includesPrivate).toBe(false)
    } else {
      expect(signed.boost).toBeNull()
      expect(fake.ofDocument('calendar')).toHaveLength(1)
      expect(fake.requests.every((r) => r.document === 'calendar' || r.document === 'history')).toBe(true)
    }
  })

  it('retains the selected calendar and previous year if a long account history times out', async () => {
    const { collect } = setupBoost({
      viewer: 'other-person',
      yearTotals: { 2025: 1500 },
      respond: ({ document }) => document === 'history' ? jsonResponse({}, { status: 502 }) : undefined,
    })
    const data = await collect({ year: 2026, token: 'test', viewer: 'other-person' })
    expect(data.calendar).toMatchObject({ source: 'graphql', previousYearTotal: 1500 })
    expect(data.history).toBeNull()
    expect(data.warnings.join(' ')).toContain('earlier contribution history')
  })

  it('never publishes the viewer calendar or reuses its cache for a public snapshot', async () => {
    const cache = createWrappedCache({ indexedDB: null })
    const profileGraph = profileGraphBody('2026-03-12', { '2026-03-12': 42 })
    const run = { options: { year: 2026, token: 'test', viewer: USERNAME }, mock: { graphql: true, profileGraph }, deps: { cache } }
    const signedIn = await setupBoost({}, run).collect()
    expect(signedIn.calendar.source).toBe('graphql')
    const { collect, fake, github } = setupBoost({}, run)
    const snapshot = await collect({ forPublicShare: true, includePrivate: true })
    expect(snapshot.calendar.source).toBe('profile')
    expect(snapshot.calendar.days.at(-1)?.count).toBe(42)
    expect(snapshot.history).toBeNull()
    expect(snapshot.boost).toBeNull()
    expect(fake.requests).toEqual([])
    expect(github.searches().every((call) => query(call).includes('is:public'))).toBe(true)
    expect((await collect()).calendar).toEqual(signedIn.calendar)
  })

  it('starts the graph in parallel and accepts a late result up to ten seconds after the other requests finish', async () => {
    vi.useFakeTimers()
    try {
      const { collect, github } = setup({
        mock: {
          respond: ({ url }) => {
            if (url.pathname.endsWith('/starred')) return new Promise((resolve) => setTimeout(() => resolve(jsonResponse([])), 12_000))
            if (url.hostname === 'github.com') {
              const graph = profileGraphBody('2026-03-12', { '2026-03-12': 42 })
              return new Promise((resolve) => setTimeout(() => resolve(jsonResponse(graph)), 21_000))
            }
          },
        },
      })
      const pending = collect({ year: 2026 })
      await vi.advanceTimersByTimeAsync(0)
      expect(github.calls.some((call) => call.url.hostname === 'github.com')).toBe(true)
      await vi.advanceTimersByTimeAsync(21_000)
      const { calendar } = await pending
      expect(calendar.source).toBe('profile')
      expect(calendar.days.at(-1)?.count).toBe(42)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the signed-in calendar for private reports without waiting for a public graph', async () => {
    const profileGraph = profileGraphBody('2026-03-12', { '2026-03-12': 42 })
    const { collect, github } = setupBoost({ viewer: USERNAME }, { mock: { graphql: true, profileGraph } })
    const data = await collect({ year: 2026, token: 'test', viewer: USERNAME, includePrivate: true })

    expect(data.calendar.source).toBe('graphql')
    expect(github.calls.some((call) => call.url.hostname === 'github.com')).toBe(false)
  })

  it('uses the search estimate when neither the signed-in nor public calendar is complete', async () => {
    const { collect } = setupBoost({
      viewer: USERNAME,
      respond: ({ document }) => document === 'summary' ? unprocessable() : undefined,
    }, { mock: { profileGraph: profileGraphBody('2026-03-11') } })
    const data = await collect({ year: 2026, token: 'test', viewer: USERNAME })
    expect(data.calendar.source).toBe('search-fallback')
    expect(data.calendar.days.at(-1)?.date).toBe('2026-03-12')
  })

  it('keeps the estimate when the profile graph cannot be read', async () => {
    const { collect, github } = setup({ options: { year: 2026 } })
    const { calendar, warnings } = await collect()

    expect(github.calls.some((call) => call.url.hostname === 'github.com')).toBe(true)
    expect(calendar.source).toBe('search-fallback')
    expect(warnings).toEqual([])
  })
})

describe('collectAll: fatal problems', () => {
  it('fails fast with UserNotFoundError and spends a single request', async () => {
    const { collect, github } = setup()
    await expect(collect({ username: 'nobody' })).rejects.toBeInstanceOf(UserNotFoundError)
    expect(github.calls).toHaveLength(1)
  })

  it('rejects malformed usernames without any request', async () => {
    const { collect, github } = setup()
    await expect(collect({ username: 'not a user!' })).rejects.toBeInstanceOf(UserNotFoundError)
    await expect(collect({ username: '' })).rejects.toBeInstanceOf(UserNotFoundError)
    expect(github.calls).toHaveLength(0)
  })

  it('rejects organization accounts with UnsupportedAccountError', async () => {
    const { collect, github } = setup()
    const failure = await collect({ username: 'github' }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(UnsupportedAccountError)
    expect(failure).toMatchObject({ accountType: 'Organization' })
    expect(github.searches()).toHaveLength(0)
  })

  it('rejects with InvalidTokenError when GitHub refuses the token', async () => {
    const { collect } = setup({ mock: { respond: () => jsonResponse({ message: 'Bad credentials' }, { status: 401 }) } })
    await expect(collect({ token: 'ghp_bad' })).rejects.toBeInstanceOf(InvalidTokenError)
  })

  it('rejects with RateLimitError when the limit hits before anything was fetched', async () => {
    const { collect } = setup({ mock: { coreLimit: 0 } })
    await expect(collect()).rejects.toBeInstanceOf(RateLimitError)
  })

  it('rejects with AbortedError for an already-aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    const { collect, github } = setup()
    await expect(collect({ signal: controller.signal })).rejects.toBeInstanceOf(AbortedError)
    expect(github.calls).toHaveLength(0)
  })

  it('rejects with AbortedError when cancelled mid-run', async () => {
    const controller = new AbortController()
    const { collect } = setup({
      mock: {
        respond: (call) => {
          if (call.url.pathname.startsWith('/search/')) controller.abort()
          return undefined
        },
      },
    })
    await expect(collect({ signal: controller.signal })).rejects.toBeInstanceOf(AbortedError)
  })
})

describe('collectAll: graceful degradation', () => {
  const cases: { stat: string; when: (q: string) => boolean; pick: (data: CollectedData) => Counted; warning: string }[] = [
    { stat: 'commits', when: (q) => q.includes('author-date:') && !q.includes('Co-authored-by'), pick: (d) => d.counts.commits, warning: 'your commits' },
    { stat: 'pull requests', when: (q) => q.includes('type:pr author:MonaLisa created:'), pick: (d) => d.counts.pullRequests, warning: 'your pull requests' },
    { stat: 'merged pull requests', when: (q) => q.includes('type:pr author:MonaLisa is:merged'), pick: (d) => d.counts.pullRequestsMerged, warning: 'your merged pull requests' },
    { stat: 'issues opened', when: (q) => q.includes('type:issue author:MonaLisa created:'), pick: (d) => d.counts.issuesOpened, warning: 'your issues' },
    { stat: 'issues closed', when: (q) => q.includes('closed:'), pick: (d) => d.counts.issuesClosed, warning: 'your closed issues' },
    { stat: 'reviews', when: (q) => q.includes('reviewed-by:MonaLisa'), pick: (d) => d.counts.reviews, warning: 'your reviews' },
    { stat: 'commented threads', when: (q) => q.includes('commenter:'), pick: (d) => d.counts.commentedThreads, warning: 'the threads you commented on' },
    { stat: 'open-source pull requests', when: (q) => q.includes('-user:MonaLisa'), pick: (d) => d.counts.ossPullRequests, warning: 'your open-source pull requests' },
  ]

  it.each(cases)('marks $stat as unavailable without rejecting', async ({ when, pick, warning }) => {
    const { collect } = setup({ mock: { respond: failQueries(when) } })
    const data = await collect()

    expect(pick(data)).toEqual({ total: 0, ok: false, incomplete: false })
    expect(data.warnings.filter((entry) => entry.includes(warning))).toHaveLength(1)
    const others = Object.values(data.counts).filter((counted) => counted !== pick(data))
    expect(others.every((counted) => counted.ok)).toBe(true)
    expect(data.calendar.source).toBe('search-fallback')
  })

  it('keeps a partial commit total and flags it incomplete when only some chunks fail', async () => {
    let seen = 0
    const { collect } = setup({
      mock: {
        respond: (call) =>
          call.url.pathname === '/search/commits' && !query(call).includes('Co-authored-by') && ++seen === 2
            ? unprocessable()
            : undefined,
      },
    })
    const data = await collect()
    expect(data.counts.commits).toEqual({ total: 2, ok: true, incomplete: true })
    expect(data.warnings.some((warning) => warning.startsWith('Only part of your commits'))).toBe(true)
  })

  it('carries over the incomplete_results flag from GitHub', async () => {
    const { collect } = setup({
      mock: {
        respond: (call) =>
          query(call).includes('commenter:')
            ? jsonResponse({ total_count: 1500, incomplete_results: true, items: [] })
            : undefined,
      },
    })
    const data = await collect()
    expect(data.counts.commentedThreads).toEqual({ total: 1500, ok: true, incomplete: true })
  })

  it('counts only public member repos once across pages and never adds them to the owned list', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({ full_name: `org/repo-${i}`, private: false, stargazers_count: 1 }))
    const second = [
      { full_name: 'ORG/Repo-99', private: false, stargazers_count: 1 },
      { full_name: 'other/project', private: false, stargazers_count: 7 },
      { full_name: 'monalisa/own', private: false, stargazers_count: 999 },
      { full_name: 'org/secret', private: true, stargazers_count: 999 },
    ]
    const { collect } = setup({ mock: { respond: ({ url }) => url.searchParams.get('type') === 'member'
      ? jsonResponse(url.searchParams.get('page') === '1' ? first : second) : undefined } })
    const data = await collect()
    expect(data.collaboratorStars).toEqual({ total: 107, ok: true, incomplete: false })
    expect(data.repos).toHaveLength(3)
    expect(data.counts.newRepos.total).toBe(1)
    expect(JSON.stringify(data)).not.toContain('org/secret')
  })

  it.each([1, 2])('distinguishes missing and partial collaborator stars if page %i fails', async (failedPage) => {
    const page = Array.from({ length: 100 }, (_, i) => ({ full_name: `org/repo-${i}`, private: false, stargazers_count: 2 }))
    const { collect } = setup({ mock: { respond: ({ url }) => {
      if (url.searchParams.get('type') !== 'member') return undefined
      return Number(url.searchParams.get('page')) === failedPage ? unprocessable() : jsonResponse(page)
    } } })
    const data = await collect()
    expect(data.collaboratorStars).toEqual(failedPage === 1
      ? { total: 0, ok: false, incomplete: false }
      : { total: 200, ok: true, incomplete: true })
    expect(data.warnings.join(' ')).toContain('repositories you collaborate on')
    expect(data.repos).toHaveLength(3)
  })

  it('degrades starsGiven when the starred list cannot be read', async () => {
    const { collect } = setup({
      mock: { respond: (call) => (call.url.pathname.endsWith('/starred') ? jsonResponse({}, { status: 500 }) : undefined) },
    })
    const data = await collect()
    expect(data.starsGiven).toEqual({ total: 0, ok: false, incomplete: false })
    expect(data.warnings.some((warning) => warning.includes('you starred'))).toBe(true)
  })

  it('counts new repositories with a search when the repository list failed', async () => {
    const { collect } = setup({
      mock: { respond: (call) => (call.url.pathname.endsWith('/repos') ? jsonResponse({}, { status: 500 }) : undefined) },
    })
    const data = await collect()
    expect(data.repos).toEqual([])
    expect(data.counts.newRepos).toEqual({ total: 4, ok: true, incomplete: false })
    expect(data.warnings.some((warning) => warning.includes('your repositories'))).toBe(true)
  })

  it('warns when the account has more repositories than we list', async () => {
    const template = repoFixtures[0]
    const page = Array.from({ length: 100 }, (_, index) => ({ ...template, full_name: `MonaLisa/repo-${index}` }))
    const { collect } = setup({
      mock: { respond: (call) => (call.url.pathname.endsWith('/repos') ? jsonResponse(page) : undefined) },
    })
    const data = await collect()
    expect(data.repos).toHaveLength(200)
    expect(data.warnings.some((warning) => warning.includes('more than 200 public repositories'))).toBe(true)
  })

  it('degrades every Copilot signal instead of throwing', async () => {
    const { collect } = setup({
      mock: { respond: failQueries((q) => q.includes('app/copilot-') || q.includes('Co-authored-by: Copilot')) },
    })
    const data = await collect()

    const failed = { total: 0, ok: false, incomplete: false }
    expect(data.copilot).toEqual({
      codingAgentPrs: failed,
      codingAgentPrsMerged: failed,
      codingAgentSample: [],
      reviewedByCopilot: failed,
      coAuthoredCommits: failed,
    })
    expect(data.counts.commits.ok).toBe(true)
    expect(data.warnings.filter((warning) => warning.includes('Copilot'))).toHaveLength(4)
  })

  it('survives network failures on Copilot searches', async () => {
    const { collect } = setup({
      mock: {
        respond: (call) => {
          if (query(call).includes('app/copilot-swe-agent')) throw new TypeError('Failed to fetch')
          return undefined
        },
      },
    })
    const data = await collect()
    expect(data.copilot.codingAgentPrs.ok).toBe(false)
    expect(data.copilot.coAuthoredCommits.ok).toBe(true)
  })

  it('degrades the searches that hit a rate limit it cannot wait out, and still returns data', async () => {
    const { collect, github } = setup({
      mock: {
        respond: (call) =>
          call.url.pathname.startsWith('/search/')
            ? jsonResponse(
                { message: 'API rate limit exceeded' },
                {
                  status: 403,
                  headers: {
                    'x-ratelimit-remaining': '0',
                    'x-ratelimit-limit': '10',
                    'x-ratelimit-reset': String(Math.ceil(Date.parse(NOW) / 1000) + 3600),
                    'x-ratelimit-resource': 'search',
                  },
                },
              )
            : undefined,
      },
    })
    const data = await collect()

    expect(github.searches()).toHaveLength(1)
    expect(Object.values(data.counts).filter((counted) => !counted.ok)).toHaveLength(8)
    expect(data.counts.newRepos.ok).toBe(true)
    expect(data.starsGiven.ok).toBe(true)
    expect(data.calendar.source).toBe('search-fallback')
    expect(data.warnings.some((warning) => warning.includes("rate limit"))).toBe(true)
  })
})

describe('collectAll: Boost', () => {
  const TOKEN = 'ghp_boost_secret_value'

  it('preserves non-owner results while removing discarded Boost requests with a known viewer', async () => {
    const unknown = setupBoost({ viewer: 'other-person' }, { mock: { graphql: true } })
    const before = await unknown.collect({ token: TOKEN })
    const known = setupBoost({ viewer: 'other-person' }, { mock: { graphql: true } })
    const after = await known.collect({ token: TOKEN, viewer: 'other-person' })
    const { rateLimit: _beforeLimit, ...beforeStats } = before
    const { rateLimit: _afterLimit, ...afterStats } = after
    expect(afterStats).toEqual(beforeStats)
    expect(unknown.fake.ofDocument('summary')).toHaveLength(1)
    expect(known.fake.ofDocument('summary')).toHaveLength(0)
    expect(known.fake.requests.every((request) => ['calendar', 'history'].includes(request.document))).toBe(true)
    expect(known.github.searches()).toHaveLength(5)
  })

  it('does not touch GraphQL or billing, and keeps boost null, without a token', async () => {
    const { collect, fake, github } = setupBoost()
    const data = await collect()

    expect(data.boost).toBeNull()
    expect(data.calendar.source).toBe('search-fallback')
    expect(fake.requests).toHaveLength(0)
    expect(github.apiCalls().every((call) => call.url.pathname !== '/graphql')).toBe(true)
    expect(data.warnings).toEqual([])
  })

  it('upgrades a token run with private contributions on to exact counts, private work, and the GraphQL calendar', async () => {
    const { collect, fake } = setupBoost({ viewer: USERNAME, previousYearTotal: 1234 })
    const data = await collect({ token: TOKEN, includePrivate: true })

    expect(data.boost).toMatchObject({
      includesPrivate: true,
      exactCounts: { commits: 50, issues: 6, reviews: 5 },
      privateContributions: DEFAULT_EXPECTED.privateContributions,
      linesAdded: DEFAULT_EXPECTED.linesAdded,
      linesDeleted: DEFAULT_EXPECTED.linesDeleted,
      reactionsReceived: DEFAULT_EXPECTED.reactionsReceived,
      reviewOutcomes: DEFAULT_EXPECTED.reviewOutcomes,
      discussions: DEFAULT_EXPECTED.discussions,
      copilotPremium: { totalRequests: 150 },
    })
    expect(data.calendar.source).toBe('graphql')
    expect(data.boost?.exactCounts?.contributions).toBe(data.calendar.days.reduce((total, day) => total + day.count, 0))
    expect(data.calendar.days).toHaveLength(365)
    expect(data.calendar.days[0].date).toBe('2025-01-01')
    expect(data.calendar.days.at(-1)?.date).toBe('2025-12-31')
    expect(data.calendar.previousYearTotal).toBe(1234)
    // The fixture advertises more PRs and issues than it returns.
    expect(data.activityComplete).toBe(false)
    expect(data.warnings).toEqual([
      'Not all of your pull requests could be loaded; counts and repository activity may be incomplete.',
      'Not all of your issues could be loaded; counts and repository activity may be incomplete.',
    ])

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(fake.requests.every((request) => request.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true)
    const everything = JSON.stringify(data)
    expect(everything).not.toContain(TOKEN)
  })

  it('keeps a token run strictly public by default: no private figures, no private query, public-only searches', async () => {
    const { collect, fake, github } = setupBoost({ viewer: USERNAME, privateReviews: 2, privateIssues: 3 })
    const data = await collect({ token: TOKEN })

    expect(fake.ofDocument('private')).toHaveLength(0)
    expect(JSON.stringify(fake.requests.map((request) => request.variables))).not.toContain('restricted')
    expect(github.searches().length).toBeGreaterThan(0)
    expect(github.searches().every((call) => query(call).split(/\s+/).includes('is:public'))).toBe(true)

    expect(data.boost?.includesPrivate).toBe(false)
    expect(data.boost).not.toHaveProperty('privateContributions')
    expect(data.boost?.exactCounts).toEqual({ contributions: expect.any(Number) })
    // The private repository's pull request never feeds lines changed or the biggest pull request.
    expect(data.boost?.biggestPr?.isPrivate).not.toBe(true)
    expect(data.boost?.linesAdded).toBe(131)
    expect(data.boost?.linesDeleted).toBe(51)
    // Only public reviews count: three of the five are public.
    expect(data.boost?.reviewOutcomes).toEqual({ approved: 3, changesRequested: 0, commented: 0 })
    expect(data.calendar.source).toBe('graphql')
    expect(data.activityComplete).toBe(false)
    expect(data.warnings).toEqual([
      'Not all of your pull requests could be loaded; counts and repository activity may be incomplete.',
      'Not all of your issues could be loaded; counts and repository activity may be incomplete.',
    ])
    expect(JSON.stringify(data)).not.toContain(TOKEN)
  })

  it('counts Boost and the yearly history as two extra progress steps, only for token runs', async () => {
    const pub = setupBoost()
    await pub.collect()
    const authed = setupBoost()
    await authed.collect({ token: TOKEN })

    expect(authed.progress[0].total).toBe(pub.progress[0].total + 2)
    expect(authed.progress.at(-1)).toMatchObject({ done: authed.progress[0].total })
  })

  it('reads "Your years on GitHub" through the token, one aliased year per GraphQL field', async () => {
    const { collect, fake, github } = setupBoost({ viewer: USERNAME, yearTotals: { 2012: 0, 2013: 40, 2024: 321, 2025: 900 } })
    const data = await collect({ token: TOKEN, viewer: USERNAME })

    const requests = fake.ofDocument('history')
    expect(requests.length).toBeGreaterThan(1)
    expect(requests.every((request) => request.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true)
    expect(data.history?.[0]).toEqual({ year: 2013, total: 40 })
    expect(data.history?.at(-1)).toEqual({ year: 2025, total: 900 })
    expect(data.history).toHaveLength(13)
    expect(github.calls.every((call) => call.url.hostname === 'api.github.com')).toBe(true)
  })

  it('never asks for yearly history without a token', async () => {
    const { collect, fake } = setupBoost()
    expect((await collect()).history).toBeNull()
    expect(fake.ofDocument('history')).toHaveLength(0)
  })

  it('keeps going without Boost, and says so, when GraphQL is unavailable', async () => {
    const { collect } = setup()
    const data = await collect({ token: TOKEN })

    expect(data.boost).toBeNull()
    expect(data.calendar.source).toBe('search-fallback')
    expect(data.counts.commits.ok).toBe(true)
    expect(data.warnings.some((warning) => warning.startsWith("Couldn't get"))).toBe(true)
    expect(JSON.stringify(data)).not.toContain(TOKEN)
  })

  it('rejects with InvalidTokenError when only the GraphQL endpoint refuses the token', async () => {
    const { collect } = setupBoost({ respond: () => jsonResponse({ message: 'Bad credentials' }, { status: 401 }) })
    await expect(collect({ token: TOKEN })).rejects.toBeInstanceOf(InvalidTokenError)
  })
})

describe('collectAll: GraphQL fast paths on token runs', () => {
  const TOKEN = 'ghp_fast_path_value'
  const stable = (data: CollectedData) => ({
    profile: data.profile,
    orgs: data.orgs,
    repos: data.repos,
    counts: data.counts,
    copilot: data.copilot,
    samples: data.samples,
    starsGiven: data.starsGiven,
    repoLanguages: data.repoLanguages,
    warnings: data.warnings,
  })

  it('returns the same data as REST while only commit searches still use the Search API', async () => {
    const rest = setupBoost({ viewer: USERNAME })
    const viaRest = await rest.collect({ token: TOKEN })
    const fast = setupBoost({ viewer: USERNAME }, { mock: { graphql: true } })
    const viaGraphql = await fast.collect({ token: TOKEN })

    expect(stable(viaGraphql)).toEqual(stable(viaRest))
    expect(rest.github.searches().length).toBeGreaterThan(15)
    expect(fast.github.searches().map((call) => call.url.pathname)).toEqual(Array(5).fill('/search/commits'))
    expect(viaGraphql.collaboratorStars).toEqual(viaRest.collaboratorStars)
    const restPaths = fast.github.apiCalls().filter((call) => call.url.searchParams.get('type') !== 'member').map((call) => call.url.pathname.toLowerCase())
    expect(restPaths).toContain(`/users/${USERNAME}/orgs`)
    expect(restPaths.filter((path) => path === `/users/${USERNAME}` || /\/(repos|starred|languages)$/.test(path))).toEqual([])
    const graphql = fast.github.calls.filter((call) => call.url.pathname === '/graphql')
    expect(graphql.every((call) => call.headers.get('authorization') === `Bearer ${TOKEN}`)).toBe(true)
    expect(graphql.length).toBeLessThan(rest.github.apiCalls().length - fast.github.apiCalls().length)
  })

  it.each([false, true])('preserves both full results under a shared budget (REST fallback=%s)', async (fallback) => {
    const respond: MockOptions['respond'] = (call) =>
      fallback && call.body?.includes('search(query:')
        ? jsonResponse({ message: 'Not Found' }, { status: 404 })
        : undefined
    const mock = { graphql: true, searchLimit: 30, respond }
    const baseline = setupBoost({ viewer: USERNAME }, { mock })
    const expected = await baseline.collect({ token: TOKEN, viewer: USERNAME })
    const pair = setupBoost({ viewer: USERNAME }, { mock })
    const coordinator = new GitHubRequestCoordinator({ authenticated: true })
    const results = await Promise.all([
      pair.collect({ token: TOKEN, viewer: USERNAME, coordinator }),
      pair.collect({ token: TOKEN, viewer: USERNAME, coordinator }),
    ])
    for (const result of results) {
      expect({ ...result, rateLimit: undefined }).toEqual({ ...expected, rateLimit: undefined })
    }
    expect(pair.github.searches()).toHaveLength(fallback ? 38 : 10)
  })

  it('falls back to REST Search, per batch, when GraphQL search fails', async () => {
    const searchFails: MockOptions['respond'] = (call) =>
      call.body?.includes('search(query:') ? jsonResponse({ message: 'Not Found' }, { status: 404 }) : undefined
    const rest = setupBoost({ viewer: USERNAME })
    const fast = setupBoost({ viewer: USERNAME }, { mock: { graphql: true, respond: searchFails } })

    expect(stable(await fast.collect({ token: TOKEN }))).toEqual(stable(await rest.collect({ token: TOKEN })))
    expect(fast.github.searches('type:issue').length).toBeGreaterThan(0)
  })

  it('leaves private stars out of a strictly public run and counts them when private is on', async () => {
    const mock = { graphql: true, privateStars: ['vitejs/vite'] }
    const strict = await setupBoost({ viewer: USERNAME }, { mock }).collect({ token: TOKEN })
    const withPrivate = await setupBoost({ viewer: USERNAME }, { mock }).collect({ token: TOKEN, includePrivate: true })

    expect(strict.starsGiven).toEqual({ total: 2, ok: true, incomplete: false })
    expect(withPrivate.starsGiven).toEqual({ total: 3, ok: true, incomplete: false })
  })

  it('still reports unknown accounts and organizations through the REST profile', async () => {
    const missing = setup({ mock: { graphql: true } })
    await expect(missing.collect({ token: TOKEN, username: 'nobody-here' })).rejects.toBeInstanceOf(UserNotFoundError)
    const org = setup({ mock: { graphql: true } })
    await expect(org.collect({ token: TOKEN, username: 'github' })).rejects.toBeInstanceOf(UnsupportedAccountError)
  })
})

describe('collectAll: progress', () => {
  it('is monotonic, bounded by total, playful, and ends complete', async () => {
    const { collect, progress } = setup()
    await collect()

    expect(progress.length).toBeGreaterThan(5)
    const total = progress[0].total
    expect(progress.every((entry) => entry.total === total)).toBe(true)
    expect(progress.every((entry) => entry.done >= 0 && entry.done <= entry.total)).toBe(true)
    for (let index = 1; index < progress.length; index++) {
      expect(progress[index].done).toBeGreaterThanOrEqual(progress[index - 1].done)
    }
    expect(progress[0].done).toBe(0)
    expect(progress.at(-1)).toMatchObject({ done: total, total })

    const labels = new Set(progress.map((entry) => entry.label))
    expect(labels).toContain('Finding your profile')
    expect(labels).toContain('Counting your commits')
    expect(progress.map((entry) => entry.step)).toContain('copilot')
  })

  it('reports rate-limit waits through the message line', async () => {
    // Searches are spread over the window; proactive pacing is distinct from an exhausted-budget wait.
    const { collect, progress } = setup()
    await collect()
    const waits = progress.flatMap((entry) => (entry.message ? [entry.message] : []))
    expect(waits.length).toBeGreaterThan(10)
    expect(waits.some((message) => /^Pacing GitHub requests\.\.\. \d+s$/.test(message))).toBe(true)
    expect(waits.every((message) => /^(?:Pacing GitHub requests|Waiting for GitHub's rate limit)\.\.\. \d+s$/.test(message))).toBe(true)
  })

  it('does not let a throwing progress callback break the run', async () => {
    const { collect } = setup({
      options: {
        onProgress: () => {
          throw new Error('UI exploded')
        },
      },
    })
    await expect(collect()).resolves.toMatchObject({ username: 'MonaLisa' })
  })
})

describe('collectAll: result cache', () => {
  const freshCache = (): WrappedCache => createWrappedCache({ indexedDB: null })

  it('serves a fresh cached result without any request, still reporting finished progress', async () => {
    const cache = freshCache()
    const first = setup({ deps: { cache } })
    const original = await first.collect()

    const second = setup({ deps: { cache } })
    const again = await second.collect()
    expect(again).toEqual(original)
    expect(second.github.calls).toHaveLength(0)
    expect(second.progress.at(-1)).toMatchObject({ done: first.progress[0].total, total: first.progress[0].total })
  })

  it('signals only a completed fresh collection, not a browser-cache hit or stale fallback', async () => {
    const cache = freshCache()
    const onFresh = vi.fn()
    await setup({ deps: { cache } }).collect({ onFresh })
    await setup({ deps: { cache } }).collect({ onFresh })
    expect(onFresh).toHaveBeenCalledTimes(1)

    await setup({ deps: { cache }, mock: { coreLimit: 0 }, start: '2026-04-15T12:00:00Z' }).collect({ onFresh })
    expect(onFresh).toHaveBeenCalledTimes(1)
  })

  it('keeps a finished past year for 30 days', async () => {
    const cache = freshCache()
    await setup({ deps: { cache } }).collect()

    const within = setup({ deps: { cache }, start: '2026-04-10T11:00:00Z' })
    await within.collect()
    expect(within.github.calls).toHaveLength(0)

    const after = setup({ deps: { cache }, start: '2026-04-11T13:00:00Z' })
    await after.collect()
    expect(after.github.calls.length).toBeGreaterThan(0)
  })

  it('keeps the current year until the UTC day changes', async () => {
    const cache = freshCache()
    await setup({ deps: { cache }, options: { year: 2026 } }).collect()

    const within = setup({ deps: { cache }, options: { year: 2026 }, start: '2026-03-12T23:30:00Z' })
    await within.collect()
    expect(within.github.calls).toHaveLength(0)

    const after = setup({ deps: { cache }, options: { year: 2026 }, start: '2026-03-13T00:30:00Z' })
    const data = await after.collect()
    expect(after.github.calls.length).toBeGreaterThan(0)
    expect(data.through).toBe('2026-03-13')
  })

  it('fetches again on refresh and saves the new result', async () => {
    const cache = freshCache()
    await setup({ deps: { cache } }).collect()

    const refreshed = setup({ deps: { cache }, start: '2026-03-12T15:00:00Z' })
    const data = await refreshed.collect({ refresh: true })
    expect(refreshed.github.calls.length).toBeGreaterThan(0)
    expect(data.fetchedAt).toBe('2026-03-12T15:00:00.000Z')
    expect((await cache.results.get(USERNAME, 2025))?.data.fetchedAt).toBe('2026-03-12T15:00:00.000Z')
  })

  it('still falls back to the saved result when a refresh hits the rate limit', async () => {
    const cache = freshCache()
    const original = await setup({ deps: { cache } }).collect()
    const limited = setup({ deps: { cache }, mock: { coreLimit: 0 }, start: '2026-03-12T15:00:00Z' })
    const stale = await limited.collect({ refresh: true })
    expect(stale.fetchedAt).toBe(original.fetchedAt)
    expect(stale.warnings.at(-1)).toContain('saved on 2026-03-12')
  })

  it('does not fall back to a result saved more than 90 days ago', async () => {
    const cache = freshCache()
    await setup({ deps: { cache } }).collect()
    const limited = setup({ deps: { cache }, mock: { coreLimit: 0 }, start: '2026-06-12T12:00:00Z' })
    await expect(limited.collect()).rejects.toThrow()
  })

  it('does not reuse a cached result across usernames or years', async () => {
    const cache = freshCache()
    await setup({ deps: { cache } }).collect()
    const otherYear = setup({ deps: { cache } })
    await otherYear.collect({ year: 2024 })
    expect(otherYear.github.calls.length).toBeGreaterThan(0)
  })

  it('does not cache runs that had to degrade', async () => {
    const cache = freshCache()
    await setup({ deps: { cache }, mock: { respond: failQueries((q) => q.includes('commenter:')) } }).collect()
    expect(await cache.results.get(USERNAME, 2025)).toBeUndefined()
  })

  it('saves token runs apart, only for the same token owner and mode, without ETags or the token', async () => {
    const cache = freshCache()
    const publicData = await setup({ deps: { cache } }).collect()
    const authed = setupBoost({}, {
      deps: { cache },
      mock: {
        respond: (call) => /type:(?:pr|issue) author:MonaLisa created:/.test(query(call))
          ? jsonResponse(searchBody(0))
          : undefined,
      },
    })
    const data = await authed.collect({ token: 'ghp_secret_value', viewer: 'MonaLisa' })

    expect(data.activityComplete).toBe(true)
    expect(authed.github.calls.length).toBeGreaterThan(0)
    expect(JSON.stringify(data)).not.toContain('ghp_secret_value')
    expect(authed.github.calls.every((call) => call.headers.get('if-none-match') === null)).toBe(true)
    const apiCalls = authed.github.apiCalls()
    expect(apiCalls.every((call) => call.headers.get('authorization') === 'Bearer ghp_secret_value')).toBe(true)
    expect(authed.fake.requests.length).toBeGreaterThan(0)
    expect(authed.fake.requests.every((request) => request.headers.get('authorization') === 'Bearer ghp_secret_value')).toBe(true)
    expect(data.boost).not.toBeNull()

    const saved = await cache.results.get(USERNAME, 2025, { mode: 'boost', viewer: 'monalisa' })
    expect(saved?.data).toEqual(data)
    expect(JSON.stringify(saved)).not.toContain('ghp_secret_value')
    // The public result is untouched and never replaced by the Boost one.
    expect((await cache.results.get(USERNAME, 2025))?.data).toEqual(publicData)

    const again = setupBoost({}, { deps: { cache } })
    expect(await again.collect({ token: 'ghp_other_value', viewer: 'monalisa' })).toEqual(data)
    expect(again.github.calls).toHaveLength(0)

    const otherOwner = setupBoost({}, { deps: { cache } })
    await otherOwner.collect({ token: 'ghp_other_value', viewer: 'octocat' })
    expect(otherOwner.github.calls.length).toBeGreaterThan(0)

    const withPrivate = setupBoost({}, { deps: { cache } })
    await withPrivate.collect({ token: 'ghp_secret_value', viewer: 'MonaLisa', includePrivate: true })
    expect(withPrivate.github.calls.length).toBeGreaterThan(0)
  })

  it('neither reads nor saves token runs when the token owner is unknown', async () => {
    const cache = freshCache()
    await setupBoost({}, { deps: { cache } }).collect({ token: 'ghp_secret_value', viewer: 'MonaLisa' })
    const unknown = setupBoost({}, { deps: { cache } })
    await unknown.collect({ token: 'ghp_secret_value' })
    expect(unknown.github.calls.length).toBeGreaterThan(0)
    expect(await cache.results.get(USERNAME, 2025, { mode: 'boost' })).toBeUndefined()
  })

  it('does not save a signed-in report when authored activity details are incomplete', async () => {
    const cache = freshCache()
    const data = await setupBoost({}, { deps: { cache } }).collect({ token: 'test', viewer: USERNAME })
    expect(data.activityComplete).toBe(false)
    expect(await cache.results.get(USERNAME, 2025, { mode: 'boost', viewer: USERNAME })).toBeUndefined()
  })

  it('returns the saved result with a warning when GitHub is rate limited on core', async () => {
    const cache = freshCache()
    const original = await setup({ deps: { cache } }).collect()

    const limited = setup({ deps: { cache }, mock: { coreLimit: 0 }, start: '2026-04-15T12:00:00Z' })
    const stale = await limited.collect()

    expect(stale.fetchedAt).toBe(original.fetchedAt)
    expect(stale.counts).toEqual(original.counts)
    expect(stale.warnings.at(-1)).toBe("GitHub's rate limit was reached, so these stats are the ones we saved on 2026-03-12.")
  })

  it('prefers the saved result when a rate limit would have made the fresh one worse', async () => {
    const cache = freshCache()
    const original = await setup({ deps: { cache } }).collect()

    const limited = setup({
      deps: { cache },
      start: '2026-04-15T12:00:00Z',
      mock: {
        respond: (call) =>
          call.url.pathname.startsWith('/search/')
            ? jsonResponse(
                { message: 'API rate limit exceeded' },
                {
                  status: 403,
                  headers: {
                    'x-ratelimit-remaining': '0',
                    'x-ratelimit-reset': String(Math.ceil(Date.parse('2026-04-15T12:00:00Z') / 1000) + 3600),
                    'x-ratelimit-resource': 'search',
                  },
                },
              )
            : undefined,
      },
    })
    const stale = await limited.collect()
    expect(stale.counts).toEqual(original.counts)
    expect(stale.warnings.at(-1)).toContain('saved on 2026-03-12')
  })
})
