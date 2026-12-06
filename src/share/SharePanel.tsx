import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { WrappedStats } from '../stats/types.ts'
import { deepLinkFor } from './link.ts'
import { Icon } from '../app/components/icons.tsx'
import { onRadioGroupKeyDown, radioTabIndex } from '../app/radioGroup.ts'
import { imageSizes, videoSizes } from '../render/types.ts'
import type { ImageSizeId, VideoAspectId } from '../render/types.ts'
import { buildShareText } from '../stats/copy.ts'
import { altFor, cards, getCard, resolveThemeId } from '../cards/registry.ts'
import type { CardKind } from '../cards/types.ts'
import { buildZip, downloadBlob, fileNameFor } from '../cards/export.ts'
import { renderCard } from '../cards/render.ts'
import type { ExportProgress, ExportSupport } from '../video/types.ts'
import { soundtrackInputFor } from '../video/types.ts'
import { AbortedError } from '../data/errors.ts'
import { defaultVideoAspect } from '../video/aspect.ts'
import { NetworkGlyph } from './icons.tsx'
import { MASTODON_STORAGE_KEY, buildNetworkIntent, networkIds, networks, normalizeInstance } from './intents.ts'
import type { NetworkId } from './intents.ts'
import { copyImage, copyPlainText, detectCaps, nativeShare, pickStrategy, runPrimaryShare } from './flow.ts'
import type { ShareCaps } from './flow.ts'
import {
  clear as clearStore,
  getPrepared,
  getVersion,
  mainFlavor,
  releaseUrls,
  setPrepared,
  subscribe,
  urlFor,
  videoKey,
} from './exportStore.ts'
import { SaveOfflineButton } from '../offline/SaveOfflineButton.tsx'
import PublishPanel from '../publish/PublishPanel.tsx'
import { usageBrand } from '../copilotCli/blend.ts'
import {
  canPublishPublicShare,
  canPublishSnapshot,
  knownPublicShareLink,
  prepareWrappedShare,
  publicShareHref,
  publishPublicShare,
  unpublishPublicShare,
  warmPublicShare,
} from './publicShareApi.ts'
import { isPrivateInclusive } from './publicSnapshot.ts'
import { PublicLinkCard, type PublicLinkMode } from './PublicLinkCard.tsx'
import { isSignInEnabled } from '../auth/config.ts'
import { getTokenLogin } from '../boost/tokenStore.ts'
import './SharePanel.css'

const THEME = 'dark' as const
const sizeIds = Object.keys(imageSizes) as ImageSizeId[]
const aspectIds: VideoAspectId[] = ['vertical', 'square', 'landscape']
const aspectShort: Record<VideoAspectId, string> = {
  vertical: '9:16',
  square: '1:1',
  landscape: '16:9',
}

/** Wide feeds like landscape; Threads and stories like tall images. */
const defaultSizeFor: Record<NetworkId, ImageSizeId> = {
  x: 'landscape',
  linkedin: 'landscape',
  bluesky: 'landscape',
  mastodon: 'landscape',
  threads: 'portrait',
}

function loadInstance(): string {
  try {
    return window.localStorage.getItem(MASTODON_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function openComposer(href: string): void {
  window.open(href, '_blank', 'noopener,noreferrer')
}

const probeFile = (): File =>
  new File([new Blob(['x'], { type: 'image/png' })], 'probe.png', {
    type: 'image/png',
  })

function Btn({
  children,
  onClick,
  primary,
  disabled,
  busy,
  title,
  label,
  className = '',
}: {
  children: ReactNode
  onClick: () => void
  primary?: boolean
  disabled?: boolean
  busy?: boolean
  title?: string
  label?: string
  className?: string
}) {
  return (
    <button
      type="button"
      className={`sp-btn${primary ? ' sp-btn--primary' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      title={title}
      aria-label={label}
    >
      {children}
    </button>
  )
}

export default function SharePanel({ stats, demo = false }: { stats: WrappedStats; demo?: boolean }) {
  const [wantedKind, setKind] = useState<CardKind>('summary')
  const [size, setSize] = useState<ImageSizeId>(() => (window.matchMedia?.('(pointer: coarse)').matches ? 'portrait' : 'landscape'))
  const sizeTouched = useRef(false)
  const [customText, setCustomText] = useState<string | null>(null)
  const [instance, setInstance] = useState(loadInstance)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [zip, setZip] = useState<{ done: number; total: number } | null>(null)
  const [caps] = useState<ShareCaps>(() => detectCaps(probeFile()))
  const [readyKey, setReadyKey] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)
  const [publicLink, setPublicLink] = useState(() => knownPublicShareLink(stats.username, stats.year) ?? '')
  const [published, setPublished] = useState(() => knownPublicShareLink(stats.username, stats.year) !== null)
  const [publicBusy, setPublicBusy] = useState<'publish' | 'update' | 'unpublish' | null>(null)
  const preview = useRef<HTMLDivElement>(null)
  const instanceInput = useRef<HTMLInputElement>(null)
  const blobs = useRef(new Map<string, Promise<Blob>>())
  const statsRef = useRef(stats)

  const link = useMemo(() => deepLinkFor(stats), [stats])
  const visibleLink = publicLink || link
  const defaultText = useMemo(() => buildShareText(stats, visibleLink), [stats, visibleLink])
  const availableCards = useMemo(() => cards.filter((c) => c.available(stats)), [stats])
  const kind = availableCards.some((c) => c.kind === wantedKind) ? wantedKind : 'summary'
  const text = customText ?? defaultText
  const def = getCard(kind)
  const dims = imageSizes[size]
  const validInstance = normalizeInstance(instance)
  const title = `GitHub Wrapped ${stats.year}`
  const strategy = pickStrategy(caps)
  const previewReady = readyKey === `${kind}:${size}`

  const getBlob = useCallback((k: CardKind, s: ImageSizeId): Promise<Blob> => {
    const key = `${k}:${s}`
    let p = blobs.current.get(key)
    if (!p) {
      p = renderCard({
        kind: k,
        size: s,
        theme: THEME,
        stats: statsRef.current,
      }).then((r) => r.blob())
      p.catch(() => blobs.current.delete(key))
      blobs.current.set(key, p)
    }
    return p
  }, [])
  const fileNameOf = useCallback(
    (k: CardKind, s: ImageSizeId) =>
      fileNameFor({
        year: stats.year,
        username: stats.username,
        kind: k,
        size: s,
        theme: resolveThemeId(getCard(k), THEME),
      }),
    [stats.year, stats.username],
  )

  useEffect(() => {
    statsRef.current = stats
    blobs.current.clear()
  }, [stats])

  // Live preview at reduced scale; then warm the full-size PNG so the click needs no rendering.
  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      void renderCard({
        kind,
        size,
        theme: THEME,
        stats,
        scale: Math.min(1, 720 / imageSizes[size].width),
        dom: true,
      })
        .then((r) => {
          if (cancelled || !preview.current) return
          const c = r.canvas as HTMLCanvasElement
          c.className = 'sp-canvas'
          c.setAttribute('role', 'img')
          c.setAttribute('aria-label', r.alt)
          preview.current.replaceChildren(c)
          setReadyKey(`${kind}:${size}`)
          window.setTimeout(() => {
            if (!cancelled) void getBlob(kind, size).catch(() => undefined)
          }, 50)
        })
        .catch(() => undefined)
    }, 30)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [kind, size, stats, getBlob])

  useEffect(() => () => releaseUrls(), [])
  useEffect(() => {
    if (!copiedLink) return
    const t = window.setTimeout(() => setCopiedLink(false), 2200)
    return () => window.clearTimeout(t)
  }, [copiedLink])

  const sizeForNetwork = (n: NetworkId): ImageSizeId => (sizeTouched.current ? size : defaultSizeFor[n])
  const intentFor = (n: NetworkId) =>
    buildNetworkIntent(n, {
      text,
      url: visibleLink,
      instance: validInstance ?? undefined,
    })
  const textForShareUrl = (url: string) =>
    customText === null ? buildShareText(stats, url) : customText.split(visibleLink).join(url)

  useEffect(() => {
    let active = true
    void warmPublicShare(stats.username, stats.year).then(
      (state) => {
        if (!active) return
        setPublished(state.url !== null)
        setPublicLink(state.url ?? '')
      },
      () => undefined,
    )
    return () => {
      active = false
    }
  }, [stats.username, stats.year])

  const linkForAction = async (): Promise<string> => {
    const shared = await prepareWrappedShare(stats)
    if (!shared) return visibleLink
    setPublicLink(shared)
    setPublished(true)
    return shared
  }

  const persistInstance = (value: string) => {
    setInstance(value)
    try {
      const host = normalizeInstance(value)
      if (host) window.localStorage.setItem(MASTODON_STORAGE_KEY, host)
      else if (!value.trim()) window.localStorage.removeItem(MASTODON_STORAGE_KEY)
    } catch {
      /* storage may be blocked; the field still works for this visit */
    }
  }

  const onPrimary = async () => {
    setBusy('primary')
    setStatus('')
    const popup = strategy === 'copy-and-compose' ? window.open('about:blank', '_blank') : null
    if (popup) popup.opener = null
    try {
      const shareUrl = await linkForAction()
      const shareText = textForShareUrl(shareUrl)
      const x = buildNetworkIntent('x', {
        text: shareText,
        url: shareUrl,
        instance: validInstance ?? undefined,
      })
      const res = await runPrimaryShare({
        blob: getBlob(kind, size),
        fileName: fileNameOf(kind, size),
        text: shareText,
        url: shareUrl,
        title,
        composeLabel: 'X',
        compose: () => {
          if (!x.href) return
          if (popup) popup.location.href = x.href
          else openComposer(x.href)
        },
      })
      setStatus(res.message)
    } catch {
      popup?.close()
      setStatus('Could not prepare the share. Try again, or use Download PNG instead.')
    } finally {
      setBusy(null)
    }
  }

  const onNetwork = async (n: NetworkId, popup: Window | null) => {
    const info = networks[n]
    try {
      const shareUrl = await linkForAction()
      const shareText = textForShareUrl(shareUrl)
      const intent = buildNetworkIntent(n, {
        text: shareText,
        url: shareUrl,
        instance: validInstance ?? undefined,
      })
      if (intent.href && popup) popup.location.href = intent.href
      if (info.imagePaste) {
        const ok = await copyImage(getBlob(kind, sizeForNetwork(n)))
        setStatus(
          ok ? `Image copied. Paste it into your ${info.label} post (⌘/Ctrl+V).` : `Use Download PNG to attach your card to ${info.label}.`,
        )
      } else {
        const ok = await copyPlainText(shareText)
        setStatus(
          ok ? `Your post text is copied. Paste it into your ${info.label} post.` : `Could not copy the post text for ${info.label}.`,
        )
      }
    } catch (error) {
      popup?.close()
      setStatus(error instanceof Error ? error.message : 'Could not prepare this share.')
    }
  }

  const onCopyLink = async () => {
    try {
      const ok = await copyPlainText(await linkForAction())
      setCopiedLink(ok)
      setStatus(ok ? 'Link copied.' : 'Could not copy. Select the link and copy it manually.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not publish this share link.')
    }
  }
  const onCopyText = async () => {
    try {
      const shareUrl = await linkForAction()
      setStatus((await copyPlainText(textForShareUrl(shareUrl))) ? 'Post text copied.' : 'Could not copy the text.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not publish this share link.')
    }
  }
  const runPublish = async (kind: 'publish' | 'update') => {
    setPublicBusy(kind)
    setStatus('')
    try {
      const url = await publishPublicShare(stats, false)
      if (url) {
        setPublicLink(url)
        setPublished(true)
        setStatus(
          kind === 'publish'
            ? 'Your public link is live. Anyone with it can watch your recap, no sign-in needed.'
            : 'Your public link now shows your latest stats.',
        )
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not publish your Wrapped.')
    } finally {
      setPublicBusy(null)
    }
  }
  const onUnpublish = async () => {
    if (!window.confirm(`Unpublish your ${stats.year} Wrapped? The public link will stop working.`)) return
    setPublicBusy('unpublish')
    try {
      await unpublishPublicShare(stats.username, stats.year)
      setPublished(false)
      setPublicLink('')
      setStatus('Your public link has been unpublished.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not unpublish this Wrapped.')
    } finally {
      setPublicBusy(null)
    }
  }
  const canManage = published && canPublishPublicShare(stats.username)
  const publicMode: PublicLinkMode | null = demo
    ? null
    : published
    ? 'live'
    : canPublishSnapshot(stats)
      ? 'ready'
      : isSignInEnabled() && getTokenLogin() === null
        ? 'signin'
        : null
  const onCopyImage = async () => {
    const ok = await copyImage(getBlob(kind, size))
    setStatus(ok ? 'Image copied to your clipboard.' : 'Image copy is not supported here. Use Download PNG.')
  }
  const onDownload = async () => {
    try {
      downloadBlob(await getBlob(kind, size), fileNameOf(kind, size))
      setStatus('Download started.')
    } catch {
      setStatus('Could not create the image.')
    }
  }
  const onZip = async () => {
    setZip({ done: 0, total: 1 })
    try {
      const blob = await buildZip(
        stats,
        {
          sizes: [size],
          themes: [THEME],
          kinds: availableCards.filter((c) => !c.group).map((c) => c.kind),
        },
        { onProgress: (done, total) => setZip({ done, total }) },
      )
      downloadBlob(blob, `github-wrapped-${stats.year}-${stats.username}-${size}.zip`)
      setStatus('ZIP download started.')
    } catch {
      setStatus('Could not build the ZIP.')
    } finally {
      setZip(null)
    }
  }

  return (
    <section className="sp" data-testid="share-panel" aria-label="Share your Wrapped">
      {publicMode && (
        <PublicLinkCard
          mode={publicMode}
          stats={stats}
          link={visibleLink}
          previewLink={publicShareHref(stats.username, stats.year)}
          canManage={canManage}
          busy={publicBusy}
          copied={copiedLink}
          privateRun={isPrivateInclusive(stats)}
          onPublish={() => void runPublish('publish')}
          onCopy={() => void onCopyLink()}
          onUpdate={() => void runPublish('update')}
          onUnpublish={() => void onUnpublish()}
        />
      )}
      <div className="sp-grid">
        <div className="sp-card sp-preview">
          <div className="sp-pickers">
            <label className="sp-field">
              <span>Card</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as CardKind)} data-testid="share-kind">
                {availableCards.map((c) => (
                  <option key={c.kind} value={c.kind}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="sp-field">
              <span id="sp-size-label">Size</span>
              <div className="sp-seg" role="radiogroup" aria-labelledby="sp-size-label" onKeyDown={onRadioGroupKeyDown}>
                {sizeIds.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={size === s}
                    tabIndex={radioTabIndex(size === s)}
                    className="sp-chip"
                    onClick={() => {
                      sizeTouched.current = true
                      setSize(s)
                    }}
                  >
                    {imageSizes[s].label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="sp-frame" style={{ aspectRatio: `${dims.width} / ${dims.height}` }} data-size={size}>
            {!previewReady && <span className="sp-skeleton" aria-hidden="true" />}
            <div ref={preview} className="sp-canvas-host" />
          </div>
          <p className="sp-meta">
            {def.title} · {dims.width}×{dims.height} PNG
            {kind === 'copilot' ? ' · always Pearl theme' : ''}
          </p>
          <p className="wr-sr-only">{altFor(kind, stats)}</p>
        </div>

        <div className="sp-card sp-actions">
          <div className="sp-primary">
            <Btn primary busy={busy === 'primary'} onClick={() => void onPrimary()} className="sp-btn--big">
              <Icon name="share" size={20} />
              {busy === 'primary' ? 'Getting your card ready…' : 'Share my Wrapped'}
            </Btn>
            <p className="sp-hint">
              {strategy === 'native-files'
                ? 'Opens your device’s share sheet with your card attached.'
                : strategy === 'native-text'
                  ? 'Opens your device’s share sheet with your text and link.'
                  : 'Copies your card, then opens X ready to post. Just paste.'}
            </p>
          </div>

          <p className="sp-status" role="status" aria-live="polite" data-testid="share-status">
            {status}
          </p>

          <div>
            <h3 className="sp-h">Post to</h3>
            <ul className="sp-networks">
              {networkIds.map((n) => {
                const info = networks[n]
                const intent = intentFor(n)
                const inner = (
                  <>
                    <NetworkGlyph id={n} size={20} />
                    <span>{info.label}</span>
                  </>
                )
                return (
                  <li key={n}>
                    {intent.href ? (
                      <a
                        className="sp-net"
                        href={intent.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`share-${n}`}
                        onClick={(event) => {
                          event.preventDefault()
                          const popup = window.open('about:blank', '_blank')
                          if (popup) popup.opener = null
                          void onNetwork(n, popup)
                        }}
                      >
                        {inner}
                        <span className="wr-sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        className="sp-net"
                        aria-disabled="true"
                        data-testid={`share-${n}`}
                        onClick={() => {
                          setStatus('Enter your Mastodon server first, for example mastodon.social.')
                          instanceInput.current?.focus()
                        }}
                      >
                        {inner}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
            <div className="sp-instance">
              <label htmlFor="sp-instance">Your Mastodon server</label>
              <input
                id="sp-instance"
                ref={instanceInput}
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="mastodon.social"
                value={instance}
                onChange={(e) => persistInstance(e.target.value)}
                aria-invalid={instance.trim() !== '' && !validInstance}
                aria-describedby="sp-instance-help"
                data-testid="share-instance"
              />
              <span id="sp-instance-help" className="sp-help">
                {instance.trim() !== '' && !validInstance
                  ? 'Enter just the server name, like mastodon.social (no https:// or path).'
                  : 'Remembered on this device only.'}
              </span>
            </div>
            <p className="sp-help">
              Networks can’t attach images from a link, so we copy your card first. Paste it into the post. LinkedIn shares the link only.
            </p>
          </div>

          <div>
            <h3 className="sp-h">{publicMode === 'live' ? 'Files' : 'Link and files'}</h3>
            {publicMode !== 'live' && (
              <div className="sp-linkrow">
                <input
                  className="sp-link"
                  readOnly
                  value={visibleLink}
                  aria-label="Link to your Wrapped"
                  onFocus={(e) => e.currentTarget.select()}
                  data-testid={publicMode ? undefined : 'share-link'}
                />
                <Btn onClick={() => void onCopyLink()} className="sp-btn--fixed">
                  <Icon name={copiedLink ? 'check' : 'globe'} size={18} />
                  {copiedLink ? 'Copied' : 'Copy link'}
                </Btn>
              </div>
            )}
            <div className="sp-row">
              <Btn onClick={() => void onCopyText()}>Copy text</Btn>
              <Btn label="Copy image of the selected card" onClick={() => void onCopyImage()}>
                Copy image
              </Btn>
              <Btn label="Download PNG of the selected card" onClick={() => void onDownload()}>
                <Icon name="arrow-down" size={18} />
                Download PNG
              </Btn>
              <Btn onClick={() => void onZip()} disabled={zip !== null} busy={zip !== null}>
                {zip ? `Building ${zip.done}/${zip.total}…` : 'All cards (ZIP)'}
              </Btn>
            </div>
            <SaveOfflineButton stats={stats} />
            <PublishPanel stats={stats} />
          </div>

          <TextEditor text={text} defaultText={defaultText} onChange={setCustomText} link={visibleLink} />
        </div>
      </div>

      <VideoShare stats={stats} title={title} setStatus={setStatus} prepareLink={linkForAction} />

      <div className="sp-privacy">
        <Icon name="lock" size={18} />
        <div>
          <p>
            When you share a personal link, a small public-only snapshot is uploaded so anyone can view it without signing in. Private Boost
            and local Copilot data are excluded. You can unpublish it above or under Privacy on the About page; image exports stay on your device.
          </p>
          <details className="sp-more">
            <summary>Why is my link preview generic?</summary>
            <p>
              This site is static, so there is no server to draw a personal preview image. Attach your card to the post for the full effect.
            </p>
          </details>
        </div>
      </div>
    </section>
  )
}

function TextEditor({
  text,
  defaultText,
  onChange,
  link,
}: {
  text: string
  defaultText: string
  onChange: (v: string | null) => void
  link: string
}) {
  return (
    <details className="sp-edit">
      <summary>Edit text</summary>
      <textarea
        className="sp-textarea"
        rows={4}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Post text"
        aria-describedby="sp-limits"
        data-testid="share-text"
      />
      <ul className="sp-limits" id="sp-limits">
        {networkIds
          .filter((n) => networks[n].limit !== null)
          .map((n) => {
            const intent = buildNetworkIntent(n, { text, url: link })
            return (
              <li key={n} data-over={intent.truncated || undefined}>
                {networks[n].label} {intent.length}/{intent.limit}
                {intent.truncated ? ' · will be shortened' : ''}
              </li>
            )
          })}
      </ul>
      {text !== defaultText && (
        <button type="button" className="sp-linkbtn" onClick={() => onChange(null)}>
          Reset to default
        </button>
      )}
    </details>
  )
}

function VideoShare({
  stats,
  title,
  setStatus,
  prepareLink,
}: {
  stats: WrappedStats
  title: string
  setStatus: (s: string) => void
  prepareLink: () => Promise<string>
}) {
  const [support, setSupport] = useState<ExportSupport | null | undefined>(undefined)
  const [aspect, setAspect] = useState<VideoAspectId>(defaultVideoAspect)
  const [wantedKind, setWantedKind] = useState<'main' | 'copilot'>('main')
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [error, setError] = useState('')
  const abort = useRef<AbortController | null>(null)
  useSyncExternalStore(subscribe, getVersion, getVersion)
  const hasExport = !!stats.localCopilot
  const brand = usageBrand(stats.localCopilot)
  const kind = hasExport ? wantedKind : 'main'
  const key = videoKey(stats.username, stats.year, aspect, kind === 'copilot' ? 'copilot' : mainFlavor(stats))
  const prepared = getPrepared(key)

  useEffect(() => {
    let cancelled = false
    void import('../video/export/index.ts')
      .then((m) => m.detectExportSupport())
      .then((s) => !cancelled && setSupport(s))
      .catch(() => !cancelled && setSupport(null))
    return () => {
      cancelled = true
    }
  }, [])
  useEffect(() => () => abort.current?.abort(), [])

  if (support === undefined) return null
  if (!support || !(support.mp4 || support.webm)) {
    return (
      <div className="sp-card sp-video" data-testid="share-video-unsupported">
        <h3 className="sp-h">Share the video</h3>
        <p className="sp-help">
          Video export isn’t available in this browser. Open this page in a recent Chrome, Edge or Safari to make your MP4.
        </p>
      </div>
    )
  }

  const format = support.preferred === 'webm' ? 'WebM' : 'MP4'
  const phaseLabel: Record<ExportProgress['phase'], string> = {
    preparing: 'Preparing',
    rendering: 'Rendering frames',
    encoding: 'Encoding',
    muxing: 'Packaging',
    done: 'Done',
  }

  const prepare = async () => {
    setError('')
    const ac = new AbortController()
    abort.current = ac
    setProgress({ phase: 'preparing', fraction: 0 })
    try {
      const [exp, tl, au] = await Promise.all([
        import('../video/export/index.ts'),
        import('../video/timeline/index.ts'),
        import('../video/audio/index.ts').catch(() => null),
      ])
      const project = tl.buildVideoProject(stats, { aspect, kind })
      const audio = au ? await au.renderSoundtrack(soundtrackInputFor(project)).catch(() => null) : null
      await project.preload()
      if (ac.signal.aborted) throw new AbortedError()
      const res = await exp.exportVideo({
        project,
        audio,
        meta: {
          username: stats.username,
          year: stats.year,
          ...(kind === 'copilot' ? { variant: 'copilot' } : {}),
        },
        videoBitrate: project.size.width >= 1920 ? 6_000_000 : 4_500_000,
        onProgress: setProgress,
        signal: ac.signal,
      })
      setPrepared(key, {
        blob: res.blob,
        fileName: res.fileName,
        aspect,
        source: 'share',
      })
      setStatus(`Your ${res.extension.toUpperCase()} is ready. Share it or download it below.`)
    } catch (err) {
      if (ac.signal.aborted || err instanceof AbortedError) setStatus('Video preparation cancelled.')
      else setError('We couldn’t make the video in this browser. The cards above still work.')
    } finally {
      setProgress(null)
      abort.current = null
    }
  }

  const canShareFile = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  const shareVideo = async () => {
    if (!prepared) return
    const file = new File([prepared.blob], prepared.fileName, {
      type: prepared.blob.type || 'video/mp4',
    })
    if (!canShareFile || !navigator.canShare({ files: [file] })) {
      downloadBlob(prepared.blob, prepared.fileName)
      setStatus('Your browser can’t share files directly, so we downloaded the video. Attach it to your post.')
      return
    }
    try {
      const shareUrl = await prepareLink()
      const shareText = buildShareText(stats, shareUrl)
      const res = await nativeShare({
        files: [file],
        text: shareText,
        url: shareUrl,
        title,
      })
      if (res.status === 'shared') setStatus('Shared. Thanks for spreading the word!')
      else if (res.status === 'failed') setStatus(res.message)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not prepare the public share link.')
    }
  }

  const url = prepared ? urlFor(key) : undefined
  const pct = Math.round((progress?.fraction ?? 0) * 100)

  return (
    <div className="sp-card sp-video" data-testid="share-video">
      <div className="sp-video-head">
        <div>
          <h3 className="sp-h">Share the video</h3>
          <p className="sp-help">
            {kind === 'copilot' ? 'About 25 seconds' : hasExport ? 'About 75 seconds' : 'About a minute'}, made right here in your browser.
            Preparing takes a moment, then sharing is one tap.
          </p>
        </div>
        <div className="sp-video-pickers">
          {hasExport && (
            <div className="sp-seg" role="radiogroup" aria-label="Video cut" data-testid="share-video-kind" onKeyDown={onRadioGroupKeyDown}>
              <button
                type="button"
                role="radio"
                aria-checked={kind === 'main'}
                tabIndex={radioTabIndex(kind === 'main')}
                className="sp-chip"
                disabled={progress !== null}
                onClick={() => setWantedKind('main')}
                title={`Your whole year, with your ${brand} usage folded in`}
              >
                Full year
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={kind === 'copilot'}
                tabIndex={radioTabIndex(kind === 'copilot')}
                className="sp-chip"
                disabled={progress !== null}
                onClick={() => setWantedKind('copilot')}
                title={`A short cut with just your ${brand} usage`}
              >
                AI usage only
              </button>
            </div>
          )}
          <div className="sp-seg" role="radiogroup" aria-label="Video format" onKeyDown={onRadioGroupKeyDown}>
            {aspectIds.map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={aspect === a}
                tabIndex={radioTabIndex(aspect === a)}
                className="sp-chip"
                disabled={progress !== null}
                onClick={() => setAspect(a)}
                title={videoSizes[a].label}
              >
                {aspectShort[a]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {progress ? (
        <div className="sp-row sp-row--center">
          <div
            className="sp-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            aria-label="Video export progress"
          >
            <div className="sp-progress-bar" style={{ width: `${pct}%` }} />
            <span className="sp-progress-label">
              {phaseLabel[progress.phase]} · {pct}%
            </span>
          </div>
          <Btn onClick={() => abort.current?.abort()}>Cancel</Btn>
        </div>
      ) : prepared ? (
        <div className="sp-ready">
          {url && (
            <video
              className="sp-videoel"
              src={url}
              controls
              playsInline
              preload="metadata"
              aria-label={`Your Wrapped video, ${aspectShort[prepared.aspect]}`}
            />
          )}
          <div className="sp-ready-actions">
            <p className="sp-ok">
              <Icon name="check" size={18} /> {prepared.source === 'studio' ? 'Video ready from the studio' : 'Video ready'}
            </p>
            <div className="sp-row">
              <Btn primary onClick={() => void shareVideo()}>
                <Icon name="share" size={18} />
                {canShareFile ? 'Share video' : 'Download to share'}
              </Btn>
              <Btn onClick={() => downloadBlob(prepared.blob, prepared.fileName)}>
                <Icon name="arrow-down" size={18} />
                Download {prepared.fileName.split('.').pop()?.toUpperCase()}
              </Btn>
              <Btn onClick={() => clearStore(key)}>Make a new one</Btn>
            </div>
          </div>
        </div>
      ) : (
        <div className="sp-row">
          <Btn primary onClick={() => void prepare()}>
            <Icon name="play" size={18} />
            Prepare {format}
          </Btn>
        </div>
      )}
      {error && (
        <p className="sp-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
