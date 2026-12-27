import { useEffect, useState } from 'react'
import { api, Cancelled } from '../lib/api'
import { dayKey, fromKey, num, rp, rpTiny } from '../lib/format'
import { attempt, useApp } from '../lib/store'
import type { CalendarData } from '../lib/types'
import { IconBtn } from '../ui'

const week = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const shift = (month: string, by: number) => {
  const d = fromKey(`${month}-01`)
  d.setMonth(d.getMonth() + by)
  return dayKey(d).slice(0, 7)
}

/** Pemasukan tiap tanggal dalam satu bulan. Makin merah, makin besar pemasukannya. */
export function Calendar({ day, onDay, stamp }: { day: string; onDay: (d: string) => void; stamp: number }) {
  const [month, setMonth] = useState(day.slice(0, 7))
  const [got, setGot] = useState<{ month: string; data: CalendarData } | null>(null)

  useEffect(() => {
    let live = true
    void attempt(async () => {
      try {
        const data = await api<CalendarData>('calendar', { from: `${month}-01`, to: `${month}-31` })
        if (live) setGot({ month, data })
      } catch (e) {
        if (e instanceof Cancelled) useApp.getState().go('pos')
        throw e
      }
    })
    return () => void (live = false)
  }, [month, stamp])

  // Angka bulan lama tidak boleh tampil di tanggal bulan baru.
  const days = got?.month === month ? got.data.days : []
  const by = new Map(days.map((d) => [d.day, d]))
  const max = Math.max(...days.map((d) => d.total), 1)
  const sum = (k: 'total' | 'profit' | 'count') => days.reduce((a, d) => a + d[k], 0)
  const today = dayKey()
  const start = fromKey(`${month}-01`)
  const length = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  const first = got?.data.first?.slice(0, 7) ?? today.slice(0, 7)

  return (
    <section className="cal" aria-label="Kalender pemasukan">
      <div className="cal-head">
        <IconBtn icon="prev" label="Bulan sebelumnya" disabled={month <= first} onClick={() => setMonth(shift(month, -1))} />
        <h2 aria-live="polite">{start.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}</h2>
        <IconBtn icon="next" label="Bulan berikutnya" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shift(month, 1))} />
      </div>
      <div className="cal-sum">
        <div><small>Penjualan</small><b>{num(sum('total'))}</b></div>
        <div><small>Laba kotor</small><b>{num(sum('profit'))}</b></div>
        <div><small>Transaksi</small><b>{num(sum('count'))}</b></div>
      </div>
      <div className="cal-grid" key={month}>
        {week.map((w) => <small key={w} aria-hidden>{w}</small>)}
        {Array.from({ length }, (_, i) => {
          const key = `${month}-${String(i + 1).padStart(2, '0')}`
          const d = by.get(key)
          return (
            <button
              key={key}
              type="button"
              disabled={key > today}
              aria-pressed={key === day}
              aria-current={key === today ? 'date' : undefined}
              aria-label={`${fromKey(key).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' })}, ${d ? rp(d.total) : 'tidak ada penjualan'}`}
              style={{ gridColumnStart: i ? undefined : ((start.getDay() + 6) % 7) + 1, '--heat': d ? `${Math.round(10 + (d.total / max) * 38)}%` : '0%' } as React.CSSProperties}
              onClick={() => onDay(key)}
            >
              <b>{i + 1}</b>
              <span>{d ? rpTiny(d.total) : ''}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
