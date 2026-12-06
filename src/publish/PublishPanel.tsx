import { useEffect, useRef, useState } from 'react'
import { downloadBlob } from '../cards/export.ts'
import type { WrappedStats } from '../stats/types.ts'
import type { VideoAspectId } from '../render/types.ts'
import { defaultPublishChoices, hasPrivateCounts, preparePublication, type PublishChoices } from './data.ts'

export default function PublishPanel({ stats }: { stats: WrappedStats }) {
  const [source, setSource] = useState({ stats, revision: 0 })
  if (source.stats !== stats) setSource({ stats, revision: source.revision + 1 })
  return <PublishForm key={source.revision} stats={stats} />
}

function PublishForm({ stats }: { stats: WrappedStats }) {
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<PublishChoices>({ ...defaultPublishChoices })
  const [video, setVideo] = useState(false)
  const [aspect, setAspect] = useState<VideoAspectId>('vertical')
  const [confirmed, setConfirmed] = useState(false)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [bundle, setBundle] = useState<Blob | null>(null)
  const controller = useRef<AbortController | null>(null)
  const reviewRevision = useRef({ value: 0 })

  useEffect(() => {
    const revision = reviewRevision.current
    return () => {
      controller.current?.abort()
      revision.value++
    }
  }, [])

  const change = (next: PublishChoices) => {
    reviewRevision.current.value++
    setChoices(next)
    setConfirmed(false)
    setPreview('')
    setBundle(null)
    setError('')
    setMessage('')
  }
  const review = async () => {
    const revision = ++reviewRevision.current.value
    setError('')
    try {
      const selected = preparePublication(stats, choices)
      const { publicationHtml } = await import('./pack.ts')
      if (revision !== reviewRevision.current.value) return
      setPreview(publicationHtml(selected, new Date()))
    } catch (err) {
      if (revision !== reviewRevision.current.value) return
      setError(err instanceof Error ? err.message : 'Could not preview the publication.')
    }
  }
  const build = async () => {
    if (busy || !confirmed || !preview) return
    const current = new AbortController()
    controller.current = current
    setBusy(true)
    setError('')
    setBundle(null)
    try {
      const { packPublication, renderPublicationVideo } = await import('./pack.ts')
      const result = await packPublication({
        stats, choices, signal: current.signal, onProgress: setMessage,
        renderVideo: video ? (selected, signal) => renderPublicationVideo(selected, aspect, signal, setMessage) : undefined,
      })
      if (current.signal.aborted) return
      setBundle(new Blob([result.bytes as BlobPart], { type: 'application/zip' }))
      setMessage(`Ready: ${result.imageCount} cards${result.hasVideo ? ' and a fresh video' : ''}. Nothing has been uploaded.`)
    } catch (err) {
      if (current.signal.aborted) {
        setMessage('Export cancelled. Nothing was uploaded.')
      } else {
        console.error(err)
        setError(err instanceof Error ? err.message : 'Could not build the publication.')
      }
    } finally {
      if (controller.current === current) setBusy(false)
    }
  }
  const templateUrl = import.meta.env.VITE_PUBLISH_TEMPLATE_URL as string | undefined
  const templateLink = templateUrl && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(templateUrl) ? templateUrl : null

  return <div className="of-save">
    <button type="button" className="sp-btn" aria-expanded={open} onClick={() => setOpen(!open)}>Publish on GitHub Pages</button>
    {open && <div>
      <h4>Your report, on your own site</h4>
      <p className="of-note">Download one ZIP for your own template repository. Visitors see your frozen report, not a login screen. No new permissions or uploads from this app.</p>
      <fieldset disabled={busy}>
        <legend>Choose what becomes public</legend>
        <p>Public GitHub stats and cards are included, including profile details, repository names, collaborators, commit words, and highlights.</p>
        <label><input type="checkbox" checked={choices.privateCounts} disabled={!hasPrivateCounts(stats)} onChange={(e) => change({ ...choices, privateCounts: e.target.checked })} /> Include private contribution counts</label><br />
        <label><input type="checkbox" checked={choices.localAi} disabled={!stats.localCopilot} onChange={(e) => change({ ...choices, localAi: e.target.checked })} /> Include local AI usage aggregates (models, tools, dates, hours, and counts; no repo breakdown)</label><br />
        <label><input type="checkbox" checked={choices.billing} onChange={(e) => change({ ...choices, billing: e.target.checked })} /> Include premium requests, AI credits, and billing/cost details</label><br />
        <label><input type="checkbox" checked={video} onChange={(e) => { setVideo(e.target.checked); setBundle(null); setConfirmed(false) }} /> Include a freshly rendered video from these selections</label>
        {video && <label> Video format <select value={aspect} onChange={(e) => { setAspect(e.target.value as VideoAspectId); setBundle(null); setConfirmed(false) }}>
          <option value="vertical">9:16</option><option value="square">1:1</option><option value="landscape">16:9</option>
        </select></label>}
        <p className="of-hint">The studio cache is never reused. Video is optional and rendered at a smaller publishing bitrate. Cancellation during soundtrack preparation waits for that preparation to finish.</p>
        <button type="button" className="sp-btn" onClick={() => void review()}>Preview selected report</button>
        {preview && <>
          <p>Preview contains the selected stats; cards and optional video are generated next.</p>
          <iframe title="Publication preview" sandbox="allow-scripts" srcDoc={preview} style={{ width: '100%', height: 440, border: 0 }} />
          <label><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I reviewed this report and understand the page, JSON, images, video, and repository ZIP will be public. Old Git commits and downloaded copies may remain after removal.</label>
        </>}
      </fieldset>
      <p><button type="button" className="sp-btn" disabled={busy || !confirmed || !preview} onClick={() => void build()}>Build publishing ZIP</button>
        {busy && <button type="button" className="sp-btn" onClick={() => controller.current?.abort()}>Cancel export</button>}</p>
      <p className="sp-status" role="status">{message}</p>
      {error && <p className="sp-error" role="alert">{error}</p>}
      {bundle && <>
        <p>ZIP size: {(bundle.size / 1024 / 1024).toFixed(1)} MiB. {bundle.size > 25 * 1024 * 1024 ? 'Too large for browser upload; use your local Git clone.' : 'Small enough for GitHub browser upload or local Git.'}</p>
        <button type="button" className="sp-btn" onClick={() => downloadBlob(bundle, 'wrapped-site.zip')}>Download wrapped-site.zip</button>
      </>}
      <h4>Publish and update</h4>
      {templateLink ? <p><a href={templateLink} target="_blank" rel="noopener noreferrer">Open the Pages template repository</a></p> : <p className="of-hint">The separate template repository has not been configured yet. Template source is included in this project's templates/personal-wrapped-pages directory.</p>}
      <ol>
        <li>Use this template to create your own public repository, then clone your new repository.</li>
        <li>Copy wrapped-site.zip into its root, commit, and push. Do not unzip it into the repository.</li>
        <li>In Settings / Pages, select GitHub Actions once. Inspect the deployment under Actions and open its Pages URL.</li>
        <li>To update, replace the ZIP and push again. Make your own Wrapped links visitors back to the main site.</li>
      </ol>
      <p className="of-hint">The ZIP limit is 90 MiB; Git warns above 50 MiB and blocks above 100 MiB. Pages is not unlimited video hosting. Noindex discourages search indexing, but does not make the site private.</p>
    </div>}
  </div>
}
