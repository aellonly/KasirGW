import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, Cancelled, device } from '../lib/api'
import { clock, dateText, dayKey, daysAgo, fromKey, num, rp, rpShort } from '../lib/format'
import { attempt, shareText, useApp } from '../lib/store'
import type { Report as Data, Shift } from '../lib/types'
import { ActionBtn, Btn, Choice, Empty, Field, Label, Roll, Row, Sheet, Title } from '../ui'
import { Calendar } from './Calendar'
import { Expenses } from './Expenses'
import { SaleList } from './History'
import { ShiftDetail, ShiftRow, gap, gapText } from './Shift'

type Range = 'today' | 'yesterday' | 'week' | 'month' | 'last' | 'calendar' | 'custom'
const ranges: Record<Exclude<Range, 'custom' | 'calendar'>, () => [string, string]> = {
  today: () => [dayKey(), dayKey()],
  yesterday: () => [daysAgo(1), daysAgo(1)],
  week: () => [daysAgo(6), dayKey()],
  month: () => [`${dayKey().slice(0, 8)}01`, dayKey()],
  last: () => {
    const now = new Date()
    return [dayKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)), dayKey(new Date(now.getFullYear(), now.getMonth(), 0))]
  },
}

/** Mengisi jam atau hari yang kosong, supaya jarak waktu di grafik benar. */
export function fill(series: Data['series'], from: string, to: string) {
  const got = new Map(series.map((s) => [s.key, s.total]))
  const keys: string[] = []
  if (from === to) {
    const hours = series.map((s) => Number(s.key))
    for (let h = Math.min(8, ...hours); h <= Math.max(20, ...hours); h++) keys.push(String(h).padStart(2, '0'))
  } else {
    for (const d = fromKey(from); dayKey(d) <= to && keys.length < 366; d.setDate(d.getDate() + 1)) keys.push(dayKey(d))
  }
  return keys.map((key) => ({ key, total: got.get(key) ?? 0 }))
}

export default function Report() {
  const go = useApp((s) => s.go)
  const config = useApp((s) => s.config)
  const [range, setRange] = useState<Range>('today')
  const [span, setSpan] = useState<[string, string]>(ranges.today())
  const [r, setR] = useState<(Data & { from: string; to: string }) | null>(null)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [open, setOpen] = useState<Shift | null>(null)
  // Bertambah setiap ada transaksi yang dibatalkan dari layar ini.
  const [stamp, setStamp] = useState(0)
  const [from, to] = span
  const calendar = range === 'calendar'
  const detail = useRef<HTMLElement>(null)
  const pickRange = (v: Range) => {
    setRange(v)
    if (v === 'calendar') setSpan([to, to])
    else if (v !== 'custom') setSpan(ranges[v]())
  }
  const pickDay = (d: string) => {
    setSpan([d, d])
    // Di HP rinciannya ada di bawah kalender, jadi layar digeser ke sana.
    if (innerWidth < 720) detail.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  useEffect(() => {
    let live = true
    void attempt(async () => {
      try {
        const d = await api<Data>('report', { from, to })
        const s = await api<Shift[]>('shifts', { day: calendar ? from : null })
        if (live) {
          // Rentangnya disimpan bersama isinya, karena tombol rentang berubah sebelum data barunya datang.
          setR({ ...d, from, to })
          setShifts(s)
        }
      } catch (e) {
        if (e instanceof Cancelled) go('pos')
        throw e
      }
    })
    return () => void (live = false)
  }, [from, to, calendar, stamp, go])

  return (
    <div className="page">
      <div className="page-head"><Title>Laporan</Title></div>
      <Choice label="Rentang laporan" value={range} onValue={pickRange}
        options={[['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['week', '7 hari'], ['month', 'Bulan ini'], ['last', 'Bulan lalu'], ['calendar', 'Kalender'], ['custom', 'Rentang']]} />
      {range === 'custom' && (
        <div className="two">
          <Field label="Dari" type="date" value={from} max={to} onChange={(e) => e.target.value && setSpan([e.target.value, e.target.value > to ? e.target.value : to])} />
          <Field label="Sampai" type="date" value={to} min={from} max={dayKey()} onChange={(e) => e.target.value && setSpan([e.target.value < from ? e.target.value : from, e.target.value])} />
        </div>
      )}
      {calendar && <Calendar day={from} onDay={pickDay} stamp={stamp} />}
      {calendar && (
        <section ref={detail} className="day-head">
          <h2>{fromKey(from).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
        </section>
      )}
      {r && (r.count === 0 ? (
        <Empty title="Belum ada penjualan" text={`Tidak ada transaksi ${r.from === r.to ? `pada ${dateText(r.from)}` : 'di rentang ini'}.`} />
      ) : (
        <>
          <div>
            <Label>{r.debt > 0 ? 'Total penjualan' : 'Uang diterima'}</Label>
            <div className="big"><Roll value={r.total} text={rp} /></div>
            <small>{before(r, r.from, r.to)}</small>
          </div>
          {r.from === r.to && config.daily_target > 0 && (
            <div className="target">
              <div className="sum"><span>Target {rp(config.daily_target)}</span><b>{Math.floor((r.total / config.daily_target) * 100)}%</b></div>
              <div><i style={{ width: `${Math.min(100, (r.total / config.daily_target) * 100)}%` }} /></div>
            </div>
          )}
          <div className="stats">
            <div><small>Laba kotor{r.net > 0 && `, ${Math.round((r.profit / r.net) * 100)}%`}</small><b>{num(r.profit)}</b></div>
            {r.expenses > 0 && <div><small>Pengeluaran</small><b>{num(r.expenses)}</b></div>}
            {r.expenses > 0 && <div><small>Laba bersih</small><b className={r.profit < r.expenses ? 'bad-text' : ''}>{num(r.profit - r.expenses)}</b></div>}
            {r.debt > 0 && <div><small>Dicatat sebagai bon</small><b>{num(r.debt)}</b></div>}
            {r.debt_paid > 0 && <div><small>Pembayaran bon</small><b>{num(r.debt_paid)}</b></div>}
            <div><small>Transaksi</small><b>{num(r.count)}</b></div>
            <div><small>Rata-rata belanja</small><b>{num(Math.round(r.total / r.count))}</b></div>
            <div><small>Barang terjual</small><b>{num(r.items)}</b></div>
            {r.tax > 0 && <div><small>Pajak</small><b>{num(r.tax)}</b></div>}
            {r.service > 0 && <div><small>Layanan</small><b>{num(r.service)}</b></div>}
            {r.discount > 0 && <div><small>Diskon diberikan</small><b>{num(r.discount)}</b></div>}
            {r.cash_out > 0 && <div><small>Kas keluar</small><b>{num(r.cash_out)}</b></div>}
            {r.cash_in > 0 && <div><small>Kas masuk</small><b>{num(r.cash_in)}</b></div>}
            {r.void_count > 0 && <div><small>Dibatalkan</small><b>{num(r.void_count)}</b></div>}
          </div>
          <Chart data={r.series} from={r.from} to={r.to} />
          <div className="cols">
            <Products rows={r.products} />
            {r.categories.length > 1 && <Bars title="Per kategori" rows={r.categories.map((c) => ({ name: c.name, value: c.total, text: num(c.total) }))} />}
            <Bars title="Cara bayar" rows={r.methods.map((m) => ({ name: m.name, value: m.total, text: num(m.total) }))} />
            {r.order_types.length > 0 && <Bars title="Jenis pesanan" rows={r.order_types.map((k) => ({ name: k.name, value: k.total, text: `${num(k.qty)} pesanan, ${num(k.total)}` }))} />}
            <Weekdays r={r} />
            {r.customers.length > 0 && <Bars title="Pelanggan teratas" rows={r.customers.map((k) => ({ name: k.name, value: k.total, text: num(k.total) }))} />}
            {r.cashiers.length > 0 && <Bars title="Per kasir" rows={r.cashiers.map((k) => ({ name: k.name || 'Tanpa nama', value: k.total, text: num(k.total) }))} />}
          </div>
          {r.unsold.length > 0 && (
            <details className="fold">
              <summary>{r.unsold.length === 50 ? '50 produk atau lebih' : `${num(r.unsold.length)} produk`} tidak terjual</summary>
              <p>{r.unsold.join(', ')}</p>
            </details>
          )}
          <div className="btns">
            <ActionBtn run={() => shareText(summary(r, config.store_name, r.from, r.to), 'Ringkasan disalin')}>Bagikan ringkasan</ActionBtn>
            <ActionBtn run={async () => { await device.exportSales(from, to); useApp.getState().say('Laporan disimpan') }}>Ekspor ke CSV</ActionBtn>
          </div>
          <small>Laba kotor dihitung dari harga modal saat barang terjual. Barang tanpa harga modal dihitung bermodal nol.</small>
        </>
      ))}
      {r && <Expenses from={from} to={to} onChange={() => setStamp((n) => n + 1)} />}
      {r && r.moves.length > 0 && (
        <section className="section">
          <h2>Uang kas</h2>
          <div className="list">
            {r.moves.map((m, i) => <Row key={i} title={m.note} sub={`${clock(m.at)} · ${m.amount < 0 ? 'Uang keluar' : 'Uang masuk'}`} right={num(m.amount)} />)}
          </div>
        </section>
      )}
      {calendar && r && r.count + r.void_count > 0 && (
        <section className="section">
          <h2>Transaksi</h2>
          <SaleList key={from} from={from} to={to} onChange={() => setStamp((n) => n + 1)} />
        </section>
      )}
      {shifts.length > 0 && (
        <section className="section">
          <h2>{calendar ? 'Tutup kas' : 'Tutup kas terakhir'}</h2>
          <div className="list">{shifts.map((s) => <ShiftRow key={s.id} s={s} onClick={() => setOpen(s)} />)}</div>
        </section>
      )}
      {open && (
        <Sheet title="Tutup kas" onClose={() => setOpen(null)}>
          <ShiftDetail s={open} />
          <div className="stack line-top">
            <div className="sum"><span>Uang yang dihitung</span><span>{num(open.counted_cash ?? 0)}</span></div>
            <div className="sum total"><span>Selisih</span><span>{gapText(gap(open))}</span></div>
            {open.note && <p>{open.note}</p>}
          </div>
        </Sheet>
      )}
    </div>
  )
}

/** Penjualan sebelumnya. Persentase hanya dipakai jika rentangnya sudah lewat, supaya adil. */
function before(r: Data, from: string, to: string) {
  const days = Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86_400_000) + 1
  const today = to >= dayKey()
  const name = days > 1 ? `${days} hari sebelumnya` : today ? 'Kemarin' : 'Hari sebelumnya'
  if (!r.previous) return `${name} tidak ada penjualan`
  const change = Math.round((r.total / r.previous - 1) * 100)
  return `${name} ${rp(r.previous)}${today || !change ? '' : change > 0 ? `, naik ${num(change)}%` : `, turun ${num(-change)}%`}`
}

function summary(r: Data, store: string, from: string, to: string) {
  const lines: [string, string | false][] = [
    ['Total penjualan', rp(r.total)],
    ['Transaksi', num(r.count)],
    ['Laba kotor', rp(r.profit)],
    ['Pengeluaran', r.expenses > 0 && rp(r.expenses)],
    ['Laba bersih', r.expenses > 0 && rp(r.profit - r.expenses)],
    ['Dicatat sebagai bon', r.debt > 0 && rp(r.debt)],
    ['Pembayaran bon', r.debt_paid > 0 && rp(r.debt_paid)],
  ]
  return [
    `*${store}*`,
    from === to ? dateText(from) : `${dateText(from)} sampai ${dateText(to)}`,
    '',
    ...lines.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    '',
    'Cara bayar:',
    ...r.methods.map((m) => `- ${m.name}: ${rp(m.total)}`),
    '',
    'Paling laku:',
    ...r.products.slice(0, 5).map((p) => `- ${p.name}: ${num(p.qty)}`),
  ].join('\n')
}

function Chart({ data, from, to }: { data: Data['series']; from: string; to: string }) {
  const bars = useMemo(() => fill(data, from, to), [data, from, to])
  const max = Math.max(...bars.map((b) => b.total), 1)
  // Semua nol jika yang terjual hanya produk gratis.
  const best = Math.max(0, bars.findIndex((b) => b.total === max))
  const [pick, setPick] = useState(-1)
  useEffect(() => setPick(-1), [bars])
  const i = pick < 0 || pick >= bars.length ? best : pick
  const name = (k: string) => (k.length === 2 ? `${k}.00` : fromKey(k).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }))
  return (
    <section className="section">
      <h2>{from === to ? 'Per jam' : 'Per hari'}</h2>
      <div className="sum" role="status"><span>{name(bars[i].key)}{pick < 0 && ', tertinggi'}</span><b>{rpShort(bars[i].total)}</b></div>
      <div className="chart" key={from + to}>
        {bars.map((b, k) => (
          <button key={b.key} type="button" aria-pressed={k === pick} aria-label={`${name(b.key)}, ${rp(b.total)}`} onClick={() => setPick(k)}>
            <i style={{ height: b.total ? `max(3px, ${(b.total / max) * 100}%)` : 0 }} />
          </button>
        ))}
      </div>
      <div className="axis" aria-hidden><span>{name(bars[0].key)}</span><span>{name(bars[bars.length - 1].key)}</span></div>
    </section>
  )
}

/** Rata-rata per hari dalam seminggu, hanya jika rentangnya cukup panjang untuk dibandingkan. */
function Weekdays({ r }: { r: Data & { from: string; to: string } }) {
  const rows = useMemo(() => {
    const today = dayKey()
    // Hari ini belum selesai, jadi tidak ikut dirata-rata.
    const all = r.from === r.to ? [] : fill(r.series, r.from, r.to).filter((d) => d.key < today)
    // Hari sebelum penjualan pertama dilewati, supaya toko baru tidak terlihat sepi.
    const first = all.findIndex((d) => d.total > 0)
    const days = first < 0 ? [] : all.slice(first)
    if (days.length < 14) return []
    return [1, 2, 3, 4, 5, 6, 0].map((w) => {
      const same = days.filter((d) => fromKey(d.key).getDay() === w)
      const value = Math.round(same.reduce((n, d) => n + d.total, 0) / same.length)
      return { name: fromKey(same[0].key).toLocaleDateString('id-ID', { weekday: 'long' }), value, text: num(value) }
    })
  }, [r])
  return rows.length ? <Bars title="Rata-rata per hari" rows={rows} /> : null
}

function Products({ rows }: { rows: Data['products'] }) {
  const [by, setBy] = useState<'qty' | 'total' | 'profit'>('qty')
  const [all, setAll] = useState(false)
  const sorted = useMemo(() => [...rows].sort((a, b) => b[by] - a[by]), [rows, by])
  return (
    <div className="stack">
      <Bars title="Produk" rows={sorted.slice(0, all ? undefined : 10).map((p) => ({ name: p.name, value: Math.max(0, p[by]), text: by === 'qty' ? `${num(p.qty)} terjual` : num(p[by]) }))}>
        <Choice label="Urutkan produk" value={by} onValue={setBy} options={[['qty', 'Paling laku'], ['total', 'Omzet'], ['profit', 'Laba']]} />
      </Bars>
      {!all && rows.length > 10 && <Btn onClick={() => setAll(true)}>Tampilkan {rows.length} produk</Btn>}
    </div>
  )
}

function Bars({ title, rows, children }: { title: string; children?: ReactNode; rows: { name: string; value: number; text: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <section className="section">
      <h2>{title}</h2>
      {children}
      <div className="stack" style={{ gap: 14 }}>
        {rows.map((r, i) => (
          <div key={i}>
            <div className="sum"><b>{r.name}</b><span>{r.text}</span></div>
            <div className="hbar" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        ))}
      </div>
    </section>
  )
}
