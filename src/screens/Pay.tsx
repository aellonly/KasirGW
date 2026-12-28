import { useEffect, useMemo, useRef, useState } from 'react'
import { api, assetUrl, device, isAndroid } from '../lib/api'
import { num, rp } from '../lib/format'
import { beep } from '../lib/sound'
import { drawReceipt, receiptAlt, receiptName } from '../lib/receipt'
import { attempt, useApp } from '../lib/store'
import type { Customer, Debt, Sale } from '../lib/types'
import { ActionBtn, Btn, Choice, Field, Keypad, MoneyField, OrderType, Sheet, Toggle } from '../ui'

/** Uang pas dan pecahan yang biasa dipakai pembeli. */
export function quickCash(total: number) {
  const out = new Set([total])
  for (const n of [5_000, 10_000, 20_000, 50_000, 100_000]) out.add(Math.ceil(total / n) * n)
  return [...out].sort((a, b) => a - b).slice(0, 5)
}

const newId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('')

export function Pay({ onClose }: { onClose: () => void }) {
  const { config, cart, totals: live, cashier, setCart, mark, clear, boot, qrisVer } = useApp()
  const methods = config.methods.filter((m) => m.enabled)
  const [methodId, setMethodId] = useState(methods[0].id)
  // null: uang pas. `fresh`: nominal belum diubah, jadi ketikan berikutnya menggantinya.
  const [typed, setTyped] = useState<string | null>(null)
  const [fresh, setFresh] = useState(true)
  const [sale, setSale] = useState<Sale | null>(null)
  const requestId = useMemo(newId, [])
  // null: seluruhnya dibayar dengan satu cara.
  const [part, setPart] = useState<number | null>(null)
  const [people, setPeople] = useState<Customer[]>([])
  useEffect(() => void attempt(async () => setPeople(await api<Customer[]>('customers'))), [])
  // Saat dihitung ulang, angka terakhir tetap tampil tetapi belum bisa dibayar.
  const last = useRef(live)
  if (live) last.current = live
  const totals = last.current
  if (sale) return <Done sale={sale} onClose={onClose} />
  if (!totals) return null

  const method = methods.find((m) => m.id === methodId)!
  const cash = method.kind === 'cash'
  const debt = method.kind === 'debt'
  const total = cash ? totals.cash_total : totals.total
  const paid = typed === null || !cash ? total : Number(typed)
  const split = cash ? 0 : (part ?? 0)
  const name = cart.customer.trim().toLowerCase()
  const member = people.find((c) => c.name.toLowerCase() === name)
  const similar = name && !member ? people.filter((c) => c.name.toLowerCase().includes(name)).slice(0, 4) : []
  const change = paid - total

  const choose = (v: number) => {
    setTyped(v === total ? null : String(v))
    setFresh(true)
  }
  const press = (k: string) => {
    const old = fresh ? '' : (typed ?? '')
    setTyped(k === 'back' ? old.slice(0, -1) : (old + k).replace(/^0+/, '').slice(0, 11))
    setFresh(false)
  }

  const setCustomer = (customer: string) => (cart.points ? setCart({ customer, points: 0 }) : mark({ customer }))

  const finish = async () => {
    const s = await api<Sale>('checkout', {
      request_id: requestId, cart, method: method.id, paid, cashier, expected_total: total, split_cash: split,
    }).catch(async (e) => {
      // Harga atau stok mungkin berubah, jadi keranjang disegarkan.
      await useApp.getState().reload()
      throw e
    })
    setSale(s)
    beep('done')
    clear()
    void boot()
    const p = config.printer
    const job = { copies: p.auto_print ? p.copies : 0, kitchen: p.kitchen, openDrawer: p.open_drawer && (cash || split > 0) }
    if (p.kind !== 'none' && (job.copies || job.kitchen || job.openDrawer)) void attempt(() => device.print(s.id, job))
  }

  return (
    <Sheet
      title="Bayar"
      size="large"
      onClose={onClose}
      foot={
        <ActionBtn data-focus kind="main" wide disabled={!live || change < 0 || (split > 0 && split >= total) || ((debt || config.require_customer) && !cart.customer.trim())} run={finish}>
          {cash ? 'Selesaikan pembayaran' : debt ? 'Catat sebagai bon' : `${method.name} sudah diterima`}
        </ActionBtn>
      }
    >
      <div className="cols pay">
        <div className="stack">
          <div className="pay-total">{rp(total)}</div>
          {cash && totals.cash_rounding !== 0 && <small>Dibulatkan {num(totals.cash_rounding)} dari {rp(totals.total)}</small>}
          <OrderType />
          <Choice label="Metode bayar" value={methodId} onValue={setMethodId} options={methods.map((m) => [m.id, m.name])} />
          <div className="customer two">
            <Field label="Nama pelanggan" value={cart.customer} maxLength={40} placeholder={debt ? 'Wajib untuk bon' : config.require_customer ? 'Wajib diisi' : 'Boleh kosong'} onChange={(e) => setCustomer(e.target.value)} />
            <Field label="Catatan" value={cart.note} maxLength={120} placeholder="Ikut tercetak di struk" onChange={(e) => mark({ note: e.target.value })} />
          </div>
          <div className="customer stack">
            {!debt && similar.length > 0 && <div className="chips">{similar.map((c) => <button key={c.name} type="button" className="chip" onClick={() => setCustomer(c.name)}>{c.name}</button>)}</div>}
            {config.points_per > 0 && member && member.points > 0 && (
              <Toggle label={`Tukar poin ${member.name}`} hint={cart.points ? `${num(totals.points_used)} poin, potong ${rp(totals.points_value)}` : `Punya ${num(member.points)} poin senilai ${rp(member.points * config.point_value)}`} value={cart.points > 0} onValue={(on) => setCart({ points: on ? member.points : 0 })} />
            )}
          </div>
        </div>
        <div className="stack">
          {cash ? (
            <>
              <div className="received"><span>Uang diterima{typed === null && <small> (uang pas)</small>}</span><b key={paid} className={fresh ? 'pop fresh' : 'pop'}>{num(paid)}</b></div>
              <div className="sum total">
                <span>{change < 0 ? 'Kurang' : 'Kembalian'}</span>
                <span className={change < 0 ? 'bad-text' : ''}>{rp(Math.abs(change))}</span>
              </div>
              <div className="chips">
                {quickCash(total).map((v, i) => (
                  <button key={v} type="button" className="chip" aria-pressed={paid === v} onClick={() => choose(v)}>{i ? num(v) : 'Uang pas'}</button>
                ))}
              </div>
              <Keypad extra="000" onKey={press} />
            </>
          ) : debt ? (
            <DebtNames value={cart.customer} onValue={setCustomer} />
          ) : method.kind === 'qris' ? (
            qrisVer ? (
              <>
                <img className="qris" src={assetUrl('qris', qrisVer)} alt="Kode QRIS toko" />
                <p>Minta pembeli memasukkan <b>{rp(total - split)}</b>. Tunggu uangnya masuk sebelum menyelesaikan.</p>
              </>
            ) : (
              <p>Gambar QRIS belum dipasang. Tambahkan lewat Atur, lalu Cara bayar. Kode dari akun QRIS toko juga tetap bisa dipakai.</p>
            )
          ) : (
            <p>Pastikan <b>{rp(total - split)}</b> sudah diterima lewat {method.name}, lalu selesaikan.</p>
          )}
          {!cash && (
            <>
              <Toggle label={debt ? 'Bayar uang muka tunai' : 'Sebagian dibayar tunai'} value={part !== null} onValue={(on) => setPart(on ? 0 : null)} />
              {part !== null && <MoneyField label="Bagian tunai" value={part} onValue={setPart} hint={part >= total ? 'Harus lebih kecil dari total' : `${debt ? 'Masuk bon' : `Lewat ${method.name}`} ${rp(total - part)}`} />}
            </>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/** Pelanggan yang masih punya bon, supaya namanya tidak ditulis berbeda. */
function DebtNames({ value, onValue }: { value: string; onValue: (v: string) => void }) {
  const [rows, setRows] = useState<Debt[]>([])
  useEffect(() => void attempt(async () => setRows(await api<Debt[]>('debts'))), [])
  const same = rows.find((d) => d.customer.toLowerCase() === value.trim().toLowerCase())
  return (
    <>
      <p>{same ? <>Bon {same.customer} sekarang <b>{rp(same.balance)}</b>. Belanja ini akan ditambahkan.</> : 'Pembeli membawa barang dulu dan membayar nanti. Isi namanya, atau pilih yang sudah punya bon.'}</p>
      <div className="chips">
        {rows.slice(0, 12).map((d) => <button key={d.customer} type="button" className="chip" aria-pressed={d === same} onClick={() => onValue(d.customer)}>{d.customer}</button>)}
      </div>
    </>
  )
}

const receiptOf = async (id: number) => {
  const text = await api<string>('receipt', { id })
  const { config, logoVer } = useApp.getState()
  return drawReceipt(text, config.store_name, logoVer ? assetUrl('logo', logoVer) : '')
}

export function ReceiptActions({ sale }: { sale: Sale }) {
  const { config, say } = useApp()
  const { id, no } = sale
  return (
    <div className="receipt-actions">
      <div className="btns">
        {isAndroid ? (
          <ActionBtn run={async () => device.shareImage(await receiptOf(id))}>Bagikan gambar</ActionBtn>
        ) : (
          <ActionBtn run={async () => { await device.copyImage(await receiptOf(id)); say('Gambar struk disalin. Tempel di WhatsApp atau email') }}>Salin gambar</ActionBtn>
        )}
        {config.printer.kind !== 'none' && <ActionBtn run={() => device.print(id, { copies: 1 })}>Cetak struk</ActionBtn>}
        {config.printer.kind !== 'none' && config.printer.kitchen && <ActionBtn run={() => device.print(id, { kitchen: true })}>Cetak pesanan dapur</ActionBtn>}
      </div>
      <div className="bar">
        <ActionBtn kind="text" run={async () => { await device.saveImage(receiptName(no), await receiptOf(id)); say('Gambar struk disimpan') }}>Simpan gambar</ActionBtn>
        <ActionBtn kind="text" run={async () => { await device.share(await api<string>('receipt', { id })); if (!isAndroid) say('Teks struk disalin') }}>{isAndroid ? 'Bagikan teks' : 'Salin teks'}</ActionBtn>
      </div>
    </div>
  )
}

/** Struk seperti yang akan dibagikan. */
export function ReceiptImage({ sale }: { sale: Sale }) {
  const store = useApp((s) => s.config.store_name)
  const logo = useApp((s) => s.logoVer)
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = ''
    let live = true
    void attempt(async () => {
      const c = await receiptOf(sale.id)
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok))
      if (!live || !blob) return
      setSrc((url = URL.createObjectURL(blob)))
    })
    return () => {
      live = false
      URL.revokeObjectURL(url)
    }
  }, [sale.id, store, logo])
  return src ? <img className="receipt" src={src} alt={receiptAlt(sale.no, sale.total)} /> : <div className="receipt wait" />
}

function Done({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const debt = sale.method_kind === 'debt'
  return (
    <Sheet title={debt ? 'Tercatat' : 'Lunas'} onClose={onClose} foot={<Btn data-focus kind="main" wide onClick={onClose}>Transaksi baru</Btn>}>
      <div className="paid">
        <svg className="ok" viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="32" /><path pathLength={1} d="M19 33.5l9 9L46 23" /></svg>
        <p>{debt ? `Masuk bon ${sale.customer}` : sale.change > 0 ? 'Kembalian' : `Dibayar dengan ${sale.method}`}</p>
        <div className="pay-total">{rp(sale.change > 0 ? sale.change : sale.total)}</div>
      </div>
      <div className="line-top stack">
        {sale.queue > 0 && <div className="sum total"><span>Antrean</span><span>{num(sale.queue)}</span></div>}
        {sale.order_type && <div className="sum"><span>Pesanan</span><span>{sale.order_type}</span></div>}
        <div className="sum"><span>Nomor</span><span>{sale.no}</span></div>
        <div className="sum"><span>Total</span><span>{rp(sale.total)}</span></div>
        {sale.split_cash > 0 ? (
          <>
            <div className="sum"><span>Tunai</span><span>{rp(sale.split_cash)}</span></div>
            <div className="sum"><span>{sale.main_method}</span><span>{rp(sale.total - sale.split_cash)}</span></div>
          </>
        ) : (
          !debt && <div className="sum"><span>Diterima</span><span>{rp(sale.paid)}</span></div>
        )}
        {sale.points_earned > 0 && <div className="sum"><span>Poin didapat</span><span>{num(sale.points_earned)}</span></div>}
      </div>
      <ReceiptActions sale={sale} />
    </Sheet>
  )
}
