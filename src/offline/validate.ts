/**
 * The saved-Wrapped file format and its validation. Pure (no DOM, no fflate), so the offline page generator,
 * the packer and the importer can all share it.
 *
 * A file is only trusted after it passes `parseSavedJson`: the envelope is checked, then every field the dashboard,
 * the cards and the video read is checked structurally, and finally every link and avatar URL is rewritten to a
 * github.com address (or dropped) so imported text can never smuggle a script URL into a link.
 */
import { accents } from '../brand/colors.ts'
import { isValidUsername } from '../app/username.ts'
import type { WrappedStats } from '../stats/types.ts'

export const SAVED_APP_ID = 'github-wrapped'
export const SAVED_FORMAT = 1
export const SAVED_JSON_NAME = 'wrapped.json'

/** wrapped.json is a few hundred KB in practice; 5 MB leaves room for long bios and many repos. */
export const MAX_JSON_BYTES = 5 * 1024 * 1024
/** A bundle with cards and a video is tens of MB, so the cap is generous. Only wrapped.json is ever inflated. */
export const MAX_ZIP_BYTES = 100 * 1024 * 1024

export interface SavedEnvelope {
  app: typeof SAVED_APP_ID
  format: typeof SAVED_FORMAT
  /** ISO timestamp of the moment the copy was saved. */
  savedAt: string
  siteUrl: string
  stats: WrappedStats
}

export function makeEnvelope(stats: WrappedStats, savedAt: Date, siteUrl: string): SavedEnvelope {
  return { app: SAVED_APP_ID, format: SAVED_FORMAT, savedAt: savedAt.toISOString(), siteUrl, stats }
}

export type SavedFileErrorCode = 'too-big' | 'unreadable' | 'missing-file' | 'not-wrapped' | 'newer-format'

const messages: Record<SavedFileErrorCode, string> = {
  'too-big': 'That file is too big to be a saved Wrapped. Pick the ZIP you saved from GitHub Wrapped.',
  unreadable: 'We could not read that file. Pick the ZIP you saved from GitHub Wrapped, or its wrapped.json.',
  'missing-file': 'That ZIP has no wrapped.json inside, so there is nothing to open. Pick the ZIP you saved from GitHub Wrapped.',
  'not-wrapped': 'This file does not look like a GitHub Wrapped. Pick the ZIP you saved from GitHub Wrapped, or its wrapped.json.',
  'newer-format': 'This copy was saved by a newer version of GitHub Wrapped. Open it on the latest version of the site.',
}

export class SavedFileError extends Error {
  code: SavedFileErrorCode
  /** Where validation stopped, for the console. Never shown in the UI. */
  detail: string
  constructor(code: SavedFileErrorCode, detail = '') {
    super(messages[code])
    this.name = 'SavedFileError'
    this.code = code
    this.detail = detail
  }
}

// ───────── URL hygiene ─────────

/** Only plain https github.com links survive; anything else (javascript:, data:, other hosts) falls back. */
export function safeGithubUrl(value: unknown, fallback = 'https://github.com/'): string {
  if (typeof value !== 'string') return fallback
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password) return url.href
  } catch {
    // fall through
  }
  return fallback
}

/** Avatars may only come from GitHub's avatar host; an empty string makes the UI draw its monogram instead. */
export function safeAvatarUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.hostname === 'avatars.githubusercontent.com' && !url.username && !url.password) return url.href
  } catch {
    // fall through
  }
  return ''
}

const REPO_FULL_NAME = /^[\w.-]{1,100}\/[\w.-]{1,100}$/

export function repoUrl(fullName: string): string {
  return REPO_FULL_NAME.test(fullName) ? `https://github.com/${fullName}` : 'https://github.com/'
}

// ───────── Structural checks ─────────

class Invalid extends Error {}

const fail = (path: string): never => {
  throw new Invalid(path)
}

type Check = (value: unknown, path: string, stripUnknown?: boolean) => void

const MAX_STRING = 20_000

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(p)
}
const nonNeg: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) fail(p)
}
const int: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isInteger(v)) fail(p)
}
const str: Check = (v, p) => {
  if (typeof v !== 'string' || v.length > MAX_STRING) fail(p)
}
const bool: Check = (v, p) => {
  if (typeof v !== 'boolean') fail(p)
}
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const iso: Check = (v, p) => {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) fail(p)
}
const oneOf =
  (...allowed: (string | number)[]): Check =>
  (v, p) => {
    if (!allowed.includes(v as string | number)) fail(p)
  }
const nullable =
  (check: Check): Check =>
  (v, p, stripUnknown) => {
    if (v !== null) check(v, p, stripUnknown)
  }
const optional =
  (check: Check): Check =>
  (v, p, stripUnknown) => {
    if (v !== undefined) check(v, p, stripUnknown)
  }
const list =
  (check: Check, max: number, exactly?: number): Check =>
  (v, p, stripUnknown) => {
    if (!Array.isArray(v) || v.length > max || (exactly !== undefined && v.length !== exactly)) fail(p)
    ;(v as unknown[]).forEach((item, i) => check(item, `${p}[${i}]`, stripUnknown))
  }
const shape =
  (fields: Record<string, Check>): Check =>
  (v, p, stripUnknown) => {
    if (!isRecord(v)) return fail(p)
    for (const key of Object.keys(fields)) (fields[key] as Check)(v[key], `${p}.${key}`, stripUnknown)
    if (stripUnknown) {
      for (const key of Object.keys(v)) if (!Object.hasOwn(fields, key)) delete v[key]
    }
  }
const stat = (value: Check): Check => shape({ value, provenance: oneOf('exact', 'sampled', 'detected', 'estimated', 'unavailable'), note: optional(str) })
const accent: Check = (v, p) => {
  if (typeof v !== 'string' || !Object.hasOwn(accents, v)) fail(p)
}
const username: Check = (v, p) => {
  if (typeof v !== 'string' || !isValidUsername(v)) fail(p)
}
const year: Check = (v, p) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 2007 || v > 2100) fail(p)
}

const streak = shape({ days: nonNeg, start: nullable(iso), end: nullable(iso) })
const highlight = shape({ title: str, repo: str, number: num, url: str, hours: nonNeg })

const statsShape = shape({
  schemaVersion: oneOf(1),
  username,
  year,
  generatedAt: str,
  fetchedAt: optional(str),
  isPartialYear: bool,
  through: iso,
  mode: oneOf('public', 'boost'),
  profile: shape({
    login: str,
    id: optional(nonNeg),
    name: nullable(str),
    avatarUrl: str,
    htmlUrl: str,
    bio: nullable(str),
    company: nullable(str),
    location: nullable(str),
    createdAt: str,
    followers: nonNeg,
    following: nonNeg,
    publicRepos: nonNeg,
    publicGists: nonNeg,
    accountAgeYears: nonNeg,
    anniversary: nullable(shape({ date: iso, years: nonNeg })),
    orgs: list(shape({ login: str, avatarUrl: str }), 200),
  }),
  totals: shape({
    contributions: stat(nonNeg),
    commits: stat(nonNeg),
    pullRequests: stat(nonNeg),
    pullRequestsMerged: stat(nonNeg),
    mergeRate: stat(nullable(num)),
    issuesOpened: stat(nonNeg),
    issuesClosed: stat(nonNeg),
    reviews: stat(nonNeg),
    commentedThreads: stat(nonNeg),
    newRepos: stat(nonNeg),
    starsEarned: stat(nonNeg),
    starsGiven: stat(nonNeg),
  }),
  calendar: shape({
    days: list(shape({ date: iso, count: nonNeg, level: oneOf(0, 1, 2, 3, 4) }), 400),
    source: str,
    total: nonNeg,
    activeDays: nonNeg,
    busiestDay: nullable(shape({ date: iso, count: nonNeg })),
    busiestMonth: nullable(shape({ month: int, count: nonNeg })),
    busiestWeekday: nullable(shape({ weekday: int, count: nonNeg })),
    busiestWeek: nullable(shape({ start: iso, count: nonNeg })),
    longestStreak: streak,
    currentStreak: streak,
    quietestStretch: streak,
    byMonth: list(nonNeg, 12, 12),
    byWeekday: list(nonNeg, 7, 7),
    weekendShare: num,
    holidayContributions: list(shape({ date: iso, label: str, count: nonNeg }), 100),
  }),
  yearOverYear: nullable(shape({ previousYear: int, previousTotal: nonNeg, deltaPct: nullable(num) })),
  yearHistory: optional(nullable(list(shape({ year: int, total: nonNeg }), 100))),
  timing: shape({
    hourly: list(nonNeg, 24, 24),
    sampleSize: nonNeg,
    peakHour: nullable(int),
    nightShare: num,
    morningShare: num,
    chronotype: oneOf('night-owl', 'early-bird', 'daytime', 'unknown'),
  }),
  prs: shape({
    fastestMerge: nullable(highlight),
    longestLived: nullable(highlight),
    medianHoursToMerge: nullable(num),
    hottestThread: nullable(shape({ title: str, repo: str, number: num, url: str, kind: oneOf('pr', 'issue'), comments: nonNeg })),
    ossPullRequests: stat(nonNeg),
    ossRepos: stat(nonNeg),
  }),
  topRepos: list(shape({ fullName: str, url: str, activity: nonNeg, isOwn: bool, language: nullable(str), stars: nonNeg }), 200),
  languages: list(shape({ name: str, share: num, color: str, repoCount: nonNeg }), 200),
  commitText: shape({
    sampleSize: nonNeg,
    topWords: list(shape({ word: str, count: nonNeg }), 200),
    topWord: nullable(str),
    emoji: list(shape({ emoji: str, count: nonNeg }), 200),
  }),
  collaborators: list(shape({ login: str, avatarUrl: str, interactions: nonNeg }), 200),
  copilot: shape({
    detected: bool,
    codingAgentPrs: stat(nonNeg),
    codingAgentPrsMerged: stat(nonNeg),
    reviewedByCopilot: stat(nonNeg),
    coAuthoredCommits: stat(nonNeg),
    topAgentRepos: list(shape({ fullName: str, count: nonNeg }), 200),
    premium: nullable(
      shape({
        totalRequests: nonNeg,
        favoriteModel: nullable(str),
        byModel: list(shape({ model: str, requests: nonNeg }), 200),
      }),
    ),
    credits: optional(
      nullable(
        shape({
          tokensIn: nonNeg,
          tokensOut: nonNeg,
          cost: nonNeg,
          byModel: list(shape({ model: str, tokensIn: nonNeg, tokensOut: nonNeg, cost: nonNeg }), 200),
        }),
      ),
    ),
    archetype: shape({ id: str, title: str, tagline: str }),
  }),
  archetype: shape({ id: str, title: str, tagline: str, evidence: list(str, 20), accent }),
  boost: nullable(
    shape({
      includesPrivate: optional(bool),
      privateContributions: optional(nonNeg),
      linesAdded: optional(nonNeg),
      linesDeleted: optional(nonNeg),
      biggestPr: optional(
        shape({ title: str, repo: str, url: str, additions: nonNeg, deletions: nonNeg, changedFiles: nonNeg, isPrivate: optional(bool) }),
      ),
      reviewOutcomes: optional(shape({ approved: nonNeg, changesRequested: nonNeg, commented: nonNeg })),
      discussions: optional(shape({ started: nonNeg, answered: nonNeg })),
      reactionsReceived: optional(nonNeg),
    }),
  ),
  notes: list(str, 100),
})

/** Rewrites every link and avatar in place. `stats` is a fresh `JSON.parse` result, so nothing else holds it yet. */
function sanitizeLinks(stats: WrappedStats): void {
  const { profile, prs } = stats
  profile.htmlUrl = safeGithubUrl(profile.htmlUrl, `https://github.com/${stats.username}`)
  profile.avatarUrl = safeAvatarUrl(profile.avatarUrl)
  for (const org of profile.orgs) org.avatarUrl = safeAvatarUrl(org.avatarUrl)
  for (const person of stats.collaborators) person.avatarUrl = safeAvatarUrl(person.avatarUrl)
  for (const repo of stats.topRepos) repo.url = safeGithubUrl(repo.url, repoUrl(repo.fullName))
  for (const item of [prs.fastestMerge, prs.longestLived, prs.hottestThread]) {
    if (item) item.url = safeGithubUrl(item.url, repoUrl(item.repo))
  }
  const pr = stats.boost?.biggestPr
  if (pr) pr.url = safeGithubUrl(pr.url, repoUrl(pr.repo))
}

/** A fresh, allow-listed computed snapshot for publication; existing saved-file behavior is unchanged. */
export function publicationStats(value: WrappedStats): WrappedStats {
  const stats = structuredClone(value)
  try {
    statsShape(stats, 'stats', true)
  } catch (error) {
    if (error instanceof Invalid) throw new SavedFileError('not-wrapped', error.message)
    throw error
  }
  sanitizeLinks(stats)
  return stats
}

/** Validates already-parsed JSON and returns the envelope with sanitised stats. Throws `SavedFileError`. */
export function parseSavedEnvelope(value: unknown): SavedEnvelope {
  if (!isRecord(value) || value.app !== SAVED_APP_ID) throw new SavedFileError('not-wrapped', 'app')
  if (value.format !== SAVED_FORMAT) {
    throw new SavedFileError(typeof value.format === 'number' && value.format > SAVED_FORMAT ? 'newer-format' : 'not-wrapped', 'format')
  }
  const savedAt = value.savedAt
  if (typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) throw new SavedFileError('not-wrapped', 'savedAt')
  try {
    statsShape(value.stats, 'stats')
  } catch (error) {
    if (error instanceof Invalid) throw new SavedFileError('not-wrapped', error.message)
    throw error
  }
  const stats = value.stats as WrappedStats
  // Saved copies never carry a Copilot export; drop anything a hand-edited file tries to smuggle in.
  delete stats.localCopilot
  sanitizeLinks(stats)
  return {
    app: SAVED_APP_ID,
    format: SAVED_FORMAT,
    savedAt: new Date(savedAt).toISOString(),
    siteUrl: typeof value.siteUrl === 'string' ? value.siteUrl : '',
    stats,
  }
}

/** Parses the text of a wrapped.json. */
export function parseSavedJson(text: string): SavedEnvelope {
  if (text.length > MAX_JSON_BYTES) throw new SavedFileError('too-big', 'json')
  let value: unknown
  try {
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)
  } catch {
    throw new SavedFileError('unreadable', 'json')
  }
  return parseSavedEnvelope(value)
}
