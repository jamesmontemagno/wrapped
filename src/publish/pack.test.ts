import { describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { sampleStats } from '../stats/sample.ts'
import type { WrappedStats } from '../stats/types.ts'
import { exampleUsage } from '../copilotCli/fixture.ts'
import { withLocalCopilot } from '../copilotCli/blend.ts'
import { setPrepared, videoKey, clear } from '../share/exportStore.ts'
import { defaultPublishChoices, preparePublication } from './data.ts'
import { MAX_PUBLISH_BYTES, packPublication } from './pack.ts'

const savedAt = new Date('2026-03-14T12:00:00Z')
const deps = { render: async () => new Blob(['png']), yieldToUi: async () => undefined }
const text = (value: Uint8Array) => new TextDecoder().decode(value)

describe('publication privacy', () => {
  it('removes local usage, billing, and nested unknown fields without mutating the original', () => {
    const original = sampleStats('heavy', 2025)
    const injected = { ...original, token: 'never-export-me', profile: { ...original.profile, secret: 'nested-secret' } }
    const selected = preparePublication(withLocalCopilot(injected, exampleUsage(2025)), defaultPublishChoices)
    expect(selected.localCopilot).toBeUndefined()
    expect(selected.copilot.premium).toBeNull()
    expect(selected.copilot.credits).toBeUndefined()
    expect(JSON.stringify(selected)).not.toMatch(/never-export-me|nested-secret/)
    expect(injected.profile.secret).toBe('nested-secret')
  })

  it('requires a public rerun rather than relabeling private-inclusive totals', () => {
    const stats = sampleStats('boost', 2025)
    stats.boost = { ...stats.boost, includesPrivate: true }
    expect(() => preparePublication(stats, defaultPublishChoices)).toThrow(/Start over/)
    const selected = preparePublication(stats, { ...defaultPublishChoices, privateCounts: true })
    expect(selected.totals).toEqual(stats.totals)
  })

  it('includes only normalized local aggregates and opts billing in separately', () => {
    const usage = exampleUsage(2025)
    usage.repos = [{ name: 'secret/private-project', count: 30 }]
    const stats = withLocalCopilot(sampleStats('heavy', 2025), usage)
    const selected = preparePublication(stats, { ...defaultPublishChoices, localAi: true })
    expect(selected.localCopilot?.totals.turns).toBe(usage.totals.turns)
    expect(selected.localCopilot?.repos).toBeNull()
    expect(selected.localCopilot?.premiumTracked).toBe(false)
    expect(selected.localCopilot?.totals.premiumRequests).toBe(0)
    expect(selected.localCopilot?.models.every((m) => m.premiumRequests === 0)).toBe(true)
    expect(preparePublication(stats, { localAi: true, privateCounts: false, billing: true }).localCopilot?.totals.premiumRequests)
      .toBe(usage.totals.premiumRequests)
  })

  it('rejects credential-shaped known text and absent selected usage', () => {
    const stats = sampleStats('heavy', 2025)
    stats.profile.bio = `ghp_${'A'.repeat(36)}`
    expect(() => preparePublication(stats, defaultPublishChoices)).toThrow(/credential/)
    expect(() => preparePublication(sampleStats('heavy', 2025), { ...defaultPublishChoices, localAi: true })).toThrow(/Add a local/)
  })
})

describe('publishing ZIP', () => {
  it('uses one reviewed snapshot for assets and JSON, never stale studio video', async () => {
    const stats = withLocalCopilot(sampleStats('heavy', 2025), exampleUsage(2025))
    const renderVideo = vi.fn(async (selected: WrappedStats) => {
      expect(selected.localCopilot).toBeUndefined()
      return { blob: new Blob(['fresh']), fileName: 'fresh.webm' }
    })
    setPrepared(videoKey(stats.username, stats.year, 'vertical'), { blob: new Blob(['stale-secret']), fileName: 'old.mp4', aspect: 'vertical' })
    try {
      const choices = { ...defaultPublishChoices, unused: 'not-for-publication' }
      const result = await packPublication({ stats, choices, savedAt, deps, sizes: ['square'], renderVideo })
      const files = unzipSync(result.bytes)
      const manifest = JSON.parse(text(files['manifest.json']!))
      expect(manifest.entries).toEqual(Object.entries(files).filter(([name]) => name !== 'manifest.json').map(([path, bytes]) => ({ path, bytes: bytes.length })))
      expect(text(files['video.webm']!)).toBe('fresh')
      expect(files['video.mp4']).toBeUndefined()
      const html = text(files['index.html']!)
      expect(html).toContain('Make your own Wrapped')
      expect(html).toContain('Published snapshot')
      expect(html).toContain('src="video.webm"')
      expect(html).toContain("default-src 'none'")
      expect(html).not.toContain('localCopilot')
      expect(JSON.parse(text(files['wrapped.json']!)).stats).toEqual(result.stats)
      expect(text(files['wrapped.json']!)).not.toContain('not-for-publication')
      expect(renderVideo).toHaveBeenCalledOnce()
    } finally { clear() }
  })

  it('makes opted-in AI values visible and escapes hostile text', async () => {
    const stats = withLocalCopilot(sampleStats('heavy', 2025), exampleUsage(2025))
    stats.profile.name = '</script><img src=x onerror=alert(1)>'
    const result = await packPublication({ stats, choices: { ...defaultPublishChoices, localAi: true }, deps, sizes: ['square'] })
    const files = unzipSync(result.bytes)
    const html = text(files['index.html']!)
    expect(html).toContain('Local AI usage')
    expect(html).toContain('All selected local AI aggregates')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toMatch(/fetch\(|api\.github\.com|src="https:|<form/)
    expect(JSON.parse(text(files['wrapped.json']!)).stats.localCopilot).toBeDefined()
  })

  it('rejects cancellation and oversized video without silently dropping it', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(packPublication({ stats: sampleStats('heavy', 2025), choices: defaultPublishChoices, deps, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    await expect(packPublication({
      stats: sampleStats('heavy', 2025), choices: defaultPublishChoices, deps, sizes: ['square'],
      renderVideo: async () => ({ blob: new Blob([new Uint8Array(MAX_PUBLISH_BYTES + 1)]), fileName: 'large.mp4' }),
    })).rejects.toThrow(/90 MiB/)
  })
})
