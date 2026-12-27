import { useState } from 'react'
import { api } from '../lib/api'
import { clock, dateText, num, rp } from '../lib/format'
import { useApp } from '../lib/store'
import type { Shift } from '../lib/types'
import { ActionBtn, Btn, Choice, Field, MoneyField, Row, Sheet } from '../ui'

export const gap = (s: Shift) => (s.counted_cash ?? 0) - s.expected_cash
export const gapText = (g: number) => (g === 0 ? 'Pas' : g > 0 ? `Lebih ${num(g)}` : `Kurang ${num(-g)}`)

export function ShiftDetail({ s }: { s: Shift }) {
  return (
    <div className="stack">
      <div className="sum"><span>Modal awal</span><span>{num(s.opening_cash)}</span></div>
      <div className="sum"><span>Penjualan tunai</span><span>{num(s.cash_sales)}</span></div>
      {s.moves.map((m, i) => <div className="sum" key={i}><span>{m.note}</span><span>{num(m.amount)}</span></div>)}
      <div className="sum total line-top"><span>Uang di laci</span><span>{rp(s.expected_cash)}</span></div>
      <div className="sum"><span>Penjualan nontunai</span><span>{num(s.other_sales)}</span></div>
      <div className="sum"><span>Jumlah transaksi</span><span>{num(s.sales_count)}</span></div>
    </div>
  )
}

const COINS = [100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100]
/** Menghitung isi laci per lembar dan keping. */
function CountCash({ onValue }: { onValue: (v: number) => void }) {
  const [n, setN] = useState<Record<number, number>>({})
  const set = (coin: number, v: number) => {
    const next = { ...n, [coin]: Math.min(v, 100_000) }
    setN(next)
    onValue(COINS.reduce((sum, c) => sum + c * (next[c] ?? 0), 0))
  }
  return (
    <details className="fold">
      <summary>Hitung per pecahan</summary>
      <div className="two">{COINS.map((c) => <MoneyField key={c} label={num(c)} prefix="x" value={n[c] ?? 0} onValue={(v) => set(c, v)} />)}</div>
    </details>
  )
}

export function ShiftSheet({ onClose }: { onClose: () => void }) {
  const { shift, cashier, config, setCashier, say } = useApp()
  const [mode, setMode] = useState<'view' | 'move' | 'close'>('view')
  const [amount, setAmount] = useState(0)
  const [note, setNote] = useState('')
  const [dir, setDir] = useState<'out' | 'in'>('out')
  const save = (s: Shift | null) => useApp.setState({ shift: s })

  if (!shift)
    return (
      <Sheet title="Buka kas" onClose={onClose} foot={
        <ActionBtn kind="main" wide run={async () => { save(await api<Shift>('open_shift', { cashier, cash: amount })); say('Kas dibuka'); onClose() }}>Buka kas</ActionBtn>
      }>
        <p>Hitung uang di laci sebelum mulai. Nanti dicocokkan saat tutup kas.</p>
        {config.cashiers.length > 0 && <Choice label="Kasir" value={cashier} onValue={setCashier} options={config.cashiers.map((c) => [c, c])} />}
        <MoneyField label="Modal awal" value={amount} onValue={setAmount} />
        <CountCash onValue={setAmount} />
      </Sheet>
    )

  if (mode === 'move')
    return (
      <Sheet title="Catat uang kas" onClose={() => setMode('view')} foot={
        <ActionBtn kind="main" wide run={async () => {
          save(await api<Shift>('cash_move', { amount: dir === 'out' ? -amount : amount, note }))
          setMode('view'); setAmount(0); setNote('')
        }}>Simpan catatan</ActionBtn>
      }>
        <Choice label="Arah uang" value={dir} onValue={setDir} options={[['out', 'Uang keluar'], ['in', 'Uang masuk']]} />
        <MoneyField label="Nominal" value={amount} onValue={setAmount} />
        <Field label="Keterangan" value={note} maxLength={80} placeholder="Misalnya: beli es batu" onChange={(e) => setNote(e.target.value)} />
      </Sheet>
    )

  if (mode === 'close') {
    const g = amount - shift.expected_cash
    return (
      <Sheet title="Tutup kas" onClose={() => setMode('view')} foot={
        <ActionBtn kind="main" wide run={async () => { await api('close_shift', { counted: amount, note }); save(null); say(`Kas ditutup. ${gapText(g)}`); onClose() }}>Tutup kas sekarang</ActionBtn>
      }>
        <div className="sum total"><span>Seharusnya</span><span>{rp(shift.expected_cash)}</span></div>
        <MoneyField label="Uang yang dihitung" value={amount} onValue={setAmount} />
        <CountCash onValue={setAmount} />
        <div className="sum total"><span>Selisih</span><span className={g < 0 ? 'bad-text' : ''}>{gapText(g)}</span></div>
        <Field label="Catatan" value={note} maxLength={120} placeholder="Boleh kosong" onChange={(e) => setNote(e.target.value)} />
      </Sheet>
    )
  }

  return (
    <Sheet title="Kas" onClose={onClose} foot={
      <div className="btns">
        <Btn onClick={() => { setAmount(0); setNote(''); setMode('move') }}>Catat uang kas</Btn>
        <Btn kind="main" onClick={() => { setAmount(0); setNote(''); setMode('close') }}>Tutup kas</Btn>
      </div>
    }>
      <small>Dibuka {dateText(shift.opened_at)} pukul {clock(shift.opened_at)}{shift.cashier && ` oleh ${shift.cashier}`}</small>
      <ShiftDetail s={shift} />
    </Sheet>
  )
}

export const ShiftRow = ({ s, onClick }: { s: Shift; onClick: () => void }) => (
  <Row title={`${dateText(s.opened_at)}, ${clock(s.opened_at)} sampai ${clock(s.closed_at!)}`} sub={`${s.cashier || 'Tanpa nama'} · ${num(s.sales_count)} transaksi`} right={<span className={gap(s) < 0 ? 'bad-text' : ''}>{gapText(gap(s))}</span>} onClick={onClick} />
)
