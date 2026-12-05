import { MongoClient } from 'mongodb'

export const transactions = 'synthetic_transactions'

export async function connectDatabase() {
  const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/fintrace_ai', {
    serverSelectionTimeoutMS: 5000,
  })
  try {
    await client.connect()
    return { client, db: client.db() }
  } catch (error) {
    await client.close()
    throw error
  }
}
