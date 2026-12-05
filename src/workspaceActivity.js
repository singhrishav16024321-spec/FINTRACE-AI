import axios from 'axios'

export const displayDate = value => new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
}).format(new Date(value))

export function track(action) {
  return axios.post('/api/auth/activity', { action }).catch(() => {})
}
