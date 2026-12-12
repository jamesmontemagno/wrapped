import { describe, expect, it } from 'vitest'
import { GitHubClient } from '../client.ts'
import { InvalidTokenError } from '../errors.ts'
import { createFakeClock, jsonResponse } from '../__fixtures__/mockGitHub.ts'
import type { CommitSearchProgress } from '../types.ts'
import { computeStats } from '../../stats/compute/index.ts'
import { makeCollectedData } from '../../stats/compute/fixtures.ts'
import { collectCommits, collectIssues, collectPullRequests } from './activity.ts'
import { makeContext } from './context.ts'

interface Activity {
  id: number
  kind: 'commit' | 'pr' | 'issue'
  date: string
  sha?: string
  repo?: string
}

interface Request {
  query: string
  page: number
  graphql: boolean
}

const REPO = 'octocat/busy'
const span = { from: '2025-01-01', to: '2025-12-31' }
const rows = (kind: Activity['kind'], count: number): Activity[] => Array.from({ length: count }, (_, id) => ({
  id, kind, date: new Date(Date.UTC(2025, 1, 2, 0, 0, id)).toISOString(),
}))

function setup(
  activity: Activity[],
  options: { authenticated?: boolean; graphql?: boolean; fail?: (request: Request) => Response | undefined } = {},
) {
  const requests: Request[] = []
  const warnings: string[] = []
  const clock = createFakeClock()
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const body = init?.body ? JSON.parse(String(init.body)) as { variables: Record<string, string | number | null> } : null
    const answer = (query: string, page: number, perPage: number, graphql: boolean) => {
      const request = { query, page, graphql }
      requests.push(request)
      const failure = options.fail?.(request)
      if (failure) return failure
      const date = /(?:author-date|created):(\S+)\.\.(\S+)/.exec(query)
      const from = date ? Date.parse(date[1].length === 10 ? `${date[1]}T00:00:00Z` : date[1]) : 0
      const to = date ? Date.parse(date[2].length === 10 ? `${date[2]}T23:59:59Z` : date[2]) : Infinity
      const kind = query.includes('author-date:') ? 'commit' : query.includes('type:issue') ? 'issue' : 'pr'
      const matches = /is:merged|closed:|Co-authored-by/.test(query) ? [] : activity.filter((item) =>
        item.kind === kind && Date.parse(item.date) >= from && Date.parse(item.date) <= to,
      )
      const items = matches.slice((page - 1) * perPage, Math.min(page * perPage, 1000)).map((item) => {
        const repo = item.repo ?? REPO
        if (graphql) return {
          __typename: kind === 'pr' ? 'PullRequest' : 'Issue',
          number: item.id, title: `Item ${item.id}`, url: `https://github.com/${repo}/issues/${item.id}`,
          createdAt: item.date, closedAt: null, state: 'OPEN', comments: { totalCount: 0 },
          author: { login: 'octocat', avatarUrl: '' }, repository: { nameWithOwner: repo },
        }
        return kind === 'commit' ? {
          sha: item.sha ?? `sha-${item.id}`, commit: { author: { date: item.date }, message: `Commit ${item.id}` },
          repository: { full_name: repo },
        } : {
          number: item.id, title: `Item ${item.id}`, html_url: `https://github.com/${repo}/issues/${item.id}`,
          repository_url: `https://api.github.com/repos/${repo}`, created_at: item.date, state: 'open',
          user: { login: 'octocat' }, ...(kind === 'pr' ? { pull_request: {} } : {}),
        }
      })
      const hasNextPage = page * perPage < Math.min(matches.length, 1000)
      return graphql
        ? { issueCount: matches.length, nodes: items, pageInfo: { hasNextPage, endCursor: hasNextPage ? String(page) : null } }
        : { total_count: matches.length, incomplete_results: false, items }
    }
    if (body) {
      const data: Record<string, unknown> = {}
      for (const [name, query] of Object.entries(body.variables)) {
        if (!name.startsWith('q')) continue
        const index = name.slice(1)
        const result = answer(String(query), Number(body.variables[`a${index}`] ?? 0) + 1, Number(body.variables[`f${index}`]), true)
        if (result instanceof Response) return result
        data[`s${index}`] = result
      }
      return jsonResponse({ data })
    }
    const result = answer(url.searchParams.get('q') ?? '', Number(url.searchParams.get('page') ?? 1), Number(url.searchParams.get('per_page')), false)
    return result instanceof Response ? result : jsonResponse(result)
  }
  const client = new GitHubClient({
    token: options.authenticated === false ? undefined : 'test-token', fetch, sleep: clock.sleep, now: clock.now,
  })
  const ctx = makeContext(client, 'octocat', 2025, span, {
    publicOnly: true, graphqlSearch: options.graphql, warn: (warning) => warnings.push(warning), noteRateLimited: () => {},
  })
  return { ctx, requests, warnings }
}

describe('complete signed-in activity', () => {
  it('retains every commit beyond the old sample and search caps, including a busy day, and deduplicates SHAs', async () => {
    const activity = rows('commit', 2505)
    activity.push({ ...activity[0], id: 3000, sha: 'sha-0', repo: 'octocat/copied-history' })
    const { ctx, requests, warnings } = setup(activity)
    const progress: CommitSearchProgress[] = []
    const result = await collectCommits(ctx, 'commits', (value) => progress.push(value))

    expect(result.counted).toEqual({ total: 2505, ok: true, incomplete: false })
    expect(result.sample).toHaveLength(2505)
    expect(new Set(result.sample.map((item) => item.sha)).size).toBe(2505)
    expect(result.dates).toHaveLength(2505)
    expect(requests.some((request) => request.query.includes('T'))).toBe(true)
    expect(requests.every((request) => request.query.includes('is:public'))).toBe(true)
    expect(progress.at(-1)).toMatchObject({ distinct: 2505, totalMatches: 2506, state: 'complete' })
    expect(warnings).toEqual([])
  })

  it('loads all authored PRs and issues with GraphQL cursors and feeds the full repository ranking', async () => {
    const { ctx, requests, warnings } = setup([...rows('pr', 2377), ...rows('issue', 522)], { graphql: true })
    const [prs, issues] = await Promise.all([collectPullRequests(ctx), collectIssues(ctx)])
    expect(prs.opened).toEqual({ total: 2377, ok: true, incomplete: false })
    expect(prs.sample).toHaveLength(2377)
    expect(issues.sample).toHaveLength(522)
    expect(issues.opened).toEqual({ total: 522, ok: true, incomplete: false })
    expect(requests.every((request) => request.graphql && request.query.includes('is:public'))).toBe(true)
    expect(requests.some((request) => request.page > 1)).toBe(true)
    expect(warnings).toEqual([])

    const stats = computeStats(makeCollectedData({
      activityComplete: true,
      samples: { commits: [], pullRequests: prs.sample, issues: issues.sample, reviewedThreads: [], commentedThreads: [] },
    }))
    expect(stats.topRepos[0]).toMatchObject({ fullName: REPO, activity: 2899, activityComplete: true })
  })

  it('falls back to the same REST page if a later GraphQL cursor request fails', async () => {
    const { ctx, requests, warnings } = setup(rows('pr', 350), {
      graphql: true,
      fail: (request) => request.graphql && request.page === 2 ? jsonResponse({}, { status: 422 }) : undefined,
    })
    const result = await collectPullRequests(ctx)
    expect(result.sample).toHaveLength(350)
    expect(new Set(result.sample.map((item) => item.number)).size).toBe(350)
    expect(requests.some((request) => !request.graphql && request.page === 2)).toBe(true)
    expect(warnings).toEqual([])
  })

  it('keeps earlier pages and warns if a later page is unavailable', async () => {
    const { ctx, warnings } = setup(rows('pr', 350), {
      fail: (request) => request.page === 2 ? jsonResponse({}, { status: 422 }) : undefined,
    })
    const result = await collectPullRequests(ctx)
    expect(result.opened.total).toBe(350)
    expect(result.sample).toHaveLength(100)
    expect(warnings.join(' ')).toContain('repository activity may be incomplete')
  })

  it('does not silently claim completeness when over 1,000 commits share one second', async () => {
    const activity = rows('commit', 1001).map((item) => ({ ...item, date: '2025-02-02T12:00:00Z' }))
    const { ctx, warnings } = setup(activity)
    const result = await collectCommits(ctx)
    expect(result.counted).toEqual({ total: 1000, ok: true, incomplete: true })
    expect(result.sample).toHaveLength(1000)
    expect(warnings.join(' ')).toContain('incomplete')
  })

  it('propagates rejected credentials on a later page', async () => {
    const { ctx } = setup(rows('issue', 350), {
      fail: (request) => request.page === 2 ? jsonResponse({}, { status: 401 }) : undefined,
    })
    await expect(collectIssues(ctx)).rejects.toBeInstanceOf(InvalidTokenError)
  })

  it('preserves bounded anonymous samples', async () => {
    const { ctx } = setup([...rows('commit', 500), ...rows('pr', 500), ...rows('issue', 500)], { authenticated: false })
    const [commits, prs, issues] = await Promise.all([collectCommits(ctx), collectPullRequests(ctx), collectIssues(ctx)])
    expect(commits.sample).toHaveLength(300)
    expect(prs.sample).toHaveLength(75)
    expect(issues.sample).toHaveLength(100)
  })
})
