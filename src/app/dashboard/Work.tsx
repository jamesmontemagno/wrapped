import { Heading } from '@primer/react-brand/esm'
import type { WrappedStats } from '../../stats/types.ts'
import type { ThreadHighlight, PrHighlight } from '../../stats/types.ts'
import { languageColor } from '../../brand/languageColors.ts'
import { formatCompact, formatHours, formatInt, formatPercent, plural } from '../fmt.ts'
import { formatList, formatRepoActivity } from '../../stats/format.ts'
import { Icon } from '../components/icons.tsx'
import { CountUp } from '../components/CountUp.tsx'
import { ExternalLink, ProvChip, Quiet, Section } from './common.tsx'

function RepoName({ fullName }: { fullName: string }) {
  const [owner, ...rest] = fullName.split('/')
  const name = rest.join('/')
  return (
    <span className="wr-repo__name">
      <span className="wr-repo__owner">{owner}/</span>
      {name}
    </span>
  )
}

function TopRepos({ stats }: { stats: WrappedStats }) {
  const repos = stats.topRepos.slice(0, 6)
  const max = Math.max(1, ...repos.map((r) => r.activity))
  return (
    <div className="wr-card wr-repos">
      <Heading as="h3" size="6" className="wr-h3">Where you spent your time</Heading>
      <p className="wr-muted wr-card__sub">
        Top repositories by your commits, pull requests, and issues.{' '}
        {repos.length > 0 && repos.every((repo) => repo.activityComplete)
          ? 'All available results for the selected year.'
          : 'Observed activity only; + means more may exist. Full collection requires sign-in and available GitHub data.'}
      </p>
      {repos.length === 0 ? (
        <Quiet>No repository activity found yet.</Quiet>
      ) : (
        <ol className="wr-repolist">
          {repos.map((repo, i) => (
            <li key={repo.fullName} className="wr-repo">
              <span className="wr-repo__rank" aria-hidden="true">
                {i + 1}
              </span>
              <div className="wr-repo__body">
                <div className="wr-repo__line">
                  <ExternalLink href={repo.url} className="wr-repo__link">
                    <RepoName fullName={repo.fullName} />
                  </ExternalLink>
                  <span className={`wr-tag ${repo.isOwn ? '' : 'wr-tag--accent'}`}>{repo.isOwn ? 'Yours' : 'Contributed'}</span>
                </div>
                <div className="wr-repo__meta">
                  {repo.language && (
                    <span className="wr-lang">
                      <i style={{ background: languageColor(repo.language) }} aria-hidden="true" />
                      {repo.language}
                    </span>
                  )}
                  {repo.stars > 0 && (
                    <span className="wr-lang">
                      <Icon name="star" size={13} />
                      <CountUp text={formatCompact(repo.stars)} />
                    </span>
                  )}
                  <span className="wr-repo__act">
                    <CountUp text={formatRepoActivity(repo)} /> {plural(repo.activity, 'action')}
                  </span>
                </div>
                <div className="wr-bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(4, (repo.activity / max) * 100)}%`, ['--i' as string]: i }} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function Languages({ stats }: { stats: WrappedStats }) {
  const languages = stats.languages
  const summary = formatList(languages.map((l) => `${l.name} ${formatPercent(l.share)}`))
  return (
    <div className="wr-card wr-langs">
      <Heading as="h3" size="6" className="wr-h3">Languages</Heading>
      {languages.length === 0 ? (
        <Quiet>No language data yet.</Quiet>
      ) : (
        <>
          <div className="wr-stack" role="img" aria-label={`Language share: ${summary}`}>
            {languages.map((l, i) => (
              <i
                key={l.name}
                style={{ flexGrow: Math.max(l.share, 0.01), background: l.color, ['--i' as string]: i }}
                title={`${l.name} ${formatPercent(l.share)}`}
              />
            ))}
          </div>
          <ul className="wr-legend">
            {languages.map((l) => (
              <li key={l.name}>
                <i style={{ background: l.color }} aria-hidden="true" />
                <span className="wr-legend__name">{l.name}</span>
                <span className="wr-legend__pct"><CountUp text={formatPercent(l.share, l.share < 0.1 ? 1 : 0)} /></span>
                <span className="wr-legend__sub">
                  {l.repoCount} {plural(l.repoCount, 'repo')}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function PrCard({
  label,
  icon,
  value,
  unit,
  item,
  detail,
}: {
  label: string
  icon: 'bolt' | 'clock' | 'comment'
  value: string
  unit?: string
  item: Pick<PrHighlight | ThreadHighlight, 'title' | 'repo' | 'number' | 'url'>
  detail?: string
}) {
  return (
    <li className="wr-card wr-prc">
      <span className="wr-hl__label">
        <Icon name={icon} size={14} /> {label}
      </span>
      <strong className="wr-prc__value">
        <CountUp text={value} />
        {unit && <small>{unit}</small>}
      </strong>
      <ExternalLink href={item.url} className="wr-prc__title">
        {item.title}
      </ExternalLink>
      <span className="wr-hl__sub">
        {item.repo}#{item.number}
        {detail ? ` · ${detail}` : ''}
      </span>
    </li>
  )
}

function splitDuration(hours: number): { value: string; unit: string } {
  const text = formatHours(hours)
  if (text === 'under a minute') return { value: '<1', unit: 'minute' }
  const [value = '', ...unit] = text.split(' ')
  return { value, unit: unit.join(' ') }
}

function PrHighlights({ stats }: { stats: WrappedStats }) {
  const { prs } = stats
  const fastest = prs.fastestMerge ? splitDuration(prs.fastestMerge.hours) : null
  const longest = prs.longestLived ? splitDuration(prs.longestLived.hours) : null
  const nothing = !prs.fastestMerge && !prs.longestLived && !prs.hottestThread

  return (
    <div className="wr-prs">
      <Heading as="h3" size="6" className="wr-h3">Pull request hall of fame</Heading>
      {nothing ? (
        <Quiet>No merged pull requests to brag about yet. Open one and this is where the highlights land.</Quiet>
      ) : (
        <ul className="wr-prcards">
          {prs.fastestMerge && fastest && (
            <PrCard label="Fastest merge" icon="bolt" value={fastest.value} unit={fastest.unit} item={prs.fastestMerge} />
          )}
          {prs.longestLived && longest && (
            <PrCard label="Longest-lived PR" icon="clock" value={longest.value} unit={longest.unit} item={prs.longestLived} />
          )}
          {prs.hottestThread && (
            <PrCard
              label="Hottest thread"
              icon="comment"
              value={formatInt(prs.hottestThread.comments)}
              unit="comments"
              item={prs.hottestThread}
              detail={prs.hottestThread.kind === 'issue' ? 'issue' : 'pull request'}
            />
          )}
        </ul>
      )}
      <ul className="wr-prmeta">
        {prs.medianHoursToMerge !== null && (
          <li>
            <Icon name="check" size={14} /> A typical PR of yours merged in <strong>{formatHours(prs.medianHoursToMerge)}</strong>
          </li>
        )}
        {prs.ossPullRequests.provenance !== 'unavailable' && (
          <li>
            <Icon name="globe" size={14} />
            <span>
              <strong><CountUp text={formatInt(prs.ossPullRequests.value)} /></strong> open source {plural(prs.ossPullRequests.value, 'PR')} to{' '}
              <strong><CountUp text={formatInt(prs.ossRepos.value)} /></strong> {plural(prs.ossRepos.value, 'repo')} you do not own
            </span>
            <ProvChip stat={prs.ossPullRequests} subject="Open source pull requests" />
          </li>
        )}
      </ul>
    </div>
  )
}

export function WorkSection({ stats }: { stats: WrappedStats }) {
  return (
    <Section
      id="work"
      eyebrow="The work"
      title="What you built, and where"
      lead="Your busiest repositories, your language mix, and the pull requests worth a victory lap."
    >
      <div className="wr-split">
        <TopRepos stats={stats} />
        <Languages stats={stats} />
      </div>
      <PrHighlights stats={stats} />
    </Section>
  )
}
