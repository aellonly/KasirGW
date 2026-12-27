import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { dateText, dayKey, num, rp } from '../lib/format'
import { attempt, useApp } from '../lib/store'
import type { Expense } from '../lib/types'
import { ActionBtn, Btn, Choice, Confirm, Field, MoneyField, Row, Sheet, Toggle } from '../ui'

const kinds = ['Bahan baku', 'Gaji', 'Listrik dan air', 'Sewa', 'Transportasi', 'Lainnya']

/** Pengeluaran pada rentang yang sedang dibuka di Laporan. */
export function Expenses({ from, to, onChange }: { from: string; to: string; onChange: () => void }) {
  const [rows, setRows] = useState<Expense[]>([])
  const [open, setOpen] = useState<'new' | Expense | null>(null)
  const { boot, say } = useApp()
  const load = useCallback(async () => setRows(await api<Expense[]>('expenses', { from, to })), [from, to])
  useEffect(() => {
    let live = true
    void attempt(async () => {
      const r = await api<Expense[]>('expenses', { from, to })
      if (live) setRows(r)
    })
    return () => void (live = false)
  }, [from, to])
  const done = async (text: string) => {
    await Promise.all([load(), boot()])
    onChange()
    say(text)
    setOpen(null)
  }
  return (
    <section className="section">
      <div className="sum"><h2>Pengeluaran</h2>{rows.length > 0 && <b>{rp(rows.reduce((n, e) => n + e.amount, 0))}</b>}</div>
      {rows.length > 0 && (
        <div className="list">
          {rows.map((e) => <Row key={e.id} title={e.note || e.category} sub={[e.note && e.category, from !== to && dateText(e.day), e.from_drawer && 'Dari laci'].filter(Boolean).join(' · ') || undefined} right={num(e.amount)} onClick={() => setOpen(e)} />)}
        </div>
      )}
      <Btn onClick={() => setOpen('new')}>Catat pengeluaran</Btn>
      {open === 'new' && <Form day={to > dayKey() ? dayKey() : to} onDone={() => done('Pengeluaran dicatat')} onClose={() => setOpen(null)} />}
      {open && open !== 'new' && <Confirm title="Hapus pengeluaran" text={`${open.note || open.category}, ${rp(open.amount)} pada ${dateText(open.day)}, dihapus dari laporan.`} action="Hapus pengeluaran" onClose={() => setOpen(null)} onYes={async () => { await api('delete_expense', { id: open.id }); await done('Pengeluaran dihapus') }} />}
    </section>
  )
}

function Form({ day: first, onDone, onClose }: { day: string; onDone: () => Promise<void>; onClose: () => void }) {
  const shift = useApp((s) => s.shift)
  const [category, setCategory] = useState(kinds[0])
  const [amount, setAmount] = useState(0)
  const [note, setNote] = useState('')
  const [day, setDay] = useState(first)
  const [drawer, setDrawer] = useState(false)
  const canDraw = !!shift && day === dayKey()
  return (
    <Sheet title="Catat pengeluaran" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!amount} run={async () => { await api('add_expense', { day, amount, category, note, from_drawer: drawer && canDraw }); await onDone() }}>Simpan pengeluaran</ActionBtn>
    }>
      <Choice label="Jenis pengeluaran" value={category} onValue={setCategory} options={kinds.map((k) => [k, k])} />
      <div className="two">
        <MoneyField label="Nominal" value={amount} onValue={setAmount} />
        <Field label="Tanggal" type="date" value={day} max={dayKey()} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      <Field label="Keterangan" value={note} maxLength={80} placeholder="Boleh kosong" onChange={(e) => setNote(e.target.value)} />
      {canDraw && <Toggle label="Ambil dari laci kas" hint="Uang di laci ikut berkurang" value={drawer} onValue={setDrawer} />}
    </Sheet>
  )
}
