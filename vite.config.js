import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { FINTRACE_API_TARGET } = loadEnv(mode, process.cwd(), 'FINTRACE_API_TARGET')
  const proxy = { '/api': FINTRACE_API_TARGET || 'http://127.0.0.1:3001' }
  const deny = [
    '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/*.local', '**/backend/**',
    '**/.mongodb-data/**', '**/.mongodb-runtime/**', '**/.llm-runtime/**',
    '**/datasets/raw/**', '**/datasets/processed/**', '**/datasets/synthetic/**',
  ]
  return { plugins: [react()], server: { proxy, fs: { deny } }, preview: { proxy } }
})
