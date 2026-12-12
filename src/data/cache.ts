/**
 * Best-effort browser cache, scoped to this origin. Three kinds of entries:
 *  - `http`: ETag + parsed body of public, token-less GET requests (core API only; the Search API sends no ETags).
 *  - `results`: the final `CollectedData` per `username:year` (+ mode). Public results are shared by every visitor
 *    of this browser; Boost (token) results are keyed and stamped with the token owner's login and only ever handed
 *    back to that same account, once it holds a token again.
 *  - `repos`: finished Repository Flashback reports per `owner/name:year` (public repository data only).
 *
 * Every entry carries `storedAt`; `freshness.ts` decides whether it is shown as is or fetched again.
 * Uses IndexedDB when present and silently falls back to an in-memory Map (jsdom, private modes, quota errors).
 * The token itself is never stored, and neither are request headers.
 */
import type { RepoStats } from '../repo/types.ts'
import { REPO_SCHEMA_VERSION } from '../repo/types.ts'
import { MAX_RETENTION_MS } from './freshness.ts'
import type { CollectedData } from './types.ts'

const DB_NAME = 'github-wrapped'
/** Version 2 adds the `repos` store. */
const DB_VERSION = 2
const HTTP_STORE = 'http'
const RESULT_STORE = 'results'
const REPO_STORE = 'repos'
export const CACHE_STORES = [HTTP_STORE, RESULT_STORE, REPO_STORE] as const
const MAX_ENTRIES: Record<StoreName, number> = { http: 150, results: 24, repos: 12 }
/** Version 5 refreshes reports saved before complete signed-in activity collection. */
const CACHE_VERSION = 5

type StoreName = (typeof CACHE_STORES)[number]

interface StoredRecord {
  /** Cache schema version. */
  v: number
  storedAt: number
  [field: string]: unknown
}

interface KeyValueStore {
  get(store: StoreName, key: string): Promise<unknown>
  set(store: StoreName, key: string, value: StoredRecord): Promise<void>
  clear(): Promise<void>
}

export interface HttpCacheEntry {
  etag: string
  /** Parsed (slimmed) response body, plain JSON. */
  value: unknown
  storedAt: number
}

export interface HttpCache {
  get(key: string): Promise<HttpCacheEntry | undefined>
  set(key: string, entry: HttpCacheEntry): Promise<void>
}

export interface StoredResult {
  data: CollectedData
  storedAt: number
}

/** `public`: no token. `boost`: token, strictly public numbers. `boost-private`: token, private contributions allowed. */
export type ResultMode = 'public' | 'boost' | 'boost-private'

export interface ResultScope {
  mode: ResultMode
  /** The token owner's login. Required for Boost modes; without it nothing is read or written. */
  viewer?: string | null
}

const PUBLIC_SCOPE: ResultScope = { mode: 'public' }

export interface ResultCache {
  get(username: string, year: number, scope?: ResultScope): Promise<StoredResult | undefined>
  set(data: CollectedData, storedAt: number, scope?: ResultScope): Promise<void>
}

export interface StoredRepoReport {
  stats: RepoStats
  storedAt: number
}

export interface RepoReportCache {
  get(owner: string, repo: string, year: number): Promise<StoredRepoReport | undefined>
  set(stats: RepoStats, storedAt: number): Promise<void>
}

export interface WrappedCache {
  http: HttpCache
  results: ResultCache
  repos: RepoReportCache
  /** Removes every entry from every store. Never rejects. */
  clear(): Promise<void>
}

const normalizedViewer = (scope: ResultScope): string | null => scope.viewer?.trim().toLowerCase() || null

/** `null` when the scope cannot be cached (a Boost mode without a known token owner). */
export function resultKey(username: string, year: number, scope: ResultScope = PUBLIC_SCOPE): string | null {
  const base = `${username.toLowerCase()}:${year}`
  if (scope.mode === 'public') return base
  const viewer = normalizedViewer(scope)
  return viewer ? `${base}:${scope.mode}:${viewer}` : null
}

export function repoReportKey(owner: string, repo: string, year: number): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}:${year}`
}

class MemoryStore implements KeyValueStore {
  private readonly stores = new Map<StoreName, Map<string, unknown>>()

  get(store: StoreName, key: string): Promise<unknown> {
    return Promise.resolve(this.stores.get(store)?.get(key))
  }

  set(store: StoreName, key: string, value: StoredRecord): Promise<void> {
    let entries = this.stores.get(store)
    if (!entries) this.stores.set(store, (entries = new Map()))
    entries.set(key, value)
    const cutoff = value.storedAt - MAX_RETENTION_MS
    for (const [k, v] of entries) if ((v as StoredRecord).storedAt < cutoff) entries.delete(k)
    const max = MAX_ENTRIES[store]
    if (entries.size > max) {
      const oldest = [...entries.entries()]
        .map(([k, v]) => [k, (v as StoredRecord).storedAt] as const)
        .sort((a, b) => a[1] - b[1])
        .slice(0, entries.size - max)
      for (const [k] of oldest) entries.delete(k)
    }
    return Promise.resolve()
  }

  clear(): Promise<void> {
    this.stores.clear()
    return Promise.resolve()
  }
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

function idbTransactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      // Upgrades keep the stores (and entries) an older version created.
      for (const name of CACHE_STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name).createIndex('storedAt', 'storedAt')
      }
    }
    request.onsuccess = () => {
      const db = request.result
      // Let a newer version of the site (in another tab) upgrade the database instead of being blocked by us.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'))
    request.onblocked = () => reject(new Error('IndexedDB open was blocked'))
  })
}

class IndexedDbStore implements KeyValueStore {
  private readonly db: IDBDatabase

  constructor(db: IDBDatabase) {
    this.db = db
  }

  static async open(factory: IDBFactory): Promise<IndexedDbStore> {
    return new IndexedDbStore(await openDatabase(factory))
  }

  async get(store: StoreName, key: string): Promise<unknown> {
    const tx = this.db.transaction(store, 'readonly')
    return idbRequest(tx.objectStore(store).get(key))
  }

  async set(store: StoreName, key: string, value: StoredRecord): Promise<void> {
    const max = MAX_ENTRIES[store]
    const cutoff = value.storedAt - MAX_RETENTION_MS
    const tx = this.db.transaction(store, 'readwrite')
    const objectStore = tx.objectStore(store)
    objectStore.put(value, key)
    // Oldest first: drop entries past retention, then any excess over the cap. Chained through request callbacks
    // so the transaction stays active.
    const countRequest = objectStore.count()
    countRequest.onsuccess = () => {
      let excess = countRequest.result - max
      const cursorRequest = objectStore.index('storedAt').openKeyCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return
        const expired = typeof cursor.key === 'number' && cursor.key < cutoff
        if (!expired && excess <= 0) return
        objectStore.delete(cursor.primaryKey)
        excess--
        cursor.continue()
      }
    }
    await idbTransactionDone(tx)
  }

  async clear(): Promise<void> {
    const tx = this.db.transaction([...CACHE_STORES], 'readwrite')
    for (const name of CACHE_STORES) tx.objectStore(name).clear()
    await idbTransactionDone(tx)
  }
}

/** IndexedDB first, memory second. Any IndexedDB failure permanently degrades to memory for this instance. */
class BestEffortStore implements KeyValueStore {
  private readonly memory = new MemoryStore()
  private backend: Promise<KeyValueStore> | null = null
  private readonly factory: IDBFactory | null

  constructor(factory: IDBFactory | null) {
    this.factory = factory
  }

  private resolveBackend(): Promise<KeyValueStore> {
    if (!this.backend) {
      const factory = this.factory
      this.backend = factory ? IndexedDbStore.open(factory).catch(() => this.memory) : Promise.resolve(this.memory)
    }
    return this.backend
  }

  async get(store: StoreName, key: string): Promise<unknown> {
    try {
      return await (await this.resolveBackend()).get(store, key)
    } catch {
      this.backend = Promise.resolve(this.memory)
      return this.memory.get(store, key)
    }
  }

  async set(store: StoreName, key: string, value: StoredRecord): Promise<void> {
    try {
      await (await this.resolveBackend()).set(store, key, value)
    } catch {
      this.backend = Promise.resolve(this.memory)
      await this.memory.set(store, key, value)
    }
  }

  /** Empties the memory fallback and, when IndexedDB is usable, its stores. Never rejects. */
  async clear(): Promise<void> {
    await this.memory.clear()
    if (!this.factory) return
    try {
      const backend = await this.resolveBackend()
      if (backend !== this.memory) await backend.clear()
    } catch {
      // Blocked or failing IndexedDB: nothing more we can remove.
    }
  }
}

interface VersionedHttpEntry extends HttpCacheEntry {
  v: number
}

interface VersionedResult extends StoredResult {
  v: number
  /** Absent on entries saved before Boost results were kept: those are public. */
  mode?: ResultMode
  viewer?: string
}

interface VersionedRepoReport extends StoredRepoReport {
  v: number
}

function isHttpEntry(value: unknown): value is VersionedHttpEntry {
  const entry = value as Partial<VersionedHttpEntry> | undefined
  return !!entry && entry.v === CACHE_VERSION && typeof entry.etag === 'string' && 'value' in entry
}

function isResult(value: unknown, scope: ResultScope): value is VersionedResult {
  const entry = value as Partial<VersionedResult> | undefined
  if (!entry || entry.v !== CACHE_VERSION || typeof entry.storedAt !== 'number' || !entry.data) return false
  // Defence in depth on top of the key: a Boost entry is only ever handed back to the account that saved it.
  if ((entry.mode ?? 'public') !== scope.mode) return false
  return scope.mode === 'public' || (!!entry.viewer && entry.viewer === normalizedViewer(scope))
}

function isRepoReport(value: unknown): value is VersionedRepoReport {
  const entry = value as Partial<VersionedRepoReport> | undefined
  const stats = entry?.stats as Partial<RepoStats> | undefined
  return (
    !!entry &&
    entry.v === CACHE_VERSION &&
    typeof entry.storedAt === 'number' &&
    !!stats &&
    stats.schemaVersion === REPO_SCHEMA_VERSION &&
    typeof stats.year === 'number' &&
    typeof stats.through === 'string' &&
    typeof stats.repo?.owner === 'string'
  )
}

export interface CreateCacheOptions {
  /** Defaults to `globalThis.indexedDB` when available. Pass `null` to force the in-memory store. */
  indexedDB?: IDBFactory | null
}

export function createWrappedCache(options: CreateCacheOptions = {}): WrappedCache {
  const factory = options.indexedDB === undefined ? (globalThis.indexedDB ?? null) : options.indexedDB
  const store = new BestEffortStore(factory)
  return {
    http: {
      async get(key) {
        const entry = await store.get(HTTP_STORE, key)
        return isHttpEntry(entry) ? { etag: entry.etag, value: entry.value, storedAt: entry.storedAt } : undefined
      },
      async set(key, entry) {
        await store.set(HTTP_STORE, key, { v: CACHE_VERSION, ...entry })
      },
    },
    results: {
      async get(username, year, scope = PUBLIC_SCOPE) {
        const key = resultKey(username, year, scope)
        if (!key) return undefined
        const entry = await store.get(RESULT_STORE, key)
        return isResult(entry, scope) ? { data: entry.data, storedAt: entry.storedAt } : undefined
      },
      async set(data, storedAt, scope = PUBLIC_SCOPE) {
        const key = resultKey(data.username, data.year, scope)
        if (!key) return
        const viewer = normalizedViewer(scope)
        const record: StoredRecord = { v: CACHE_VERSION, data, storedAt, mode: scope.mode }
        if (scope.mode !== 'public' && viewer) record.viewer = viewer
        await store.set(RESULT_STORE, key, record)
      },
    },
    repos: {
      async get(owner, repo, year) {
        const entry = await store.get(REPO_STORE, repoReportKey(owner, repo, year))
        return isRepoReport(entry) ? { stats: entry.stats, storedAt: entry.storedAt } : undefined
      },
      async set(stats, storedAt) {
        await store.set(REPO_STORE, repoReportKey(stats.repo.owner, stats.repo.name, stats.year), { v: CACHE_VERSION, stats, storedAt })
      },
    },
    clear: () => store.clear(),
  }
}

let shared: WrappedCache | null = null

/** Lazily created singleton used by `collectAll` unless a cache is injected. */
export function getSharedCache(): WrappedCache {
  shared ??= createWrappedCache()
  return shared
}

/**
 * Removes every cached HTTP response, stored result, and repository report (IndexedDB and the in-memory fallback).
 * Resolves quietly when IndexedDB is unavailable or blocked.
 */
export async function clearCache(): Promise<void> {
  try {
    await getSharedCache().clear()
  } catch {
    // Clearing is best effort.
  }
}
