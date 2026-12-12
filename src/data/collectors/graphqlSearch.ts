/**
 * Token runs only: coalesces issue/PR/repository searches into aliased GraphQL `search` queries, so ~15 paced
 * REST Search calls become a couple of GraphQL requests. Commit search has no GraphQL equivalent and stays on REST.
 *
 * Results are returned in the REST Search item shape so the existing item parsers (and therefore every stat) are
 * identical whichever API answered. Requests issued in the same tick share a query; each query carries at most
 * `MAX_ALIASES` searches so a heavy batch does not time out. A batch or alias that fails rejects, and `searchPage`
 * falls back to REST Search for it.
 */
import type { GitHubClient } from '../client.ts'
import { HttpError } from '../errors.ts'
import { dig, isRecord, num, str } from '../json.ts'

export type GraphQLSearchType = 'ISSUE' | 'REPOSITORY'

export interface BatchedSearch {
  type: GraphQLSearchType
  /** Full GitHub search string, sort qualifier included. */
  query: string
  first: number
  after?: string
  step: string
}

export interface BatchedSearchResult {
  total: number
  /** REST Search item shape (`html_url`, `repository_url`, `user.login`, `pull_request.merged_at`...). */
  items: unknown[]
  nextCursor?: string | null
}

const MAX_ALIASES = 6
const API_REPOS = 'https://api.github.com/repos/'

const ISSUE_FIELDS = 'number title url createdAt closedAt state comments{ totalCount } author{ __typename login avatarUrl } repository{ nameWithOwner }'
const NODE_FIELDS = `__typename ...on PullRequest{ ${ISSUE_FIELDS} mergedAt } ...on Issue{ ${ISSUE_FIELDS} }`

export function buildSearchQuery(searches: readonly Pick<BatchedSearch, 'type'>[]): string {
  const params = searches.map((_, index) => `$q${index}:String!,$f${index}:Int!,$a${index}:String`).join(',')
  const fields = searches.map((search, index) =>
    search.type === 'REPOSITORY'
      ? `s${index}: search(query:$q${index},type:REPOSITORY,first:$f${index},after:$a${index}){ repositoryCount }`
      : `s${index}: search(query:$q${index},type:ISSUE,first:$f${index},after:$a${index}){ issueCount pageInfo{ hasNextPage endCursor } nodes{ ${NODE_FIELDS} } }`,
  )
  return `query(${params}){ ${fields.join(' ')} }`
}

/** Maps a GraphQL issue/PR node to the REST Search item shape. Unknown nodes become null and are skipped. */
export function toRestItem(node: unknown): Record<string, unknown> | null {
  if (!isRecord(node)) return null
  const kind = str(node.__typename)
  if (kind !== 'PullRequest' && kind !== 'Issue') return null
  const repo = str(dig(node, 'repository', 'nameWithOwner'))
  return {
    number: node.number,
    title: node.title,
    html_url: node.url,
    repository_url: repo ? `${API_REPOS}${repo}` : null,
    state: node.state === 'OPEN' ? 'open' : 'closed',
    comments: num(dig(node, 'comments', 'totalCount')),
    created_at: node.createdAt,
    closed_at: node.closedAt ?? null,
    user: {
      login: dig(node, 'author', 'login') ?? '',
      avatar_url: dig(node, 'author', 'avatarUrl') ?? '',
      ...(dig(node, 'author', '__typename') === 'Bot' ? { type: 'Bot' } : {}),
    },
    ...(kind === 'PullRequest' ? { pull_request: { merged_at: node.mergedAt ?? null } } : {}),
  }
}

function readAlias(data: unknown, index: number, type: GraphQLSearchType): BatchedSearchResult | null {
  const result = dig(data, `s${index}`)
  if (!isRecord(result)) return null
  const total = type === 'REPOSITORY' ? result.repositoryCount : result.issueCount
  if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) return null
  if (type === 'REPOSITORY') return { total, items: [] }
  const nodes = Array.isArray(result.nodes) ? result.nodes : []
  const pageInfo = result.pageInfo
  const nextCursor = isRecord(pageInfo)
    ? pageInfo.hasNextPage === false ? null : str(pageInfo.endCursor) ?? undefined
    : undefined
  return { total, items: nodes.flatMap((node) => toRestItem(node) ?? []), nextCursor }
}

interface Pending {
  search: BatchedSearch
  resolve: (result: BatchedSearchResult) => void
  reject: (error: unknown) => void
}

export class SearchBatcher {
  private queue: Pending[] = []
  private scheduled = false
  /** GraphQL requests sent; exposed for tests and diagnostics. */
  requests = 0

  private readonly client: GitHubClient

  constructor(client: GitHubClient) {
    this.client = client
  }

  search(search: BatchedSearch): Promise<BatchedSearchResult> {
    return new Promise((resolve, reject) => {
      this.queue.push({ search, resolve, reject })
      if (!this.scheduled) {
        this.scheduled = true
        // A macrotask, so every search a collector issues synchronously lands in the same batch.
        setTimeout(() => this.flush(), 0)
      }
    })
  }

  private flush(): void {
    const queue = this.queue
    this.queue = []
    this.scheduled = false
    for (let start = 0; start < queue.length; start += MAX_ALIASES) {
      void this.send(queue.slice(start, start + MAX_ALIASES))
    }
  }

  private async send(batch: Pending[]): Promise<void> {
    const variables: Record<string, unknown> = {}
    batch.forEach(({ search }, index) => {
      variables[`q${index}`] = search.query
      variables[`f${index}`] = search.first
      variables[`a${index}`] = search.after ?? null
    })
    this.requests++
    try {
      const { data } = await this.client.graphql(
        buildSearchQuery(batch.map(({ search }) => search)),
        variables,
        (raw) => raw,
        { step: batch[0].search.step },
      )
      batch.forEach(({ search, resolve, reject }, index) => {
        const result = readAlias(data, index, search.type)
        if (result) resolve(result)
        else reject(new HttpError(422, '/graphql', 'GitHub could not run that search.'))
      })
    } catch (error) {
      for (const { reject } of batch) reject(error)
    }
  }
}
