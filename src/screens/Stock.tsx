import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { num, rp } from '../lib/format'
import { attempt, useApp } from '../lib/store'
import type { PriceChange, Product } from '../lib/types'
import { ActionBtn, Btn, Choice, Field, IconBtn, MoneyField, PercentField, Row, Sheet } from '../ui'

const find = (list: Product[], text: string) => {
  const q = text.trim().toLowerCase()
  return q ? list.filter((p) => p.name.toLowerCase().includes(q) || p.barcode === text.trim()) : list
}
const useTracked = () => {
  const products = useApp((s) => s.products)
  return useMemo(() => products.filter((p) => p.stock !== null), [products])
}

/** Mencatat belanja dari pemasok, beberapa barang sekaligus. */
export function StockIn({ onClose }: { onClose: () => void }) {
  const { reload, say } = useApp()
  const tracked = useTracked()
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [rows, setRows] = useState<{ p: Product; qty: number; cost: number }[]>([])
  const set = (i: number, patch: object) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const hits = text.trim() ? find(tracked, text).filter((p) => !rows.some((r) => r.p.id === p.id)).slice(0, 6) : []
  const total = rows.reduce((n, r) => n + r.qty * r.cost, 0)
  return (
    <Sheet title="Barang masuk" size="large" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!rows.length || rows.some((r) => !r.qty)} run={async () => {
        await api('stock_in', { note, items: rows.map((r) => ({ id: r.p.id, qty: r.qty, cost: r.cost || null })) })
        await reload()
        say(`Stok ${num(rows.length)} produk ditambah`)
        onClose()
      }}>Simpan barang masuk</ActionBtn>
    }>
      {tracked.length === 0 && <p>Nyalakan Hitung stok di produknya dulu.</p>}
      <Field label="Cari barang" type="search" value={text} placeholder="Nama atau barcode" onChange={(e) => setText(e.target.value)} />
      {hits.length > 0 && (
        <div className="list">
          {hits.map((p) => <Row key={p.id} title={p.name} sub={`Stok ${num(p.stock!)}`} right="Pilih" onClick={() => { setRows([...rows, { p, qty: 0, cost: p.cost ?? 0 }]); setText('') }} />)}
        </div>
      )}
      {rows.map((r, i) => (
        <section className="stack line-top" key={r.p.id}>
          <b>{r.p.name}</b>
          <div className="option-row">
            <MoneyField label="Jumlah" prefix="" value={r.qty} onValue={(qty) => set(i, { qty })} hint={`Stok menjadi ${num(r.p.stock! + r.qty)}`} />
            <MoneyField label="Harga beli satuan" value={r.cost} onValue={(cost) => set(i, { cost })} />
            <IconBtn icon="close" label={`Keluarkan ${r.p.name}`} onClick={() => setRows(rows.filter((_, k) => k !== i))} />
          </div>
        </section>
      ))}
      {rows.length > 0 && (
        <>
          <Field label="Pemasok atau catatan" value={note} maxLength={60} placeholder="Boleh kosong" onChange={(e) => setNote(e.target.value)} />
          <div className="sum total"><span>Total belanja</span><span>{rp(total)}</span></div>
          <small>Harga modal dihitung sebagai rata-rata stok lama dan stok baru.</small>
        </>
      )}
    </Sheet>
  )
}

/** Mencocokkan stok di aplikasi dengan hitungan di rak. */
export function StockCount({ onClose }: { onClose: () => void }) {
  const { reload, say } = useApp()
  const tracked = useTracked()
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(60)
  // Kosong berarti belum dihitung, berbeda dengan 0.
  const [counts, setCounts] = useState<Record<number, string>>({})
  const done = tracked.filter((p) => counts[p.id])
  const off = done.filter((p) => Number(counts[p.id]) !== p.stock).length
  const shown = find(tracked, text)
  return (
    <Sheet title="Stok opname" size="large" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!done.length} run={async () => {
        const n = await api<number>('stock_count', { items: done.map((p) => ({ id: p.id, counted: Number(counts[p.id]) })) })
        await reload()
        say(n ? `${num(n)} produk disesuaikan` : 'Semua stok sudah cocok')
        onClose()
      }}>{done.length ? `Simpan ${num(done.length)} hitungan, ${num(off)} berselisih` : 'Belum ada yang dihitung'}</ActionBtn>
    }>
      <p>Hitung barang di rak, lalu isi jumlahnya. Yang dikosongkan tidak berubah.</p>
      <Field label="Cari barang" type="search" value={text} placeholder="Nama atau barcode" onChange={(e) => setText(e.target.value)} />
      {tracked.length === 0 && <p>Belum ada produk yang menghitung stok.</p>}
      <div className="list">
        {shown.slice(0, limit).map((p) => {
          const v = counts[p.id]
          const diff = Number(v) - p.stock!
          return (
            <label className="row count-row" key={p.id}>
              <span className="row-main"><b>{p.name}</b><small className={v && diff ? 'bad-text' : ''}>Tercatat {num(p.stock!)}{v && (diff ? `, selisih ${diff > 0 ? '+' : ''}${num(diff)}` : ', cocok')}</small></span>
              <input inputMode="numeric" autoComplete="off" aria-label={`Hitungan ${p.name}`} value={v ?? ''} onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value.replace(/\D/g, '').slice(0, 7) })} />
            </label>
          )
        })}
      </div>
      {shown.length > limit && <Btn onClick={() => setLimit(limit + 60)}>Tampilkan lebih banyak</Btn>}
    </Sheet>
  )
}

export function BulkPrice({ onClose }: { onClose: () => void }) {
  const { categories, reload, say } = useApp()
  const [cat, setCat] = useState(0)
  const [dir, setDir] = useState<1 | -1>(1)
  const [kind, setKind] = useState<'percent' | 'amount'>('percent')
  const [value, setValue] = useState(0)
  const [round, setRound] = useState(500)
  const [rows, setRows] = useState<PriceChange[]>([])
  const args = { category_id: cat || null, bp: kind === 'percent' ? value * dir : 0, amount: kind === 'amount' ? value * dir : 0, round }
  const key = JSON.stringify(args)
  useEffect(() => {
    let live = true
    setRows([])
    if (!value) return
    const t = setTimeout(() => void attempt(async () => {
      const r = await api<PriceChange[]>('bulk_price', { ...JSON.parse(key), dry: true })
      if (live) setRows(r)
    }), 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [key, value])
  return (
    <Sheet title="Ubah banyak harga" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!rows.length} run={async () => {
        const r = await api<PriceChange[]>('bulk_price', { ...args, dry: false })
        await reload()
        say(`${num(r.length)} harga diubah`)
        onClose()
      }}>{rows.length ? `Ubah ${num(rows.length)} harga` : 'Isi perubahannya'}</ActionBtn>
    }>
      {categories.length > 0 && <Choice label="Kategori" value={cat} onValue={setCat} options={[[0, 'Semua produk'], ...categories.map((c): [number, string] => [c.id, c.name])]} />}
      <Choice label="Arah" value={dir} onValue={setDir} options={[[1, 'Naik'], [-1, 'Turun']]} />
      <Choice label="Jenis" value={kind} onValue={(k) => { setKind(k); setValue(0) }} options={[['percent', 'Persen'], ['amount', 'Rupiah']]} />
      {kind === 'percent' ? <PercentField label="Perubahan" value={value} onValue={setValue} /> : <MoneyField label="Perubahan" value={value} onValue={setValue} />}
      <div className="field">
        <b>Bulatkan ke</b>
        <Choice label="Bulatkan ke" value={round} onValue={setRound} options={[[1, 'Tidak'], [100, '100'], [500, '500'], [1000, '1.000']]} />
      </div>
      {rows.length > 0 && (
        <div className="list">
          {rows.slice(0, 8).map((r, i) => <Row key={i} title={r.name} sub={`Dari ${num(r.old)}`} right={num(r.new)} />)}
          {rows.length > 8 && <small style={{ paddingTop: 10 }}>dan {num(rows.length - 8)} produk lain</small>}
        </div>
      )}
      <small>Harga promo, grosir, dan varian tidak ikut berubah.</small>
    </Sheet>
  )
}
