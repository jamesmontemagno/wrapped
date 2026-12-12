import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { mockNetwork, showChapter, showRepoChapter } from './qa-mock.mjs'

// Every primary Flashback surface stays free of WCAG 2.2 AA violations.
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const pages: Array<[name: string, path: string]> = [
  ['landing', './'],
  ['about', './#/about'],
  ['snapshot link unavailable', './#/share/octocat?year=2025'],
  ['demo dashboard', './#/demo'],
  ['head-to-head scoreboard', './#/compare/octocat/hubot?year=2024&demo=1'],
  ['repo start', './#/repo'],
  ['compare start', './#/compare'],
  ['AI usage start', './#/copilot'],
  ['AI usage report', './#/copilot/report?year=2025&demo=1'],
]

test.describe('brand accessibility', () => {
  test.use({ reducedMotion: 'reduce' })

  for (const [name, path] of pages) {
    test(`${name} has no axe violations`, async ({ page }) => {
      await mockNetwork(page, 'ok')
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
      // Let reveals finish so axe measures resting colours, not a half-faded frame.
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
            .map((a) => a.finished.catch(() => null)),
        ),
      )
      const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze()
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    })
  }

  test('profile stars show originals and collaborations at desktop and phone widths', async ({ page }) => {
    await mockNetwork(page)
    await page.goto('./#/demo?variant=heavy&year=2026')
    const summary = page.locator('#section-numbers')
    await expect(summary).toContainText('Stars on own repos')
    await expect(summary).toContainText('12,490 on collaborations')
    for (const width of [1280, 768, 320]) {
      await page.setViewportSize({ width, height: 850 })
      await summary.scrollIntoViewIfNeeded()
      expect(await summary.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      const { violations } = await new AxeBuilder({ page }).include('#section-numbers').withTags(tags).analyze()
      expect(violations.map((v) => v.id)).toEqual([])
    }
  })

  test('repository activity explains lower bounds at desktop and phone widths', async ({ page }) => {
    await mockNetwork(page)
    await page.goto('./#/demo?variant=heavy&year=2026')
    await showChapter(page, 'Work')
    const work = page.locator('#section-work')
    await expect(work).toContainText('Observed activity only')
    await expect(work.locator('.wr-repo__act').first()).toContainText('+')
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await work.scrollIntoViewIfNeeded()
      expect(await work.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
      const { violations } = await new AxeBuilder({ page }).include('#section-work').withTags(tags).analyze()
      expect(violations.map((violation) => violation.id)).toEqual([])
    }
  })

  test('Flashback Stats shows accessible totals without motion on a public broker build', async ({ page }) => {
    test.skip(!process.env.VITE_AUTH_BROKER_URL, 'Requires a build with VITE_AUTH_BROKER_URL')
    await mockNetwork(page)
    await page.goto('./')
    const stats = page.getByRole('region', { name: 'Flashback Stats' })
    await expect(stats.locator('dd')).toHaveText(['1,234', '20', '0'])
    await expect(stats.locator('.wr-count__live')).toHaveCount(0)
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      expect(await stats.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      const { violations } = await new AxeBuilder({ page }).include('.wr-activity').withTags(tags).analyze()
      expect(violations.map((v) => v.id)).toEqual([])
    }
  })

  test('every report type block selection has no axe violations', async ({ page }) => {
    await mockNetwork(page, 'ok')
    await page.goto('./')
    const kinds = page.getByRole('radiogroup', { name: '1. Choose a Flashback' })
    for (const kind of ['Developer profile', 'Head to head', 'Repository', 'AI usage']) {
      await kinds.getByRole('radio', { name: kind }).click()
      await expect(kinds.getByRole('radio', { name: kind })).toHaveAttribute('aria-checked', 'true')
      const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze()
      expect(violations.map((v) => `${kind} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    }
  })

  test('a phone can open the illustrated samples and read monthly counts without motion', async ({ page }) => {
    await mockNetwork(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    await page.getByRole('radio', { name: 'Head to head' }).click()
    await page.getByRole('link', { name: 'View sample' }).click()
    await expect(page.getByRole('group', { name: /^Score:/ })).toBeVisible()
    for (const [kind, measure] of [['Developer profile', 'contributions'], ['Repository', 'commits'], ['AI usage', 'prompts']]) {
      await page.goto('./')
      await page.getByRole('radio', { name: kind }).click()
      const years = page.getByRole('combobox', { name: 'Year', exact: true })
      const [year] = await years.selectOption({ index: 1 })
      await page.getByRole('link', { name: 'View sample' }).click()
      await expect(page.getByRole('heading', { level: 1 })).toContainText(`${year} Flashback`)
      const levels = page.getByRole('radiogroup', { name: `Monthly ${measure}` })
      const january = levels.getByRole('radio', { name: /^January:/ })
      await january.click()
      await expect(january).toBeChecked()
      await january.press('ArrowRight')
      await expect(levels.getByRole('radio', { name: /^February:/ })).toBeChecked()
      await expect(page.locator('.fb-mix__reading')).toContainText('February')
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      const { violations } = await new AxeBuilder({ page }).include('.fb-mix').include('.wr-chapter-progress').withTags(tags).analyze()
      expect(violations.map((v) => `${kind}: ${v.id}`)).toEqual([])
    }
  })

  test('error and loading screens with the tape touches have no axe violations', async ({ page }) => {
    await page.route('https://github.com/*.png*', (route) => route.abort())
    for (const mode of ['notfound', 'ratelimit', 'offline'] as const) {
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await page.route('https://github.com/*.png*', (route) => route.abort())
      await mockNetwork(page, mode)
      await page.goto(`./#/u/${mode === 'notfound' ? 'nobody-here' : 'monalisa'}?year=2025`)
      await expect(page.locator('.fb-osd')).toBeVisible({ timeout: 30_000 })
      const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze()
      expect(violations.map((v) => `${mode} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    }
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await mockNetwork(page)
    // Let the first commit page through, then hold the next search while axe reads the live status.
    await page.route('https://api.github.com/search/**', (route) => {
      if (new URL(route.request().url()).searchParams.get('q')?.includes('author-date:2024-01-01')) return route.fallback()
    })
    await page.route('https://github.com/*.png*', (route) => route.abort())
    await page.goto('./#/u/monalisa?year=2024')
    await expect(page.getByTestId('rewind-counter')).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /distinct commits? found so far/ })).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze()
    expect(violations.map((v) => `loading ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })

  test('video audio preparation is accessible in both players with reduced motion', async ({ page }) => {
    await mockNetwork(page)
    await page.addInitScript(() => {
      OfflineAudioContext.prototype.startRendering = () => new Promise(() => {})
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./#/repo/octocat/Hello-World?year=2024&demo=1')
    await showRepoChapter(page, 'Video')
    const panel = page.getByTestId('video-panel')
    await panel.getByRole('tab', { name: 'Video', exact: true }).click()
    await panel.getByRole('button', { name: 'Play video', exact: true }).click()
    const studioStatus = panel.getByRole('status').filter({ hasText: 'Preparing audio…' })
    await expect(studioStatus).toBeVisible()
    await expect(studioStatus.locator('[aria-hidden="true"]')).toHaveCSS('animation-name', 'none')
    expect((await new AxeBuilder({ page }).include('#vp-mode-panel').withTags(tags).analyze()).violations).toEqual([])
    await panel.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(studioStatus).toBeHidden()

    await page.locator('#section-video').getByRole('button', { name: 'Play recap full screen' }).click()
    const theater = page.getByTestId('video-theater')
    await theater.getByRole('button', { name: 'Play recap', exact: true }).click()
    const theaterStatus = theater.getByRole('status').filter({ hasText: 'Preparing audio…' })
    await expect(theaterStatus).toBeVisible()
    await expect(theaterStatus.locator('[aria-hidden="true"]')).toHaveCSS('animation-name', 'none')
    expect((await new AxeBuilder({ page }).include('[data-testid="video-theater"]').withTags(tags).analyze()).violations).toEqual([])
    await theater.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(theaterStatus).toBeHidden()
  })

  test('every AI usage report chapter has no axe violations', async ({ page }) => {
    await mockNetwork(page, 'ok')
    await page.goto('./#/copilot/report?year=2025&demo=1')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your Copilot usage, 2025 Flashback')
    for (const chapter of ['Overview', 'Rhythm', 'Models', 'Teamwork', 'Persona']) {
      await showChapter(page, chapter, 'AI usage Flashback chapters')
      const section = page.getByRole('group', { name: chapter, exact: true })
      await expect(section).toBeInViewport()
      const { violations } = await new AxeBuilder({ page }).include(`#${await section.getAttribute('id')}`).withTags(tags).analyze()
      expect(violations.map((v) => `${chapter} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    }
    await expect(page.getByRole('heading', { name: 'Flash back on more' })).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).include('.rp-more').withTags(tags).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })

  test('AI import tracks support Escape and preserve the file and paste controls', async ({ page }) => {
    await mockNetwork(page)
    await page.goto('./harness/signed-in.html')
    const optional = page.getByTestId('landing-copilot')
    const summary = optional.locator('summary')
    await summary.press('Space')
    await expect(summary).toBeFocused()
    await expect(summary).toHaveCSS('outline-style', 'solid')
    const drop = optional.getByTestId('landing-copilot-drop')
    await expect(drop).toBeVisible()
    expect((await new AxeBuilder({ page }).include('.wr-copbar').withTags(tags).analyze()).violations).toEqual([])
    await drop.press('Escape')
    await expect(summary).toBeFocused()
    await expect(drop).toBeHidden()

    await page.getByRole('radio', { name: 'AI usage', exact: true }).click()
    await page.setViewportSize({ width: 320, height: 780 })
    const intake = page.locator('.wr-cli-intake')
    await intake.locator('summary').filter({ hasText: 'Export your usage' }).press('Enter')
    const paste = intake.locator('summary').filter({ hasText: 'Paste an export instead' })
    await paste.press('Space')
    const field = intake.getByRole('textbox', { name: 'JSON or JSONL export' })
    await field.fill('draft')
    await expect(intake.getByRole('combobox', { name: 'Export method' })).toBeVisible()
    expect(await intake.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect((await new AxeBuilder({ page }).include('.wr-cli-intake').withTags(tags).analyze()).violations).toEqual([])
    await field.press('Escape')
    await expect(paste).toBeFocused()
    await paste.press('Enter')
    await expect(field).toHaveValue('draft')
  })

  test('report tables keep the toggle in reach and return focus on Escape', async ({ page }) => {
    await mockNetwork(page)
    await page.setViewportSize({ width: 320, height: 780 })
    await page.goto('./#/demo')
    await showChapter(page, 'Activity')
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
    const years = page.locator('#section-years')
    const summary = years.locator('summary')
    await summary.press('Enter')
    await expect(summary).toBeInViewport({ ratio: 1 })
    const table = years.getByRole('region', { name: 'Contributions per year, newest first' })
    await expect(table.getByRole('table')).toBeVisible()
    await table.press('Escape')
    await expect(table).toBeHidden()
    await expect(summary).toBeFocused()

    await page.goto('./#/copilot/report?year=2025&demo=1')
    await showChapter(page, 'Rhythm', 'AI usage Flashback chapters')
    const rhythm = page.locator('#section-ai-rhythm')
    await rhythm.locator('summary').filter({ hasText: 'Your busiest days' }).press('Space')
    await rhythm.locator('summary').filter({ hasText: 'View as a table' }).press('Enter')
    await expect(rhythm.getByRole('table')).toBeVisible()
    await expect(rhythm.getByRole('listitem')).toHaveCount(5)
    expect((await new AxeBuilder({ page }).include('#section-ai-rhythm details').withTags(tags).analyze()).violations).toEqual([])
  })

  test('profile badge themes and shimmer controls are accessible on a phone', async ({ page }) => {
    await mockNetwork(page)
    await page.setViewportSize({ width: 320, height: 780 })
    await page.goto('./#/demo')
    await showChapter(page, 'Share')
    const badge = page.locator('#section-badge')
    const theme = badge.getByRole('group', { name: 'Theme' })
    await theme.getByRole('radio', { name: 'Classic' }).press('ArrowRight')
    await expect(theme.getByRole('radio', { name: 'Sunset' })).toBeChecked()
    await badge.getByRole('checkbox', { name: 'Shimmer' }).check()
    await expect(badge.getByText(/Reduced motion is on/)).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
    expect(await badge.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const { violations } = await new AxeBuilder({ page }).include('#section-badge').withTags(tags).analyze()
    expect(violations.map((v) => v.id)).toEqual([])
  })

  test('FAQ tracks keep focus on the question and fit long answers on a phone', async ({ page }) => {
    await mockNetwork(page, 'ok')
    await page.setViewportSize({ width: 320, height: 780 })
    await page.goto('./')
    const faq = page.getByRole('region', { name: 'Frequently asked questions' })
    const privacy = faq.locator('#wrapped-data-details')
    const question = privacy.locator('summary')
    await question.press('Space')
    await expect(question).toBeFocused()
    await expect(question).toHaveCSS('outline-style', 'solid')
    const clear = privacy.getByRole('button', { name: 'Clear cached data' })
    await expect(clear).toBeVisible()
    await clear.press('Escape')
    await expect(question).toBeFocused()
    await expect(clear).toBeHidden()

    await page.setViewportSize({ width: 390, height: 844 })
    expect(await faq.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })
    const sources = faq.locator('#about-methodology')
    await sources.locator('summary').press('Enter')
    await expect(sources.locator('code').first()).toBeVisible()
    expect(await sources.locator('section').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    const { violations } = await new AxeBuilder({ page }).include('.wr-data-faq').withTags(tags).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })

  test('repo methodology opens from the footer FAQ with no axe violations', async ({ page }) => {
    await mockNetwork(page, 'ok')
    await page.goto('./#/repo/octocat/Hello-World?year=2024&demo=1')
    const faq = page.locator('.wr-data-faq')
    const title = 'How these numbers were made'
    const question = faq.locator('summary').filter({ hasText: title })
    const sample = faq.getByText('Sample data: no requests were made to GitHub.')
    await expect(question).toBeVisible()
    await expect(page.getByRole('main').getByText(title)).toHaveCount(0)
    await expect(sample).not.toBeVisible()
    await expect(page.getByRole('heading', { name: 'Flash back on more' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Another year' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Another repository' })).toBeVisible()
    const { violations: moreViolations } = await new AxeBuilder({ page }).include('.rp-more').withTags(tags).analyze()
    expect(moreViolations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    await question.press('Enter')
    await expect(sample).toBeVisible()
    await expect(faq.getByText(/marks an estimate or sample/)).toBeVisible()
    await expect(faq.getByText(/Based on a sample of/).first()).toBeVisible()
    const { violations } = await new AxeBuilder({ page }).include('.wr-data-faq').withTags(tags).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])

    await page.getByRole('button', { name: 'Choose a repository' }).click()
    await expect(question).toHaveCount(0)
    await expect(faq.getByText('How to read the stats')).toBeVisible()
  })

  test('repo release chart and card options have no axe violations on mobile', async ({ page }) => {
    await mockNetwork(page, 'ok')
    await page.setViewportSize({ width: 320, height: 780 })
    await page.goto('./#/repo/octocat/Hello-World?year=2024&demo=1')
    await page.locator('.rp-more').scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect((await new AxeBuilder({ page }).include('.rp-more').withTags(tags).analyze()).violations).toEqual([])
    await showRepoChapter(page, 'Releases')
    const chart = page.getByRole('figure', { name: 'Releases by month' })
    await expect(chart).toBeVisible()
    expect(await chart.locator('.rp-release-chart__month').evaluateAll((labels) => labels.every((label) => {
      const plot = label.parentElement?.querySelector('.rp-release-chart__plot')
      const bar = plot?.firstElementChild
      return plot && bar && label.scrollWidth <= label.clientWidth
        && label.getBoundingClientRect().right <= plot.getBoundingClientRect().left
        && Math.abs(bar.getBoundingClientRect().left - plot.getBoundingClientRect().left - plot.clientLeft) < 1
    }))).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect((await new AxeBuilder({ page }).include('#section-releases').withTags(tags).analyze()).violations).toEqual([])

    await showRepoChapter(page, 'Share')
    await expect(page.locator('#heading-share')).toHaveText('Shareable cards')
    await expect(page.locator('#heading-share').locator('..')).toHaveClass('wr-sr-only')
    await expect(page.getByRole('group', { name: 'Theme', exact: true })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Size', exact: true })).toBeVisible()
    await page.getByTestId('repo-share').getByRole('button', { name: 'Next card', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Shareable card: Ship Log' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect((await new AxeBuilder({ page }).include('#section-share').include('.wr-chapter-progress').withTags(tags).analyze()).violations).toEqual([])
  })
})
