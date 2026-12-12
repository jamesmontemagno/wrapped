import { daysBetween, rangeQuery, splitSpan, type DateSpan } from '../dates.ts'
import { attempt, type CollectContext } from './context.ts'
import { searchPage, type SearchPage, type SearchRequest } from './search.ts'

const PAGE_SIZE = 100
const SEARCH_LIMIT = 1_000

/** Split days first, then seconds, so even a day with over 1,000 matches can be paged completely. */
function splitRange(span: DateSpan): DateSpan[] {
  if (span.from.length === 10 && span.to.length === 10 && daysBetween(span.from, span.to) > 0) return splitSpan(span, 2)
  const from = Date.parse(span.from.length === 10 ? `${span.from}T00:00:00Z` : span.from) / 1000
  const to = Date.parse(span.to.length === 10 ? `${span.to}T23:59:59Z` : span.to) / 1000
  if (from >= to) return []
  const middle = Math.floor((from + to) / 2)
  const iso = (seconds: number) => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z')
  return [{ from: iso(from), to: iso(middle) }, { from: iso(middle + 1), to: iso(to) }]
}

interface FullSearch<T> {
  kind: 'commits' | 'issues'
  terms: string[]
  date: 'created' | 'author-date'
  sort: string
  step: string
  what: string
  parse: (item: unknown) => T | null
  key: (item: T) => string
  onPage?: (page: SearchPage<T>) => void
}

export interface FullSearchResult<T> extends SearchPage<T> {
  complete: boolean
}

/** Read every accessible result, subdividing the query instead of stopping at GitHub's 1,000-result cap. */
export async function fullSearch<T>(ctx: CollectContext, span: DateSpan, options: FullSearch<T>): Promise<FullSearchResult<T>> {
  const request: SearchRequest = {
    kind: options.kind,
    terms: [...options.terms, `${options.date}:${rangeQuery(span)}`],
    sort: options.sort,
    step: options.step,
    perPage: PAGE_SIZE,
  }
  const first = await searchPage(ctx, request, options.parse)
  options.onPage?.(first)
  if (first.total > SEARCH_LIMIT) {
    const ranges = splitRange(span)
    if (ranges.length) {
      // Keep the parent response as a lower-bound fallback if a child query fails.
      const children = await Promise.all(ranges.map((range) =>
        attempt(ctx, options.what, () => fullSearch(ctx, range, options)),
      ))
      const items = new Map<string, T>()
      for (const item of [...first.items, ...children.flatMap((child) => child?.items ?? [])]) items.set(options.key(item), item)
      const total = children.every((child) => child !== null)
        ? children.reduce((sum, child) => sum + (child?.total ?? 0), 0)
        : first.total
      const incomplete = first.incomplete || total !== first.total || children.some((child) => !child || child.incomplete)
      return {
        total,
        items: [...items.values()],
        incomplete,
        complete: children.every((child) => child?.complete === true) && items.size === total && !incomplete,
      }
    }
  }

  const items = new Map<string, T>()
  let incomplete = first.incomplete
  const record = (page: SearchPage<T>) => {
    incomplete ||= page.incomplete || page.total !== first.total
    for (const item of page.items) items.set(options.key(item), item)
  }
  record(first)
  const cursors = new Set<string>()
  let previous = first
  const pages = Math.ceil(Math.min(first.total, SEARCH_LIMIT) / PAGE_SIZE)
  for (let page = 2; page <= pages; page++) {
    if (previous.items.length === 0 || previous.nextCursor === null) break
    const after = previous.nextCursor
    if (after && cursors.has(after)) break
    if (after) cursors.add(after)
    const next = await attempt(ctx, options.what, () => searchPage(ctx, { ...request, page, after }, options.parse))
    if (!next) break
    record(next)
    options.onPage?.(next)
    previous = next
  }
  const complete = !incomplete && items.size === first.total
  if (!complete) ctx.warn(`Not all of ${options.what} could be loaded; counts and repository activity may be incomplete.`)
  return { total: first.total, incomplete, items: [...items.values()], complete }
}
