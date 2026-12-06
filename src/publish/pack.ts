import { zipSync, strToU8, type Zippable } from 'fflate'
import { brandConfig } from '../brand/brand.config.ts'
import { zipPlan, type ZipDeps } from '../cards/export.ts'
import { renderCard } from '../cards/render.ts'
import { altFor, getCard } from '../cards/registry.ts'
import { imageSizes, type ImageSizeId, type VideoAspectId } from '../render/types.ts'
import { buildViewerHtml, escapeHtml, type ViewerImage } from '../offline/viewerHtml.ts'
import type { WrappedStats } from '../stats/types.ts'
import { preparePublication, type PublishChoices } from './data.ts'
import { localAiSection } from './localSection.ts'
import { MAX_JSON_BYTES } from '../offline/validate.ts'

export const MAX_PUBLISH_BYTES = 90 * 1024 * 1024
export const MAX_EXPANDED_BYTES = 150 * 1024 * 1024

export interface PublishOptions {
  stats: WrappedStats
  choices: PublishChoices
  savedAt?: Date
  sizes?: ImageSizeId[]
  signal?: AbortSignal
  onProgress?: (message: string) => void
  deps?: ZipDeps
  /** Freshly render from the reviewed snapshot. Never accepts a studio cache entry. */
  renderVideo?: (stats: WrappedStats, signal?: AbortSignal) => Promise<{ blob: Blob; fileName: string }>
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Publication cancelled', 'AbortError')
}

export function publicationHtml(stats: WrappedStats, savedAt: Date, images: ViewerImage[] = [], video: string | null = null): string {
  return buildViewerHtml({
    stats, savedAt, siteUrl: brandConfig.siteUrl, trademarkNotice: brandConfig.trademarkNotice,
    images, video, publication: { extraSection: `${localAiSection(stats.localCopilot)}
<section id="selected-data"><h2>All selected report data</h2><p><a href="wrapped.json" download>Download the computed snapshot</a></p><details><summary>Inspect every selected value</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(JSON.stringify(stats, null, 2))}</pre></details></section>` },
  })
}

export async function packPublication(options: PublishOptions) {
  const stats = preparePublication(options.stats, options.choices)
  const choices: PublishChoices = {
    privateCounts: options.choices.privateCounts, localAi: options.choices.localAi, billing: options.choices.billing,
  }
  const savedAt = options.savedAt ?? new Date()
  const deps = options.deps ?? {
    render: async (spec) => (await renderCard({ ...spec, stats })).blob(),
    yieldToUi: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  }
  const files: Zippable = {}
  const entries: { path: string; bytes: number }[] = []
  let expanded = 0
  const add = (path: string, bytes: Uint8Array, compressed = false) => {
    if (compressed && bytes.byteLength > MAX_JSON_BYTES) throw new Error('The report HTML or JSON exceeds 5 MiB. Reduce the selected data before publishing.')
    if (entries.length >= 500) throw new Error('The site exceeds 500 files. Reduce the selected card sizes before publishing.')
    expanded += bytes.byteLength
    if (expanded > MAX_EXPANDED_BYTES) throw new Error('The expanded site exceeds 150 MiB. Export without video or use a smaller video.')
    files[path] = [bytes, { level: compressed ? 6 : 0 }]
    entries.push({ path, bytes: bytes.byteLength })
  }
  const images: ViewerImage[] = []
  const plan = zipPlan(stats, { sizes: options.sizes ?? ['landscape', 'square', 'portrait', 'story'], themes: ['dark'] })
  for (const [i, spec] of plan.entries()) {
    checkAbort(options.signal)
    options.onProgress?.(`Rendering card ${i + 1}/${plan.length}...`)
    const blob = await deps.render(spec)
    const path = `images/${spec.size}-${String(i + 1).padStart(2, '0')}-${spec.kind}.png`
    add(path, new Uint8Array(await blob.arrayBuffer()))
    images.push({ path, ...imageSizes[spec.size], sizeLabel: imageSizes[spec.size].label, title: getCard(spec.kind).title, alt: altFor(spec.kind, stats) })
    await deps.yieldToUi()
  }
  let video: string | null = null
  if (options.renderVideo) {
    checkAbort(options.signal)
    options.onProgress?.('Rendering a fresh video from your selected stats...')
    const result = await options.renderVideo(stats, options.signal)
    checkAbort(options.signal)
    video = /\.webm$/i.test(result.fileName) ? 'video.webm' : 'video.mp4'
    add(video, new Uint8Array(await result.blob.arrayBuffer()))
  }
  checkAbort(options.signal)
  add('index.html', strToU8(publicationHtml(stats, savedAt, images, video)), true)
  add('wrapped.json', strToU8(JSON.stringify({
    app: 'github-wrapped-published', format: 1, savedAt: savedAt.toISOString(),
    choices, stats,
  })), true)
  add('manifest.json', strToU8(JSON.stringify({ format: 1, entries })), true)
  const bytes = zipSync(files)
  if (bytes.byteLength > MAX_PUBLISH_BYTES) throw new Error('The ZIP exceeds 90 MiB. Export without video or choose a smaller video.')
  checkAbort(options.signal)
  return { bytes, fileName: 'wrapped-site.zip', hasVideo: video !== null, imageCount: images.length, stats }
}

export async function renderPublicationVideo(stats: WrappedStats, aspect: VideoAspectId, signal?: AbortSignal, onProgress?: (message: string) => void) {
  const [{ buildVideoProject }, { exportVideo }, { renderSoundtrack }, { soundtrackInputFor }] = await Promise.all([
    import('../video/timeline/index.ts'), import('../video/export/index.ts'), import('../video/audio/index.ts'), import('../video/types.ts'),
  ])
  checkAbort(signal)
  const project = buildVideoProject(stats, { aspect })
  await project.preload()
  checkAbort(signal)
  onProgress?.('Preparing the video soundtrack...')
  const audio = await renderSoundtrack(soundtrackInputFor(project))
  checkAbort(signal)
  return exportVideo({
    project, audio, signal, meta: { username: stats.username, year: stats.year },
    videoBitrate: 2_000_000,
    onProgress: (p) => onProgress?.(`Video ${p.phase}: ${Math.round(p.fraction * 100)}%`),
  })
}
