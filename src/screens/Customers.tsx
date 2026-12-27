import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { clock, dateText, num, rp } from '../lib/format'
import { attempt, useApp } from '../lib/store'
import type { Customer, Sale } from '../lib/types'
import { ActionBtn, Btn, Confirm, Empty, Field, Row, Sheet } from '../ui'
import { DebtCustomer } from './Debt'
import { Detail } from './History'

export function CustomerSheet({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Customer[] | null>(null)
  const [text, setText] = useState('')
  const [limit, setLimit] = useState(60)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => attempt(async () => setRows(await api<Customer[]>('customers'))), [])
  useEffect(() => void load(), [load])
  const row = rows?.find((c) => c.name === open)
  if (adding) return <Edit onClose={() => setAdding(false)} onDone={() => { setAdding(false); void load() }} />
  if (row) return <Profile c={row} onChange={async (name) => { await load(); setOpen(name) }} onClose={() => setOpen(null)} />
  const q = text.trim().toLowerCase()
  const shown = rows?.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q)) ?? []
  return (
    <Sheet title="Pelanggan" onClose={onClose} foot={<Btn kind="main" wide onClick={() => setAdding(true)}>Tambah pelanggan</Btn>}>
      {rows?.length === 0 ? (
        <Empty title="Belum ada" text="Isi nama saat membayar, dan pelanggannya tercatat di sini." />
      ) : (
        <>
          <Field label="Cari pelanggan" type="search" value={text} placeholder="Nama atau nomor telepon" onChange={(e) => setText(e.target.value)} />
          <div className="list">
            {shown.slice(0, limit).map((c) => (
              <Row key={c.name} title={c.name} sub={c.visits ? `${num(c.visits)} kali belanja · terakhir ${dateText(c.last)}` : 'Belum pernah belanja'} right={<>{num(c.total)}{c.balance > 0 && <small className="bad-text">Bon {num(c.balance)}</small>}</>} onClick={() => setOpen(c.name)} />
            ))}
          </div>
          {shown.length > limit && <Btn onClick={() => setLimit(limit + 60)}>Tampilkan lebih banyak</Btn>}
        </>
      )}
    </Sheet>
  )
}

function Profile({ c, onChange, onClose }: { c: Customer; onChange: (name: string | null) => Promise<void>; onClose: () => void }) {
  const { setCart, go, config } = useApp()
  const [sales, setSales] = useState<Sale[]>([])
  const [open, setOpen] = useState<Sale | null>(null)
  const [mode, setMode] = useState<'' | 'edit' | 'debt'>('')
  const load = useCallback(() => attempt(async () => setSales(await api<Sale[]>('customer_sales', { name: c.name }))), [c.name])
  useEffect(() => void load(), [load])
  if (mode === 'edit') return <Edit c={c} onClose={() => setMode('')} onDone={(name) => { setMode(''); void onChange(name) }} />
  if (mode === 'debt') return <DebtCustomer name={c.name} balance={c.balance} onChange={() => onChange(c.name)} onClose={() => setMode('')} />
  if (open) return <Detail sale={open} onClose={() => setOpen(null)} onChange={() => { setOpen(null); void load(); void onChange(c.name) }} />
  return (
    <Sheet title={c.name} onClose={onClose} foot={
      <div className="btns">
        <Btn onClick={() => setMode('edit')}>Ubah</Btn>
        <Btn kind="main" onClick={() => { setCart({ customer: c.name, points: 0 }); go('pos') }}>Buat pesanan</Btn>
      </div>
    }>
      {(c.phone || c.note) && <p>{[c.phone, c.note].filter(Boolean).join(' · ')}</p>}
      <div className="stats">
        <div><small>Total belanja</small><b>{num(c.total)}</b></div>
        <div><small>Kunjungan</small><b>{num(c.visits)}</b></div>
        <div><small>Rata-rata</small><b>{num(c.visits ? Math.round(c.total / c.visits) : 0)}</b></div>
        {(config.points_per > 0 || c.points !== 0) && <div><small>Poin</small><b>{num(c.points)}</b></div>}
      </div>
      {c.balance !== 0 && <Row title={c.balance > 0 ? 'Sisa bon' : 'Lebih bayar'} right={rp(Math.abs(c.balance))} onClick={() => setMode('debt')} />}
      {sales.length > 0 && (
        <section className="section">
          <h2>Belanja terakhir</h2>
          <div className="list">
            {sales.map((s) => <Row key={s.id} dim={!!s.void_at} title={`${dateText(s.at)}, ${clock(s.at)}`} sub={`${num(s.items)} barang · ${s.method}`} right={num(s.total)} onClick={() => setOpen(s)} />)}
          </div>
        </section>
      )}
    </Sheet>
  )
}

function Edit({ c, onClose, onDone }: { c?: Customer; onClose: () => void; onDone: (name: string | null) => void }) {
  const say = useApp((s) => s.say)
  const [name, setName] = useState(c?.name ?? '')
  const [phone, setPhone] = useState(c?.phone ?? '')
  const [note, setNote] = useState(c?.note ?? '')
  const [ask, setAsk] = useState(false)
  if (ask && c)
    return <Confirm title="Hapus kontak" text={c.visits ? `Telepon dan catatan ${c.name} dihapus. Namanya tetap ada selama masih tercatat di transaksi.` : `${c.name} dihapus dari daftar pelanggan.`} action="Hapus kontak" onClose={() => setAsk(false)} onYes={async () => { await api('delete_customer', { name: c.name }); onDone(c.visits ? c.name : null) }} />
  return (
    <Sheet title={c ? 'Ubah pelanggan' : 'Pelanggan baru'} onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!name.trim()} run={async () => { await api('save_customer', { old: c?.name ?? null, name, phone, note }); say('Pelanggan disimpan'); onDone(name.trim()) }}>Simpan pelanggan</ActionBtn>
    }>
      <Field label="Nama" value={name} maxLength={40} hint={c ? 'Mengganti nama ikut mengubah transaksi lamanya. Nama yang sudah ada akan digabung.' : undefined} onChange={(e) => setName(e.target.value)} />
      <Field label="Telepon atau WhatsApp" type="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} />
      <Field label="Catatan" value={note} maxLength={120} placeholder="Misalnya: alergi kacang" onChange={(e) => setNote(e.target.value)} />
      {c && <Btn kind="text" style={{ justifySelf: 'start' }} onClick={() => setAsk(true)}>Hapus kontak</Btn>}
    </Sheet>
  )
}
