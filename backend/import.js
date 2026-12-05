import { createReadStream } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parse } from 'csv-parse'
import config from '../datasets/config.json' with { type: 'json' }
import { connectDatabase, transactions } from './db.js'
import { scoreTransaction } from './risk.js'

const source = fileURLToPath(new URL('../datasets/synthetic/transactions.csv', import.meta.url))
const validator = fileURLToPath(new URL('../tests/validate_dataset.py', import.meta.url))
const numeric = [
  'transaction_amount', 'historical_average_amount', 'transactions_last_hour',
  'distance_from_usual_location_km', 'transaction_hour', 'failed_authentication_attempts',
  'account_age_days',
]

export async function importSnapshot(db) {
  const stage = await db.createCollection('transactions_stage_' + randomUUID().replaceAll('-', ''))
  try {
    await stage.createIndex({ transaction_id: 1 }, { unique: true })
    await stage.createIndex({ monitoringReference: 1, timestamp: -1 })
    await stage.createIndex({ monitoringReference: 1, flagged: 1, timestamp: -1 })
    const rows = createReadStream(source).compose(parse({ columns: true, bom: true }))
    let batch = []
    let total = 0
    for await (const row of rows) {
      for (const field of numeric) row[field] = Number(row[field])
      for (const field of ['new_device', 'suspicious_entity_connection', 'is_fraud']) row[field] = row[field] === '1'
      row.timestamp = new Date(row.timestamp)
      row.account_opened_at = new Date(row.account_opened_at)
      row.previous_transaction_amounts = JSON.parse(row.previous_transaction_amounts)
      batch.push({ ...row, ...scoreTransaction(row), monitoringReference: config.monitoringReference })
      if (batch.length === 1000) {
        await stage.insertMany(batch)
        total += batch.length
        batch = []
      }
    }
    if (batch.length) {
      await stage.insertMany(batch)
      total += batch.length
    }
    if (total !== 20_000) throw new Error('Expected the complete 20,000-row synthetic snapshot.')
    await stage.rename(transactions, { dropTarget: true })
    return total
  } catch (error) {
    await stage.drop().catch(() => {})
    throw error
  }
}

async function main() {
  const check = spawnSync(process.env.PYTHON || 'python', [validator, source], { stdio: 'inherit' })
  if (check.error || check.status !== 0) throw new Error('Synthetic validation failed. Regenerate the CSV before importing.')
  const { client, db } = await connectDatabase()
  try {
    console.log(`Imported ${await importSnapshot(db)} synthetic transactions into ${db.databaseName}.`)
  } finally {
    await client.close()
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
