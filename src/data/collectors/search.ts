/**
 * Search API plumbing shared by the activity and Copilot collectors.
 *
 * `total_count` counts matches, not unique commits: the same SHA can appear in multiple repositories.
 * Signed-in activity searches page all available details; commits also need paging to establish distinct counts.
 */
import { dig, expectArray, expectRecord, bool, num, str, strOr } from '../json.ts'
import type { Counted, RawCommit, RawIssue, RawPr, RawThread } from '../types.ts'
import { isFatal, type CollectContext } from './context.ts'

export type SearchKind = 'issues' | 'commits' | 'repositories'

export interface SearchRequest {
  kind: SearchKind
  /** Query terms, space-joined (e.g. `['type:pr', 'author:octocat']`). */
  terms: string[]
  perPage: number
  page?: number
  after?: string
  sort?: string
  step: string
}

export interface SearchPage<T> {
  total: number
  incomplete: boolean
  items: T[]
  nextCursor?: string | null
}

export function searchPath(request: Pick<SearchRequest, 'kind' | 'terms' | 'perPage' | 'page' | 'sort'>): string {
  const params = [`q=${encodeURIComponent(request.terms.join(' '))}`, `per_page=${request.perPage}`]
  if (request.page) params.push(`page=${request.page}`)
  if (request.sort) params.push(`sort=${request.sort}`, 'order=desc')
  return `/search/${request.kind}?${params.join('&')}`
}

/** Strictly public runs limit every search to public repositories, whatever the token could otherwise see. */
export function scopedTerms(ctx: Pick<CollectContext, 'publicOnly'>, terms: string[]): string[] {
  return ctx.publicOnly && !terms.includes('is:public') ? [...terms, 'is:public'] : terms
}

/** One search. Token runs try batched GraphQL first (see `graphqlSearch.ts`); REST Search is the fallback. */
export async function searchPage<T>(
  ctx: CollectContext,
  request: SearchRequest,
  parseItem: (item: unknown) => T | null,
): Promise<SearchPage<T>> {
  const terms = scopedTerms(ctx, request.terms)
  if (ctx.searchBatch && request.kind !== 'commits' && ((request.page ?? 1) === 1 || request.after)) {
    try {
      const result = await ctx.searchBatch.search({
        type: request.kind === 'repositories' ? 'REPOSITORY' : 'ISSUE',
        query: [...terms, ...(request.sort ? [`sort:${request.sort}-desc`] : [])].join(' '),
        first: request.perPage,
        after: request.after,
        step: request.step,
      })
      return { total: result.total, incomplete: false, items: result.items.flatMap((item) => parseItem(item) ?? []), nextCursor: result.nextCursor }
    } catch (error) {
      if (isFatal(error)) throw error
    }
  }
  return restSearchPage(ctx, { ...request, terms }, parseItem)
}

function restSearchPage<T>(
  ctx: CollectContext,
  request: SearchRequest,
  parseItem: (item: unknown) => T | null,
): Promise<SearchPage<T>> {
  return ctx.client.get(
    searchPath(request),
    (json) => {
      const root = expectRecord(json, 'search result')
      const total = num(root.total_count, -1)
      if (!Number.isSafeInteger(total) || total < 0) throw new TypeError('Invalid search total')
      return {
        total,
        incomplete: bool(root.incomplete_results),
        items: expectArray(root.items, 'search items').flatMap((item) => parseItem(item) ?? []),
      }
    },
    { resource: 'search', step: request.step },
  )
}

/** A one-item page, used when only `total_count` matters. Throws like any request; callers decide how to degrade. */
export async function searchCount(
  ctx: CollectContext,
  request: Omit<SearchRequest, 'perPage' | 'sort'>,
): Promise<Counted> {
  const page = await searchPage(ctx, { ...request, perPage: 1 }, () => null)
  return { total: page.total, ok: true, incomplete: page.incomplete }
}

/** Sums non-overlapping searches (e.g. per-quarter) into one count. `partial` marks searches that failed. */
export function sumPages(pages: SearchPage<unknown>[], partial: boolean): Counted {
  if (pages.length === 0) return { total: 0, ok: false, incomplete: false }
  return {
    total: pages.reduce((sum, page) => sum + page.total, 0),
    ok: true,
    incomplete: partial || pages.some((page) => page.incomplete),
  }
}

const REPO_URL_PREFIX = /^https?:\/\/api\.github\.com\/repos\//

interface IssueLike {
  number: number
  title: string
  repo: string
  url: string
  createdAt: string
  closedAt: string | null
  mergedAt: string | null
  state: 'open' | 'closed'
  comments: number
  author: string
  authorAvatarUrl: string
  authorIsBot: boolean
  isPr: boolean
}

/** Issue-search items describe both issues and PRs; this is the common shape. */
function parseIssueLike(item: unknown): IssueLike | null {
  const raw = expectRecord(item, 'search item')
  const number = num(raw.number, -1)
  const title = str(raw.title)
  const repo = str(raw.repository_url)?.replace(REPO_URL_PREFIX, '')
  const url = str(raw.html_url)
  if (number < 0 || title === null || !repo || !url) return null
  const pullRequest = raw.pull_request
  return {
    number,
    title,
    repo,
    url,
    createdAt: strOr(raw.created_at, ''),
    closedAt: str(raw.closed_at),
    mergedAt: str(dig(pullRequest, 'merged_at')),
    state: raw.state === 'closed' ? 'closed' : 'open',
    comments: num(raw.comments),
    author: strOr(dig(raw, 'user', 'login'), ''),
    authorAvatarUrl: strOr(dig(raw, 'user', 'avatar_url'), ''),
    authorIsBot: dig(raw, 'user', 'type') === 'Bot',
    isPr: pullRequest !== undefined && pullRequest !== null,
  }
}

export function parsePr(item: unknown): RawPr | null {
  const parsed = parseIssueLike(item)
  if (!parsed) return null
  return {
    number: parsed.number,
    title: parsed.title,
    repo: parsed.repo,
    url: parsed.url,
    createdAt: parsed.createdAt,
    closedAt: parsed.closedAt,
    mergedAt: parsed.mergedAt,
    state: parsed.state,
    comments: parsed.comments,
    author: parsed.author,
  }
}

export function parseIssue(item: unknown): RawIssue | null {
  const parsed = parseIssueLike(item)
  if (!parsed) return null
  return {
    number: parsed.number,
    title: parsed.title,
    repo: parsed.repo,
    url: parsed.url,
    createdAt: parsed.createdAt,
    closedAt: parsed.closedAt,
    state: parsed.state,
    comments: parsed.comments,
    author: parsed.author,
  }
}

export function parseThread(item: unknown): RawThread | null {
  const parsed = parseIssueLike(item)
  if (!parsed) return null
  return {
    number: parsed.number,
    title: parsed.title,
    repo: parsed.repo,
    url: parsed.url,
    kind: parsed.isPr ? 'pr' : 'issue',
    comments: parsed.comments,
    author: parsed.author,
    authorAvatarUrl: parsed.authorAvatarUrl,
    ...(parsed.authorIsBot ? { authorIsBot: true } : {}),
    createdAt: parsed.createdAt,
  }
}

/** `authoredAt` is `commit.author.date` verbatim: it carries the author's UTC offset, which timing stats rely on. */
export function parseCommit(item: unknown): RawCommit | null {
  const raw = expectRecord(item, 'commit')
  const sha = str(raw.sha)?.trim().toLowerCase()
  const authoredAt = str(dig(raw, 'commit', 'author', 'date'))
  if (!sha || !authoredAt) return null
  const repo = strOr(dig(raw, 'repository', 'full_name'), '')
  return {
    sha,
    repo,
    url: strOr(raw.html_url, repo ? `https://github.com/${repo}/commit/${sha}` : ''),
    message: strOr(dig(raw, 'commit', 'message'), ''),
    authoredAt,
  }
}
