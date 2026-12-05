import { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { anchor, getWindow } from './monitoring'

const demoOnly = import.meta.env.VITE_DATA_MODE === 'demo'

export function useMonitoring(days) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const demo = useMemo(() => ({
    ...getWindow(days), reference: anchor, criticalThreshold: 90, source: 'demo',
  }), [days])

  useEffect(() => {
    if (demoOnly) return
    const controller = new AbortController()
    axios.get('/api/monitoring', {
      params: { days }, signal: controller.signal, timeout: 7000,
    }).then(({ data }) => {
      if (!Array.isArray(data?.records) || !Array.isArray(data?.trend) ||
          !Number.isFinite(data?.reference) || !Number.isFinite(data?.volume) ||
          (data.source !== 'ieee-cis' && !Number.isFinite(data?.criticalThreshold))) throw new Error('Invalid monitoring response')
      if (!controller.signal.aborted) setResult({ days, attempt, data })
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ days, attempt, failed: true })
    })
    return () => controller.abort()
  }, [days, attempt])

  const current = result?.days === days && result.attempt === attempt ? result : null
  const status = demoOnly ? 'demo' : current?.data ? 'api' : current?.failed ? 'error' : 'loading'
  const loading = {
    records: [], trend: [], volume: 0, reference: result?.data?.reference ?? anchor,
    windows: result?.data?.windows, source: result?.data?.source, criticalThreshold: 80,
  }
  return {
    ...(current?.data || (demoOnly ? demo : loading)),
    status,
    retry: () => setAttempt(value => value + 1),
  }
}
