/** Top repositories by collected activity (commits + PRs + issues). */
import type { CollectedData, RawRepo } from '../../data/types.ts'
import type { TopRepo } from '../types.ts'
import type { CleanSamples } from './shared.ts'
import { isOwnRepo } from './shared.ts'

export const MAX_TOP_REPOS = 8

export interface RepoActivity {
  fullName: string
  activity: number
}

/**
 * Activity per repo (key = lower-cased `owner/name`) = collected commits + PRs + issues in the stats year.
 * Reviewers who author little code would otherwise get an empty list, so when none of those exist the
 * reviewed/commented threads are used instead.
 */
export function activityByRepo(samples: CleanSamples): Map<string, RepoActivity> {
  const map = new Map<string, RepoActivity>()
  const bump = (fullName: string) => {
    const key = fullName.toLowerCase()
    const entry = map.get(key)
    if (entry) entry.activity += 1
    else map.set(key, { fullName, activity: 1 })
  }
  for (const c of samples.commits) bump(c.repo)
  for (const p of samples.pullRequests) bump(p.repo)
  for (const i of samples.issues) bump(i.repo)
  if (map.size === 0) {
    for (const t of samples.reviewedThreads) bump(t.repo)
    for (const t of samples.commentedThreads) bump(t.repo)
  }
  return map
}

export function repoLookup(repos: readonly RawRepo[]): Map<string, RawRepo> {
  return new Map(repos.map((r) => [r.fullName.toLowerCase(), r]))
}

export function computeTopRepos(data: CollectedData, activity: ReadonlyMap<string, RepoActivity>): TopRepo[] {
  const known = repoLookup(data.repos)
  return [...activity.entries()]
    .map(([key, entry]): TopRepo => {
      const raw = known.get(key)
      const fullName = raw?.fullName ?? entry.fullName
      return {
        fullName,
        url: raw?.url ?? `https://github.com/${fullName}`,
        activity: entry.activity,
        activityComplete: data.activityComplete === true &&
          data.samples.commits.length + data.samples.pullRequests.length + data.samples.issues.length > 0,
        isOwn: isOwnRepo(fullName, data.username),
        language: raw?.language ?? null,
        stars: raw?.stars ?? 0,
      }
    })
    .sort((a, b) => b.activity - a.activity || a.fullName.localeCompare(b.fullName, 'en'))
    .slice(0, MAX_TOP_REPOS)
}
