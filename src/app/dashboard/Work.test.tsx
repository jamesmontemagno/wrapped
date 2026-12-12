import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { sampleStats } from '../../stats/sample.ts'
import { WorkSection } from './Work.tsx'

it('marks incomplete and older repository counts as lower bounds, not complete totals', () => {
  const stats = sampleStats('heavy')
  stats.topRepos = [{ ...stats.topRepos[0]!, activity: 400, activityComplete: undefined }]
  const html = renderToStaticMarkup(<WorkSection stats={stats} />)
  expect(html).toContain('400+')
  expect(html).toContain('Observed activity only')
  expect(html).not.toContain('All available results for the selected year.')
})

it('shows full repository activity without a sample marker after complete collection', () => {
  const stats = sampleStats('heavy')
  stats.topRepos = [{ ...stats.topRepos[0]!, activity: 2899, activityComplete: true }]
  const html = renderToStaticMarkup(<WorkSection stats={stats} />)
  expect(html).toContain('2,899')
  expect(html).not.toContain('2,899+')
  expect(html).toContain('All available results for the selected year.')
})
