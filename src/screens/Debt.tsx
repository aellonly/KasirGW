import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { clock, dateText, num, rp } from '../lib/format'
import { attempt, shareText, useApp } from '../lib/store'
import type { Debt, DebtEntry } from '../lib/types'
import { ActionBtn, Btn, Choice, Confirm, MoneyField, Row, Sheet } from '../ui'

export function DebtSheet({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<Debt[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => attempt(async () => setRows(await api<Debt[]>('debts'))), [])
  useEffect(() => void load(), [load])
  const row = rows?.find((d) => d.customer === open)
  if (open !== null)
    return <DebtCustomer name={open} balance={row?.balance ?? 0} onChange={load} onClose={() => setOpen(null)} />
  return (
    <Sheet title="Bon pelanggan" onClose={onClose}>
      {rows?.length === 0 && <p>Tidak ada bon yang belum lunas. Untuk mencatat bon, pilih Bon saat membayar.</p>}
      {rows && rows.length > 0 && (
        <>
          <div className="sum total"><span>Belum dibayar</span><span>{rp(rows.reduce((n, d) => n + Math.max(0, d.balance), 0))}</span></div>
          <div className="list">
            {rows.map((d) => (
              <Row key={d.customer} title={d.customer} sub={d.balance < 0 ? 'Lebih bayar' : `Terakhir ${dateText(d.at)}`} right={num(Math.abs(d.balance))} onClick={() => setOpen(d.customer)} />
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}

export function DebtCustomer({ name, balance, onChange, onClose }: { name: string; balance: number; onChange: () => void; onClose: () => void }) {
  const { config, boot, say } = useApp()
  const methods = config.methods.filter((m) => m.enabled && m.kind !== 'debt')
  const [rows, setRows] = useState<DebtEntry[]>([])
  const [mode, setMode] = useState<'view' | 'pay' | DebtEntry>('view')
  const [amount, setAmount] = useState(0)
  const [method, setMethod] = useState(methods[0].id)
  const load = useCallback(() => attempt(async () => setRows(await api<DebtEntry[]>('debt_history', { customer: name }))), [name])
  useEffect(() => void load(), [load])
  const done = async (text: string) => {
    // Uang tunai mengubah isi laci, jadi keadaan kas ikut disegarkan.
    await Promise.all([boot(), load(), onChange()])
    say(text)
    setMode('view')
  }

  if (mode === 'pay')
    return (
      <Sheet title="Terima pembayaran" onClose={() => setMode('view')} foot={
        <ActionBtn kind="main" wide disabled={!amount || amount > balance} run={async () => {
          const left = await api<number>('pay_debt', { customer: name, amount, method })
          await done(left ? `Sisa bon ${rp(left)}` : `Bon ${name} lunas`)
        }}>Terima {rp(amount)}</ActionBtn>
      }>
        <div className="sum"><span>Sisa bon {name}</span><b>{rp(balance)}</b></div>
        <MoneyField focus label="Dibayar sekarang" value={amount} onValue={setAmount} hint={amount > balance ? 'Lebih besar dari sisa bon' : amount && amount < balance ? `Sisanya ${rp(balance - amount)}` : undefined} />
        <Choice label="Cara bayar" value={method} onValue={setMethod} options={methods.map((m) => [m.id, m.name])} />
      </Sheet>
    )
  if (mode !== 'view')
    return <Confirm title="Hapus pembayaran" text={`Pembayaran ${rp(-mode.amount)} dari ${name} dihapus, dan bonnya bertambah lagi.`} action="Hapus pembayaran" onClose={() => setMode('view')} onYes={async () => { await api('undo_debt_payment', { id: mode.payment_id }); await done('Pembayaran dihapus') }} />

  return (
    <Sheet title={name} onClose={onClose} foot={
      balance > 0 && (
        <div className="btns">
          <ActionBtn run={() => shareText(`Halo ${name}, sisa bon di ${config.store_name} sebesar ${rp(balance)}. Terima kasih.`, 'Teks tagihan disalin')}>Kirim tagihan</ActionBtn>
          <Btn kind="main" onClick={() => { setAmount(balance); setMode('pay') }}>Terima pembayaran</Btn>
        </div>
      )
    }>
      <div className="sum total"><span>{balance < 0 ? 'Lebih bayar' : 'Sisa bon'}</span><span>{rp(Math.abs(balance))}</span></div>
      <div className="list">
        {rows.map((e) => (
          <Row
            key={`${e.sale_id}-${e.payment_id}`}
            title={e.payment_id ? `Bayar, ${e.label}` : `Belanja ${e.label}`}
            sub={`${dateText(e.at)}, ${clock(e.at)}`}
            right={num(e.amount)}
            onClick={e.payment_id ? () => setMode(e) : undefined}
          />
        ))}
      </div>
    </Sheet>
  )
}
