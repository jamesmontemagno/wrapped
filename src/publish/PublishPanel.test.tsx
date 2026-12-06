// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { sampleStats } from '../stats/sample.ts'
import PublishPanel from './PublishPanel.tsx'

describe('publish review', () => {
  it('requires a preview and public-data confirmation, with sensitive choices off', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    try {
      await act(async () => root.render(<PublishPanel stats={sampleStats('heavy', 2025)} />))
      await act(async () => (container.querySelector('button') as HTMLButtonElement).click())
      expect([...container.querySelectorAll('input[type=checkbox]')].every((input) => !(input as HTMLInputElement).checked)).toBe(true)
      const build = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Build publishing ZIP')!
      expect(build.disabled).toBe(true)
      expect(container.textContent).toContain('No new permissions')
      await import('./pack.ts')
      await act(async () => {
        [...container.querySelectorAll('button')].find((button) => button.textContent === 'Preview selected report')!.click()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('All selected report data')
      expect(build.disabled).toBe(true)
      await act(async () => (container.querySelectorAll('input[type=checkbox]')[4] as HTMLInputElement).click())
      expect(build.disabled).toBe(false)
      await act(async () => (container.querySelectorAll('input[type=checkbox]')[2] as HTMLInputElement).click())
      expect(build.disabled).toBe(true)
      expect(container.querySelector('iframe')).toBeNull()
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })
})
