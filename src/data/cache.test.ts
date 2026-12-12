import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoRepoStats } from '../repo/demo.ts'
import { createWrappedCache, resultKey } from './cache.ts'
import { MAX_RETENTION_MS } from './freshness.ts'
import type { CollectedData } from './types.ts'

interface FakeRequest<T> {
  result: T | undefined
  error: Error | null
  onsuccess: (() => void) | null
  onerror: (() => void) | null
  onblocked?: (() => void) | null
  onupgradeneeded?: (() => void) | null
}

interface FakeIndexedDbOptions {
  blockOpen?: boolean
  failClear?: boolean
  /** Start as an existing database of this version, with these stores and entries. */
  existing?: { version: number; stores: Record<string, Record<string, unknown>> }
}

/** Just enough of IndexedDB for cache.ts: versioned key/value stores, count, clear, and a `storedAt` key cursor. */
function createFakeIndexedDB(options: FakeIndexedDbOptions = {}) {
  const stores = new Map<string, Map<string, unknown>>(
    Object.entries(options.existing?.stores ?? {}).map(([name, values]) => [name, new Map(Object.entries(values))]),
  )
  let version = options.existing?.version ?? 0
  const entries = (name: string): Map<string, unknown> => {
    const store = stores.get(name)
    if (!store) throw new Error(`No object store ${name}`)
    return store
  }

  const createTransaction = () => {
    const tx = {
      error: null as Error | null,
      oncomplete: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onabort: null as (() => void) | null,
      pending: 0,
    }
    const request = <T>(compute: () => T): FakeRequest<T> => {
      const req: FakeRequest<T> = { result: undefined, error: null, onsuccess: null, onerror: null }
      tx.pending++
      setTimeout(() => {
        req.result = compute()
        req.onsuccess?.()
        if (--tx.pending === 0) setTimeout(() => tx.oncomplete?.())
      })
      return req
    }
    const objectStore = (name: string) => ({
      get: (key: string) => request(() => entries(name).get(key)),
      put: (value: unknown, key: string) => request(() => void entries(name).set(key, value)),
      delete: (key: string) => request(() => void entries(name).delete(key)),
      count: () => request(() => entries(name).size),
      clear: () => {
        if (options.failClear) throw new Error('clear failed')
        return request(() => void entries(name).clear())
      },
      index: () => ({
        openKeyCursor: () => {
          const sorted = [...entries(name).entries()]
            .map(([primaryKey, value]) => ({ key: (value as { storedAt: number }).storedAt, primaryKey }))
            .sort((a, b) => a.key - b.key)
          let position = 0
          const req: FakeRequest<unknown> = { result: undefined, error: null, onsuccess: null, onerror: null }
          const step = () => {
            tx.pending++
            setTimeout(() => {
              const item = sorted[position]
              req.result = item ? { ...item, continue: () => (position++, step()) } : null
              req.onsuccess?.()
              if (--tx.pending === 0) setTimeout(() => tx.oncomplete?.())
            })
          }
          step()
          return req
        },
      }),
    })
    return { tx, objectStore }
  }

  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      stores.set(name, new Map())
      return { createIndex: () => undefined }
    },
    transaction: () => {
      const { tx, objectStore } = createTransaction()
      return Object.assign(tx, { objectStore })
    },
    close: () => undefined,
  }

  const factory = {
    open: (_name: string, requested: number) => {
      const req: FakeRequest<typeof db> = {
        result: db,
        error: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
        onupgradeneeded: null,
      }
      setTimeout(() => {
        if (options.blockOpen) return req.onblocked?.()
        if (requested > version) {
          version = requested
          req.onupgradeneeded?.()
        }
        req.onsuccess?.()
      })
      return req
    },
  } as unknown as IDBFactory

  const size = () => [...stores.values()].reduce((total, store) => total + store.size, 0)
  const records = () => [...stores.values()].flatMap((store) => [...store.values()])
  return { factory, size, records, storeNames: () => [...stores.keys()], version: () => version }
}

describe('result keys', () => {
  it('keys public results case-insensitively by username and year', () => {
    expect(resultKey('MonaLisa', 2025)).toBe('monalisa:2025')
  })

  it('keys Boost results by mode and token owner, and refuses an unknown owner', () => {
    expect(resultKey('MonaLisa', 2025, { mode: 'boost', viewer: 'MonaLisa' })).toBe('monalisa:2025:boost:monalisa')
    expect(resultKey('octocat', 2025, { mode: 'boost-private', viewer: 'Mona' })).toBe('octocat:2025:boost-private:mona')
    expect(resultKey('MonaLisa', 2025, { mode: 'boost' })).toBeNull()
    expect(resultKey('MonaLisa', 2025, { mode: 'boost', viewer: '  ' })).toBeNull()
  })
})

describe('Boost results', () => {
  const data = { username: 'MonaLisa', year: 2025 } as CollectedData

  it('are only handed back to the same token owner and mode, never to public lookups', async () => {
    const { results } = createWrappedCache({ indexedDB: null })
    await results.set(data, 42, { mode: 'boost-private', viewer: 'MonaLisa' })
    expect(await results.get('monalisa', 2025, { mode: 'boost-private', viewer: 'monalisa' })).toEqual({ data, storedAt: 42 })
    expect(await results.get('monalisa', 2025, { mode: 'boost-private', viewer: 'octocat' })).toBeUndefined()
    expect(await results.get('monalisa', 2025, { mode: 'boost-private' })).toBeUndefined()
    expect(await results.get('monalisa', 2025, { mode: 'boost', viewer: 'monalisa' })).toBeUndefined()
    expect(await results.get('monalisa', 2025)).toBeUndefined()
  })

  it('are not saved without a known token owner', async () => {
    const idb = createFakeIndexedDB()
    const { results } = createWrappedCache({ indexedDB: idb.factory })
    await results.set(data, 42, { mode: 'boost', viewer: null })
    expect(idb.size()).toBe(0)
  })

  it('never return an entry whose stamp does not match its key', async () => {
    const idb = createFakeIndexedDB({
      existing: { version: 2, stores: { http: {}, repos: {}, results: { 'monalisa:2025:boost:octocat': { v: 5, data, storedAt: 1, mode: 'boost', viewer: 'mona' } } } },
    })
    const { results } = createWrappedCache({ indexedDB: idb.factory })
    expect(await results.get('monalisa', 2025, { mode: 'boost', viewer: 'octocat' })).toBeUndefined()
  })

  it('store the result and its owner, nothing else', async () => {
    const idb = createFakeIndexedDB()
    const { results } = createWrappedCache({ indexedDB: idb.factory })
    await results.set(data, 42, { mode: 'boost', viewer: 'MonaLisa' })
    expect(idb.records()).toEqual([{ v: 5, data, storedAt: 42, mode: 'boost', viewer: 'monalisa' }])
  })
})

describe('repository reports', () => {
  it('round-trip per repository and year, case-insensitively', async () => {
    const { repos } = createWrappedCache({ indexedDB: null })
    const stats = demoRepoStats(2024)
    await repos.set(stats, 7)
    expect(await repos.get(stats.repo.owner.toUpperCase(), stats.repo.name.toUpperCase(), 2024)).toEqual({ stats, storedAt: 7 })
    expect(await repos.get(stats.repo.owner, stats.repo.name, 2023)).toBeUndefined()
  })

  it('ignore reports from another schema version', async () => {
    const { repos } = createWrappedCache({ indexedDB: null })
    const stats = { ...demoRepoStats(2024), schemaVersion: -1 } as unknown as ReturnType<typeof demoRepoStats>
    await repos.set(stats, 7)
    expect(await repos.get(stats.repo.owner, stats.repo.name, 2024)).toBeUndefined()
  })
})

describe('IndexedDB', () => {
  const data = { username: 'MonaLisa', year: 2025 } as CollectedData

  it('ignores previously sampled results without changing the IndexedDB schema', async () => {
    const old = { v: 4, data, storedAt: Date.now() }
    const idb = createFakeIndexedDB({ existing: { version: 2, stores: { http: {}, repos: {}, results: { 'monalisa:2025': old } } } })
    const cache = createWrappedCache({ indexedDB: idb.factory })
    expect(await cache.results.get('monalisa', 2025)).toBeUndefined()
    expect(idb.version()).toBe(2)
  })

  it('upgrades a version 1 database without losing current-format results', async () => {
    const saved = { v: 5, data, storedAt: 5 }
    const idb = createFakeIndexedDB({ existing: { version: 1, stores: { http: {}, results: { 'monalisa:2025': saved } } } })
    const cache = createWrappedCache({ indexedDB: idb.factory })
    expect(await cache.results.get('monalisa', 2025)).toEqual({ data, storedAt: 5 })
    expect(idb.version()).toBe(2)
    expect(idb.storeNames().sort()).toEqual(['http', 'repos', 'results'])
    await cache.repos.set(demoRepoStats(2024), 6)
    expect(idb.size()).toBe(2)
  })

  it('drops entries past retention and the oldest ones past the cap', async () => {
    const idb = createFakeIndexedDB()
    const { results } = createWrappedCache({ indexedDB: idb.factory })
    const start = Date.UTC(2026, 0, 1)
    await results.set({ username: 'old', year: 2025 } as CollectedData, start)
    await results.set({ username: 'kept', year: 2025 } as CollectedData, start + 1)
    await results.set(data, start + MAX_RETENTION_MS + 1)
    expect(await results.get('old', 2025)).toBeUndefined()
    expect(await results.get('kept', 2025)).toBeDefined()

    for (let index = 0; index < 30; index++) await results.set({ username: `u${index}`, year: 2025 } as CollectedData, start + MAX_RETENTION_MS + 2 + index)
    expect(idb.size()).toBe(24)
    expect(await results.get('u29', 2025)).toBeDefined()
    expect(await results.get('kept', 2025)).toBeUndefined()
  })
})

describe('in-memory fallback', () => {
  it('round-trips ETag entries', async () => {
    const { http } = createWrappedCache({ indexedDB: null })
    expect(await http.get('k')).toBeUndefined()
    await http.set('k', { etag: '"abc"', value: { a: 1 }, storedAt: 5 })
    expect(await http.get('k')).toEqual({ etag: '"abc"', value: { a: 1 }, storedAt: 5 })
  })

  it('round-trips results per username and year', async () => {
    const { results } = createWrappedCache({ indexedDB: null })
    const data = { username: 'MonaLisa', year: 2025 } as CollectedData
    await results.set(data, 42)
    expect(await results.get('monalisa', 2025)).toEqual({ data, storedAt: 42 })
    expect(await results.get('monalisa', 2024)).toBeUndefined()
  })

  it('evicts the oldest ETag entries past the cap', async () => {
    const { http } = createWrappedCache({ indexedDB: null })
    for (let index = 0; index < 160; index++) await http.set(`k${index}`, { etag: 'e', value: index, storedAt: index })
    expect(await http.get('k0')).toBeUndefined()
    expect(await http.get('k159')).toMatchObject({ value: 159 })
  })

  it('drops entries past retention', async () => {
    const { results } = createWrappedCache({ indexedDB: null })
    await results.set({ username: 'old', year: 2025 } as CollectedData, 1)
    await results.set({ username: 'new', year: 2025 } as CollectedData, MAX_RETENTION_MS + 2)
    expect(await results.get('old', 2025)).toBeUndefined()
    expect(await results.get('new', 2025)).toBeDefined()
  })

  it('falls back to memory when IndexedDB cannot be opened', async () => {
    const broken = {
      open: () => {
        throw new Error('SecurityError')
      },
    } as unknown as IDBFactory
    const { http } = createWrappedCache({ indexedDB: broken })
    await http.set('k', { etag: 'e', value: 1, storedAt: 1 })
    expect(await http.get('k')).toMatchObject({ value: 1 })
  })
})

describe('clearing', () => {
  const data = { username: 'MonaLisa', year: 2025 } as CollectedData

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('empties the in-memory fallback', async () => {
    const cache = createWrappedCache({ indexedDB: null })
    await cache.http.set('k', { etag: 'e', value: 1, storedAt: 1 })
    await cache.results.set(data, 1)
    await cache.results.set(data, 1, { mode: 'boost', viewer: 'monalisa' })
    await cache.repos.set(demoRepoStats(2024), 1)
    await cache.clear()
    expect(await cache.http.get('k')).toBeUndefined()
    expect(await cache.results.get('monalisa', 2025)).toBeUndefined()
    expect(await cache.results.get('monalisa', 2025, { mode: 'boost', viewer: 'monalisa' })).toBeUndefined()
    expect(await cache.repos.get(demoRepoStats(2024).repo.owner, demoRepoStats(2024).repo.name, 2024)).toBeUndefined()
  })

  it('removes every IndexedDB entry, including ones written by another instance', async () => {
    const idb = createFakeIndexedDB()
    const writer = createWrappedCache({ indexedDB: idb.factory })
    await writer.http.set('k', { etag: 'e', value: 1, storedAt: 1 })
    await writer.results.set(data, 1)
    await writer.repos.set(demoRepoStats(2024), 1)
    expect(idb.size()).toBe(3)

    await createWrappedCache({ indexedDB: idb.factory }).clear()

    expect(idb.size()).toBe(0)
    expect(await writer.http.get('k')).toBeUndefined()
    expect(await writer.results.get('monalisa', 2025)).toBeUndefined()
  })

  it('resolves quietly when IndexedDB is blocked, throws on open, or fails to clear', async () => {
    const throwing = {
      open: () => {
        throw new Error('SecurityError')
      },
    } as unknown as IDBFactory
    for (const factory of [createFakeIndexedDB({ blockOpen: true }).factory, throwing, createFakeIndexedDB({ failClear: true }).factory]) {
      await expect(createWrappedCache({ indexedDB: factory }).clear()).resolves.toBeUndefined()
    }
  })

  it('clearCache() empties the shared cache that collectAll uses, and is exported from the index', async () => {
    const idb = createFakeIndexedDB()
    vi.stubGlobal('indexedDB', idb.factory)
    vi.resetModules()
    const { clearCache, getSharedCache } = await import('./cache.ts')
    const index = await import('./index.ts')
    expect(index.clearCache).toBe(clearCache)

    await getSharedCache().results.set(data, 1)
    expect(idb.size()).toBe(1)
    await clearCache()
    expect(idb.size()).toBe(0)
    await expect(clearCache()).resolves.toBeUndefined()
  })

  it('clearCache() works when IndexedDB does not exist', async () => {
    vi.resetModules()
    const { clearCache, getSharedCache } = await import('./cache.ts')
    await getSharedCache().results.set(data, 1)
    await clearCache()
    expect(await getSharedCache().results.get('monalisa', 2025)).toBeUndefined()
  })
})
