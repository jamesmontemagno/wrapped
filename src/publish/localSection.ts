import { escapeHtml as esc } from '../offline/viewerHtml.ts'
import { formatNumber as num } from '../stats/format.ts'
import { surfaceLabel, type CopilotCliUsage } from '../copilotCli/types.ts'

export function localAiSection(usage: CopilotCliUsage | undefined): string {
  if (!usage) return ''
  const tiles = Object.entries(usage.totals).map(([key, value]) =>
    `<li>${esc(key.replace(/([A-Z])/g, ' $1'))}: ${esc(num(value))}${key === 'premiumRequests' && !usage.premiumTracked ? ' (unavailable)' : ''}</li>`).join('')
  const surfaces = usage.surfaces.map((s) => `<h3>${esc(surfaceLabel(s.id))}</h3>
<p>${esc(num(s.totals.sessions))} sessions; ${esc(num(s.totals.turns))} prompts; ${esc(num(s.totals.inputTokens + s.totals.outputTokens))} tokens.</p>`).join('')
  const models = usage.models.map((m) => `<li>${esc(m.name)}: ${esc(num(m.requests))} calls, ${esc(num(m.tokens))} tokens</li>`).join('')
  const days = usage.days.map((d) => `<tr><td>${esc(d.date)}</td><td>${esc(num(d.sessions))}</td><td>${esc(num(d.turns))}</td><td>${esc(num(d.tokens))}</td></tr>`).join('')
  return `<section id="local-ai"><h2>Local AI usage</h2><p>Owner-supplied aggregates, not prompts, code, or session history. Untracked premium requests are unavailable; tracked totals can be a lower bound.</p>
<ul>${tiles}</ul>${surfaces}<h3>Models</h3><ul>${models}</ul>
<details><summary>Daily usage</summary><table><thead><tr><th>Date</th><th>Sessions</th><th>Prompts</th><th>Tokens</th></tr></thead><tbody>${days}</tbody></table></details>
<details><summary>All selected local AI aggregates</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(JSON.stringify(usage, null, 2))}</pre></details>
<p>All selected aggregates are also available in <a href="wrapped.json" download>wrapped.json</a>.</p></section>`
}
