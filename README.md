# GitHub Wrapped

Your year on GitHub, as a short video and a handful of shareable cards. Type a username, get the story.

When you submit a username, a short optional-stats popup explains any missing extras: a Copilot JSON export
for the selected year (and, only on builds without GitHub sign-in, a personal access token for richer GitHub stats). Add opens the matching setup panel without clearing your
username or year; **Okay, continue** uses your current choices. Neither extra is required.

Stats are collected and rendered **in your browser**. The static site is hosted on GitHub Pages, with a small Azure
Functions API for GitHub sign-in and optional public share links. There are no analytics. The share API stores only a
small public snapshot after the owner confirms publication; the rest of the report stays in the browser:
<https://jamesmontemagno.github.io/wrapped/>.

> Built with the official GitHub brand (Mona Sans, GitHub Green, Invertocat), signed off by Brand & Marketing Design.
> It is hosted from a personal account for now; the trademark notice stays in the footer (see [Brand layer](#brand-layer)).

![Landing page](docs/screenshots/landing.png)

## Features

### The basics (public data, no sign-in)

- Stats for any username and year: commits, pull requests, issues, reviews, languages, busiest day / month / hour, streaks, top repositories.
- Copilot signals with provenance labels (`exact`, `sampled`, `detected`, `estimated`) so you can see how each number was obtained.
- A dashboard with story sections, a **video studio** (13 scenes, synthesized soundtrack styled to your archetype, mastered at -19 LUFS, 9:16 / 16:9 / 1:1, MP4 export), an **11-card gallery** in four sizes and five themes (PNG, copy, ZIP) and a **share panel**.
- **Public Wrapped links:** the signed-in owner can publish a small snapshot for a year so anyone can watch a short animated recap and see a few public stats without signing in. The first publish asks for confirmation; later shares refresh the same link. The owner can unpublish it from Share.
- The video end screen renders a downloadable file only when you click **Download video**. **Share video** opens platform choices for your Wrapped link; attach the downloaded video yourself, or share the prepared file through your device's share sheet.
- Resilient loading: rate-limit countdown, friendly 404, offline screen, a search-based calendar estimate when no exact calendar is available, and a dated browser cache ("Updated 3 hours ago · Refresh") for Wrapped, Compare and Repo Wrapped.
- **Save for offline:** one click builds a ZIP with a self-contained `index.html`, `wrapped.json`, every card as a PNG and your video if you already rendered it. Open it later with no network, or import it back on the landing page.
- **Publish on your own GitHub Pages:** Share can build `wrapped-site.zip` with a reviewed, read-only report, cards, and an optional freshly rendered video. Use the [personal Pages template source](templates/personal-wrapped-pages/README.md) in your own repository, copy in the ZIP, and push; its Action validates and deploys the static files. Visitors open your report directly; **Make your own Wrapped** returns them here. Local AI aggregates, private counts, and billing details require separate opt-ins.
- Accessibility: skip link, visible focus, reduced-motion support, text equivalents for charts, axe-checked.

### Phase 2

| Feature | Where | What it does |
| --- | --- | --- |
| **Years on GitHub** | Dashboard, with 2+ years of data | Every year since you joined, side by side, with "versus last year", longest growth streak and a table view. The year is fixed on the results page; "Start over" returns to the form to pick another. Needs a token or the opt-in exact calendar. Own video scene and card. |
| **Boost** | Sign in with GitHub, then wrap your own account | Signing in gives a read-only GitHub App user token (kept **in memory only**, in this tab; builds without sign-in accept a pasted personal access token instead) for the official contribution calendar, discussions, reactions and Copilot premium requests, AI credits and cost where GitHub exposes them. A switch, **Include private contributions** (off by default, so a token run is still strictly public), adds private counts, lines added/deleted, biggest pull request and review outcomes. Private repo names and PR titles are never shown. |
| **Exact calendar** | Dashboard → Years, for runs without a token | Opt-in button that fetches the full calendar and every year since you joined from a community API. It shows a disclosure first (the username is sent to a third party) and the choice is forgotten when you close the tab. |
| **Save for offline** | Dashboard → Share → Link and files | Downloads `github-wrapped-<year>-<user>-offline.zip`: a standalone `index.html` with the data baked in, `wrapped.json`, PNGs for every card in landscape, square, portrait and story, and `video.mp4` if one was already rendered. The file holds every number on the page, so share it carefully. The token is never saved. |
| **Open a saved Wrapped** | Landing | Pick or drop the ZIP (or its `wrapped.json`) to reopen the dashboard with no network calls. Only `wrapped.json` is read; it is size-limited and validated, never cached, and a reload asks for the file again. |
| **Compare with a friend** | `#/compare/<a>/<b>?year=` | Head to head, round by round, with a playful verdict and a share card. Both profiles always use public data, even when signed in. `&demo=1` runs with no network. |
| **Repo Wrapped** | `#/repo/<owner>/<name>?year=` | A repository's year: commits, contributors, issues, PRs, releases, stars gained (see limits), a share card, and two browser-generated videos: **Repo recap** and **Contributor thanks**. Both offer 9:16 / 1:1 / 16:9 downloads with music and alphabetical credits for every available contributor. |
| **README badge** | Dashboard → Badge | A self-contained SVG (card, wide or pill; light and dark) to commit to your `<user>/<user>` profile repo, with copy-paste snippets and a 3-step guide. |
| **Local AI usage** | Landing → "Add Local AI Usage", and Dashboard → Copilot | `scripts/export-copilot-usage.mjs` reads your local Copilot app, CLI and VS Code history and writes one aggregates-only JSON file; drop it into the page and it never leaves the browser. It is blended into the dashboard, archetype, video and cards, and unlocks a Copilot-only video, a Copilot card set, per-surface cards and a model leaderboard card. VS Code does not record premium requests, so that figure becomes a floor. Using Claude Code, Codex, OpenClaw or another agent? Paste [prompts/export-agent-usage.md](prompts/export-agent-usage.md) into it: it reads only that agent's own history and writes `agent-usage.<harness>.jsonl` (counts only, one line per session per day). Run it in each agent you use, then drop the files together on the same drop zone (or have one agent merge them); each harness is shown by name. See [docs/copilot-export.md](docs/copilot-export.md). |
| **Easter eggs** | Everywhere | The Konami code, a Mona cameo and a New Year toast. Reduced-motion safe. |

`#/demo?variant=heavy|light|no-copilot|boost` renders the whole dashboard from sample data with no network.

| Dashboard | Video studio |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Video studio](docs/screenshots/video.png) |
| ![Card gallery](docs/screenshots/cards.png) | ![Copilot chapter](docs/screenshots/copilot.png) |

| Years | Boost |
| --- | --- |
| ![Years on GitHub](docs/screenshots/years.png) | ![Boost](docs/screenshots/boost.png) |
| ![Compare](docs/screenshots/compare.png) | ![Repo Wrapped](docs/screenshots/repo.png) |

![README badge](docs/screenshots/badge.png)

Screenshots are rendered from the demo routes (sample data). Re-render them with `node e2e/readme-shots.mjs` while `npm run preview -- --port 5211` is serving.

## Privacy model

- Data collection comes from `api.github.com`. Stats are computed locally; a public share API is used only when an owner chooses to publish a link. There are no analytics.
- **Public share snapshot:** only the signed-in GitHub owner can publish or unpublish their own account/year. The browser sends an allow-listed payload with the public profile name/avatar, contribution/commit/PR/issue totals, active days, longest streak, up to five languages and the public archetype. Private Boost data, Copilot billing/export details, and the full report are not part of the schema. Anyone can read a published snapshot; it remains available until the owner unpublishes or refreshes it. A modified client can submit fabricated values: the API validates the schema and owner identity but cannot independently prove the values' provenance.
- **Share API authentication:** the API verifies the bearer token with GitHub `/user` and requires the owner login to match the snapshot. Tokens are never stored or logged. CORS is not treated as authentication.
- **Sign-in / Boost token:** signing in with GitHub gives a read-only GitHub App user token; self-hosted builds without sign-in configured can paste a personal access token instead. Either way it is held in memory in this tab only. It is never written to storage, URLs or logs and is scrubbed from error messages. It goes to `api.github.com` for stats; when the signed-in owner publishes or unpublishes a public share, the bearer token is briefly sent to the share API, which verifies it with GitHub `/user` and does not store or log it. Close the tab and it is gone. Results counted with it are saved in this browser under the token owner's GitHub login (resolved with `GET /user`), never with the token, and are only shown again when a token for that same account is in use; signing out or forgetting the token keeps them until **Clear cached data**. Token runs never read or write the shared HTTP response cache.
- **Private contributions:** off by default. With the switch off, a token run uses public searches only and drops private and unknown-visibility items, so nothing private reaches the dashboard, cards, video or an offline ZIP.
- **Copilot permissions:** the useful fine-grained permission is **Plan: read**, which powers premium-request and AI-credit usage. The *Copilot Requests* permission is for authenticating Copilot calls, adds no stats and is never requested. Enterprise- or org-managed seats usually have no personal usage data, so those cards show an empty state.
- **Offline ZIP:** built in the browser, never uploaded. It contains the numbers shown on the page (including private counts if that switch was on), never the token.
- **Personal Pages publishing ZIP:** separate from the offline and hosted public-share formats. Only reviewed computed stats are exported; local AI aggregates (without repository breakdown), private counts, and billing details are opt-in. HTML, embedded/downloadable JSON, cards, and a freshly rendered video use the same selected snapshot. Public-only export of a private-inclusive report requires starting over with private contributions off. The application does not upload the ZIP or request GitHub write access. Once you commit it, the ZIP and deployed assets are public; `noindex` is not access control, and removing the page does not remove Git history or downloaded copies.
- **Copilot export:** parsed in the browser. The export script emits aggregates only (counts, models, hours, per surface), never prompts, replies, code, paths or session names; from VS Code chat logs it reads only each request's time, model and token counts. By default it is held in memory; "Remember on this device" is an opt-in that saves only the validated numbers to `localStorage`, with a **Remove** button. The offline ZIP and the main card ZIP never include it.
- **Badge:** generated locally. Nothing is uploaded; you commit the SVG yourself.
- Stored locally: a dated cache in IndexedDB (`github-wrapped`): public HTTP responses, finished Wrapped/Compare results and complete repository reports, each with the time it was fetched. A current-year result is reused until the UTC day it covers ends (at most 24 h) and a past year for 30 days; after that it is fetched again automatically, and the older copy is only shown if GitHub's rate limit is hit. Anything older than 90 days is deleted. Every live result shows "Updated … ago" with a **Refresh** button that skips the saved copy. Saved data is plain IndexedDB (readable by anyone using this browser profile), so the About page has a **Clear cached data** button that removes all of it.
- The production build ships a CSP `<meta>` and `referrer: no-referrer`. GitHub Pages cannot set HTTP headers, so `frame-ancestors`, HSTS etc. are not enforceable.

## Accuracy and limits

- Public mode sees public activity only. With a token and **Include private contributions** on, Boost adds the private **counts** that GitHub reports for the token owner; SAML-protected orgs can hide activity, so numbers can be lower than github.com.
- Without a token, the calendar total and the busiest-day and streak numbers are a lower bound built from search results, and the Years chapter is hidden (it needs a token).
- Commit search covers default branches only, so counts can differ from the profile graph.
- Search results are capped at 1,000 per query; large accounts are sampled and labelled as such. Boost reads at most 300 pull requests for line counts.
- "Conversations joined" counts threads, not individual comments.
- Unauthenticated limits: about 60 requests/hour/IP and 10 searches/minute. When hit, the app shows a countdown to the reset time. Comparing two people takes a couple of minutes for this reason.
- Search requests are paced for 10/minute anonymously or 30/minute when signed in, and slow further when GitHub reports less remaining budget. A secondary-limit response pauses all API lanes in the current report, honors `Retry-After`, or waits at least a minute before retrying with bounded exponential backoff. Pacing reduces bursts but cannot prevent limits shared with other tabs, apps or people on the same network.
- Repo Wrapped retries GitHub's "still computing" statistics responses, then identifies authors from up to **500 default-branch commits dated within the selected year**. Positive contributor counts from this fallback are lower bounds (`+`); bots are excluded, co-authors and unlinked profiles may be missing, and first-time contributors stay unavailable. If that listing also fails, a clearly labeled all-time wall may still be shown, never passed off as a yearly total. A report normally uses about 15 requests, with a bounded fallback budget of 31 before client-level retries.
- Daily repository totals are clipped to the selected dates. Contributor history is weekly: dates at year/partial-report boundaries can be approximate. Commit search includes merges, while GitHub repository statistics exclude them, so the report names the source limitation rather than assuming these counts are interchangeable.
- **Refresh** (next to "Updated … ago") refetches a repository report. Complete reports are saved in the browser on the same schedule as other results; Repo Wrapped is public-only, so this includes reports made with a token. Incomplete snapshots (warnings, contributor numbers GitHub was still computing) stay in tab memory for one minute and only for the same kind of visit. A displayed report is not automatically refreshed in the background.
- Both repository videos skip unknown metrics, keep estimate/lower-bound markers, and label partial or all-time credits. Credits include every available name across readable pages, so longer lists make longer videos. Repository exports stay separate from personal/Copilot video caches and offline ZIPs.
- Repo Wrapped's "stars gained" uses an **undocumented** GitHub endpoint (`/stargazers/history`); when it is unavailable the page says so instead of guessing. GitHub restricts stargazer and watcher lists to admins.
- Boost's Copilot premium-request numbers only exist for personally billed plans; org-billed plans show an empty state.
- The in-progress year is computed "through today".
- The README badge is a snapshot; download a fresh one whenever you like.

## Architecture

```
src/
  app/        shell, router (hash routes), screens (landing, loading, results, about, errors), dashboard, styles
  brand/      brand.config.ts: names, disclaimer flag, siteUrl, assets, mascot slots
  data/       GitHub + calendar clients, GraphQL, rate-limit handling, IndexedDB cache, fixtures
  offline/    Save for offline ZIP (page, data, cards), saved-Wrapped import and viewer
  stats/      pure stat computation, Copilot detection, Boost + years computation
  boost/      token store (memory only), token panel, Boost section
  years/      year-history chart
  compare/    head-to-head screen, scoring, share card
  repo/       Repo Wrapped screen, collector, share card, recap and thank-you video scenes
  badge/      SVG badge renderer + download/snippet UI
  copilotCli/ Copilot export (landing drop zone, validation, blend into stats, store, dashboard section)
  easter/     Konami, Mona cameo, New Year toast
  render/     canvas render toolkit (fonts, text, themes)
  cards/      image card definitions and renderCard
  video/      scenes, timeline, audio, preview panel, WebCodecs/mediabunny MP4 export
  share/      share panel (link, text, preview), public snapshot contract and anonymous share view
  publish/    reviewed personal Pages export (static report, data, cards, optional fresh video)
scripts/    export-copilot-usage.mjs (local Copilot app, CLI and VS Code history → aggregates JSON)
prompts/    export-agent-usage.md (paste into each coding agent → agent-usage.<harness>.jsonl; includes a merge prompt) and its JSON Schema
e2e/        Playwright specs and QA scripts (axe, video, golden cards, README shots)
harness/    standalone dev pages (asset generation)
docs/       launch checklist, Copilot export guide, screenshots
```

Routes: `#/`, `#/u/<user>?year=YYYY`, `#/demo`, `#/compare[/<a>/<b>]`, `#/repo[/<owner>/<name>]`, `#/about` (+ `#/about/methodology`, `#/about/privacy`, ...).

Heavy code (mediabunny, fflate, video/cards/share panels, About, each Phase 2 chapter) is lazy-loaded; the landing page is about 96 KB gzip of JS.

### Add a card or a video scene

- Card: add a definition under `src/cards/`, register it in the card list, and it appears in the gallery and share panel. Use `available(stats)` to hide it when its data is missing.
- Scene: add a scene under `src/video/`, register it in the timeline; it is used by both preview and export.

## Develop

```bash
npm install
npm run dev          # Vite dev server
npm run typecheck    # tsc -b
npm run lint         # oxlint
npm test             # vitest
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/
npm run test:e2e     # Playwright (builds and previews)
npm run test:golden  # pixel-diff the share cards against e2e/__golden__
npm run test:video   # export MP4s headlessly and validate them with ffprobe (needs a dev server and ffmpeg)
```

Node 20.19+, 22.12+ or 24 is required.

## Deploy to GitHub Pages

1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to the default branch; `.github/workflows/pages.yml` builds and deploys. `ci.yml` runs on pull requests (typecheck, lint, tests, build, Playwright smoke).
3. Base path and site URL:
   - `VITE_BASE` (default `/wrapped/`; use `/` for a custom domain or a `user.github.io` repo).
   - `VITE_SITE_URL` (absolute URL used for `og:*`, canonical and manifest links).
   - In Actions these can be set as repository variables of the same names; otherwise they are derived from the repository name and owner, so renames and org transfers keep working.

Link previews use one generic image (`public/og-image.png`) because the site is static and cannot render per-user previews. Public share reads/writes require the Azure Functions API and Table Storage configured by `auth-broker/infra`; set `VITE_AUTH_BROKER_URL` and `VITE_GITHUB_APP_CLIENT_ID` in the Pages build variables to enable sign-in and publishing.

### Personal report template

`templates/personal-wrapped-pages/` is the source of the published template repository [jamesmontemagno/wrapped-pages-template](https://github.com/jamesmontemagno/wrapped-pages-template), not the full app. The Pages build reads the `VITE_PUBLISH_TEMPLATE_URL` repository variable to show the template link in Share. When the template source changes here, push the same contents to that repository.

Users create their own public repo with **Use this template**, clone it, copy `wrapped-site.zip` into the root, commit/push, and select **GitHub Actions** under Pages settings once. Updating means replacing the ZIP. No additional sign-in permissions or backend storage are needed. Export is capped at 90 MiB (150 MiB expanded); browser uploads are capped at 25 MiB per file, so larger bundles need local Git. Video can be omitted, and each binary update accumulates Git history. Template validation uses Python's standard library: `python -m unittest discover -s templates/personal-wrapped-pages/tools -p "test_*.py"`.

## Brand layer

`src/brand/brand.config.ts` is the single place for product name, disclaimer text, `showUnofficialDisclaimer` (now `false`), `siteUrl` and asset paths. The Copilot head used on the Copilot chapter, cards, video and the optional power-ups popup (`public/brand/copilot-head.png`, a blank-faced sprite whose eyes are drawn by `src/render/copilotHead.ts`; DOM UI uses `CopilotHeadIcon`, never the raw `<img>`) is the official 3D Copilot character from [DanWahlin/agent-buddy](https://github.com/DanWahlin/agent-buddy/tree/main/characters/copilot), used with Brand approval. Mona slots (`monaDefault`, `monaPearl`) are `null` by default and render a graphic fallback; point them at approved artwork to swap it in. When the repo moves to the GitHub org, update `siteUrl` and the Pages variables (see the [launch checklist](docs/launch-checklist.md)).

## MP4 export browser support

| Browser | Export |
| --- | --- |
| Chrome / Edge (Chromium) | WebCodecs H.264 + AAC via mediabunny (tested) |
| Chromium without H.264/AAC (e.g. some Linux builds) | Falls back to MediaRecorder WebM |
| Firefox, Safari | Untested / limited |

## Ideas for later

- Copilot Chat in the browser and JetBrains history in the Copilot export (today: the app, the CLI and VS Code)
- Self-hosting the optional exact calendar so no third party ever sees usernames
- Per-user link previews (needs a server, so out of scope for a static site)
