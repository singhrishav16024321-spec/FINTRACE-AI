import { createHash, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'

const scrypt = promisify(derive)
const cookie = 'fintrace_session'
const sessionHours = 8
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: process.env.SECURE_COOKIES === 'true', path: '/' }
const tokenHash = token => createHash('sha256').update(token).digest('hex')
const publicUser = user => ({ name: user.name, email: user.email, role: user.role, createdAt: user.createdAt })
const missingSalt = randomBytes(16).toString('hex')

export async function passwordRecord(password) {
  const salt = randomBytes(16).toString('hex')
  return { salt, hash: (await scrypt(password, salt, 64)).toString('hex') }
}

export async function createAuth(db) {
  const users = db.collection('workspace_users')
  const sessions = db.collection('workspace_sessions')
  const activity = db.collection('workspace_activity')
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    activity.createIndex({ userId: 1, at: -1 }),
  ])

  const log = (user, action, transactionId) => activity.insertOne({
    userId: user._id, action, ...(transactionId ? { transactionId } : {}), at: new Date(),
  })
  const router = express.Router()
  router.use(express.json({ limit: '8kb' }))
  const attempts = new Map()
  router.post('/login', async (request, response) => {
    const now = Date.now()
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key)
    const ip = request.ip
    const limit = attempts.get(ip) || { count: 0, until: now + 15 * 60_000 }
    if (limit.count >= 15) return response.status(429).json({ error: 'Too many sign-in attempts. Try again later.' })
    limit.count++
    attempts.set(ip, limit)
    const { email, password } = request.body || {}
    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254 || password.length > 128) {
      return response.status(400).json({ error: 'Enter your email address and password.' })
    }
    const user = await users.findOne({ email: email.trim().toLowerCase() })
    const candidate = await scrypt(password, user?.salt || missingSalt, 64)
    const expected = user ? Buffer.from(user.hash, 'hex') : Buffer.alloc(64)
    if (!timingSafeEqual(candidate, expected) || !user) {
      return response.status(401).json({ error: 'Email or password is incorrect.' })
    }
    attempts.delete(ip)
    const token = randomBytes(32).toString('hex')
    const maxAge = sessionHours * 3_600_000
    await log(user, 'Signed in')
    await sessions.insertOne({ _id: tokenHash(token), userId: user._id, expiresAt: new Date(now + maxAge) })
    response.cookie(cookie, token, { ...cookieOptions, maxAge }).json({ user: publicUser(user) })
  })
  const requireUser = async (request, response, next) => {
    const token = /(?:^|;\s*)fintrace_session=([a-f0-9]{64})(?:;|$)/.exec(request.get('Cookie') || '')?.[1]
    const session = token && await sessions.findOne({ _id: tokenHash(token), expiresAt: { $gt: new Date() } })
    const user = session && await users.findOne({ _id: session.userId }, { projection: { salt: 0, hash: 0 } })
    if (!user || !['admin', 'investigator'].includes(user.role)) {
      return response.status(401).json({ error: 'Sign in to continue.' })
    }
    request.user = user
    request.sessionId = session._id
    next()
  }
  router.get('/me', requireUser, (request, response) => response.json({ user: publicUser(request.user) }))
  router.post('/logout', requireUser, async (request, response) => {
    if (!request.is('application/json')) return response.sendStatus(415)
    await sessions.deleteOne({ _id: request.sessionId })
    await log(request.user, 'Signed out')
    response.clearCookie(cookie, cookieOptions).sendStatus(204)
  })
  router.get('/history', requireUser, async (request, response) => {
    const events = await activity.find({ userId: request.user._id }, { projection: { _id: 0, userId: 0 } })
      .sort({ at: -1 }).limit(100).toArray()
    response.json({ events })
  })
  router.post('/activity', requireUser, async (request, response) => {
    if (!request.is('application/json')) return response.sendStatus(415)
    const action = request.body?.action
    if (!['Opened risk overview', 'Opened flagged transactions', 'Exported flagged transactions'].includes(action)) {
      return response.status(400).json({ error: 'Unknown activity.' })
    }
    await log(request.user, action)
    response.sendStatus(204)
  })
  return { router, requireUser, log }
}
