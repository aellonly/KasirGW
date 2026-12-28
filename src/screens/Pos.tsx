import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { api, assetUrl, isAndroid, isDesktop, scanBarcode } from '../lib/api'
import { overlayOpen } from '../lib/back'
import { choiceText, clock, num, pct, rp } from '../lib/format'
import { bump, fly, pop } from '../lib/motion'
import { beep } from '../lib/sound'
import { attempt, useApp } from '../lib/store'
import type { CartLine, Held, Product } from '../lib/types'
import { ActionBtn, Btn, Choice, Empty, Field, Icon, IconBtn, MoneyField, OrderType, PercentField, Roll, Row, Sheet } from '../ui'
import { missing, OptionGroups, OptionSheet } from './Options'
import { Pay } from './Pay'
import { ShiftSheet } from './Shift'
import { Split } from './Split'

const PAGE = 90

const Card = memo(function Card({ p, photo, onQty, onPick }: { p: Product; photo: boolean; onQty: (id: number) => void; onPick: (p: Product) => void }) {
  const qty = useApp((s) => s.cart.lines.reduce((n, l) => n + (l.product_id === p.id ? l.qty : 0), 0))
  const less = useApp((s) => s.less)
  const count = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (qty > 1) pop(count.current)
  }, [qty])
  const add = (e: MouseEvent) => {
    if (p.options.length) return onPick(p)
    if (!useApp.getState().add(p)) return
    beep()
    // Klik lewat papan ketik tidak punya titik sentuh.
    const r = e.currentTarget.getBoundingClientRect()
    fly(e.detail ? e.clientX : r.left + r.width / 2, e.detail ? e.clientY : r.top + r.height / 2)
  }
  const out = p.stock !== null && p.stock <= 0
  return (
    <div className={`card ${photo ? 'photo' : ''} ${qty ? 'in' : ''} ${out ? 'out' : ''}`}>
      <button type="button" className="hit" onClick={add}>
        {photo &&
          (p.photo_ver ? (
            <img className="pic" src={assetUrl(`p${p.id}`, p.photo_ver)} alt="" loading="lazy" decoding="async" />
          ) : (
            <span className="pic" aria-hidden>{p.name.slice(0, 1).toUpperCase()}</span>
          ))}
        <span className="name">{p.name}</span>
        <b className="num">{p.now_price ? num(p.now_price) : 'Gratis'}{p.now_price < p.price && <s>{num(p.price)}</s>}</b>
      </button>
      <div className="ctl">
        {qty > 0 ? (
          <div className="pill">
            <button type="button" aria-label={`Kurangi ${p.name}`} onClick={() => less(p.id)}><Icon name="minus" size={20} /></button>
            <button type="button" ref={count} className="n" aria-label={`${qty} ${p.name}, ubah jumlah`} onClick={() => onQty(p.id)}>{qty}</button>
          </div>
        ) : (
          p.stock !== null && <small className={p.stock <= p.min_stock ? 'low' : ''}>{out ? 'Habis' : `Sisa ${num(p.stock)}`}</small>
        )}
        <button type="button" className="add" aria-label={`Tambah ${p.name}`} onClick={add}><Icon name="plus" size={20} /></button>
      </div>
    </div>
  )
})

/** Pemindai USB atau Bluetooth mengetik sangat cepat lalu menekan Enter. */
function useScanner(found: (code: string) => void) {
  const ref = useRef(found)
  ref.current = found
  useEffect(() => {
    let code = ''
    let last = 0
    const f = (e: KeyboardEvent) => {
      if (overlayOpen()) return
      const now = performance.now()
      if (now - last > 80) code = ''
      last = now
      if (e.key === 'Enter' && code.length >= 4) {
        e.preventDefault()
        ref.current(code)
        code = ''
      } else if (e.key.length === 1) code += e.key
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [])
}

type Open = '' | 'split' | 'pay' | 'held' | 'hold' | 'shift' | 'manual' | 'discount' | 'cashier'

export function Pos() {
  const { products, categories, config, shift, cashier, go } = useApp()
  const cart = useApp((s) => s.cart)
  const totals = useApp((s) => s.totals)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState(0)
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<Open>('')
  // Terpisah dari `open`, supaya diskon dan bayar terbuka di atas pesanan lalu kembali ke sana.
  const [cartOpen, setCartOpen] = useState(false)
  const [heldCount, setHeldCount] = useState(0)
  const [editId, setEditId] = useState<number | null>(null)
  const [pick, setPick] = useState<Product | null>(null)
  const editQty = useCallback((id: number) => {
    // Produk dengan beberapa varian diubah dari daftar pesanan.
    if (useApp.getState().cart.lines.filter((l) => l.product_id === id).length === 1) setEditId(id)
    else setCartOpen(true)
  }, [])
  const editAt = cart.lines.findIndex((l) => editId !== null && l.product_id === editId)
  const search = useRef<HTMLInputElement>(null)
  const q = useDeferredValue(query).trim().toLowerCase()

  const shown = useMemo(
    () =>
      products.filter(
        (p) => !p.hidden && !(config.hide_empty && p.stock !== null && p.stock <= 0) && (!cat || p.category_id === cat) && (!q || p.name.toLowerCase().includes(q) || p.barcode === q),
      ),
    [products, cat, q, config.hide_empty],
  )
  useEffect(() => setLimit(PAGE), [cat, q])
  const hasLines = cart.lines.length > 0
  useEffect(() => {
    if (!hasLines) setCartOpen(false)
  }, [hasLines])
  const photo = useMemo(() => config.show_photos && products.some((p) => p.photo_ver), [products, config.show_photos])

  const countHeld = useCallback(() => {
    void attempt(async () => setHeldCount((await api<Held[]>('held_list')).length))
  }, [])
  useEffect(countHeld, [countHeld])

  const byCode = (code: string) => {
    const { products, add, say } = useApp.getState()
    const p = products.find((x) => x.barcode === code.trim())
    if (!p) return say(`Barcode ${code} belum terdaftar`, true)
    if (p.hidden) return say(`${p.name} sedang disembunyikan`, true)
    if (p.options.length) setPick(p)
    else if (add(p)) beep()
    bump()
    setQuery('')
  }
  useScanner(byCode)

  const pay = () => setOpen(config.require_shift && !shift ? 'shift' : config.require_cashier && config.cashiers.length && !cashier ? 'cashier' : 'pay')
  const payNow = useRef(pay)
  payNow.current = pay
  useEffect(() => {
    if (!isDesktop) return
    const f = (e: KeyboardEvent) => {
      if (overlayOpen()) return
      if (e.key === 'F2') search.current?.select()
      else if (e.key === 'F9') {
        const { cart, totals } = useApp.getState()
        if (cart.lines.length && totals) payNow.current()
      } else return
      e.preventDefault()
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [])
  const cartView = <CartView onPay={pay} onOpen={setOpen} />
  const close = () => setOpen('')

  return (
    <div className="pos">
      <header className="pos-head">
        <div className="bar">
          <div className="search">
            <Icon name="search" size={20} />
            <input ref={search} type="search" enterKeyHint="search" placeholder={isDesktop ? 'Cari produk (F2)' : 'Cari produk'} aria-label="Cari produk" value={query} onChange={(e) => setQuery(e.target.value)} />
            {query && <IconBtn icon="close" label="Hapus pencarian" onClick={() => setQuery('')} />}
            {!query && isAndroid && (
              <IconBtn icon="scan" label="Pindai barcode dengan kamera" onClick={() => attempt(async () => byCode(await scanBarcode()))} />
            )}
          </div>
          <IconBtn icon="drawer" label={shift ? 'Kas terbuka' : 'Buka kas'} className="edge" onClick={() => setOpen('shift')} />
        </div>
        <div className="chips scroll" role="group" aria-label="Kategori">
          <button type="button" className="chip" aria-pressed={!cat} onClick={() => setCat(0)}>Semua</button>
          {categories.map((c) => (
            <button key={c.id} type="button" className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>
          ))}
          <button type="button" className="chip" onClick={() => setOpen('manual')}>+ Barang lain</button>
          {heldCount > 0 && <button type="button" className="chip" onClick={() => setOpen('held')}>Tersimpan ({heldCount})</button>}
          {config.cashiers.length > 0 && <button type="button" className="chip" onClick={() => setOpen('cashier')}>Kasir: {cashier || 'pilih'}</button>}
        </div>
      </header>

      <div className="grid-wrap" onScroll={(e) => {
        const el = e.currentTarget
        if (limit < shown.length && el.scrollTop + el.clientHeight > el.scrollHeight - 600) setLimit(limit + PAGE)
      }}>
        {products.length === 0 ? (
          <Empty title="Belum ada produk" text="Tambahkan satu per satu, atau impor sekaligus dari berkas CSV.">
            <Btn kind="main" onClick={() => go('products')}>Tambah produk</Btn>
          </Empty>
        ) : shown.length === 0 ? (
          <Empty title="Tidak ketemu" text="Coba kata lain atau pilih kategori Semua." />
        ) : (
          <div className={`grid view-${config.product_view}`} key={cat}>{shown.slice(0, limit).map((p) => <Card key={p.id} p={p} photo={photo} onQty={editQty} onPick={setPick} />)}</div>
        )}
      </div>

      {hasLines && (
        <div className="cartbar" data-cart>
          <button type="button" className="look" aria-label="Lihat pesanan" onClick={() => setCartOpen(true)}>
            <i>{cart.lines.reduce((n, l) => n + l.qty, 0)}</i>
            <b><Roll value={totals?.total} text={rp} /></b>
          </button>
          <button type="button" className="go" disabled={!totals} onClick={pay}>Bayar</button>
        </div>
      )}
      <aside className="side" aria-label="Keranjang">{cartView}</aside>

      {cartOpen && hasLines && <Sheet title="Pesanan" size="large" onClose={() => setCartOpen(false)}>{cartView}</Sheet>}
      {editAt >= 0 && <EditLine i={editAt} line={cart.lines[editAt]} onClose={() => setEditId(null)} />}
      {pick && <OptionSheet product={pick} onClose={() => setPick(null)} />}
      {open === 'split' && <Split onClose={() => { close(); countHeld() }} />}
      {open === 'pay' && <Pay onClose={close} />}
      {open === 'shift' && <ShiftSheet onClose={close} />}
      {open === 'manual' && <Manual onClose={close} />}
      {open === 'discount' && <Discount onClose={close} />}
      {open === 'hold' && <Hold onClose={() => { close(); countHeld() }} />}
      {open === 'held' && <HeldSheet onClose={() => { close(); countHeld() }} />}
      {open === 'cashier' && <CashierSheet onClose={close} />}
    </div>
  )
}

function CartView({ onPay, onOpen }: { onPay: () => void; onOpen: (o: Open) => void }) {
  const { cart, totals, config, setLine, clear, products, setCart, say } = useApp()
  const [edit, setEdit] = useState<number | null>(null)
  const t = totals
  if (!cart.lines.length)
    return (
      <Empty title="Pesanan baru" text="Ketuk produk untuk memasukkannya ke sini." />
    )
  const plus = (l: CartLine, i: number) => {
    const p = products.find((x) => x.id === l.product_id)
    if (p) useApp.getState().add(p, l.choices)
    else setLine(i, { qty: l.qty + 1 })
  }
  return (
    <div className="cart">
      <div className="bar tools">
        <Btn kind="text" onClick={() => onOpen('hold')}>Simpan</Btn>
        {(t?.items ?? 0) > 1 && <Btn kind="text" onClick={() => onOpen('split')}>Pisah</Btn>}
        <Btn kind="text" onClick={() => onOpen('discount')}>Diskon</Btn>
        <Btn kind="text" onClick={() => { clear(); say('Pesanan dikosongkan', false, () => setCart(cart)) }}>Kosongkan</Btn>
      </div>
      <OrderType />
      <div className="cart-lines">
        {cart.lines.map((l, i) => (
          <div className="cart-line" key={`${l.product_id}-${i}`}>
            <button type="button" className="info" onClick={() => setEdit(i)}>
              <b>{l.name}</b>
              <small className="num">
                {num(l.price * l.qty - Math.min(l.discount, l.price * l.qty))}
                {l.discount > 0 && ` (potong ${num(l.discount)})`}
              </small>
              {!!l.choices?.length && <small>{choiceText(l.choices)}</small>}
              {l.note && <small>{l.note}</small>}
            </button>
            <div className="stepper">
              <IconBtn icon="minus" label={`Kurangi ${l.name}`} onClick={() => setLine(i, { qty: l.qty - 1 })} />
              <b>{l.qty}</b>
              <IconBtn icon="plus" label={`Tambah ${l.name}`} onClick={() => plus(l, i)} />
            </div>
          </div>
        ))}
      </div>
      <div className="cart-foot" data-cart>
        {t && t.subtotal !== t.total && <div className="sum"><span>Subtotal</span><span>{num(t.subtotal)}</span></div>}
        {t && t.discount > t.points_value && <div className="sum"><span>Diskon {cart.discount_name}</span><span>{num(t.points_value - t.discount)}</span></div>}
        {t && cart.discount_name && t.discount === t.points_value && <small>Diskon {cart.discount_name} belum berlaku. Belanjanya belum cukup.</small>}
        {t && t.points_value > 0 && <div className="sum"><span>Tukar {num(t.points_used)} poin</span><span>{num(-t.points_value)}</span></div>}
        {t && t.service > 0 && <div className="sum"><span>Layanan</span><span>{num(t.service)}</span></div>}
        {t && t.tax > 0 && <div className="sum"><span>{config.tax_name}{config.tax_inclusive && ' (termasuk)'}</span><span>{num(t.tax)}</span></div>}
        <div className="sum total"><span>Total</span><Roll value={t?.total} text={rp} /></div>
        <Btn kind="main" wide disabled={!t} onClick={onPay}>{isDesktop ? 'Bayar (F9)' : 'Bayar'}</Btn>
      </div>
      {edit !== null && cart.lines[edit] && <EditLine i={edit} line={cart.lines[edit]} onClose={() => setEdit(null)} />}
    </div>
  )
}

function EditLine({ i, line, onClose }: { i: number; line: CartLine; onClose: () => void }) {
  const { setLine, products, config } = useApp()
  const [qty, setQty] = useState(line.qty)
  const [discount, setDiscount] = useState(line.discount)
  const [note, setNote] = useState(line.note)
  const [choices, setChoices] = useState(line.choices ?? [])
  const product = products.find((p) => p.id === line.product_id)
  const others = useApp((s) => s.cart.lines.reduce((n, l, k) => n + (k !== i && l.product_id !== null && l.product_id === line.product_id ? l.qty : 0), 0))
  const stock = product?.stock == null ? null : product.stock - others
  const over = stock !== null && qty > stock && !config.allow_negative_stock
  return (
    <Sheet
      title={line.name}
      onClose={onClose}
      foot={
        <div className="btns">
          <Btn onClick={() => { onClose(); setLine(i, { qty: 0 }) }}>Hapus</Btn>
          <Btn kind="main" disabled={!qty || over || (!!product && !!missing(product, choices))} onClick={() => { setLine(i, { qty, discount, note, choices }); onClose() }}>Simpan</Btn>
        </div>
      }
    >
      <div className="two">
        <MoneyField focus label="Jumlah" prefix="" value={qty} onValue={(v) => setQty(Math.min(v, 100000))} hint={over ? `Stok tinggal ${stock}` : undefined} />
        <MoneyField label="Potongan harga" value={discount} onValue={setDiscount} />
      </div>
      {product && <OptionGroups product={product} value={choices} onValue={setChoices} />}
      <Field label="Catatan" value={note} maxLength={120} placeholder="Misalnya: tidak pedas" onChange={(e) => setNote(e.target.value)} />
      {config.quick_notes.length > 0 && (
        <div className="chips" role="group" aria-label="Catatan cepat">
          {config.quick_notes.map((n) => {
            const parts = note.split(',').map((x) => x.trim()).filter(Boolean)
            const on = parts.includes(n)
            return <button key={n} type="button" className="chip" aria-pressed={on} onClick={() => setNote((on ? parts.filter((x) => x !== n) : [...parts, n]).join(', ').slice(0, 120))}>{n}</button>
          })}
        </div>
      )}
    </Sheet>
  )
}

function Manual({ onClose }: { onClose: () => void }) {
  const addLine = useApp((s) => s.addLine)
  const [name, setName] = useState('')
  const [price, setPrice] = useState(0)
  return (
    <Sheet
      title="Barang lain"
      onClose={onClose}
      foot={<Btn kind="main" wide disabled={!price} onClick={() => { addLine({ product_id: null, name: name.trim() || 'Barang lain', price, qty: 1, discount: 0, note: '' }); onClose() }}>Masukkan ke pesanan</Btn>}
    >
      <p>Untuk barang yang belum ada di daftar produk.</p>
      <Field label="Nama" value={name} maxLength={60} placeholder="Barang lain" onChange={(e) => setName(e.target.value)} />
      <MoneyField label="Harga" value={price} onValue={setPrice} />
    </Sheet>
  )
}

function Discount({ onClose }: { onClose: () => void }) {
  const { cart, setCart, config, totals } = useApp()
  const named = cart.discount_name
  const [kind, setKind] = useState(named ? 'amount' : cart.discount_kind)
  const [value, setValue] = useState(named ? 0 : cart.discount_value)
  return (
    <Sheet
      title="Diskon pesanan"
      onClose={onClose}
      foot={<Btn kind="main" wide onClick={() => { setCart({ discount_name: '', discount_kind: kind, discount_value: value }); onClose() }}>Terapkan diskon</Btn>}
    >
      {config.discounts.length > 0 && (
        <div className="list">
          {config.discounts.map((d) => {
            const less = d.min > (totals?.subtotal ?? 0)
            return (
              <Row
                key={d.name}
                title={d.name}
                sub={[d.kind === 'percent' ? pct(d.value) : rp(d.value), d.min > 0 && `minimal belanja ${rp(d.min)}`].filter(Boolean).join(', ')}
                right={d.name === named ? 'Dipakai' : less ? 'Belum cukup' : undefined}
                dim={false}
                onClick={less ? undefined : () => { setCart({ discount_name: d.name, discount_kind: d.kind, discount_value: d.value }); onClose() }}
              />
            )
          })}
        </div>
      )}
      <Choice label="Jenis diskon" value={kind} onValue={(k) => { if (k !== kind) { setKind(k); setValue(0) } }} options={[['amount', 'Rupiah'], ['percent', 'Persen']]} />
      {kind === 'percent' ? <PercentField label="Diskon" value={value} onValue={setValue} /> : <MoneyField label="Diskon" value={value} onValue={setValue} />}
    </Sheet>
  )
}

function Hold({ onClose }: { onClose: () => void }) {
  const { cart, clear, say } = useApp()
  const [label, setLabel] = useState(cart.customer)
  return (
    <Sheet
      title="Simpan pesanan"
      onClose={onClose}
      foot={<ActionBtn kind="main" wide run={async () => { await api('hold', { label, cart: { ...cart, customer: label } }); clear(); say('Pesanan disimpan'); onClose() }}>Simpan pesanan</ActionBtn>}
    >
      <Field label="Nama atau nomor meja" value={label} maxLength={40} placeholder="Misalnya: Meja 4" onChange={(e) => setLabel(e.target.value)} />
    </Sheet>
  )
}

function HeldSheet({ onClose }: { onClose: () => void }) {
  const { cart, clear, setCart, reload } = useApp()
  const [rows, setRows] = useState<Held[] | null>(null)
  useEffect(() => void attempt(async () => setRows(await api<Held[]>('held_list'))), [])
  const take = (h: Held) =>
    attempt(async () => {
      // Pesanan yang sedang dibuat tidak boleh hilang tertimpa.
      if (cart.lines.length) await api('hold', { label: cart.customer || 'Pesanan sebelumnya', cart })
      const c = await api<Held['cart']>('take_held', { id: h.id })
      clear()
      setCart(c)
      await reload()
      onClose()
    })
  return (
    <Sheet title="Pesanan tersimpan" onClose={onClose}>
      {rows?.length === 0 && <p>Tidak ada pesanan tersimpan.</p>}
      <div className="list">
        {rows?.map((h) => (
          <Row
            key={h.id}
            title={h.label || 'Tanpa nama'}
            sub={`${clock(h.at)} · ${h.cart.lines.map((l) => `${l.qty} ${l.name}${l.choices?.length ? ` (${choiceText(l.choices)})` : ''}`).join(', ')}`}
            onClick={() => take(h)}
          />
        ))}
      </div>
    </Sheet>
  )
}

export function CashierSheet({ onClose }: { onClose: () => void }) {
  const { config, cashier, setCashier } = useApp()
  return (
    <Sheet title="Siapa kasirnya" size="small" onClose={onClose}>
      <div className="list">
        {config.cashiers.map((c) => (
          <Row key={c} title={c} right={c === cashier ? <Icon name="check" /> : undefined} onClick={() => { setCashier(c); onClose() }} />
        ))}
      </div>
    </Sheet>
  )
}

