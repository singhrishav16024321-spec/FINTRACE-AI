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

export function ieeeRouter(collection, log, reviews, accountStates) {
  const router = express.Router()
  const options = { projection: { timestamp: 1, _id: 0 } }
  const latest = () => collection.findOne({}, { ...options, sort: { timestamp: -1 } })
  async function cohortHistory(row) {
    if (!row.cohort) return null
    const [prior] = await collection.aggregate([
      { $match: { cohort: row.cohort, timestamp: { $gte: row.timestamp - 30 * day, $lt: row.timestamp } } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$amount' },
        highRisk: { $sum: { $cond: [{ $gte: ['$risk', 60] }, '$amount', 0] } } } },
    ]).toArray()
    return { reference: row.cohort.slice(0, 12), count: prior?.count ?? 0,
      selected: row.amount, otherHighRisk: prior?.highRisk ?? 0,
      other: Math.max(0, (prior?.total ?? 0) - (prior?.highRisk ?? 0)),
      average: prior ? prior.total / prior.count : null }
  }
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
    const marked = reviews ? await reviews.find({ suspectedFraud: true }, { projection: { _id: 1 } }).toArray() : []
    const markedIds = new Set(marked.map(row => row._id))
    const flaggedQuery = marked.length
      ? { ...scope, $or: [{ flagged: true }, { id: { $in: [...markedIds] } }] }
      : { ...scope, flagged: true }
    const [volume, flagged, critical] = await Promise.all([
      collection.countDocuments(scope),
      collection.find(flaggedQuery).sort({ timestamp: -1, id: 1 }).toArray(),
      collection.countDocuments({ ...scope, band: 'Critical' }),
    ])
    const count = days === 1 ? 12 : Math.min(days, 14)
    const width = (reference - start) / count
    const trend = Array.from({ length: count }, (_, index) => ({ end: start + (index + 1) * width, flagged: 0 }))
    for (const row of flagged) trend[Math.min(count - 1, Math.ceil((row.timestamp - start) / width) - 1)].flagged++
    response.json({ source: 'ieee-cis', windows, reference, volume, critical, trend,
      records: flagged.map(row => ({ ...present(row), suspectedFraud: markedIds.has(row.id) })) })
  })
  router.get('/transactions', async (request, response) => {
    const { days, page = '1', band, id, priority } = request.query
    const index = Number(page)
    if (typeof days !== 'string' || typeof page !== 'string' || !Number.isInteger(index) ||
        index < 1 || index > 50_000 || (band && !config.riskBands.some(item => item.label === band)) ||
        (priority !== undefined && priority !== 'high') ||
        (id && (typeof id !== 'string' || !/^\d{1,12}$/.test(id)))) {
      return response.status(400).json({ error: 'Choose a valid period, page, risk band, or numeric transaction ID.' })
    }
    const range = await period(Number(days))
    if (!range) return response.status(400).json({ error: 'Choose a supported monitoring period.' })
    if (range.empty) return response.status(503).json({ error: 'Import the IEEE-CIS training records first.' })
    const query = { ...range.scope, ...(band ? { band } : {}), ...(id ? { id } : {}),
      ...(priority ? { risk: { $gte: 60 } } : {}) }
    const sort = priority ? { risk: -1, timestamp: -1, id: 1 } : { timestamp: -1, id: 1 }
    const pageSize = 12
    const [total, rows] = await Promise.all([
      collection.countDocuments(query),
      collection.find(query).sort(sort).skip((index - 1) * pageSize).limit(pageSize).toArray(),
    ])
    response.json({ total, page: index, pageSize, records: rows.map(present) })
  })
  router.get('/transactions/:id', async (request, response) => {
    const row = await collection.findOne({ id: request.params.id })
    if (!row) return response.status(404).json({ error: 'Transaction not found.' })
    if (log) await log(request.user, 'Viewed transaction', row.id)
    const [cohort, review] = await Promise.all([cohortHistory(row), reviews?.findOne({ _id: row.id })])
    response.json({ ...present(row), cohort, suspectedFraud: review?.suspectedFraud === true })
  })
  router.get('/transactions/:id/account', async (request, response) => {
    const page = Number(request.query.page ?? 1)
    if (!Number.isSafeInteger(page) || page < 1 || page > 50_000) return response.sendStatus(400)
    const row = await collection.findOne({ id: request.params.id })
    if (!row?.cohort) return response.status(404).json({ error: 'An anonymized payment account is unavailable for this transaction.' })
    const snapshot = await latest()
    const start = snapshot.timestamp - 365 * day
    const scope = { cohort: row.cohort, timestamp: { $gte: start, $lte: snapshot.timestamp } }
    const pageSize = 12
    const [state, totals, rows] = await Promise.all([
      accountStates?.findOne({ _id: row.cohort }),
      collection.aggregate([
        { $match: scope },
        { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' }, first: { $min: '$timestamp' }, last: { $max: '$timestamp' } } },
      ]).toArray(),
      collection.find(scope).sort({ timestamp: -1, id: 1 }).skip((page - 1) * pageSize).limit(pageSize).toArray(),
    ])
    response.json({
      profile: { reference: row.cohort.slice(0, 12), network: row.network, cardType: row.cardType,
        frozen: state?.frozen === true, updatedAt: state?.updatedAt ?? null },
      totals: totals[0] || { count: 0, amount: 0 }, page, pageSize, reference: snapshot.timestamp,
      records: rows.map(present),
    })
  })
  router.put('/transactions/:id/account/freeze', express.json({ limit: '2kb' }), async (request, response) => {
    if (!accountStates) return response.sendStatus(503)
    const { frozen } = request.body || {}
    if (typeof frozen !== 'boolean') return response.sendStatus(400)
    const row = await collection.findOne({ id: request.params.id }, { projection: { id: 1, cohort: 1 } })
    if (!row?.cohort) return response.status(404).json({ error: 'An anonymized payment account is unavailable for this transaction.' })
    const updatedAt = new Date()
    await accountStates.updateOne({ _id: row.cohort }, { $set: { frozen, updatedAt, reviewerId: request.user._id } }, { upsert: true })
    if (log) await log(request.user, frozen ? 'Froze simulated account' : 'Unfroze simulated account', row.id)
    response.json({ frozen, updatedAt })
  })
  router.put('/transactions/:id/review', express.json({ limit: '2kb' }), async (request, response) => {
    if (!reviews) return response.sendStatus(503)
    if (typeof request.body?.suspectedFraud !== 'boolean') return response.sendStatus(400)
    const row = await collection.findOne({ id: request.params.id }, { projection: { id: 1 } })
    if (!row) return response.sendStatus(404)
    const { suspectedFraud } = request.body
    await reviews.updateOne({ _id: row.id }, { $set: { suspectedFraud, updatedAt: new Date(), reviewerId: request.user._id } }, { upsert: true })
    if (log) await log(request.user, suspectedFraud ? 'Flagged suspected fraud' : 'Cleared suspected fraud flag', row.id)
    response.json({ suspectedFraud })
  })
  router.post('/transactions/:id/summary', async (request, response) => {
    if (!request.is('application/json')) return response.sendStatus(415)
    const row = await collection.findOne({ id: request.params.id })
    if (!row) return response.status(404).json({ error: 'Transaction not found.' })
    const summary = await summarizeCase(row, await cohortHistory(row))
    if (log) await log(request.user, summary.source === 'llm' ? 'Generated AI summary' : 'Generated evidence summary', row.id)
    response.json(summary)
  })
  return router
}
