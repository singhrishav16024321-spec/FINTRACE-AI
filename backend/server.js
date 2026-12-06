import { access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { connectDatabase } from './db.js'
import { createWorkspaceApp } from './workspace-app.js'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3001)

let client
try {
  const frontendDirectory = process.env.SERVE_FRONTEND === 'true'
    ? fileURLToPath(new URL('../dist/', import.meta.url)) : undefined
  if (frontendDirectory) await access(new URL('../dist/index.html', import.meta.url))
  const database = await connectDatabase()
  client = database.client
  const app = await createWorkspaceApp(database.db, frontendDirectory)
  const server = app.listen(port, host, () => {
    console.log(`FINTRACE API listening at http://${host}:${port}`)
  })
  server.once('error', async error => {
    console.error('API listener failed:', error.code || error.name)
    process.exitCode = 1
    await client.close()
  })
  const stop = () => server.close(() => client.close())
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
} catch (error) {
  console.error('FINTRACE startup failed:', error.code === 'ENOENT' ? 'Run npm run build before serving the frontend.' : error.name)
  await client?.close()
  process.exitCode = 1
}
