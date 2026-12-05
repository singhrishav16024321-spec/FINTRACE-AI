import { randomBytes } from 'node:crypto'
import { open, unlink } from 'node:fs/promises'
import { connectDatabase } from './db.js'
import { passwordRecord } from './auth.js'

async function main() {
  const [emailArg, name, role = 'admin'] = process.argv.slice(2)
  const email = emailArg?.trim().toLowerCase()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name?.trim() ||
      !['admin', 'investigator'].includes(role)) throw new Error('Usage: create-user <email> "<name>" [admin|investigator]')
  const output = 'signin-' + Buffer.from(email).toString('hex') + '.local'
  const { client, db } = await connectDatabase()
  try {
    const users = db.collection('workspace_users')
    await users.createIndex({ email: 1 }, { unique: true })
    if (await users.findOne({ email })) throw new Error('That workspace account already exists.')
    const password = randomBytes(18).toString('base64url')
    const credentials = await passwordRecord(password)
    const file = await open(output, 'wx', 0o600)
    try {
      await file.writeFile(`Email: ${email}\nPassword: ${password}\n`)
      await file.close()
      await users.insertOne({ ...credentials, email, name: name.trim(), role, createdAt: new Date() })
    } catch (error) {
      await file.close().catch(() => {})
      await unlink(output).catch(() => {})
      throw error
    }
    console.log('Account created. Open backend/' + output + ' for the sign-in details.')
  } finally {
    await client.close()
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
