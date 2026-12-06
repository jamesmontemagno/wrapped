import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { expect, test } from '@playwright/test'

test('reviewed ZIP deploys as a read-only report under a project subpath', async ({ page }, testInfo) => {
  test.setTimeout(480_000)
  await page.goto('./#/demo?variant=light')
  await page.locator('#section-share').scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Publish on GitHub Pages', exact: true }).click()
  const build = page.getByRole('button', { name: 'Build publishing ZIP', exact: true })
  await expect(build).toBeDisabled()
  await page.getByLabel('Include a freshly rendered video from these selections').check()
  await page.getByRole('button', { name: 'Preview selected report', exact: true }).click()
  const preview = page.frameLocator('iframe[title="Publication preview"]')
  await expect(preview.getByRole('heading', { name: 'All selected report data' })).toBeVisible()
  await expect(build).toBeDisabled()
  await page.getByLabel(/I reviewed this report/).check()
  await build.click()
  const downloadButton = page.getByRole('button', { name: 'Download wrapped-site.zip', exact: true })
  await expect(downloadButton).toBeVisible({ timeout: 420_000 })
  const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()])
  expect(download.suggestedFilename()).toBe('wrapped-site.zip')
  const zip = testInfo.outputPath('wrapped-site.zip')
  mkdirSync(dirname(zip), { recursive: true })
  await download.saveAs(zip)
  const output = testInfo.outputPath('site')
  execFileSync('python', [resolve('templates', 'personal-wrapped-pages', 'tools', 'unpack.py'), zip, output])
  const snapshot = JSON.parse(readFileSync(join(output, 'wrapped.json'), 'utf8'))
  expect(snapshot.stats.localCopilot).toBeUndefined()
  expect(snapshot.stats.copilot.premium).toBeNull()

  const remote: string[] = []
  const errors: string[] = []
  page.on('request', (request) => {
    if (!request.url().startsWith('http://localhost:4173/')) remote.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/personal-report/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/personal-report/'.length) || 'index.html'
    const mime = path.endsWith('.png') ? 'image/png' : path.endsWith('.mp4') ? 'video/mp4' : path.endsWith('.webm') ? 'video/webm' : path.endsWith('.json') ? 'application/json' : 'text/html'
    await route.fulfill({ body: readFileSync(join(output, ...path.split('/'))), contentType: mime })
  })
  await page.goto('http://localhost:4173/personal-report/')
  await expect(page.getByRole('link', { name: 'Make your own Wrapped' }).first()).toHaveAttribute('href', 'https://jamesmontemagno.github.io/wrapped/')
  await expect(page.getByRole('button', { name: /Sign in/ })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'All selected report data' })).toBeVisible()
  const images = page.locator('img')
  expect(await images.count()).toBeGreaterThan(3)
  await images.evaluateAll((elements) => elements.forEach((element) => { (element as HTMLImageElement).loading = 'eager' }))
  await expect.poll(() => images.evaluateAll((elements) => elements.every((element) => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0))).toBe(true)
  await page.locator('video').evaluate(async (video: HTMLVideoElement) => {
    video.muted = true
    await video.play()
  })
  await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThanOrEqual(2)
  await page.locator('video').evaluate((video: HTMLVideoElement) => video.pause())
  expect(remote).toEqual([])
  expect(errors).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('published-report.png') })
})
