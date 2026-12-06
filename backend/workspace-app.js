import { createApp } from './app.js'
import { createAuth } from './auth.js'
import { transactions } from './db.js'
import { ieeeCollection, ieeeRouter } from './ieee.js'

export async function createWorkspaceApp(db, frontendDirectory) {
  const auth = await createAuth(db)
  const sourceRouter = process.env.FINTRACE_SOURCE === 'synthetic' ? undefined : ieeeRouter(
    db.collection(ieeeCollection), auth.log, db.collection('ieee_case_reviews'), db.collection('ieee_account_states'),
  )
  return createApp(db.collection(transactions), undefined, sourceRouter, auth, frontendDirectory)
}
