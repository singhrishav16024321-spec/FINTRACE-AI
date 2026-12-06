import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import { ArrowRight, Clock3, Pause, Play, ShieldCheck, Workflow } from 'lucide-react'
import { displayDate } from './workspaceActivity'
import landingArtwork from './assets/landing-artwork.jpg'

export function History({ onOpen }) {
  const [state, setState] = useState({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    axios.get('/api/auth/history', { signal: controller.signal })
      .then(({ data }) => setState({ events: data.events }))
      .catch(() => { if (!controller.signal.aborted) setState({ error: true }) })
    return () => controller.abort()
  }, [attempt])
  return <section className="panel account-panel">
    <div className="panel-heading"><div><h2>Recent activity</h2><p>Your last 100 recorded actions · IST</p></div><Clock3 size={19} /></div>
    {state.error ? <p className="empty">History is unavailable. <button className="text-button" onClick={() => { setState({}); setAttempt(attempt + 1) }}>Retry</button></p>
      : !state.events ? <p className="empty" role="status">Loading activity…</p>
      : !state.events.length ? <p className="empty">Your activity will appear here as you use the workspace.</p>
      : <ul className="activity-list">{state.events.map((event, index) => <li key={event.at + index}>
        <span><strong>{event.action}</strong>{event.transactionId && <button className="text-button" onClick={() => onOpen(event.transactionId)}>{event.transactionId} <ArrowRight size={13} /></button>}</span>
        <time dateTime={event.at}>{displayDate(event.at)}</time>
      </li>)}</ul>}
  </section>
}

function LandingAnimation() {
  const frame = useRef(null)
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined')
  const [hovered, setHovered] = useState(false)
  const [manualPlayback, setManualPlayback] = useState(null)
  const playing = manualPlayback ?? hovered
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [])
  return <div ref={frame} className="signin-artwork" data-playing={visible && playing}
    onPointerEnter={event => {
      if (event.pointerType !== 'mouse') return
      setHovered(true)
      setManualPlayback(null)
    }}
    onPointerLeave={event => {
      if (event.pointerType !== 'mouse') return
      setHovered(false)
      setManualPlayback(null)
    }}>
    <div className="signin-artwork-motion" aria-hidden="true">
      <img src={landingArtwork} alt="" width="736" height="414" decoding="async" />
      <span className="signin-artwork-light" />
    </div>
    <button type="button" className="artwork-toggle" onClick={() => setManualPlayback(!playing)}>
      {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      {playing ? 'Pause animation' : 'Play animation'}
    </button>
  </div>
}

function SignIn({ onSignIn }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const { data } = await axios.post('/api/auth/login', { email: fields.get('email'), password: fields.get('password') })
      onSignIn(data.user)
    } catch (failure) {
      setError(failure.response?.data?.error || 'Sign-in is unavailable. Check that the API is running and retry.')
    } finally {
      setBusy(false)
    }
  }
  return <main className="signin">
    <section className="signin-identity">
      <div className="brand"><span className="brand-icon"><Workflow size={24} /></span><span>FINTRACE<span className="brand-ai">AI</span><small>Financial Intelligence</small></span></div>
      <div><h1>Payment risk workspace</h1><p>Review flagged payments, examine source evidence, and keep track of your investigations.</p></div>
      <p className="signin-source"><ShieldCheck size={17} /> Payment monitoring and investigation</p>
    </section>
    <section className="signin-form" aria-labelledby="signin-heading">
      <h2 id="signin-heading">Sign in</h2>
      <p>Enter your workspace credentials to continue.</p>
      <form onSubmit={submit}>
        <label>Email address<input name="email" type="email" autoComplete="username" required maxLength={254} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={128} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={17} /></button>
      </form>
    </section>
    <LandingAnimation />
  </main>
}

export default function Workspace({ dashboard: Dashboard }) {
  const navigate = useNavigate()
  const [state, setState] = useState({ loading: true })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const interceptor = axios.interceptors.response.use(response => response, error => {
      if (error.response?.status === 401 && error.config?.url !== '/api/auth/login') setState({})
      return Promise.reject(error)
    })
    axios.get('/api/auth/me', { signal: controller.signal })
      .then(({ data }) => setState({ user: data.user }))
      .catch(error => {
        if (!controller.signal.aborted) setState({ error: error.response?.status !== 401 })
      })
    return () => { controller.abort(); axios.interceptors.response.eject(interceptor) }
  }, [attempt])
  if (state.loading) return <main className="content"><p role="status">Checking your session…</p></main>
  if (state.error) return <main className="content"><p role="alert">The workspace API is unavailable.</p><button className="text-button" onClick={() => { setState({ loading: true }); setAttempt(attempt + 1) }}>Retry connection</button></main>
  if (!state.user) return <SignIn onSignIn={user => {
    navigate('/', { replace: true })
    setState({ user })
  }} />
  return <Dashboard user={state.user} onSignOut={async () => {
    await axios.post('/api/auth/logout', {})
    setState({})
  }} />
}
