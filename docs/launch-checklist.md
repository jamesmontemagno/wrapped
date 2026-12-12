# Launch checklist

GitHub Flashback is an independent, unofficial project by James Montemagno / Refractored LLC. It has no GitHub brand or legal sign-off, and must never imply it does.

## Sign-offs

- [ ] **Privacy** review of the About → Privacy text. Distinguish aggregate counts already visible on the public GitHub profile from private repository access, which is off by default.
- [ ] **Accessibility** sign-off. Automated axe passes on all screens (1440 and 390) except the share-panel issue below; no independent audit has been done. Check the Flashback effects (scanlines, grain, glow, one-shot motion) with `prefers-reduced-motion` on, and confirm nothing flashes more than 3 times per second or loops for more than 5 seconds without a Pause control.
- [ ] **Content:** Use Oxford commas in all English lists of three or more items (for example, “stats, a video, and share cards”). Check UI text, generated captions, alt text, and documentation. Keep two-item pairs comma-free.
- [ ] **Flashback:** Change the report type and year. Check the cassette label, sample link, and form. On desktop, the cassette should stay in place even when you expand the AI instructions. Check that the year and account or repository fields line up above the primary action.
- [ ] **Report navigation:** In the profile, repository, and AI samples, scroll through the full report without changing tabs. The chapter bar stays below the site header, highlights the section being read, and keeps its active button in view on a phone. Click a chapter to jump beneath the bar; arrow keys, Home, and End work on its buttons. Use the arrow keys to read the monthly meters. With reduced motion on, artwork stays still.
- [ ] Takedown/contact path decided and published (About currently says "open an issue in the repository").

## Unofficial status

- [ ] The site, README, About, and footer say the project is independent and unofficial (`unofficialNotice` in `src/brand/brand.config.ts`), with the GitHub trademark line (`trademarkNotice`) and "Made by James Montemagno · © 2026 Refractored LLC · Built with GitHub Copilot".
- [ ] The GitHub App is renamed "GitHub Flashback (unofficial)" and its description says it is an independent project not affiliated with GitHub, Inc.; the sign-in consent text matches.
- [ ] The GitHub App uses the Flashback rewind mark (`public/brand/github-app-logo.png`), never a GitHub logo. The unmodified Invertocat is used only on "Sign in with GitHub" / "View on GitHub" controls.
- [ ] Copilot imagery is the Copilot octicon (`src/brand/copilotMark.ts`), used only to refer to Copilot. The Mona art slot (`monaDefault`) stays `null`.
- [ ] Fonts are Geist and Geist Mono (`public/fonts/`, license in `GEIST-LICENSE.txt`); no Mona Sans files remain.
- [ ] Trademark search done for "GitHub Flashback" before promoting the name. Plan B if it is challenged: **Flashback for GitHub** (change `productName`, `shortName`, `hashtag`, and `fileSlug` in `brand.config.ts`; preserve storage keys, schema IDs, and hash routes).
- [ ] Review the trademark and UDRP risk of using GitHub's mark in `githubflashback.com`. Domain registration does not imply GitHub endorsement.

## Domain and repository cutover

- [ ] Rename the repository to [jamesmontemagno/github-flashback](https://github.com/jamesmontemagno/github-flashback) before publishing the new links. Check the issue tracker, the prompt, the troubleshooting guide, and the raw export script on `main`. The Pages workflow identifies this repository by its stable ID, not its name.
- [ ] Remind users that cached reports and saved AI totals stay with the old origin. Download any cards, badges, and videos you want to keep, and keep the original AI export for re-import. Card ZIPs contain images, not restorable reports.
- [ ] Verify `githubflashback.com` in the owner's GitHub Pages settings. In the repository, select **Settings → Pages → GitHub Actions**, then save `githubflashback.com` as the custom domain **before** pointing DNS at Pages. An Actions deployment does not use a repository `CNAME` file.
- [ ] At the DNS provider, configure the apex with an `ALIAS` or `ANAME` to `jamesmontemagno.github.io` or the [current GitHub Pages A records](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site). Do not include the repository path. After the certificate is issued, enable **Enforce HTTPS**.
- [ ] Set the production GitHub App homepage and callback to `https://githubflashback.com/`. In the active `azd` environment, remove stale overrides or set `ALLOWED_ORIGINS=https://githubflashback.com` and `ALLOWED_REDIRECT_URIS=https://githubflashback.com/` before provisioning and deploying the broker. Only the callback ends in `/`. Reserve `http://localhost:5173` and `http://localhost:5173/` for local development.
- [ ] Deploy Pages with `VITE_GITHUB_APP_CLIENT_ID` and `VITE_AUTH_BROKER_URL` configured for sign-in. The defaults are `VITE_BASE=/` and `VITE_SITE_URL=https://githubflashback.com/`. Clear conflicting repository variables. Forks default to their project Pages address; to host elsewhere, set both variables together (e.g. `/demo/` and `https://example.org/demo/`) and align the callback and broker allow-lists.
- [ ] Check the live site's sign-in round trip, asset paths, canonical URL, and social image (`https://githubflashback.com/og-image.png`). Open copied profile, comparison, repository, and enabled snapshot links in a fresh browser and confirm the report and year survive.
- [ ] Check that `/robots.txt` advertises `/sitemap.xml` and that the sitemap lists only the canonical homepage. Reports and demos are hash routes, not separate indexable pages. Submit the sitemap in Search Console after deployment. For subpath hosts that cannot control the domain-root `/robots.txt`, submit the subpath sitemap directly.

## Hosting

- [ ] CSP is a `<meta>` tag only. GitHub Pages cannot send HTTP headers, so `frame-ancestors`, HSTS, and `X-Content-Type-Options` are not enforced. Put a CDN/proxy in front if these are required.
- [ ] With a dev server on port 5210 (or set `POLISH_BASE`), refresh the social poster and icons with `node harness/polish-assets.mjs` and the featured cards with `node harness/polish-assets.mjs featured`. Regenerate them for a different public address. `og-image.png` is a single 1200 × 630 poster, never a user's report.
- [ ] Auth broker: register the `Microsoft.App` resource provider once (`az provider register -n Microsoft.App --subscription <subscription-id>`), then run `azd provision` from `auth-broker/`. There is no Key Vault or VNet: the broker's only secret is `GITHUB_CLIENT_SECRET`, and requests reach it only through Front Door. Provisioning disables basic (publishing-credential) auth for scm and FTP, so deployments use Microsoft Entra ID.
- [ ] `azd provision` leaves `GITHUB_CLIENT_SECRET` in the Function App's Azure Portal app settings untouched. Set the secret there for a new app and rotate it there, never in the frontend or in source control. Run `azd deploy`, then point the `VITE_AUTH_BROKER_URL` repo variable at the Front Door `AUTH_BROKER_URL` output and redeploy Pages (the function rejects direct traffic).
- [ ] Leave `PUBLIC_SHARE_LINKS_ENABLED` (Function App) and `VITE_PUBLIC_SHARE_LINKS_ENABLED` (Pages build) unset or `false` unless published snapshots are intended. With both off, an old `#/share/` URL should show links are disabled, snapshot requests should return 404, and `/api/stats` should still return the totals.
- [ ] Set `VITE_AUTH_BROKER_URL` to show **Flashback Stats** between the home entry form and **Featured Flashbacks**. Its public `GET /api/stats` needs neither a client ID nor a signed-in visitor. It displays `wrapped`, `repo`, and `compare` as all-time report counts, not unique visitors. Without a broker, the strip is omitted. Check that zero is displayed as `0`, a failed read shows unavailable totals, and reduced motion skips the count-up.
- [ ] Request a Flex Consumption regional core quota increase if traffic may need more than ~250 × 2 GB instances (default quota 250 cores, 1 core per 2 GB instance).
- [ ] Alerts: `azd env set ALERT_EMAIL <address>` (optionally `MONTHLY_BUDGET` and a fixed `BUDGET_START_DATE`, `yyyy-MM-01`), then `azd provision`.

## Dependencies and limits

- [ ] No ads, tracking pixels, or analytics scripts. Report data comes from GitHub. The configured broker handles anonymous totals, sign-in, and optional snapshots.
- [ ] Signed-in profiles and Compare prefer GitHub’s GraphQL contribution calendar, including for another developer without owner-only Boost details. Check that missing dates, duplicate dates, or a mismatched total trigger the public fallback. Older history timing out must not lose the selected calendar. The selected year, heatmap, and headline should agree.
- [ ] Signed-out reports, public snapshots, and the signed-in fallback use `https://github.com/<login>.contribs` without credentials or a referrer. This undocumented graph spans about 53 weeks and gets up to 10 extra seconds after other requests finish. Without a complete graph, use a labelled search estimate. Never upload signed-in calendars.
- [ ] Signed-in profile reports retain every available commit, authored PR, and authored issue for the selected year. Search ranges over 1,000 matches subdivide into smaller date/time ranges, and issue/PR pages use batched GraphQL cursors with REST fallback. Profile commit searches count each SHA once across repositories and pages. Anonymous paging remains limited to nine additional commit requests and capped detail samples. Check that gaps and limits produce a `+` lower bound, not a complete-looking repository total, and that Compare does not award a point for an incomplete count. Unreadable private repositories and commits outside GitHub's searchable branches remain out of reach.
- [ ] During a profile or comparison load, each commit page updates the matches checked and distinct commits found, even when a page contains only duplicates. Show “of N matches” only after every date range reports a consistent total. Keep the report-wide progress bar based on completed steps; a partial search ends with “at least” or an unavailable count.
- [ ] Check all-time public stars: owned non-forks, owned forks, and other public `type=member` repositories. The combined count excludes stars given. Check the `+` marker for a capped list and `n/a` for a missing list.
- [ ] Copilot usage: `GET /users/{u}/settings/billing/ai_credit/usage` is documented but empty for enterprise-managed seats; the non-empty response shape is unverified. The *Copilot Requests* PAT permission adds no stats and is deliberately never requested; the one Copilot-related permission to suggest is **Plan: read**.
- [ ] Rate limits: unauthenticated is ~60 requests/hour/IP and 10 searches/minute; shared networks (offices, events) will hit it. Mitigations: result cache, cheaper search budget, and the optional token ("Boost"). Token runs also batch issue/PR/repository searches, profile, repositories, stars, and languages into a few aliased GraphQL queries (REST stays the fallback), so only commit searches (no GraphQL equivalent) use the paced Search API. Anonymous runs stay on REST: GraphQL needs a token, and REST GETs keep ETag caching. Compare takes a couple of minutes for two users because of search pacing.
- [ ] Browser matrix: MP4 export is tested in Chromium (Edge) only; Firefox and Safari are untested.
- [ ] `GET /repos/{owner}/{repo}/stargazers/history` (Repo Flashback "stars gained") is undocumented; it is verified only with a token and the page degrades with a warning when it is unavailable.
- [ ] Boost: the non-empty Copilot premium-billing response shape is unverified (the test account has none); SAML-hidden activity is detected heuristically. Verified with a real token only for the author's own account.
- [ ] Copilot export (app, CLI, and VS Code): the commands in `docs/copilot-export.md` and the app should download the same `scripts/export-copilot-usage.mjs` from `main`. On desktop, check that only your signed-in profile offers the import and uses your local totals. Standalone AI usage should work without signing in.

## Testing complete-year collection locally

Use Node 24, then run these commands from the repository root:

```powershell
npm ci
npm run dev -- --port 5173 --strictPort
```

Open `http://localhost:5173/#/u/rajbos?year=2026`. Sign in with GitHub and refresh the report. Sign-in requires `VITE_GITHUB_APP_CLIENT_ID` and `VITE_AUTH_BROKER_URL`, plus a broker configured to allow the localhost origin and callback listed above.

For a developer-only test without setting up the broker, open DevTools on **your local Vite server**, run this snippet, and paste your own GitHub token into the prompt, not into the console command or this repository. Use a token that can read the public data; private access is not needed for this test.

```javascript
const { setBoostToken } = await import('/src/boost/tokenStore.ts')
setBoostToken(prompt('GitHub token for this local tab only'), { login: 'rajbos', source: 'github' })
location.hash = '#/u/rajbos?year=2026'
```

The login must be the token owner's actual login. The token stays in the tab's memory; reloading clears it. Never put it in a `VITE_*` environment variable, URL, source file, or saved browser storage. Private contributions stay off by default.

In **What you built, and where**, the repository ranking should say **All available results for the selected year** and count all collected commits, authored PRs, and authored issues. If a number has a `+`, check the report's accuracy notes for missing pages or rate limits. Repository Flashback includes other authors, so its counts will still differ. The lifetime chart continues to use yearly contribution totals.

Large years can take longer because full collection fetches more pages; rate-limit waits are shown during loading. Completed signed-in reports are cached separately for the token owner. Old sampled caches are invalidated automatically; use **Refresh** to request current data. Review/comment highlights, language-byte lookups, and owner-only Boost details retain their existing limits.

Run the focused regression checks with:

```powershell
npx vitest run src/data/collectors/activity.test.ts src/data/collect.test.ts src/data/cache.test.ts src/app/dashboard/Work.test.tsx
```

## Measured performance (production preview, headless Chromium, local)

| Page | LCP | CLS | Long tasks | JS decoded |
| --- | --- | --- | --- | --- |
| Landing | 216 ms | 0 | none of note | 295 KB (~96 KB gzip) |
| Landing, 4x CPU throttle | 668 ms | 0 | TBT-ish 117 ms | 295 KB |
| `#/demo` idle | 884 ms | 0 | TBT-ish 49 ms | 1.2 MB (lazy) |
| `#/demo` scrolled through all sections | 900 ms | 0.19 (fast programmatic scroll) | TBT-ish 190 ms | 1.27 MB |
| `#/demo` + 8 s video preview | 892 ms | 0.002 | TBT-ish 417 ms; one 261 ms task | 1.29 MB; heap 8.4 / 17 MB |

Before the layout-reservation fix, `#/demo` CLS was 0.22 to 0.74. Lazy panels now reserve their measured height.

## Known gaps (for owners of those areas)

- Check touch targets in the video player, card gallery, and share panel at small widths. Play, seek, and format controls should be at least 44 px tall.
- Share panel buttons: `aria-label` does not start with the visible text ("Copy image", "Download PNG"), flagged by axe `label-content-name-mismatch`.

## Post-launch smoke

Automated parts: `POLISH_BASE=<site url> node e2e/live-smoke.mjs` (demo routes, fonts, no failed requests) and `POLISH_BASE=<site url> node e2e/live-lookup.mjs <user> <year>` (a real, unmocked lookup; needs unused unauthenticated API budget).

- [ ] Open the live URL; landing renders, title and OG tags correct (`view-source`), the header shows the "Unofficial" pill, and the footer shows "Made by James Montemagno", "© 2026 Refractored LLC", "Built with GitHub Copilot", and the unofficial notice.
- [ ] Look up a known user for the current and a past year; dashboard loads.
- [ ] `#/demo`, `#/demo?variant=boost`, `#/compare/octocat/hubot?demo=1`, `#/repo/octocat/Hello-World?demo=1`, and `#/about/privacy` load; "Clear cached data" works.
- [ ] Boost with a real read-only token: the exact-numbers chapter appears, the token is not in the URL, Local/Session Storage, or IndexedDB, and reloading drops it. With "Include private contributions" off, compare the public year-to-date total signed out, signed in, in Compare, and in the Years chapter. Turn it on to check eligible private work and the note for contributions GitHub only reports in aggregate.
- [ ] Check that conflicting PR searches never show more merged than opened. The unreliable count and merge rate should be unavailable, not zero or 100%.
- [ ] On desktop, confirm the header says “No Ads. No Tracking. Just Stats” and still fits with account controls. The public stats read sends no cookies, authorization, or referrer. Anonymous lookups do not increment the counters.
- [ ] Start a profile video and check the cassette and moving highway. Both repository cuts open with an instant camera and developing photo. Check the slide captions, transitions, and sign-off. Seek back to the same frame and export an MP4 in Chrome or Edge. Keep the recap within 45 seconds and contributor thanks within 20 seconds.
- [ ] In both repository cuts, check that the thank-you slide and closing frame show everyone on the available list once, including the ranked contributors. Check a small team, a large team, and a partial list. Portrait prints vary in size independently of rank, show initials when photos are missing, and leave the total and any partial-list note visible.
- [ ] Open the profile, comparison, and repository galleries. Sunset starts selected. Check a PNG, the selected-size ZIP, and the separate Pearl AI set. On VHS, check the reels, label, and activity meter. On Polaroid, check the photo border, signed caption, and report cutoff. Check the DevTools console for CSP violations.
- [ ] Listen in the studio and in the exported file. Audio prepares alongside the visuals, and the theater and studio reuse the same soundtrack across formats. On a cold Play, check for the centered “Preparing audio…” status and spinner (static with reduced motion). The picture waits for audio rather than skipping the opening sounds; pausing or closing during preparation must prevent delayed playback. The rhythm starts after the deck clicks or camera shutter, and the closing chord lands on the sign-off. Profile music follows the developer archetype; the repo recap, contributor thanks, and AI-only cuts use City Drive, Victory Lap, and Afterglow, respectively. Check mute, seek, and replay.
- [ ] Confirm `GitHubFlashback.com` is readable on cards, video frames, and SVG badges. PNGs and videos show the address as text; captions and README snippets carry the clickable link. Check that turning off the badge link removes the wrapper, and share a link in Slack or Teams to confirm the preview image.
- [ ] In **Wear it on your profile**, check Card, Wide, and Pill. Classic offers a light/dark pair or single-file Markdown. Sunset, VHS tape, and Polaroid each use one SVG on both README backgrounds. Confirm its filename matches the Markdown. Opt into **Shimmer** and check that only active dates highlight, the reduced-motion preview stays still, and Pill stays static.
