import express from 'express'
import config from '../datasets/config.json' with { type: 'json' }
import { criticalThreshold } from './risk.js'

const end = new Date(config.monitoringReference)
const day = 86_400_000
const snapshot = { monitoringReference: config.monitoringReference }
const projection = {
  _id: 0, transaction_id: 1, account_id: 1, merchant_id: 1, transaction_channel: 1,
  city: 1, transaction_amount: 1, risk: 1, band: 1, signal: 1, components: 1, timestamp: 1,
  previous_transaction_amounts: 1, transactions_last_hour: 1,
}

function caseRecord(row) {
  return {
    id: row.transaction_id, accountId: row.account_id, name: row.merchant_id,
    rail: row.transaction_channel, city: row.city, amount: row.transaction_amount,
    risk: row.risk, band: row.band, signal: row.signal, components: row.components,
    timestamp: row.timestamp.getTime(), history: row.previous_transaction_amounts,
    recentCount: row.transactions_last_hour,
  }
}

export function createApp(collection, allowedOrigin = process.env.FRONTEND_ORIGIN, sourceRouter, auth, frontendDirectory) {
  const app = express()
  app.disable('x-powered-by')
  app.get('/healthz', (_request, response) => response.json({ ready: true }))
  app.use('/api', (request, response, next) => {
    if (allowedOrigin && request.get('Origin') === allowedOrigin) {
      response.set('Access-Control-Allow-Origin', allowedOrigin).vary('Origin')
    }
    response.set('Cache-Control', 'no-store')
    next()
  })
  if (auth) {
    app.use('/api/auth', auth.router)
    app.use('/api', auth.requireUser)
  }
  if (sourceRouter) app.use('/api', sourceRouter)

  app.get('/api/health', async (_request, response) => {
    const ready = Boolean(await collection.findOne(snapshot, { projection: { _id: 1 } }))
    response.status(ready ? 200 : 503).json({ ready, reference: config.monitoringReference })
  })

  app.get('/api/monitoring', async (request, response) => {
    const days = Number(request.query.days)
    if (typeof request.query.days !== 'string' || !config.windows.some(([, value]) => value === days)) {
      return response.status(400).json({ error: 'Choose a supported monitoring period.' })
    }
    const start = end.getTime() - days * day
    const scope = { ...snapshot, timestamp: { $gt: new Date(start), $lte: end } }
    // A single cursor keeps the total and flags on the same imported collection snapshot.
    const cursor = collection.find(scope, { projection: { ...projection, flagged: 1 } }).sort({ timestamp: -1 })
    const records = []
    let volume = 0
    const count = days === 1 ? 12 : Math.min(days, 14)
    const width = days * day / count
    const trend = Array.from({ length: count }, (_, index) => ({ end: start + (index + 1) * width, flagged: 0, critical: 0 }))
    for await (const row of cursor) {
      volume++
      if (!row.flagged) continue
      const record = caseRecord(row)
      records.push(record)
      const index = Math.max(0, Math.min(count - 1, Math.ceil((record.timestamp - start) / width) - 1))
      trend[index].flagged++
      if (record.risk >= criticalThreshold) trend[index].critical++
    }
    if (!volume && !(await collection.findOne(snapshot, { projection: { _id: 1 } }))) {
      return response.status(503).json({ error: 'Import the synthetic snapshot before querying monitoring data.' })
    }
    response.json({ records, volume, trend, reference: end.getTime(), criticalThreshold })
  })

  app.get('/api/transactions/:id', async (request, response) => {
    const row = await collection.findOne({ ...snapshot, transaction_id: request.params.id }, { projection })
    if (!row) return response.status(404).json({ error: 'Transaction not found.' })
    response.json(caseRecord(row))
  })

  app.use('/api', (_request, response) => response.status(404).json({ error: 'API endpoint not found.' }))
  if (frontendDirectory) {
    app.use(express.static(frontendDirectory, { index: false }))
    app.get(['/', '/investigations/:id'], (_request, response) => {
      response.set('Cache-Control', 'no-cache').sendFile('index.html', { root: frontendDirectory })
    })
  }
  app.use((error, _request, response, _next) => {
    console.error('API request failed:', error.name)
    response.status(503).json({ error: 'Monitoring data is temporarily unavailable.' })
  })
  return app
}
