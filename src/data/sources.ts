/**
 * Where every number in Flashback comes from, in plain language. The Methodology page renders this list verbatim,
 * so keep the wording friendly and the caveats honest. `{user}` and `{range}` (Jan 1 through today, or Dec 31 for
 * past years) in `query` are placeholders.
 */
export interface DataSourceNote {
  id: string
  /** The stat, as a reader would name it. */
  stat: string
  /** Which GitHub endpoint (or other service) it comes from, in plain words. */
  source: string
  /** The exact query or request, when there is one. */
  query?: string
  /** What the number can and cannot tell you. */
  caveat: string
}

const PRIVATE_NOTE = 'Only public activity is visible without signing in, so private work is not counted.'
const LARGER_NOTE =
  "Signed in with private contributions on, Flashback compares this with GitHub's contribution count and shows the larger, marked with a +, because each one misses some activity."

export const dataSources: DataSourceNote[] = [
  {
    id: 'profile',
    stat: 'Profile, join date, and anniversary',
    source: "GitHub REST API: the user's public profile.",
    query: 'GET /users/{user}',
    caveat:
      'Shows what your profile makes public. Organizations are not supported; Flashback is for personal accounts.',
  },
  {
    id: 'orgs',
    stat: 'Organizations',
    source: "GitHub REST API: the organizations you've made public on your profile.",
    query: 'GET /users/{user}/orgs',
    caveat: 'Private memberships stay private, so this list can be shorter than your real one.',
  },
  {
    id: 'calendar',
    stat: 'Contribution calendar: total, active days, streaks, peak dates, and quiet stretches',
    source:
      'When signed in, profiles and Compare use the GitHub contribution calendar available to you. ' +
      'Signed out, or if that calendar is incomplete, Flashback uses the public profile graph when it covers the year.',
    query:
      'GraphQL contributionsCollection.contributionCalendar (signed in); GET github.com/{user}.contribs; GET /search/commits, /search/issues (estimate)',
    caveat:
      'Contributions include more than commits: GitHub also counts activity such as pull requests, reviews, and issues. ' +
      'Totals can vary by viewer. The public graph covers about 53 weeks and can include private activity the owner shows publicly. ' +
      'Flashback uses January 1 through the last day of the report. Without a complete calendar, it estimates activity from dated search results and may miss entire days.',
  },
  {
    id: 'year-over-year',
    stat: 'Your years on GitHub and the change compared with last year',
    source:
      'When you sign in, GitHub reports a contribution total for each year. The selected year uses the same complete calendar as the report.',
    query: 'GraphQL contributionsCollection(from, to).contributionCalendar.totalContributions, one per year; GET github.com/{user}.contribs for the selected year when available',
    caveat:
      'Without signing in these are not shown, rather than guessing. The current year is only partly over, ' +
      'so it is compared against a full previous year. Hidden when last year could not be fetched.',
  },
  {
    id: 'commits',
    stat: 'Commits',
    source: 'GitHub commit search, by author and date written. Flashback counts each commit ID (SHA) once across all repositories, even when projects share history.',
    query: 'GET /search/commits?q=author:{user} author-date:{range}',
    caveat:
      'GitHub searches default branches only and returns up to 1,000 matches per query. Signed-in reports split busy date ranges and read every available page. ' +
      'Signed-out reports keep bounded paging and retain up to 300 distinct commits. A + means more may exist. ' +
      `${PRIVATE_NOTE} ${LARGER_NOTE}`,
  },
  {
    id: 'timing',
    stat: 'When you code: hour, weekday, and coding rhythm',
    source: 'The collected commits above, read in the time zone each commit was written in.',
    caveat:
      'GitHub keeps each commit\'s own UTC offset, so a 23:15 commit from California counts as 23:15, not as the next morning in UTC. ' +
      'Signed in, it uses all available commits for the selected year. Signed out, it uses up to 300 commits spread across the year. ' +
      'Commits with a wrongly configured clock or time zone will be placed wrongly.',
  },
  {
    id: 'commit-words',
    stat: 'Commit-message word cloud',
    source: 'The collected commits above (the first line of each message).',
    caveat: 'All available commits signed in; up to 300 signed out. Common filler words are removed.',
  },
  {
    id: 'pull-requests',
    stat: 'Pull requests opened',
    source: 'GitHub Search API: issue search restricted to pull requests, in up to four date ranges.',
    query: 'GET /search/issues?q=type:pr author:{user} created:{range}',
    caveat:
      'Counted by the day the pull request was opened. Includes pull requests to other people\'s repositories and, as a result, ' +
      'the ones you opened but never merged. Opened and merged counts use the same search criteria, even when you sign in. ' +
      PRIVATE_NOTE,
  },
  {
    id: 'pull-requests-merged',
    stat: 'Pull requests merged',
    source: 'GitHub Search API: the same search plus the "merged" filter.',
    query: 'GET /search/issues?q=type:pr author:{user} is:merged created:{range}',
    caveat:
      'This counts pull requests you opened this year that have been merged, even if the merge happened later. ' +
      'A pull request opened in December and merged in January counts for December. If search reports more merged than opened, ' +
      'Flashback omits the incomplete count and the merge rate. If both searches have the same coverage, it keeps the opened count.',
  },
  {
    id: 'pr-speed',
    stat: 'Fastest and slowest pull requests, time to merge, and top repositories',
    source: 'The collected pull requests above, which carry their created, closed, and merged timestamps.',
    caveat: 'Signed-in reports read all available authored pull requests for the selected year. Signed-out reports retain up to 300; extremes may sit outside that sample. Repository activity adds collected commits, authored pull requests, and authored issues, not everyone’s repository-wide activity. A + marks incomplete coverage.',
  },
  {
    id: 'issues-opened',
    stat: 'Issues opened',
    source: 'GitHub Search API: issue search, in two date ranges.',
    query: 'GET /search/issues?q=type:issue author:{user} created:{range}',
    caveat: `Counted by the day the issue was opened. Signed-in reports retain all available issues; signed-out reports retain up to 200. ${PRIVATE_NOTE} ${LARGER_NOTE}`,
  },
  {
    id: 'issues-closed',
    stat: 'Issues closed',
    source: 'GitHub Search API: issue search by close date.',
    query: 'GET /search/issues?q=type:issue author:{user} closed:{range}',
    caveat:
      'These are issues you opened that were closed this year (by anyone), not issues you personally closed on other people\'s projects.',
  },
  {
    id: 'reviews',
    stat: 'Pull requests reviewed',
    source: 'GitHub Search API: pull requests by other people that you reviewed.',
    query: 'GET /search/issues?q=type:pr reviewed-by:{user} -author:{user} created:{range}',
    caveat:
      'Counts pull requests, not individual reviews: reviewing the same pull request three times counts once. ' +
      'Only pull requests opened this year are included, so reviews of older pull requests are missed. ' +
      'The hottest-thread and collaborator highlights come from the 100 most-discussed of these. ' +
      "Signed in with private contributions on, Flashback compares this with GitHub's count of reviews you submitted and shows the larger, marked with a +.",
  },
  {
    id: 'commented-threads',
    stat: 'Conversations joined, hottest thread, and people you talk to most',
    source: 'GitHub Search API: issues and pull requests by other people that you commented on.',
    query: 'GET /search/issues?q=commenter:{user} -author:{user} created:{range}',
    caveat:
      'Counts threads, not comments: ten comments on one issue is one thread. Only threads opened this year are included. ' +
      'The highlights come from the 100 most-discussed threads.',
  },
  {
    id: 'oss-pull-requests',
    stat: 'Open-source contributions (pull requests to other people\'s repositories)',
    source: 'GitHub Search API: your pull requests in repositories you do not own.',
    query: 'GET /search/issues?q=type:pr author:{user} -user:{user} is:public created:{range}',
    caveat:
      'Pull requests to repositories owned by an organization you belong to also count here, because they are not owned by you personally. Public repositories only.',
  },
  {
    id: 'new-repos',
    stat: 'Repositories created',
    source: "Your public repository list (GET /users/{user}/repos), counted by creation date. Forks are not counted.",
    query: 'GET /users/{user}/repos?per_page=100&sort=pushed',
    caveat:
      'If you have more than 200 public repositories, we ask GitHub\'s repository search instead (q=user:{user} created:{range}). ' +
      'Primary-language fallback and star highlights use the 200 most recently pushed repositories.',
  },
  {
    id: 'languages',
    stat: 'Top programming languages',
    source: 'GitHub REST API: language bytes in your most active repositories, plus primary language metadata for your own repositories.',
    query: 'GET /repos/{owner}/{repo}/languages',
    caveat:
      'Byte-level language mixes are fetched for up to 8 repositories from your sampled activity. Other repositories count only their primary language when it is available; this is not a complete history of every file you worked on.',
  },
  {
    id: 'stars-earned',
    stat: 'Stars on own repos and all-time public repo stars',
    source: 'GitHub reports the current star count for each public repository. Stars on own repos exclude forks.',
    query: 'GET /users/{user}/repos?type=owner; GET /users/{user}/repos?type=member',
    caveat:
      'The combined total includes owned originals, owned forks, and other public repos where GitHub lists you as a collaborator. ' +
      'These are stars on the projects, not stars personally earned or gained in the selected year. A pull request alone does not make you a collaborator. ' +
      'Flashback reads up to 200 owned repos and 200 collaborations. A + marks incomplete counts. Stars you gave are separate.',
  },
  {
    id: 'stars-given',
    stat: 'Stars you gave',
    source: 'GitHub REST API: the repositories you starred, with the date you starred them.',
    query: 'GET /users/{user}/starred (media type application/vnd.github.star+json)',
    caveat:
      'We read up to 500 of your most recent stars. If you starred a lot since the year you are looking at, older stars may be out of reach and the number is shown as unavailable or approximate.',
  },
  {
    id: 'copilot-agent',
    stat: 'Copilot coding agent pull requests',
    source: 'GitHub Search API: pull requests opened by the Copilot coding agent that involve you.',
    query: 'GET /search/issues?q=type:pr author:app/copilot-swe-agent involves:{user} created:{range}',
    caveat:
      '"Involves" means you were assigned, mentioned, or commented, so it is a good proxy for "Copilot worked with me" rather than an exact count of tasks you delegated. Public repositories only.',
  },
  {
    id: 'copilot-agent-merged',
    stat: 'Copilot coding agent pull requests merged',
    source: 'GitHub Search API: the search above plus the "merged" filter.',
    query: 'GET /search/issues?q=type:pr author:app/copilot-swe-agent involves:{user} is:merged created:{range}',
    caveat: 'Counted by the day the pull request was opened, like the other pull request numbers.',
  },
  {
    id: 'copilot-review',
    stat: 'Your pull requests reviewed by Copilot',
    source: 'GitHub Search API: your pull requests that Copilot code review looked at.',
    query: 'GET /search/issues?q=type:pr author:{user} reviewed-by:app/copilot-pull-request-reviewer created:{range}',
    caveat: 'Counts pull requests, not individual review comments.',
  },
  {
    id: 'copilot-coauthored',
    stat: 'Commits co-authored with Copilot',
    source: 'GitHub Search API: commit search for the "Co-authored-by: Copilot" line in commit messages.',
    query: 'GET /search/commits?q="Co-authored-by: Copilot" author:{user} author-date:{range}',
    caveat:
      'This is a text match, so it is "detected", not exact: commits where Copilot helped but did not add the trailer are missed, ' +
      'and the same default-branch and distinct commit ID rules apply. A + marks a partial search.',
  },
  {
    id: 'partial-year',
    stat: 'Anything for the current year',
    source: 'Yearly activity covers Jan 1 through today (UTC) when the year is still running. Repository star counts are all-time.',
    caveat: 'The year is not over yet, so numbers keep growing and records may still be broken. Past years are complete.',
  },
  {
    id: 'private-activity',
    stat: 'Private repositories and organizations',
    source: 'Public reports can include private contribution counts visible on your profile. Searches only include public repositories unless you turn on "Include private contributions" for your own account.',
    caveat:
      'With that switch on, Flashback adds what your sign-in can read. ' +
      'Signing in does not install the Flashback app, and GitHub only lets the app read private repositories on accounts and organizations where it is installed. ' +
      'Elsewhere, GitHub shares a single private total, and only when "Include private contributions on my profile" is on, so lines changed, review outcomes, and search totals stay public-only. ' +
      'That total counts toward Contributions, but not toward commits, pull requests, issues, or reviews, and Flashback says how many it left out. ' +
      'Organizations that use SAML single sign-on may also need an active SSO session before you sign in, and Enterprise Managed User accounts are separate from your personal one.',
  },
  {
    id: 'copilot-usage',
    stat: 'Copilot premium requests, AI credits, tokens, and cost (signed in only)',
    source:
      "GitHub's billing usage REST endpoints for the signed-in account.",
    query: 'GET /users/{user}/settings/billing/premium_request/usage; GET /users/{user}/settings/billing/ai_credit/usage',
    caveat:
      'These only exist for personally billed Copilot plans. Seats managed by an organization or enterprise are not included, ' +
      'so the section simply stays empty for them. They describe the account, not private repositories, so the private switch does not change them.',
  },
  {
    id: 'rate-limits',
    stat: 'Availability and rate limits',
    source: "GitHub's rate limits for unauthenticated visitors (60 core requests an hour, 10 searches a minute) apply to everything above.",
    caveat:
      'If GitHub throttles us, Flashback waits when the wait is short, and otherwise shows what it could fetch with a note about what is missing. ' +
      'Results are reused until the UTC day changes for the current year, or for 30 days for past years. Refresh asks GitHub again.',
  },
]
