import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import config from '../datasets/config.json' with { type: 'json' }
import { createApp } from '../backend/app.js'
import { scoreTransaction } from '../backend/risk.js'
import { createIeeeScorer } from '../backend/ieee-risk.js'

test('IEEE-CIS risk uses only strictly earlier peers, excluding labels and same-time rows', () => {
  const create = () => {
    const score = createIeeeScorer()
    for (let index = 0; index < 200; index++) {
      const result = score({ timestamp: index, amount: 95 + index % 10, product: 'W', network: 'visa' })
      assert.equal(result.riskCoverage, 0)
    }
    return score
  }
  const compare = { timestamp: 201, amount: 20_000, product: 'W', network: 'visa' }
  const score = create()
  const expected = score(compare)
  const sameTime = create()
  sameTime({ ...compare, amount: 100_000 })
  assert.deepEqual(sameTime({ ...compare, flagged: true }), expected)
  assert(expected.risk >= 60 && expected.risk <= 100)
  assert.equal(expected.riskComponents[2].available, false)
  assert.throws(() => score({ ...compare, timestamp: 100 }), /sorted/)
})

const baseline = {
  historical_average_amount: 1000, transaction_amount: 1000, transactions_last_hour: 0,
  new_device: false, distance_from_usual_location_km: 0, transaction_hour: 12,
  failed_authentication_attempts: 0, merchant_risk_level: 'low',
  suspicious_entity_connection: false, account_age_days: 100,
}

test('scores from evidence only and respects the configured weights', () => {
  const calm = scoreTransaction({ ...baseline, is_fraud: true })
  assert.equal(calm.risk, 0)
  assert.equal(calm.flagged, false)
  const high = scoreTransaction({
    ...baseline, transaction_amount: 5000, transactions_last_hour: 8, new_device: true,
    distance_from_usual_location_km: 700, transaction_hour: 3,
    failed_authentication_attempts: 4, merchant_risk_level: 'high',
    suspicious_entity_connection: true, account_age_days: 4, is_fraud: false,
  })
  assert.equal(high.risk, 100)
  assert.equal(high.band, 'Critical')
  assert.equal(high.flagged, true)
  assert.equal(high.components.length, 9)
  for (const component of high.components) assert.equal(component.points, config.riskWeights[component.key])
  assert.equal(scoreTransaction({ ...baseline, historical_average_amount: 0, transaction_amount: 9000 }).risk, 0)
})

test('monitoring endpoint uses window boundaries and exposes only case evidence', async t => {
  const end = Date.parse(config.monitoringReference)
  const day = 86_400_000
  const snapshot = [
    { transaction_id: 'case', flagged: true, risk: 80, is_fraud: false, timestamp: new Date(end) },
    { transaction_id: 'normal', flagged: false, risk: 0, is_fraud: true, timestamp: new Date(end - 4_000) },
    { transaction_id: 'boundary', flagged: true, risk: 90, timestamp: new Date(end - day) },
  ]
  const collection = {
    find(query) {
      assert.equal(query.monitoringReference, config.monitoringReference)
      return { sort: () => snapshot.filter(row => row.timestamp > query.timestamp.$gt && row.timestamp <= query.timestamp.$lte) }
    },
    async findOne(query) {
      return query.transaction_id ? snapshot.find(row => query.transaction_id === row.transaction_id) : snapshot[0]
    },
  }
  const server = createApp(collection).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const get = path => fetch(base + path)
  assert.equal((await get('/api/health')).status, 200)
  const response = await get('/api/monitoring?days=1')
  const data = await response.json()
  assert.equal(response.status, 200)
  assert.equal(data.volume, 2)
  assert.deepEqual(data.records.map(row => row.id), ['case'])
  assert.equal(data.trend.at(-1).critical, 1)
  assert.equal(data.trend.reduce((sum, item) => sum + item.flagged, 0), 1)
  assert.equal('is_fraud' in data.records[0], false)
  assert.equal((await get('/api/monitoring?days=3')).status, 400)
  assert.equal((await get('/api/transactions/unknown')).status, 404)
  assert.equal((await (await get('/api/transactions/case')).json()).id, 'case')
})
