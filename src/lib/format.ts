const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 })

export const num = (v: number) => number.format(v)
export const rp = (v: number) => (v < 0 ? `-Rp ${num(-v)}` : `Rp ${num(v)}`)
export const rpShort = (v: number) => `Rp ${compact.format(v)}`
const tiny = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumSignificantDigits: 3 })
/** Paling banyak tiga angka, untuk tempat sempit seperti kalender: 1,25 jt. */
export const rpTiny = (v: number) => tiny.format(v)
export const choiceText = (c?: { name: string }[]) => (c ?? []).map((x) => x.name).join(', ')
export const pct = (bp: number) => `${(bp / 100).toLocaleString('id-ID')}%`

const pad = (n: number) => String(n).padStart(2, '0')
/** Tanggal setempat dalam bentuk YYYY-MM-DD, sama dengan kolom `day` di database. */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return dayKey(d)
}
export const fromKey = (k: string) => new Date(`${k}T00:00:00`)
export const clock = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}.${pad(d.getMinutes())}`
}
export const dateText = (v: number | string) =>
  (typeof v === 'string' ? fromKey(v) : new Date(v)).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
