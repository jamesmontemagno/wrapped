import { useState, type ReactNode } from 'react'
import { Button, FAQ, Heading } from '@primer/react-brand/esm'
import { FaqTrack } from './FaqTrack.tsx'
import type { IconName } from '../components/icons.tsx'
import { brandConfig } from '../../brand/brand.config.ts'
import { MARK_PATH } from '../../brand/flashbackMark.ts'
import { dataSources } from '../../data/sources.ts'
import { isSignInEnabled } from '../../auth/config.ts'
import { clearCachedData } from '../clearCache.ts'
import { PublicLinksManager } from '../../share/PublicLinksManager.tsx'
import { usePublicSharingEnabled } from '../../share/config.ts'
import '../styles/about.css'

function ClearCacheButton({ publicSharing }: { publicSharing: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [found, setFound] = useState(false)
  return (
    <div className="wr-clearcache">
      <div>
        <Heading as="h3" size="6" className="wr-privacy__title">Clear my cached data</Heading>
        <p className="wr-muted">
          Removes the results Flashback saved in this browser.
          {publicSharing && ' Clearing this cache does not remove a published snapshot; unpublish it under Your public links.'}
        </p>
        <p className="wr-muted" role="status">
          {state === 'done' && (found ? 'Done. Your cached data is gone.' : 'Nothing was cached in this browser.')}
        </p>
      </div>
      <Button
        type="button"
        variant="secondary"
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy')
          void clearCachedData().then((cleared) => {
            setFound(cleared)
            setState('done')
          })
        }}
      >
        Clear cached data
      </Button>
    </div>
  )
}

function TapeSpines() {
  const cases = [
    { ink: 'cyan', position: '15 85' },
    { ink: 'pink', position: '3 48' },
    { ink: 'gold', position: '23 11' },
  ]
  return (
    <svg className="wr-faq-cover__tapes" viewBox="0 0 280 124" aria-hidden="true" focusable="false">
      {cases.map(({ ink, position }) => (
        <g key={ink} transform={`translate(${position})`}>
          <g className="wr-faq-cover__case">
            <rect width="244" height="36" rx="5" fill="var(--fb-black)" stroke="var(--fb-chassis)" strokeWidth="2" />
            <rect x="6" y="5" width="232" height="26" rx="2" fill={`var(--fb-${ink})`} />
            <path d="M38 5h124l-14 26H38z" fill="var(--fb-cream)" />
            <path d="M48 14h86M48 21h64M216 11v14m5-14v14m5-14v14" stroke="var(--fb-ink)" strokeWidth="2" />
            <path d={MARK_PATH} transform="translate(12 10) scale(.32)" fill="var(--fb-ink)" />
            <path d="M174 5h7l-14 26h-7zm15 0h7l-14 26h-7zm15 0h7l-14 26h-7z" fill="var(--fb-ink)" />
          </g>
        </g>
      ))}
    </svg>
  )
}

const legend: {
  tone: 'exact' | 'soft' | 'muted'
  icon: IconName
  chip: string
  title: string
  text: string
}[] = [
  {
    tone: 'exact',
    icon: 'check',
    chip: 'Exact',
    title: 'Straight from GitHub',
    text: 'A complete count for the stated source. A + means we could confirm at least that many, but the actual count may be higher.',
  },
  {
    tone: 'soft',
    icon: 'info',
    chip: '≈ estimated',
    title: 'Worked out from a sample',
    text: 'Signed-out reports use up to 300 commits, 300 pull requests, and 200 issues. Signed-in reports page through all available commits, pull requests, and issues for the selected year, splitting busy date ranges to avoid GitHub’s 1,000-result search cap. A + marks repository activity that may be incomplete.',
  },
  {
    tone: 'soft',
    icon: 'info',
    chip: 'detected',
    title: 'A signal we spotted',
    text: 'Things GitHub does not count for us, like a Copilot co-author trailer. If the trace is there we find it; if it is not, we cannot.',
  },
  {
    tone: 'muted',
    icon: 'x',
    chip: 'n/a',
    title: 'Not available right now',
    text: 'GitHub did not return a reliable count. We show n/a instead of guessing.',
  },
]

const privacy: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'lock',
    title: 'Stats stay in your browser',
    text: 'Stats are fetched and computed inside your browser tab. This build has no sign-in or public share API configured, so public snapshots cannot be uploaded.',
  },
  {
    icon: 'eye',
    title: 'Aggregate totals, not analytics',
    text: 'No cookies, analytics scripts, or ad pixels. Flashback Stats shows all-time counts of fresh profile reports, repo reports, and comparisons completed while signed in. These count reports, not unique people. Reading the totals doesn’t require signing in. The site also counts newly published public profiles separately. Each increment sends only the counter type and a GitHub token for verification. The broker stores anonymous totals in Azure Table Storage, not logins, lookup targets, or individual events. A report can go uncounted if the service is unavailable.',
  },
  {
    icon: 'globe',
    title: 'Who sees your username',
    text: 'Your GitHub username is sent to api.github.com to read your public profile and activity, and to github.com to read the contribution graph on your profile. Ordinary results links contain your username and year, not a copy of your report.',
  },
  {
    icon: 'users',
    title: 'Compare and Repository Flashback',
    text: 'Compare loads two public profiles exactly the way a single Flashback does, so both usernames go to GitHub. Repository Flashback reads the public data of the repository you enter from api.github.com. Both run in your browser and are not included in public Flashback snapshots.',
  },
  {
    icon: 'clock',
    title: 'Cached in your browser',
    text: 'To spare GitHub’s rate limit, finished Flashback, Compare, and Repository Flashback results are saved in your browser’s own storage (IndexedDB) with the time they were fetched. Each one shows how old it is, with a Refresh button. This year’s results are reused until the day they cover ends (at most 24 hours) and past years for 30 days, then fetched again; nothing is kept longer than 90 days. Results counted while signed in are saved under that GitHub account and shown again only when the same account is signed in. Your sign-in itself is never written there. Anyone using this browser profile can read what is saved, so on a shared computer use the button below to clear it all.',
  },
  {
    icon: 'user',
    title: 'Public data by default',
    text: 'Flashback uses the public GitHub profile graph when it covers the selected year. It can include private contribution counts you show publicly. Otherwise, we label the calendar as an estimate from public search results.',
  },
  {
    icon: 'bolt',
    title: 'Boost: exact numbers for your own account',
    text: 'Boost adds stats public data cannot provide, such as an exact contribution calendar, lines changed, and eligible Copilot usage. It needs “Sign in with GitHub”, which this build does not have set up, so here Flashback shows public data only and never asks for a token.',
  },
  {
    icon: 'lock',
    title: 'Why there is no “Sign in with GitHub”',
    text: 'Signing in with GitHub needs a small server to keep a secret, and this build does not have one set up. It reads public data only.',
  },
  {
    icon: 'code',
    title: 'Your Copilot history stays put',
    text: 'AI usage files are read in this tab and never uploaded. Choose AI usage to explore one without signing in. Adding it to a developer profile requires a matching GitHub sign-in.',
  },
  {
    icon: 'share',
    title: 'Sharing is your call',
    text: 'Videos, images, and the profile badge are generated locally in your browser. Sharing a regular results link does not upload a snapshot.',
  },
]

// With "Sign in with GitHub" configured, the answers below describe sign-in: a tiny token broker exists, sign-in is how
// you start. Builds without it (forks, local dev) are public-data only.
const signInOverrides: Record<string, { title: string; text: string }> = {
  'Cached in your browser': {
    title: 'Cached in your browser',
    text: 'To spare GitHub’s rate limit, finished Flashback, Compare, and Repository Flashback results are saved in your browser’s own storage (IndexedDB) with the time they were fetched. Each one shows how old it is, with a Refresh button. This year’s results are reused until the day they cover ends (at most 24 hours) and past years for 30 days, then fetched again; nothing is kept longer than 90 days. Results counted while signed in are saved under that GitHub account and shown again only when the same account is signed in. Your sign-in itself is never written there. Anyone using this browser profile can read what is saved, so on a shared computer use the button below to clear it all.',
  },
  'Public data by default': {
    title: 'Public profiles and Compare',
    text: 'Profiles and Compare use the contribution calendar GitHub shows you when signed in. It can include private contribution counts and differ from the public graph. Without a complete signed-in calendar, Flashback tries the public graph, then a labelled search estimate. Public links never publish your signed-in calendar.',
  },
  'Boost: exact numbers for your own account': {
    title: 'Boost: exact numbers for your own account',
    text: 'Signing in adds yearly totals, lines changed, PR and review details, discussions, reactions, and eligible Copilot usage. “Include private contributions” is off by default. Turning it on adds private work the GitHub App can read to your own activity breakdowns. The app needs read access and an installation on the account or organization that owns those repositories. Elsewhere, GitHub shares one private total only if “Include private contributions on my profile” is on. Your token stays in this tab’s memory. It goes to GitHub for read-only lookups and to the broker for counter verification, sign-out, and optional public sharing. Lookups use your own account’s rate limit.',
  },
  'Stats stay in your browser': {
    title: 'A small server for sign-in and counters',
    text: 'Your report stats are fetched and computed inside your browser tab. The sign-in broker exchanges GitHub’s one-time code for an access token and keeps no tokens. The site stores anonymous aggregate counters, not who or what was looked up.',
  },
  'Why there is no “Sign in with GitHub”': {
    title: 'How “Sign in with GitHub” works',
    text: 'Signing in uses a GitHub App with read-only permissions. The access token lives only in this tab’s memory: it never goes into a URL, local storage, a cache, or a log, and a reload forgets it. Signing out revokes it with GitHub. The stats counted while signed in stay saved in this browser for your account until you clear them (see “Cached in your browser”). Sign-in fills in your username, but you can still flash back on or compare anyone. Private repository searches are only available for your own account, and only when you switch them on. You can review or remove the app any time under Settings → Applications on GitHub.',
  },
}

const privacyWithSignIn = privacy.map((item) => ({
  ...item,
  ...signInOverrides[item.title],
}))

export default function DataDetails({ reportFaqItem }: { reportFaqItem?: ReactNode }) {
  const publicSharing = usePublicSharingEnabled()
  return (
    <FAQ className="wr-data-faq" aria-labelledby="wr-faq-title">
      <>
        <header className="wr-faq-cover">
          <span className="wr-faq-cover__side" aria-hidden="true">
            Side B
          </span>
          <FAQ.Heading as="h2" id="wr-faq-title" className="wr-faq-cover__title" align="start">
            Frequently asked <span>questions</span>
          </FAQ.Heading>
          <TapeSpines />
        </header>
        <div className="wr-tracks">
          {reportFaqItem}
          <FaqTrack id="about-unofficial" title="Is this an official GitHub product?">
            <div className="wr-legal">
              <p>
                No. {brandConfig.unofficialNotice} GitHub did not make, review, or endorse it. It is a community project by{' '}
                {brandConfig.author.name}, built with {brandConfig.builtWith.name}.
              </p>
            </div>
          </FaqTrack>
          <FaqTrack id="about-legend" title="How to read the stats">
            <ul className="wr-legendcards">
              {legend.map((item) => (
                <li key={item.chip + item.title} className="wr-legendcard">
                  <Heading as="h4" size="6">
                    {item.chip === '≈ estimated' ? 'Estimated' : item.chip === 'detected' ? 'Detected' : item.chip}
                  </Heading>
                  <p className="wr-muted">{item.text}</p>
                </li>
              ))}
            </ul>
          </FaqTrack>

          <FaqTrack
            id="about-methodology"
            title="Where every number comes from"
            lead={
              isSignInEnabled()
                ? 'GitHub’s public APIs, plus its GraphQL API when you are signed in. Here is each stat, its source, and the fine print.'
                : 'GitHub’s public APIs, reading public data only. Here is each stat, its source, and the fine print.'
            }
          >
            <ol className="wr-sources">
              {dataSources.map((s) => (
                <li key={s.id} className="wr-source">
                  <Heading as="h4" size="6" className="wr-source__stat">
                    {s.stat}
                  </Heading>
                  <p className="wr-source__source">{s.source}</p>
                  {s.query && (
                    <p className="wr-source__query">
                      <span className="wr-sr-only">Query: </span>
                      <code>{s.query}</code>
                    </p>
                  )}
                  <p className="wr-source__caveat">
                    <span>{s.caveat}</span>
                  </p>
                </li>
              ))}
            </ol>
          </FaqTrack>

          <FaqTrack
            id="about-copilot"
            title="How we spot Copilot in your year"
            lead="Copilot leaves different traces in different places, so each Copilot number carries its own tag."
          >
            <ul className="wr-privacy">
              <li className="wr-privacy__item">
                <div>
                  <Heading as="h4" size="6" className="wr-privacy__title">
                    Exact: agent and review activity
                  </Heading>
                  <p className="wr-muted">
                    Pull requests opened by the Copilot coding agent that involve you, and your pull requests that Copilot code review
                    looked at, are totals GitHub&rsquo;s search reports. &ldquo;Involves&rdquo; means assigned, mentioned, or commented, so
                    it is a good proxy for &ldquo;Copilot worked with me&rdquo;.
                  </p>
                </div>
              </li>
              <li className="wr-privacy__item">
                <div>
                  <Heading as="h4" size="6" className="wr-privacy__title">
                    Detected: co-authored commits
                  </Heading>
                  <p className="wr-muted">
                    We search commit messages for a &ldquo;Co-authored-by: Copilot&rdquo; line. If Copilot helped but left no trailer, we
                    cannot see it, so this number is a floor, not a ceiling.
                  </p>
                </div>
              </li>
              <li className="wr-privacy__item">
                <div>
                  <Heading as="h4" size="6" className="wr-privacy__title">
                    Sampled and estimated
                  </Heading>
                  <p className="wr-muted">
                    Anything computed from up to 300 sampled items is marked ≈. Inline suggestions, chat, and Copilot in your editor are not
                    visible from public data at all, so they are never counted. Your Copilot personality is a playful label based on the
                    signals above, not a measure of skill.
                  </p>
                </div>
              </li>
            </ul>
          </FaqTrack>

          <FaqTrack
            id="wrapped-data-details"
            title="Your data stays yours"
            lead={
              isSignInEnabled()
                ? 'Short version: it all happens on your device, with read-only GitHub access that stays in this tab.'
                : 'Short version: it all happens on your device, using public data only.'
            }
          >
            <ul className="wr-privacy">
              {(isSignInEnabled() ? privacyWithSignIn : privacy).map((item) => (
                <li key={item.title} className="wr-privacy__item">
                  <div>
                    <Heading as="h4" size="6" className="wr-privacy__title">
                      {item.title}
                    </Heading>
                    <p className="wr-muted">
                      {item.text}
                      {publicSharing &&
                        item.icon === 'share' &&
                        ' If you publish a snapshot, the API verifies your GitHub identity and stores the public stats you approve. Anyone with the link can view them. You can unpublish it under Your public links below.'}
                    </p>
                  </div>
                </li>
              ))}
              {publicSharing && (
                <li className="wr-privacy__wide">
                  <PublicLinksManager />
                </li>
              )}
              <li className="wr-privacy__wide">
                <ClearCacheButton publicSharing={publicSharing} />
              </li>
            </ul>
          </FaqTrack>

          <FaqTrack id="about-accessibility" title="Made for everyone to enjoy" lead="We aim for WCAG 2.2 AA.">
            <div className="wr-legal">
              <p>
                Scroll to read the whole report. The sticky chapter bar follows along and lets you jump to any section.
                Use the arrow keys to choose a report, explore monthly totals, or move between chapter buttons. Videos play only when you ask. With
                reduced motion on, the tape stays still, counts appear immediately, and the video preview opens as still slides. Charts
                include text descriptions, and shareable images come with alt text you can copy.
              </p>
              <p className="wr-muted">
                This is a young project and we have not had an independent audit. Found something that gets in your way? Please open an
                issue in the project&rsquo;s repository on GitHub and we will take a look.
              </p>
            </div>
          </FaqTrack>

          <FaqTrack id="about-legal" title="Brand and trademarks">
            <div className="wr-legal">
              <p>{brandConfig.unofficialNotice}</p>
              <p>
                Made by{' '}
                <a href={brandConfig.author.url} target="_blank" rel="noopener noreferrer">
                  {brandConfig.author.name}
                  <span className="wr-sr-only"> (opens in a new tab)</span>
                </a>{' '}
                ({brandConfig.company}) and built with{' '}
                <a href={brandConfig.builtWith.url} target="_blank" rel="noopener noreferrer">
                  {brandConfig.builtWith.name}
                  <span className="wr-sr-only"> (opens in a new tab)</span>
                </a>
                .
              </p>
              <p className="wr-muted">
                {brandConfig.trademarkNotice} Learn about GitHub&rsquo;s{' '}
                <a
                  href="https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  API rate limits
                  <span className="wr-sr-only"> (opens in a new tab)</span>
                </a>
                .
              </p>
            </div>
          </FaqTrack>
        </div>
      </>
    </FAQ>
  )
}
