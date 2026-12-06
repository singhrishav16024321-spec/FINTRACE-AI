import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { connectDatabase } from '../backend/db.js'
import { passwordRecord } from '../backend/auth.js'

test('IEEE-CIS workspace signs in, summarizes a case, records activity and signs out', async () => {
  const base = 'http://127.0.0.1:' + (process.env.FINTRACE_TEST_PORT || 3003) + '/api'
  const get = (path, cookie) => fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} })
  const post = (path, body, cookie) => fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  })
  const { client, db } = await connectDatabase()
  const email = 'qa-' + randomBytes(6).toString('hex') + '@fintrace.local'
  const password = randomBytes(18).toString('base64url')
  const users = db.collection('workspace_users')
  let userId
  try {
    userId = (await users.insertOne({
      ...await passwordRecord(password), email, name: 'Temporary QA', role: 'investigator', createdAt: new Date(),
    })).insertedId
    assert.equal((await get('/monitoring?days=7')).status, 401)
    assert.equal((await post('/auth/login', { email, password: 'incorrect' })).status, 401)
    const login = await post('/auth/login', { email, password })
    assert.equal(login.status, 200)
    const session = login.headers.get('set-cookie')
    assert.match(session, /HttpOnly/i)
    assert.match(session, /SameSite=Strict/i)
    const cookie = session.split(';')[0]
    assert.equal((await (await get('/auth/me', cookie)).json()).user.role, 'investigator')
    assert.equal((await post('/auth/activity', { action: 'Opened risk overview' }, cookie)).status, 204)
    const monitoring = await (await get('/monitoring?days=7', cookie)).json()
    assert.equal(monitoring.records.filter(row => row.signal === 'Historical fraud label').length, 747)
    const id = monitoring.records[0].id
    const detail = await (await get('/transactions/' + id, cookie)).json()
    assert(Number.isInteger(detail.risk) && detail.risk >= 0 && detail.risk <= 100)
    assert.equal(detail.risk, detail.riskComponents.reduce((sum, item) => sum + item.points, 0))
    const all = await (await get('/transactions?days=365', cookie)).json()
    assert.equal(all.total, 590540)
    assert.equal(all.records.length, 12)
    assert(all.records.some(row => row.signal === 'No historical fraud label'))
    const lookup = await (await get('/transactions?days=365&id=' + id, cookie)).json()
    assert.equal(lookup.total, 1)
    assert.equal(lookup.records[0].risk, detail.risk)
    const priority = await (await get('/transactions?days=365&priority=high', cookie)).json()
    assert(priority.total > 0)
    assert(priority.records.every((row, index) => row.risk >= 60 && (!index || row.risk <= priority.records[index - 1].risk)))
    let highCase
    for (const row of priority.records) {
      const candidate = await (await get('/transactions/' + row.id, cookie)).json()
      assert.equal(candidate.risk, row.risk)
      if (candidate.cohort) { highCase = candidate; break }
    }
    assert(highCase?.cohort)
    assert.equal(highCase.cohort.selected, highCase.amount)
    assert(highCase.cohort.other >= 0 && highCase.cohort.otherHighRisk >= 0)
    const summaryResponse = await post('/transactions/' + id + '/summary', {}, cookie)
    assert.equal(summaryResponse.status, 200)
    const summary = await summaryResponse.json()
    assert.equal(summary.source, 'llm')
    assert(summary.evidence.length >= 2)
    assert.equal(summary.summary, summary.evidence.map(fact => fact.text).join(' '))
    const { events } = await (await get('/auth/history', cookie)).json()
    assert(events.some(event => event.action === 'Generated AI summary' && event.transactionId === id))
    assert(events.some(event => event.action === 'Viewed transaction' && event.transactionId === id))
    assert(events.some(event => event.action === 'Opened risk overview'))
    assert.equal((await post('/auth/logout', {}, cookie)).status, 204)
    assert.equal((await get('/auth/me', cookie)).status, 401)
  } finally {
    try {
      if (userId) {
        await db.collection('workspace_sessions').deleteMany({ userId })
        await db.collection('workspace_activity').deleteMany({ userId })
        await users.deleteOne({ _id: userId })
      }
    } finally {
      await client.close()
    }
  }
})
