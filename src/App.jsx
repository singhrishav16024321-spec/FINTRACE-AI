import { useEffect, useRef, useState } from 'react'
import driftingBanknote from './assets/drifting-banknote.webp'
import { useLocation, useNavigate } from 'react-router-dom'
import riskConfig from '../datasets/config.json'
import axios from 'axios'
import {
  Activity, ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays,
  ChevronDown, Download, Flag, IndianRupee, LayoutDashboard, ListFilter, Search,
  ShieldCheck, ShieldAlert, Sparkles, Workflow, House, History as HistoryIcon, LogOut,
} from 'lucide-react'
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Pie, PieChart, Cell,
} from 'recharts'
import { date, evidenceFor, money, number, riskBand, windows } from './monitoring'
import { useMonitoring } from './useMonitoring'
import { History } from './Workspace'
import { displayDate, track } from './workspaceActivity'

function Risk({ value, band = riskBand(value) }) {
  return <span className={'risk ' + band.toLowerCase()}><i />{value} <span>{band}</span></span>
}

const relativeTime = value => {
  const minutes = Math.floor(value / 60000)
  return `Day ${Math.floor(minutes / 1440)} · ${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
const sourceAmount = value => number(value)

function Chart({ data, detail = false, historical = false }) {
  const ChartType = detail ? LineChart : AreaChart
  const x = detail ? 'label' : 'end'
  return <div className="chart" role="img" aria-label={detail
    ? 'Previous transfer amounts compared with selected transfer. Exact values are listed below.'
    : 'Flagged transactions over time. Exact counts are listed below.'}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ChartType data={data} margin={{ top: 12, right: 12, left: -6, bottom: 0 }}>
        <defs><linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--violet)" stopOpacity={0.32} /><stop offset="100%" stopColor="var(--violet)" stopOpacity={0.025} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--divider)" strokeDasharray="3 4" />
        <XAxis dataKey={x} tickFormatter={value => detail ? value : historical ? relativeTime(value) : date(value, data.length === 12 ? { hour: 'numeric', hourCycle: 'h23' } : undefined) + (data.length === 12 ? ':00' : '')} tickLine={false} axisLine={false} tickMargin={10} minTickGap={24} />
        <YAxis width={52} tickLine={false} axisLine={false} allowDecimals={false} tickFormatter={value => detail ? '₹' + Math.round(value / 1000) + 'k' : value} />
        <Tooltip labelFormatter={value => detail ? value : historical ? relativeTime(value) : date(value, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} formatter={value => detail ? money(value) : number(value)} contentStyle={{ borderRadius: 10, borderColor: 'var(--divider)' }} />
        {detail
          ? <Line name="Transfer amount" type="monotone" dataKey="amount" stroke="var(--violet)" strokeWidth={3} dot={{ r: 4, fill: 'var(--violet)' }} />
          : <>
              <Area name="Flagged" type="monotone" dataKey="flagged" stroke="var(--violet)" strokeWidth={2.5} fill="url(#trend-fill)" />
              {!historical && <Area name="Critical" type="monotone" dataKey="critical" stroke="var(--mustard-ink)" strokeWidth={2} strokeDasharray="5 4" fill="none" />}
            </>}
      </ChartType>
    </ResponsiveContainer>
  </div>
}

function CaseTable({ records, onOpen }) {
  const historical = records[0]?.historical
  return <div className="table-scroll"><table>
    <thead><tr><th scope="col">Transaction</th><th scope="col">{historical ? 'Card network' : 'Channel'}</th><th scope="col">Amount</th><th scope="col">Risk score</th><th scope="col">{historical ? 'Dataset label' : 'Primary signal'}</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
    <tbody>{records.map(record => <tr key={record.id}>
      <td><button className="record" onClick={() => onOpen(record)}><span className="record-icon"><ArrowDownLeft size={17} /></span><span><strong>{record.name}</strong><small>{record.historical ? relativeTime(record.timestamp) : record.id + ' · ' + date(record.timestamp)}</small></span></button></td>
      <td><span className="rail">{record.rail}</span></td><td className="numeric">{record.historical ? sourceAmount(record.amount) : money(record.amount)}</td>
      <td>{record.risk == null ? 'Unavailable' : <Risk value={record.risk} band={record.band} />}</td><td>{record.signal}{record.suspectedFraud && <small className="review-label">Investigator flag</small>}</td>
      <td><button className="icon-button" onClick={() => onOpen(record)} aria-label={'Investigate ' + record.id}><ArrowUpRight size={17} /></button></td>
    </tr>)}</tbody>
  </table>{records.length === 0 && <p className="empty">No transactions match your filters.</p>}</div>
}

function RiskOverviewMotion() {
  const band = useRef(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.16 })
    observer.observe(band.current)
    return () => observer.disconnect()
  }, [])
  return <div ref={band} className="risk-overview-motion" data-visible={visible} aria-hidden="true">
    {[0, 1, 2, 3, 4].map(note => <img key={note} src={driftingBanknote} alt="" width="400" height="200" decoding="async" loading="lazy" />)}
  </div>
}

function AllTransactions({ days, onOpen, priority }) {
  const [filters, setFilters] = useState({ id: '', band: '', page: 1 })
  const [id, setId] = useState('')
  const [state, setState] = useState({})
  const { id: activeId, band, page } = filters
  const queryKey = JSON.stringify([days, activeId, band, page, priority])
  const result = state.queryKey === queryKey ? state : {}
  useEffect(() => {
    const controller = new AbortController()
    axios.get('/api/transactions', { params: { days, id: activeId || undefined, band: band || undefined, page, priority }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setState({ data, queryKey }) })
      .catch(() => { if (!controller.signal.aborted) setState({ error: true, queryKey }) })
    return () => controller.abort()
  }, [days, activeId, band, page, priority, queryKey])
  const data = result.data
  const pages = data && Math.ceil(data.total / data.pageSize)
  return <section className="panel queue">
    <div className="panel-heading"><div><h2>{priority ? 'Highest scores first' : 'All transactions'}</h2><p>{data ? number(data.total) + ' matching records' : 'Review scored payments across all historical labels.'}</p></div></div>
    <form className="filters" onSubmit={event => { event.preventDefault(); setFilters({ ...filters, id: id.trim(), page: 1 }) }}>
      <label><Search size={16} /><input value={id} onChange={event => setId(event.target.value)} inputMode="numeric" pattern="[0-9]*" maxLength={12} placeholder="Enter transaction ID" aria-label="Transaction ID" /></label>
      <button className="outline">Search</button>
      <label><ListFilter size={16} /><select value={band} onChange={event => setFilters({ ...filters, band: event.target.value, page: 1 })} aria-label="Risk band">
        <option value="">{priority ? 'High and Critical' : 'All risk levels'}</option>{riskConfig.riskBands.filter(item => !priority || item.min >= 60).map(item => <option key={item.label}>{item.label}</option>)}
      </select></label>
    </form>
    {result.error ? <p role="alert" className="empty">Could not load transactions. Change the filters or refresh the page to retry.</p>
      : !data ? <p role="status" className="empty">Loading transactions…</p>
      : <><CaseTable records={data.records} onOpen={onOpen} />{pages > 1 && <div className="pagination">
        <span>Page {number(page)} of {number(pages)}</span>
        <button className="outline" disabled={page === 1} onClick={() => setFilters({ ...filters, page: page - 1 })}>Previous</button>
        <button className="outline" disabled={page >= pages} onClick={() => setFilters({ ...filters, page: page + 1 })}>Next</button>
      </div>}</>}
  </section>
}

function CaseSummary({ id }) {
  const [result, setResult] = useState({})
  async function generate() {
    setResult({ busy: true })
    try {
      const { data } = await axios.post('/api/transactions/' + encodeURIComponent(id) + '/summary', {}, { timeout: 30_000 })
      setResult({ data })
    } catch {
      setResult({ error: true })
    }
  }
  return <section className="panel case-summary">
    <div className="panel-heading"><div><h2>AI summary and analysis</h2><p>Based on the available IEEE-CIS evidence</p></div><Sparkles size={19} /></div>
    <div className="case-summary-content">
      {result.data && <div aria-live="polite">
        <span className="demo-tag">{result.data.source === 'llm' ? 'AI-assisted · ' + result.data.model : 'Evidence summary · model unavailable'}</span>
        <p>{result.data.summary}</p>
        <p className="summary-limit">{result.data.limitation}</p>
      </div>}
      {result.error && <p className="form-error" role="alert">Could not generate the summary. Please retry.</p>}
      <button className="primary" disabled={result.busy} onClick={generate}><Sparkles size={16} />{result.busy ? 'Generating…' : result.data ? 'Regenerate summary' : 'Generate summary'}</button>
    </div>
  </section>
}

function CohortDetails({ cohort, amount }) {
  if (!cohort) return <section className="panel"><div className="panel-heading"><h2>30-day transaction amount</h2></div><p className="empty">This payment lacks a complete card fingerprint. A cohort breakdown is unavailable.</p></section>
  const slices = [
    { name: 'Selected payment', value: cohort.selected, color: 'var(--violet)' },
    { name: 'Other high-risk payments', value: cohort.otherHighRisk, color: 'var(--mustard)' },
    { name: 'Other payments', value: cohort.other, color: 'var(--sage)' },
  ]
  const total = slices.reduce((sum, item) => sum + item.value, 0)
  return <section className="panel">
    <div className="panel-heading"><div><h2>30-day transaction amount</h2><p>Selected payment and earlier payments in its anonymized card cohort · source units</p></div></div>
    {total > 0 ? <div className="chart" aria-hidden="true"><ResponsiveContainer width="100%" height="100%"><PieChart>
      <Pie data={slices} dataKey="value" nameKey="name" innerRadius="48%" outerRadius="86%">
        {slices.map(item => <Cell key={item.name} fill={item.color} />)}
      </Pie>
      <Tooltip formatter={sourceAmount} />
    </PieChart></ResponsiveContainer></div> : <p className="empty">No positive amounts to chart.</p>}
    <ul className="activity-list">{slices.map(item => <li key={item.name}><strong>{item.name}</strong><span>{sourceAmount(item.value)} · {total ? (item.value / total * 100).toFixed(1) : '0'}%</span></li>)}
      <li><strong>Total</strong><span>{sourceAmount(total)}</span></li></ul>
    <details className="cohort-details"><summary>Compare with earlier payments</summary>
      <p>Anonymized card cohort {cohort.reference} · {number(cohort.count)} earlier payments in 30 days.</p>
      <p>{cohort.average === null ? 'No earlier cohort payments are available for comparison.' :
        `Earlier average: ${sourceAmount(cohort.average)}. The selected amount is ${sourceAmount(Math.abs(amount - cohort.average))} ${amount >= cohort.average ? 'above' : 'below'} that average.`}</p>
      <p>The dataset supplies shared card attributes. Verified account ownership and the cardholder’s profile are unavailable.</p>
    </details>
  </section>
}

function PaymentAccount({ id, onOpen }) {
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({})
  const [attempt, setAttempt] = useState(0)
  const [update, setUpdate] = useState({})
  useEffect(() => {
    const controller = new AbortController()
    axios.get('/api/transactions/' + id + '/account', { params: { page }, signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ data, page, attempt }) })
      .catch(() => { if (!controller.signal.aborted) setResult({ error: true, page, attempt }) })
    return () => controller.abort()
  }, [id, page, attempt])
  const current = result.page === page && result.attempt === attempt ? result : {}
  const account = current.data
  const frozen = update.frozen ?? account?.profile.frozen
  async function toggleFreeze() {
    setUpdate({ frozen, busy: true })
    try {
      const { data } = await axios.put('/api/transactions/' + id + '/account/freeze', { frozen: !frozen })
      setUpdate({ frozen: data.frozen, updatedAt: data.updatedAt })
    } catch {
      setUpdate({ frozen, error: true })
    }
  }
  return <section className="panel payment-account" aria-labelledby="payment-account-heading">
    <div className="panel-heading"><div><h2 id="payment-account-heading">Payment account profile</h2><p>Inferred from shared anonymized card attributes</p></div></div>
    {current.error ? <p className="empty" role="alert">Could not load the account. <button className="text-button" onClick={() => setAttempt(attempt + 1)}>Retry</button></p>
      : !account ? <p role="status" className="empty">Loading payment account…</p>
      : <>
        <dl className="profile-grid">
          <div><dt>Account reference</dt><dd>{account.profile.reference}</dd></div>
          <div><dt>Cardholder name</dt><dd>Unavailable in IEEE-CIS</dd></div>
          <div><dt>Card network</dt><dd>{account.profile.network || 'Unavailable'}</dd></div>
          <div><dt>Card type</dt><dd>{account.profile.cardType || 'Unavailable'}</dd></div>
        </dl>
        <div className="filters">
          <button className="primary" onClick={toggleFreeze} disabled={update.busy}><ShieldAlert size={16} />{frozen ? 'Unfreeze account activity' : 'Freeze account activity'}</button>
          <span className={frozen ? 'risk critical' : 'risk'} role="status">{frozen ? 'Frozen · Simulation' : 'Active · Simulation'}</span>
          {(update.updatedAt || account.profile.updatedAt) && <small>{displayDate(update.updatedAt || account.profile.updatedAt)} IST</small>}
        </div>
        {update.error && <p role="alert" className="empty">Could not update the simulated account status. Please retry.</p>}
        <div className="panel-heading"><div><h2>Transactions in the last year</h2><p>{number(account.totals.count)} payments · {sourceAmount(account.totals.amount)} total in source units. The dataset ends at {relativeTime(account.reference)} and covers about six months.</p></div></div>
        <CaseTable records={account.records} onOpen={onOpen} />
        {account.totals.count > account.pageSize && <div className="pagination">
          <span>Page {number(page)} of {number(Math.ceil(account.totals.count / account.pageSize))}</span>
          <button className="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <button className="outline" disabled={page * account.pageSize >= account.totals.count} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
  </section>
}

function CasePage({ id, onBack, backLabel, onOpen, onReview }) {
  const [state, setState] = useState({})
  const [retry, setRetry] = useState(0)
  const [review, setReview] = useState({})
  useEffect(() => {
    const controller = new AbortController()
    axios.get('/api/transactions/' + id, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setState({ data }) })
      .catch(() => { if (!controller.signal.aborted) setState({ error: true }) })
    return () => controller.abort()
  }, [id, retry])
  if (!state.data) return <>
    <button className="back" onClick={onBack}><ArrowLeft size={16} /> {backLabel}</button>
    <p role="status">{state.error ? 'Could not load this transaction.' : 'Loading investigation…'}</p>
    {state.error && <button className="text-button" onClick={() => { setState({}); setRetry(retry + 1) }}>Retry</button>}
  </>
  const record = state.data
  const suspected = review.suspected ?? record.suspectedFraud
  async function toggleReview() {
    setReview({ suspected, busy: true })
    try {
      const { data } = await axios.put('/api/transactions/' + id + '/review', { suspectedFraud: !suspected })
      setReview({ suspected: data.suspectedFraud })
      onReview()
    } catch {
      setReview({ suspected, error: true })
    }
  }
  return <Investigation record={record} onBack={onBack} backLabel={backLabel}>
    <div className="filters">
      <button className="primary" disabled={review.busy} onClick={toggleReview}><Flag size={16} /> {suspected ? 'Clear suspected fraud flag' : 'Flag as suspected fraud'}</button>
      {suspected && <span className="risk critical">Flagged for investigation</span>}
      {review.error && <p role="alert" className="form-error">Could not save the flag. Please retry.</p>}
    </div>
    <CohortDetails cohort={record.cohort} amount={record.amount} />
    {record.cohort ? <PaymentAccount id={id} onOpen={onOpen} /> : <p className="empty">A payment account profile is unavailable for this transaction.</p>}
  </Investigation>
}

function Investigation({ record, onBack, backLabel, children }) {
  if (record.historical) return <>
    <button className="back" onClick={onBack}><ArrowLeft size={16} /> {backLabel}</button>
    <div className="page-heading"><div><h1>{record.name}</h1><p>{relativeTime(record.timestamp)} · IEEE-CIS / Vesta</p></div><span className="risk critical">{record.signal}</span></div>
    <div className="metrics">
      <div><span>Transaction amount</span><strong>{sourceAmount(record.amount)}</strong><small>Original source units</small></div>
      <div><span>Card network</span><strong>{record.rail}</strong><small>{record.cardType || 'Card type unavailable'}</small></div>
      <div><span>Device type</span><strong>{record.deviceType || 'Unavailable'}</strong><small>{record.deviceInfo || 'Device details unavailable'}</small></div>
      <div><span>Risk score</span><strong>{record.risk == null ? 'Unavailable' : record.risk + '/100'}</strong><small>{record.band || 'Pending import'} · {record.riskCoverage}/3 signals available</small></div>
    </div>
    <div className="analysis-grid">
      <section className="panel brief"><h2>Investigation evidence</h2><p>Product code {record.product || 'unavailable'} · Relative timestamp {record.timestamp / 1000} seconds.</p>
        <div className="brief-foot"><strong>Risk score breakdown</strong>
          {record.riskComponents.map(item => <span key={item.label}>{item.label} · {item.available ? `${item.points}/${item.maximum} points · ${item.evidence}` : 'Unavailable'}</span>)}
          <span>Peer-anomaly score based on earlier transactions. Historical fraud labels are independent.</span>
        </div>
      </section>
      <CaseSummary key={record.id} id={record.id} />
    </div>
    {children}
  </>
  const { average, ratio, percent } = evidenceFor(record)
  const history = record.history.map((amount, index) => ({ label: 'Prior ' + (index + 1), amount }))
  const data = [...history, { label: 'Selected', amount: record.amount }]
  return <>
    <button className="back" onClick={onBack}><ArrowLeft size={16} /> {backLabel}</button>
    <div className="page-heading"><div><h1>{record.name}</h1><p>{record.id}{record.accountId ? ' · ' + record.accountId : ''} · {date(record.timestamp, { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} IST · {record.city}</p></div><Risk value={record.risk} band={record.band} /></div>
    <div className="metrics">
      <div><span>Transfer amount</span><strong>{money(record.amount)}</strong><small>{record.rail} transfer</small></div>
      <div><span>Historical mean</span><strong>{average === null ? '—' : money(average)}</strong><small>Previous {record.history.length} transfers</small></div>
      <div><span>Amount change</span><strong>{percent === null ? '—' : `${percent > 0 ? '+' : ''}${percent}%`}</strong><small>Compared with historical mean</small></div>
      <div><span>Recent frequency</span><strong>{record.recentCount}</strong><small>Transfers in the preceding hour</small></div>
    </div>
    <div className="analysis-grid">
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Amount history</h2><p>Prior transfers and the selected transaction</p></div></div>
        <Chart data={data} detail />
        <details><summary>View chart values</summary><ul>{data.map(point => <li key={point.label}>{point.label} · {money(point.amount)}</li>)}</ul></details>
      </section>
      <section className="panel brief"><Sparkles size={21} /><h2>Investigation brief</h2><span className="demo-tag">Rule-based preview</span>
        <p>{record.id} was marked for review. Its strongest signal was {record.signal.toLowerCase()}. {ratio === null ? 'No earlier transfers are available for comparison.' : `The ${money(record.amount)} transfer was ${ratio.toFixed(1)}× the prior-transfer mean.`} The account had {record.recentCount} transfers in the preceding hour.</p>
        <div className="brief-foot"><strong>Evidence</strong><span>{record.signal} · {record.rail} · {record.city}</span>
          {record.components?.filter(component => component.points > 0).map(component =>
            <span key={component.key}>{component.label} · {component.points}/{component.maximum} points</span>)}
        </div>
      </section>
    </div>
  </>
}

function exportRows(rows) {
  const lines = rows[0]?.historical
    ? [['Transaction ID', 'Card network', 'Source amount', 'Historical label', 'Elapsed seconds', 'Risk score', 'Risk band'],
      ...rows.map(r => [r.id, r.rail, r.amount, r.signal, r.timestamp / 1000, r.risk ?? '', r.band ?? ''])]
    : [['Transaction ID', 'Counterparty', 'Channel', 'Amount INR', 'Risk score', 'Signal', 'Timestamp UTC'],
      ...rows.map(r => [r.id, r.name, r.rail, r.amount, r.risk, r.signal, new Date(r.timestamp).toISOString()])]
  const contents = lines.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'fintrace-flagged-transactions.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App({ user, onSignOut }) {
  const navigate = useNavigate()
  const location = useLocation()
  const caseId = /^\/investigations\/(\d+)$/.exec(location.pathname)?.[1]
  const [workspaceView, setView] = useState('home')
  const view = caseId ? 'detail' : workspaceView
  const [days, setDays] = useState(7)
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const [band, setBand] = useState('All risk levels')
  const [attentionOnly, setAttentionOnly] = useState(false)
  const [page, setPage] = useState(0)
  const [actionError, setActionError] = useState('')
  const [returnView, setReturnView] = useState('queue')
  const { records, volume, trend, reference, criticalThreshold, critical: historicalCritical, source, windows: sourceWindows, status, retry } = useMonitoring(days)
  const historical = source === 'ieee-cis' || Boolean(caseId)
  const critical = records.filter(record => record.risk >= criticalThreshold)
  const exposure = records.reduce((total, record) => total + record.amount, 0)
  const attentionThreshold = riskConfig.riskBands.find(item => item.label === 'High').min
  const attentionRecords = records.filter(record => record.risk >= attentionThreshold)
    .sort((first, second) => second.risk - first.risk || second.timestamp - first.timestamp)
  const queueRecords = attentionOnly ? attentionRecords : records
  const filtered = queueRecords.filter(record => (attentionOnly || band === 'All risk levels' || (record.band || riskBand(record.risk)) === band) &&
    [record.name, record.id, record.rail, record.signal, record.city, record.accountId].some(value => value?.toLowerCase().includes(query.trim().toLowerCase())))
  const signalCounts = Object.entries(records.reduce((counts, record) => {
    counts[record.signal] = (counts[record.signal] ?? 0) + 1
    return counts
  }, {})).sort((a, b) => b[1] - a[1])
  const availableWindows = sourceWindows || windows
  const period = availableWindows.find(([, value]) => value === days)[0]
  const go = next => {
    if (caseId) navigate('/')
    setActionError('')
    setSelected(null)
    setView(next)
    if (next === 'overview') track('Opened risk overview')
    if (next === 'queue') track('Opened flagged transactions')
    window.scrollTo(0, 0)
  }
  const open = record => {
    setActionError('')
    if (view !== 'detail') setReturnView(['history', 'all', 'high'].includes(view) ? view : 'queue')
    if (typeof record === 'string' || record.historical) {
      navigate('/investigations/' + encodeURIComponent(typeof record === 'string' ? record : record.id))
    } else {
      setSelected(record)
      setView('detail')
    }
    window.scrollTo(0, 0)
  }
  const metrics = [
    [Activity, 'Monitored transactions', number(volume), historical ? 'IEEE-CIS transaction volume' : 'Synthetic transfer volume', 'green'],
    [Flag, 'Flagged transactions', number(records.length), (volume ? records.length / volume * 100 : 0).toFixed(2) + '% of monitored volume', 'gold'],
    [ShieldAlert, 'Critical risk', number(historical ? historicalCritical || 0 : critical.length), historical ? 'All transactions scoring 80 or higher' : `Risk score of ${criticalThreshold} or higher`, 'red'],
    [IndianRupee, 'Flagged exposure', historical ? sourceAmount(exposure) : money(exposure), historical ? 'Original source units' : 'Total value of flagged transfers', 'green'],
  ]

  return <div className="shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => go('home')}><span className="brand-icon"><Workflow size={24} /></span><span>FINTRACE<span className="brand-ai">AI</span><small>Financial Intelligence</small></span></button>
      <nav aria-label="Workspace">
        <span className="nav-caption">Workspace</span>
        <button className={view === 'home' ? 'active' : ''} aria-current={view === 'home' ? 'page' : undefined} onClick={() => go('home')}><House size={18} /> Home</button>
        <button className={view === 'overview' ? 'active' : ''} aria-current={view === 'overview' ? 'page' : undefined} onClick={() => go('overview')}><LayoutDashboard size={18} /> Risk overview</button>
        <button className={view === 'queue' || view === 'detail' ? 'active' : ''} aria-current={view === 'queue' ? 'page' : undefined} onClick={() => go('queue')}><Flag size={18} /> Flagged transactions</button>
        {historical && <button className={view === 'all' ? 'active' : ''} aria-current={view === 'all' ? 'page' : undefined} onClick={() => go('all')}><Activity size={18} /> All transactions</button>}
        {historical && <button className={view === 'high' ? 'active' : ''} aria-current={view === 'high' ? 'page' : undefined} onClick={() => { setDays(365); go('high') }}><ShieldAlert size={18} /> High-risk cases</button>}
        <button className={view === 'history' ? 'active' : ''} aria-current={view === 'history' ? 'page' : undefined} onClick={() => go('history')}><HistoryIcon size={18} /> Activity history</button>
        <button onClick={() => onSignOut().catch(() => setActionError('Could not sign out. Please retry.'))}><LogOut size={18} /> Sign out</button>
      </nav>
      <div className="side-footer"><ShieldCheck size={19} /><span><strong>Analyst workspace</strong><small>{historical ? 'IEEE-CIS / Vesta' : 'Transaction monitoring'}</small></span></div>
    </aside>
    <main>
      <header className="toolbar"><div className="breadcrumb">Workspace <ChevronDown size={13} /> <strong>{({ home: 'Home', history: 'Activity history', overview: 'Risk overview', queue: 'Flagged transactions', all: 'All transactions', high: 'High-risk cases' })[view] || caseId || selected?.id}</strong></div><span className="demo-tag"><i /> {historical ? 'IEEE-CIS · Historical' : status === 'api' ? 'MongoDB · Synthetic' : status === 'loading' ? 'Connecting' : status === 'error' ? 'API unavailable' : 'Demo data'}</span></header>
      <div className="content">
        {actionError && <p role="alert" className="form-error">{actionError}</p>}
        {view === 'home' ? <>
          <div className="page-heading"><div><h1>Investigator home</h1><p>Open the risk dashboard or check your account activity.</p></div><button className="primary" onClick={() => go('overview')}>Open risk dashboard <ArrowRight size={16} /></button></div>
          <section className="panel account-panel"><div className="panel-heading"><div><h2>Account details</h2><p>Your FINTRACE workspace profile</p></div><ShieldCheck size={20} /></div>
            <dl className="profile-grid"><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div><div><dt>Role</dt><dd>{user.role === 'admin' ? 'Administrator' : 'Investigator'}</dd></div><div><dt>Account created</dt><dd>{displayDate(user.createdAt)} IST</dd></div></dl>
            <button className="text-button profile-history" onClick={() => go('history')}>View activity history <ArrowRight size={16} /></button>
          </section>
        </> : view === 'history' ? <>
          <div className="page-heading"><div><h1>Activity history</h1><p>Review actions recorded for your account.</p></div></div>
          <History onOpen={open} />
        </> : caseId ? <CasePage key={caseId} id={caseId} onBack={() => go(returnView)} onOpen={open} onReview={retry} backLabel={({ history: 'Activity history', all: 'All transactions', high: 'High-risk cases' })[returnView] || 'Flagged transactions'} />
        : view === 'detail' ? <Investigation record={selected} onBack={() => go(returnView)} backLabel="Flagged transactions" /> : <>
          <div className="page-heading">
            <div><h1>{({ overview: 'Risk overview', all: 'All transactions', high: 'High-risk cases' })[view] || 'Flagged transactions'}</h1><p>{view === 'overview' ? 'Monitor payment activity and investigate suspicious transfers.' : 'Review transfer scores and open the underlying evidence.'}</p></div>
            {!['all', 'high'].includes(view) && <button className="outline" disabled={(view === 'queue' ? filtered : records).length === 0} onClick={() => { exportRows(view === 'queue' ? filtered : records); track('Exported flagged transactions') }}><Download size={16} /> Export CSV</button>}
          </div>
          <div className="period-bar"><span><CalendarDays size={17} /> Monitoring period</span><div className="periods" aria-label="Monitoring period">{availableWindows.map(([label, value]) =>
            <button key={value} aria-pressed={value === days} onClick={() => { setDays(value); setPage(0); setBand('All risk levels'); setQuery(''); if (!['all', 'high'].includes(view)) go('queue') }}>{label}</button>)}</div><small>{historical ? 'Snapshot ends ' + relativeTime(reference) : status !== 'error' && status !== 'loading' ? 'As of ' + date(reference, { day: '2-digit', month: 'short', year: 'numeric' }) + ' IST' : ''}</small></div>
          {['all', 'high'].includes(view) ? <AllTransactions key={view + days} days={days} onOpen={open} priority={view === 'high' ? 'high' : undefined} />
          : status === 'error' ? <p className="empty" role="status">API unavailable. <button className="text-button" onClick={() => { setBand('All risk levels'); setPage(0); retry() }}>Retry API</button></p>
          : status === 'loading' ? <p className="empty" role="status">Loading monitoring data…</p> : <>
          {view === 'overview' ? <>
            <section className="metrics" aria-label="Risk metrics">{metrics.map(([Icon, label, value, note, color]) => <div key={label}><span><i className={'metric-icon ' + color}><Icon size={17} /></i>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</section>
            <div className="analysis-grid">
              <section className="panel chart-panel"><div className="panel-heading"><div><h2>Flagged activity</h2><p>Transaction counts · {period}</p></div><div className="legend"><span><i /> Flagged</span>{!historical && <span><i /> Critical</span>}</div></div>
                <Chart data={trend} historical={historical} />
                <details><summary>View chart values</summary><ul>{trend.map(point => <li key={point.end}>{historical ? relativeTime(point.end) : date(point.end, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · {point.flagged} flagged{!historical && ` · ${point.critical} critical`}</li>)}</ul></details>
              </section>
              <section className="panel signals"><div className="panel-heading"><div><h2>Risk signals</h2><p>Primary reason for each flag</p></div><Activity size={19} /></div>
                <div className="signal-list">{signalCounts.map(([signal, count]) => <div key={signal}><div><span>{signal}</span><strong>{number(count)}</strong></div><meter aria-label={signal} value={count} min={0} max={records.length} /></div>)}</div>
                <button className="text-button" onClick={() => go('queue')}>Open investigation queue <ArrowRight size={16} /></button>
              </section>
            </div>
          </> : null}
          <section className="panel queue">
            <div className="panel-heading"><div><h2>{view === 'queue' ? (attentionOnly ? 'Needs invigilator attention' : 'Investigation queue') : 'Recent flagged transactions'}</h2><p>{view === 'queue' ? number(filtered.length) + ' matching records · ' + period + (attentionOnly ? ' · Risk score ' + attentionThreshold + ' or higher' : '') : 'Latest transfers marked for review'}</p></div>
              {view === 'overview' && <button className="text-button" onClick={() => go('queue')}>View all <ArrowRight size={16} /></button>}
            </div>
            {view === 'queue' && <div className="filters periods" role="group" aria-label="Flagged transaction sections">
              <button type="button" aria-pressed={!attentionOnly} onClick={() => { setAttentionOnly(false); setPage(0) }}>All flagged ({number(records.length)})</button>
              <button type="button" aria-pressed={attentionOnly} onClick={() => { setAttentionOnly(true); setBand('All risk levels'); setPage(0) }}><ShieldAlert size={14} aria-hidden="true" /> Needs invigilator attention ({number(attentionRecords.length)})</button>
            </div>}
            {view === 'queue' && <div className="filters">
              <label><Search size={16} /><input value={query} placeholder="Search by name, ID, or channel" onChange={event => { setQuery(event.target.value); setPage(0) }} aria-label="Search flagged transactions" /></label>
              {!attentionOnly && <label><ListFilter size={16} /><select value={band} onChange={event => { setBand(event.target.value); setPage(0) }} aria-label="Risk level">{['All risk levels', 'Critical', 'High', ...(status === 'api' ? ['Medium', 'Low'] : ['Elevated'])].map(value => <option key={value}>{value}</option>)}</select></label>}
            </div>}
            <CaseTable records={view === 'overview' ? records.slice(0, 5) : filtered.slice(page * 12, (page + 1) * 12)} onOpen={open} />
            {view === 'queue' && filtered.length > 12 && <div className="pagination"><span>Page {page + 1} of {Math.ceil(filtered.length / 12)}</span><button className="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><button className="outline" disabled={(page + 1) * 12 >= filtered.length} onClick={() => setPage(page + 1)}>Next</button></div>}
          </section>
          </>}
        </>}
        {view === 'overview' && status !== 'loading' && status !== 'error' && <RiskOverviewMotion />}
        <footer>FINTRACE AI <span>{historical ? 'IEEE-CIS · Relative time' : 'Transaction monitoring'}</span></footer>
      </div>
    </main>
  </div>
}
