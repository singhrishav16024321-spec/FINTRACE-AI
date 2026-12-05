import config from '../datasets/config.json' with { type: 'json' }

export const criticalThreshold = config.riskBands.find(band => band.label === 'Critical').min

export function scoreTransaction(row) {
  const multiple = row.historical_average_amount
    ? row.transaction_amount / row.historical_average_amount : 0
  const components = [
    ['amount_deviation', 'Unusual amount', multiple >= 4 ? 1 : multiple >= 2 ? 0.5 : 0],
    ['transaction_velocity', 'Transfer velocity', Math.min(row.transactions_last_hour / 5, 1)],
    ['new_device', 'New device', Number(row.new_device)],
    ['geographic_deviation', 'Location change', row.distance_from_usual_location_km >= 500 ? 1
      : row.distance_from_usual_location_km >= 150 ? 0.5 : 0],
    ['unusual_transaction_time', 'Overnight transaction', Number(row.transaction_hour < 5)],
    ['failed_authentication', 'Failed authentication', Math.min(row.failed_authentication_attempts / 2, 1)],
    ['merchant_risk', 'Merchant risk', { low: 0, medium: 0.4, high: 1 }[row.merchant_risk_level]],
    ['suspicious_entity_relationships', 'Known entity relationship', Number(row.suspicious_entity_connection)],
    ['account_age', 'Recently opened account', Number(row.account_age_days < 30)],
  ].map(([key, label, fraction]) => {
    const maximum = config.riskWeights[key]
    return { key, label, points: Math.round(fraction * maximum), maximum }
  })
  const risk = components.reduce((total, item) => total + item.points, 0)
  const strongest = components.reduce((first, item) => item.points > first.points ? item : first)
  return {
    risk, band: config.riskBands.find(band => risk <= band.max).label,
    flagged: risk >= config.flagThreshold,
    signal: strongest.points ? strongest.label : 'No scored signals',
    components,
  }
}
