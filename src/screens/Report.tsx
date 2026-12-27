import { useEffect, useMemo, useState } from 'react'
import { api, Cancelled, device } from '../lib/api'
import { dateText, dayKey, daysAgo, fromKey, num, rp, rpShort } from '../lib/format'
import { attempt, useApp } from '../lib/store'
import type { Report as Data, Shift } from '../lib/types'
import { ActionBtn, Choice, Empty, Field, Label, Roll, Sheet, Title } from '../ui'
import { ShiftDetail, ShiftRow, gap, gapText } from './Shift'

type Range = 'today' | 'yesterday' | 'week' | 'month' | 'custom'
const ranges: Record<Exclude<Range, 'custom'>, () => [string, string]> = {
  today: () => [dayKey(), dayKey()],
  yesterday: () => [daysAgo(1), daysAgo(1)],
  week: () => [daysAgo(6), dayKey()],
  month: () => [`${dayKey().slice(0, 8)}01`, dayKey()],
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
  const [range, setRange] = useState<Range>('today')
  const [span, setSpan] = useState<[string, string]>(ranges.today())
  const [r, setR] = useState<Data | null>(null)
  const [shifts, setShifts] = useState<Shift[]>([])
  const [open, setOpen] = useState<Shift | null>(null)
  const [from, to] = span

  useEffect(() => {
    let live = true
    void attempt(async () => {
      try {
        const d = await api<Data>('report', { from, to })
        const s = await api<Shift[]>('shifts')
        if (live) {
          setR(d)
          setShifts(s)
        }
      } catch (e) {
        if (e instanceof Cancelled) go('pos')
        throw e
      }
    })
    return () => void (live = false)
  }, [from, to, go])

  return (
    <div className="page">
      <div className="page-head"><Title>Laporan</Title></div>
      <Choice label="Rentang laporan" value={range} onValue={(v) => { setRange(v); if (v !== 'custom') setSpan(ranges[v]()) }}
        options={[['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['week', '7 hari'], ['month', 'Bulan ini'], ['custom', 'Pilih tanggal']]} />
      {range === 'custom' && (
        <div className="two">
          <Field label="Dari" type="date" value={from} max={to} onChange={(e) => e.target.value && setSpan([e.target.value, e.target.value > to ? e.target.value : to])} />
          <Field label="Sampai" type="date" value={to} min={from} max={dayKey()} onChange={(e) => e.target.value && setSpan([e.target.value < from ? e.target.value : from, e.target.value])} />
        </div>
      )}
      {r && (r.count === 0 ? (
        <Empty title="Belum ada penjualan" text={`Tidak ada transaksi ${from === to ? `pada ${dateText(from)}` : 'di rentang ini'}.`} />
      ) : (
        <>
          <div>
            <Label>Uang diterima</Label>
            <div className="big"><Roll value={r.total} text={rp} /></div>
          </div>
          <div className="stats">
            <div><small>Laba kotor</small><b>{num(r.profit)}</b></div>
            <div><small>Transaksi</small><b>{num(r.count)}</b></div>
            <div><small>Rata-rata belanja</small><b>{num(Math.round(r.total / r.count))}</b></div>
            <div><small>Barang terjual</small><b>{num(r.items)}</b></div>
            {r.tax > 0 && <div><small>Pajak</small><b>{num(r.tax)}</b></div>}
            {r.service > 0 && <div><small>Layanan</small><b>{num(r.service)}</b></div>}
            {r.discount > 0 && <div><small>Diskon diberikan</small><b>{num(r.discount)}</b></div>}
            {r.void_count > 0 && <div><small>Dibatalkan</small><b>{num(r.void_count)}</b></div>}
          </div>
          <Chart data={r.series} from={from} to={to} />
          <div className="cols">
            <Bars title="Paling laku" rows={r.products.map((p) => ({ name: p.name, value: p.qty, text: `${num(p.qty)} terjual` }))} />
            <Bars title="Cara bayar" rows={r.methods.map((m) => ({ name: m.name, value: m.total, text: num(m.total) }))} />
          </div>
          <ActionBtn run={async () => { await device.exportSales(from, to); useApp.getState().say('Laporan disimpan') }}>Ekspor ke CSV</ActionBtn>
          <small>Laba kotor dihitung dari harga modal saat barang terjual. Barang tanpa harga modal dihitung bermodal nol.</small>
        </>
      ))}
      {shifts.length > 0 && (
        <section className="section">
          <h2>Tutup kas terakhir</h2>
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

function Chart({ data, from, to }: { data: Data['series']; from: string; to: string }) {
  const bars = useMemo(() => fill(data, from, to), [data, from, to])
  const max = Math.max(...bars.map((b) => b.total), 1)
  const best = bars.findIndex((b) => b.total === max)
  const [pick, setPick] = useState(-1)
  useEffect(() => setPick(-1), [bars])
  const i = pick < 0 ? best : pick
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

function Bars({ title, rows }: { title: string; rows: { name: string; value: number; text: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1)
  return (
    <section className="section">
      <h2>{title}</h2>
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
