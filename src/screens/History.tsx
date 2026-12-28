import { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { clock, dateText, dayKey, daysAgo, num, rp } from '../lib/format'
import { attempt, sellAgain, useApp } from '../lib/store'
import type { Debt, Sale } from '../lib/types'
import { ActionBtn, Btn, Choice, Empty, Field, Row, Sheet, Title } from '../ui'
import { CustomerSheet } from './Customers'
import { DebtSheet } from './Debt'
import { ReceiptActions, ReceiptImage } from './Pay'

const LIMIT = 50
type Page = { rows: Sale[]; count: number; sum: number }

/** Daftar transaksi pada satu rentang tanggal. Dipakai Riwayat dan kalender di Laporan. */
export function SaleList({ from, to, query = '', onChange }: { from: string; to: string; query?: string; onChange?: () => void }) {
  const [page, setPage] = useState<Page | null>(null)
  const [open, setOpen] = useState<Sale | null>(null)
  const turn = useRef(0)

  const load = useCallback(async (offset: number) => {
    const mine = ++turn.current
    const p = await api<Page>('sales', { from, to, query, limit: LIMIT, offset })
    // Hasil pencarian lama yang datang terlambat diabaikan.
    if (mine === turn.current) setPage((old) => (offset && old ? { ...p, rows: [...old.rows, ...p.rows] } : p))
  }, [from, to, query])
  useEffect(() => void attempt(() => load(0)), [load])

  if (!page) return null
  return (
    <>
      {page.count === 0 ? (
        query ? <Empty title="Tidak ketemu" text="Coba nomor, nama pelanggan, atau cara bayar lain." /> : <Empty title="Belum ada transaksi" text="Transaksi yang selesai dibayar muncul di sini." />
      ) : (
        <>
          <div className="sum"><span>{num(page.count)} transaksi</span><b>{rp(page.sum)}</b></div>
          <div className="list">
            {page.rows.map((s) => (
              <Row
                key={s.id}
                dim={!!s.void_at}
                title={s.customer || s.no}
                sub={`${from === to ? '' : `${dateText(s.at)}, `}${clock(s.at)} · ${s.items} barang · ${s.order_type ? `${s.order_type} · ` : ''}${s.method}${s.void_at ? ' · Dibatalkan' : ''}`}
                right={num(s.total)}
                onClick={() => setOpen(s)}
              />
            ))}
          </div>
          {page.rows.length < page.count && <ActionBtn run={() => load(page.rows.length)}>Tampilkan lebih banyak</ActionBtn>}
        </>
      )}
      {open && <Detail sale={open} onClose={() => setOpen(null)} onChange={() => { setOpen(null); onChange?.(); void attempt(() => load(0)) }} />}
    </>
  )
}

const PICK = -1

export default function History() {
  const [days, setDays] = useState(0)
  const [day, setDay] = useState(daysAgo(1))
  const [text, setText] = useState('')
  const query = useDeferredValue(text)
  const useDebt = useApp((s) => s.config.methods.some((m) => m.kind === 'debt' && m.enabled))
  const [debts, setDebts] = useState(0)
  const [showDebt, setShowDebt] = useState(false)
  const [people, setPeople] = useState(false)
  useEffect(() => {
    if (!showDebt && !people) void attempt(async () => setDebts((await api<Debt[]>('debts')).length))
  }, [showDebt, people])
  return (
    <div className="page">
      <div className="page-head">
        <Title>Riwayat</Title>
        <div className="btns">
          <Btn onClick={() => setPeople(true)}>Pelanggan</Btn>
          {(useDebt || debts > 0) && <Btn onClick={() => setShowDebt(true)}>Bon{debts > 0 && ` (${num(debts)})`}</Btn>}
        </div>
      </div>
      <Choice label="Rentang" value={days} onValue={setDays} options={[[0, 'Hari ini'], [6, '7 hari'], [29, '30 hari'], [3650, 'Semua'], [PICK, 'Pilih tanggal']]} />
      {days === PICK && <Field label="Tanggal" type="date" value={day} max={dayKey()} onChange={(e) => e.target.value && setDay(e.target.value)} />}
      <Field label="Cari transaksi" type="search" value={text} placeholder="Nomor, pelanggan, atau cara bayar" onChange={(e) => setText(e.target.value)} />
      <div className="stack"><SaleList from={days === PICK ? day : daysAgo(days)} to={days === PICK ? day : dayKey()} query={query} /></div>
      {people && <CustomerSheet onClose={() => setPeople(false)} />}
      {showDebt && <DebtSheet onClose={() => setShowDebt(false)} />}
    </div>
  )
}

export function Detail({ sale, onClose, onChange }: { sale: Sale; onClose: () => void; onChange: () => void }) {
  const [voiding, setVoiding] = useState(false)
  const [fixing, setFixing] = useState(false)
  const [reason, setReason] = useState('')
  const { boot, say } = useApp()
  if (fixing)
    return (
      <Sheet title="Perbaiki transaksi" size="small" onClose={() => setFixing(false)} foot={
        <ActionBtn kind="main" wide run={async () => { await sellAgain(sale.id, true); await boot(); onChange() }}>Buka lagi pesanannya</ActionBtn>
      }>
        <p>Transaksi ini dibatalkan, lalu isinya kembali ke layar kasir. Ubah yang salah, kemudian selesaikan pembayarannya lagi.</p>
        <p>Harganya mengikuti harga sekarang, dan transaksi barunya tercatat hari ini.</p>
      </Sheet>
    )
  if (voiding)
    return (
      <Sheet title="Batalkan transaksi" onClose={() => setVoiding(false)} foot={
        <ActionBtn kind="danger" wide disabled={!reason.trim()} run={async () => { await api('void_sale', { id: sale.id, reason }); await boot(); say('Transaksi dibatalkan'); onChange() }}>Batalkan {rp(sale.total)}</ActionBtn>
      }>
        <p>Stok dikembalikan dan transaksi keluar dari laporan. Catatannya tetap ada di riwayat. Kembalikan uang pembeli secara langsung.</p>
        <Field label="Alasan" value={reason} maxLength={120} placeholder="Misalnya: salah pesan" onChange={(e) => setReason(e.target.value)} />
      </Sheet>
    )
  return (
    <Sheet title={rp(sale.total)} onClose={onClose} foot={<ReceiptActions sale={sale} />}>
      {sale.void_at && <p className="bad-text"><b>Dibatalkan:</b> {sale.void_reason}</p>}
      <ReceiptImage sale={sale} />
      <div className="btns">
        <ActionBtn kind="text" run={() => sellAgain(sale.id)}>Jual lagi</ActionBtn>
        {!sale.void_at && <Btn kind="text" onClick={() => setFixing(true)}>Perbaiki</Btn>}
        {!sale.void_at && <Btn kind="text" onClick={() => setVoiding(true)}>Batalkan transaksi ini</Btn>}
      </div>
    </Sheet>
  )
}
