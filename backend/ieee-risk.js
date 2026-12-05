import config from '../datasets/config.json' with { type: 'json' }

export const ieeeRiskMethod = 'IEEE-CIS peer anomaly v1'
const warmup = 200
const empty = () => ({ count: 0, sum: 0, square: 0, networks: new Map(), devices: new Map() })
const clamp = value => Math.min(1, Math.max(0, value))

export function createIeeeScorer() {
  const global = empty()
  const products = new Map()
  let pending = []
  let timestamp = -1

  function observe(row) {
    const stats = products.get(row.product) || empty()
    products.set(row.product, stats)
    const value = Math.log1p(row.amount)
    for (const target of [global, stats]) {
      target.count++
      target.sum += value
      target.square += value * value
    }
    for (const [category, counts] of [[row.network, stats.networks], [row.deviceType, stats.devices]]) {
      if (category) counts.set(category, (counts.get(category) || 0) + 1)
    }
  }

  function rarity(category, counts, maximum, label) {
    const count = [...counts.values()].reduce((sum, value) => sum + value, 0)
    if (!category || count < warmup) return { label, points: 0, maximum, available: false }
    const share = ((counts.get(category) || 0) + 1) / (count + counts.size + 1)
    const fraction = clamp(Math.log10(0.15 / share) / 2)
    return { label, points: Math.round(maximum * fraction), maximum, available: true,
      evidence: `${(share * 100).toFixed(2)}% smoothed share among earlier peers with this field` }
  }

  return row => {
    if (row.timestamp < timestamp) throw new Error('IEEE-CIS rows must be sorted by TransactionDT')
    if (row.timestamp > timestamp) {
      for (const previous of pending) observe(previous)
      pending = []
      timestamp = row.timestamp
    }
    const product = products.get(row.product) || empty()
    const peers = product.count >= warmup ? product : global
    const mean = peers.count ? peers.sum / peers.count : 0
    const deviation = Math.sqrt(Math.max(0.04, peers.count ? peers.square / peers.count - mean ** 2 : 0))
    const z = (Math.log1p(row.amount) - mean) / deviation
    const amountAvailable = peers.count >= warmup
    const components = [
      { label: 'Unusually large payment', points: amountAvailable ? Math.round(60 * clamp((z - 1) / 2.5)) : 0,
        maximum: 60, available: amountAvailable, ...(amountAvailable ? {
          evidence: `${z.toFixed(2)} standard deviations from the earlier ${peers === product ? 'product' : 'dataset'} log-amount mean`,
        } : {}) },
      rarity(row.network, product.networks, 20, 'Uncommon card network'),
      rarity(row.deviceType, product.devices, 20, 'Uncommon device type'),
    ]
    const risk = components.reduce((sum, component) => sum + component.points, 0)
    pending.push(row)
    return {
      risk, band: config.riskBands.find(band => risk <= band.max).label,
      riskComponents: components, riskCoverage: components.filter(component => component.available).length,
    }
  }
}
