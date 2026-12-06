const endpoint = process.env.LLM_BASE_URL || 'http://127.0.0.1:8087/v1'
const model = process.env.LLM_MODEL || 'qwen2.5'
const amountFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })

export async function summarizeCase(row, cohort) {
  const evidence = [
    { id: 'label', text: row.flagged
      ? 'The IEEE-CIS release labels this transaction as historical fraud.'
      : 'The IEEE-CIS release does not label this transaction as fraud.' },
    { id: 'amount', text: `The payment amount was ${amountFormat.format(row.amount)} in the dataset’s original units.` },
    row.network && { id: 'network', text: `The recorded card network was ${row.network}.` },
    row.product && { id: 'product', text: `The recorded product code was ${row.product}.` },
    row.deviceType && { id: 'device', text: `The recorded device type was ${row.deviceType}.` },
    Number.isFinite(row.risk) && { id: 'risk', text: `The peer-anomaly score was ${row.risk}/100 (${row.band}), based on ${row.riskCoverage} of 3 available signals.` },
    cohort?.average != null && { id: 'cohort', text: `The anonymized card cohort averaged ${amountFormat.format(cohort.average)} across ${cohort.count} earlier payments in 30 days.` },
    ...(row.riskComponents || []).filter(item => item.available && item.points > 0).map((item, index) => ({
      id: 'signal' + index, text: `${item.label} contributed ${item.points}/${item.maximum} points (${item.evidence}).`,
    })),
  ].filter(Boolean)
  let selected = evidence.slice(1, 4).map(fact => fact.id)
  let ai = false
  try {
    const key = process.env.LLM_API_KEY
    const url = new URL(endpoint.replace(/\/$/, '') + '/chat/completions')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.protocol !== 'https:') {
      throw new Error('Remote LLM endpoints must use HTTPS')
    }
    const response = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(25_000),
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) },
      body: JSON.stringify({
        model, temperature: 0, max_tokens: 100,
        response_format: { type: 'json_schema', json_schema: {
          name: 'case_evidence', strict: true,
          schema: { type: 'object', additionalProperties: false, required: ['ids'],
            properties: { ids: { type: 'array', minItems: 1, maxItems: 3,
              items: { type: 'string', enum: evidence.slice(1).map(fact => fact.id) } } } },
        } },
        messages: [
          { role: 'system', content: 'Select up to three evidence IDs explaining what stands out in this payment. Prefer scored anomalies and the cohort baseline when present. Output JSON only, for example {"ids":["risk","signal0","cohort"]}. Only use IDs from the input.' },
          { role: 'user', content: JSON.stringify(evidence.slice(1)) },
        ],
      }),
    })
    if (!response.ok) throw new Error('LLM request failed')
    const result = await response.json()
    const { ids } = JSON.parse(result.choices[0].message.content)
    if (!Array.isArray(ids) || !ids.length || ids.length > 3 ||
        !ids.every(id => evidence.slice(1).some(fact => fact.id === id))) throw new Error('Invalid evidence selection')
    selected = [...new Set(ids)]
    ai = true
  } catch {
    // Evidence remains available when the local model is stopped or its output is invalid.
  }
  const facts = [evidence[0], ...selected.map(id => evidence.find(fact => fact.id === id))]
  return { source: ai ? 'llm' : 'evidence', ...(ai ? { model } : {}),
    summary: facts.map(fact => fact.text).join(' '), evidence: facts,
    limitation: 'The score measures anomalies among earlier dataset peers. It is not a fraud probability and does not use verified account history.' }
}
