import express from 'express'
import config from '../datasets/config.json' with { type: 'json' }
import { summarizeCase } from './summary.js'
import { ieeeRiskMethod } from './ieee-risk.js'

export const ieeeCollection = 'ieee_cis_transactions'
const day = 86_400_000
const windows = [...config.windows.slice(0, -1), ['All available history', 365]]

function present(row) {
  return {
    id: row.id, name: 'Transaction ' + row.id, rail: row.network || 'Unavailable',
    amount: row.amount, timestamp: row.timestamp, historical: true,
    signal: row.flagged ? 'Historical fraud label' : 'No historical fraud label',
    history: [], product: row.product, cardType: row.cardType,
    deviceType: row.deviceType ?? null, deviceInfo: row.deviceInfo ?? null,
    risk: row.risk ?? null, band: row.band ?? null, riskCoverage: row.riskCoverage ?? 0,
    riskComponents: row.riskComponents ?? [], riskMethod: ieeeRiskMethod,
  }
}

export function ieeeRouter(collection, log) {
  const router = express.Router()
  const options = { projection: { timestamp: 1, _id: 0 } }
  const latest = () => collection.findOne({}, { ...options, sort: { timestamp: -1 } })
  async function period(days) {
    if (!windows.some(([, duration]) => duration === days)) return null
    const last = await latest()
    if (!last) return { empty: true }
    const reference = last.timestamp
    const first = days === 365 ? await collection.findOne({}, { ...options, sort: { timestamp: 1 } }) : null
    const start = first ? first.timestamp - 1 : reference - days * day
    return { start, reference, scope: { timestamp: { $gt: start, $lte: reference } } }
  }
  router.get('/health', async (_request, response) => {
    const last = await latest()
    response.status(last ? 200 : 503).json({ ready: Boolean(last), source: 'ieee-cis' })
  })
  router.get('/monitoring', async (request, response) => {
    const days = Number(request.query.days)
    if (typeof request.query.days !== 'string' || !windows.some(([, duration]) => duration === days)) {
      return response.status(400).json({ error: 'Choose a supported monitoring period.' })
    }
    const { start, reference, scope, empty } = await period(days)
    if (empty) return response.status(503).json({ error: 'Import the IEEE-CIS training records first.' })
    const [volume, flagged, critical] = await Promise.all([
      collection.countDocuments(scope),
      collection.find({ ...scope, flagged: true }).sort({ timestamp: -1, id: 1 }).toArray(),
      collection.countDocuments({ ...scope, band: 'Critical' }),
    ])
    const count = days === 1 ? 12 : Math.min(days, 14)
    const width = (reference - start) / count
    const trend = Array.from({ length: count }, (_, index) => ({ end: start + (index + 1) * width, flagged: 0 }))
    for (const row of flagged) trend[Math.min(count - 1, Math.ceil((row.timestamp - start) / width) - 1)].flagged++
    response.json({ source: 'ieee-cis', windows, reference, volume, critical, trend, records: flagged.map(present) })
  })
  router.get('/transactions', async (request, response) => {
    const { days, page = '1', band, id } = request.query
    const index = Number(page)
    if (typeof days !== 'string' || typeof page !== 'string' || !Number.isInteger(index) ||
        index < 1 || index > 50_000 || (band && !config.riskBands.some(item => item.label === band)) ||
        (id && (typeof id !== 'string' || !/^\d{1,12}$/.test(id)))) {
      return response.status(400).json({ error: 'Choose a valid period, page, risk band, or numeric transaction ID.' })
    }
    const range = await period(Number(days))
    if (!range) return response.status(400).json({ error: 'Choose a supported monitoring period.' })
    if (range.empty) return response.status(503).json({ error: 'Import the IEEE-CIS training records first.' })
    const query = { ...range.scope, ...(band ? { band } : {}), ...(id ? { id } : {}) }
    const pageSize = 12
    const [total, rows] = await Promise.all([
      collection.countDocuments(query),
      collection.find(query).sort({ timestamp: -1, id: 1 }).skip((index - 1) * pageSize).limit(pageSize).toArray(),
    ])
    response.json({ total, page: index, pageSize, records: rows.map(present) })
  })
  router.get('/transactions/:id', async (request, response) => {
    const row = await collection.findOne({ id: request.params.id })
    if (!row) return response.status(404).json({ error: 'Transaction not found.' })
    if (log) await log(request.user, 'Viewed transaction', row.id)
    response.json(present(row))
  })
  router.post('/transactions/:id/summary', async (request, response) => {
    if (!request.is('application/json')) return response.sendStatus(415)
    const row = await collection.findOne({ id: request.params.id })
    if (!row) return response.status(404).json({ error: 'Transaction not found.' })
    const summary = await summarizeCase(row)
    if (log) await log(request.user, summary.source === 'llm' ? 'Generated AI summary' : 'Generated evidence summary', row.id)
    response.json(summary)
  })
  return router
}
