import { connectDatabase } from '../backend/db.js'
import { createWorkspaceApp } from '../backend/workspace-app.js'

let workspace

function getWorkspace() {
  workspace ??= (async () => {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required')
    const { db, client } = await connectDatabase()
    try {
      return await createWorkspaceApp(db)
    } catch (error) {
      await client.close()
      throw error
    }
  })().catch(error => {
    workspace = undefined
    throw error
  })
  return workspace
}

export default async function dispatch(request, response) {
  const url = new URL(request.url, 'http://localhost')
  const originalPath = url.searchParams.get('__fintrace_route')
  url.searchParams.delete('__fintrace_route')
  if (url.pathname === '/api/dispatch') {
    if (!originalPath || !/^[a-zA-Z0-9_/-]+$/.test(originalPath)) {
      response.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'API endpoint not found.' }))
      return
    }
    url.pathname = '/api/' + originalPath
  }
  request.url = url.pathname + url.search
  let app
  try {
    app = await getWorkspace()
  } catch (error) {
    console.error('FINTRACE workspace unavailable:', error.name)
    response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify({ error: 'FINTRACE workspace is temporarily unavailable.' }))
    return
  }
  return app(request, response)
}
