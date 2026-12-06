import { createReadStream } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { parse } from 'csv-parse'
import { connectDatabase } from './db.js'
import { ieeeCollection } from './ieee.js'
import { createIeeeScorer } from './ieee-risk.js'

const read = file => createReadStream(file).compose(parse({ columns: true, bom: true }))

async function main() {
  const directory = process.argv[2]
  if (!directory) throw new Error('Pass the Kaggle directory containing both IEEE-CIS training CSVs.')
  const identity = new Map()
  for await (const row of read(join(directory, 'train_identity.csv'))) {
    if (!row.TransactionID || identity.has(row.TransactionID)) throw new Error('Invalid or duplicate identity ID')
    identity.set(row.TransactionID, { deviceType: row.DeviceType || null, deviceInfo: row.DeviceInfo || null })
  }
  const { client, db } = await connectDatabase()
  const stagingName = 'ieee_stage_' + randomUUID().replaceAll('-', '')
  let stage
  try {
    stage = await db.createCollection(stagingName)
    const idIndex = await stage.createIndex({ id: 1 }, { unique: true })
    let batch = []
    let total = 0
    let flagged = 0
    let matched = 0
    const score = createIeeeScorer()
    for await (const row of read(join(directory, 'train_transaction.csv'))) {
      const { TransactionID: id, TransactionDT: offset, TransactionAmt: value, isFraud: label } = row
      const seconds = Number(offset)
      const amount = Number(value)
      if (!/^\d+$/.test(id) || !offset || !Number.isSafeInteger(seconds) || seconds < 0 ||
          !value || !Number.isFinite(amount) || amount < 0 || !['0', '1'].includes(label)) {
        throw new Error('Invalid IEEE-CIS transaction ' + id)
      }
      const device = identity.get(id)
      if (device) matched++
      const evidence = { id, timestamp: seconds * 1000, amount,
        product: row.ProductCD || null, network: row.card4 || null, cardType: row.card6 || null, ...device }
      const card = [row.card1, row.card2, row.card3, row.card4, row.card5, row.card6]
      const cohort = card.every(Boolean) ? createHash('sha256').update(JSON.stringify(card)).digest('hex') : null
      batch.push({ ...evidence, ...score(evidence), flagged: label === '1', cohort })
      total++
      if (label === '1') flagged++
      if (batch.length === 5000) {
        await stage.insertMany(batch)
        batch = []
      }
    }
    if (batch.length) await stage.insertMany(batch)
    if (total !== 590540 || flagged !== 20663 || matched !== 144233) throw new Error('Unexpected IEEE-CIS release totals')
    await stage.createIndex({ timestamp: -1 })
    await stage.createIndex({ flagged: 1, timestamp: -1 })
    await stage.createIndex({ band: 1, timestamp: -1, id: 1 })
    await stage.createIndex({ risk: -1, timestamp: -1, id: 1 })
    await stage.createIndex({ cohort: 1, timestamp: 1 })
    if (!idIndex) throw new Error('Transaction index missing')
    await stage.rename(ieeeCollection, { dropTarget: true })
    console.log(JSON.stringify({ total, flagged, matched }))
  } catch (error) {
    if (stage) await stage.drop().catch(() => {})
    throw error
  } finally {
    await client.close()
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
