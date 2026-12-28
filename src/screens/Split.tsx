import { useState } from 'react'
import { api } from '../lib/api'
import { choiceText, num } from '../lib/format'
import { useApp } from '../lib/store'
import { ActionBtn, IconBtn, Sheet } from '../ui'

/** Memisahkan sebagian pesanan untuk dibayar dulu. Sisanya masuk ke pesanan tersimpan. */
export function Split({ onClose }: { onClose: () => void }) {
  const { cart, totals, setCart, say } = useApp()
  const [take, setTake] = useState(() => cart.lines.map(() => 0))
  const set = (i: number, v: number) => setTake(take.map((x, k) => (k === i ? v : x)))
  const chosen = take.reduce((a, b) => a + b, 0)
  const all = cart.lines.reduce((n, l) => n + l.qty, 0)
  const run = async () => {
    // Potongan harga dibagi menurut jumlah barangnya.
    const part = cart.lines.map((l, i) => Math.round((l.discount * take[i]) / l.qty))
    const lines = cart.lines.map((l, i) => ({ ...l, qty: take[i], discount: part[i] })).filter((l) => l.qty)
    const rest = cart.lines.map((l, i) => ({ ...l, qty: l.qty - take[i], discount: l.discount - part[i] })).filter((l) => l.qty)
    const sum = (x: typeof lines) => x.reduce((n, l) => n + l.price * l.qty - l.discount, 0)
    // Diskon tersimpan dijadikan angka tetap, supaya nilainya tidak terhitung dua kali.
    const off = cart.discount_name ? (totals?.discount ?? 0) - (totals?.points_value ?? 0) : cart.discount_value
    const kind = cart.discount_name ? 'amount' : cart.discount_kind
    const share = kind === 'percent' ? off : Math.round((off * sum(lines)) / Math.max(1, sum(cart.lines)))
    const left = kind === 'percent' ? share : off - share
    await api('hold', { label: cart.customer ? `Sisa ${cart.customer}` : 'Sisa pesanan', cart: { ...cart, points: 0, lines: rest, discount_name: '', discount_kind: kind, discount_value: left } })
    setCart({ lines, points: 0, discount_name: '', discount_kind: kind, discount_value: share })
    say('Sisanya ada di Tersimpan')
    onClose()
  }
  return (
    <Sheet title="Pisah pesanan" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!totals || !chosen || chosen === all} run={run}>{chosen === all ? 'Sisakan minimal satu' : `Pisahkan ${num(chosen)} barang`}</ActionBtn>
    }>
      <p>Pilih barang yang dibayar sekarang. Sisanya disimpan untuk dibayar nanti.</p>
      <div>
        {cart.lines.map((l, i) => (
          <div className="cart-line" key={i}>
            <div className="info"><b>{l.name}</b><small>{[choiceText(l.choices), `dari ${num(l.qty)}`].filter(Boolean).join(' · ')}</small></div>
            <div className="stepper">
              <IconBtn icon="minus" label={`Kurangi ${l.name}`} disabled={!take[i]} onClick={() => set(i, take[i] - 1)} />
              <b>{take[i]}</b>
              <IconBtn icon="plus" label={`Tambah ${l.name}`} disabled={take[i] >= l.qty} onClick={() => set(i, take[i] + 1)} />
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
