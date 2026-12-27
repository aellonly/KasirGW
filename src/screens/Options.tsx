import { useState } from 'react'
import { num, rp } from '../lib/format'
import { beep } from '../lib/sound'
import { extras, useApp } from '../lib/store'
import type { Choice as Picked, Product } from '../lib/types'
import { Btn, IconBtn, Sheet } from '../ui'

/** Yang belum dipilih padahal wajib. */
export const missing = (p: Product, picked: Picked[]) => p.options.find((g) => g.required && !picked.some((c) => c.group === g.name))

/** Pilihan awal: kelompok wajib yang isinya hanya satu langsung terpilih. */
const start = (p: Product): Picked[] => p.options.filter((g) => g.required && g.items.length === 1).map((g) => ({ group: g.name, name: g.items[0].name }))

export function OptionGroups({ product, value, onValue }: { product: Product; value: Picked[]; onValue: (v: Picked[]) => void }) {
  const has = (group: string, name: string) => value.some((c) => c.group === group && c.name === name)
  const toggle = (group: string, name: string) => {
    const g = product.options.find((x) => x.name === group)!
    const on = has(group, name)
    // Pilihan wajib tidak bisa dikosongkan, hanya diganti.
    if (on && g.required && !g.multi) return
    const rest = value.filter((c) => c.group !== group || (g.multi && c.name !== name))
    const next = on ? rest : [...rest, { group, name }]
    // Urutannya mengikuti daftar, supaya pesanan yang sama dikenali sebagai satu baris.
    onValue(product.options.flatMap((x) => x.items.filter((i) => next.some((c) => c.group === x.name && c.name === i.name)).map((i) => ({ group: x.name, name: i.name }))))
  }
  return product.options.map((g) => (
    <div className="field" key={g.name} role="group" aria-label={g.name}>
      <b>{g.name} <small>{g.required ? 'wajib' : g.multi ? 'boleh beberapa' : 'boleh kosong'}</small></b>
      <div className="chips">
        {g.items.map((i) => (
          <button key={i.name} type="button" className="chip" aria-pressed={has(g.name, i.name)} onClick={() => toggle(g.name, i.name)}>
            {i.name}{i.price > 0 && ` +${num(i.price)}`}
          </button>
        ))}
      </div>
    </div>
  ))
}

export function OptionSheet({ product, onClose }: { product: Product; onClose: () => void }) {
  const [picked, setPicked] = useState(() => start(product))
  const [qty, setQty] = useState(1)
  const need = missing(product, picked)
  return (
    <Sheet title={product.name} onClose={onClose} foot={
      <div className="bar">
        <div className="stepper">
          <IconBtn icon="minus" label="Kurangi jumlah" disabled={qty <= 1} onClick={() => setQty(qty - 1)} />
          <b>{qty}</b>
          <IconBtn icon="plus" label="Tambah jumlah" onClick={() => setQty(qty + 1)} />
        </div>
        <Btn kind="main" wide disabled={!!need} onClick={() => {
          if (!useApp.getState().add(product, picked, qty)) return
          beep()
          onClose()
        }}>{need ? `Pilih ${need.name}` : `Tambah ${rp((product.now_price + extras(product, picked)) * qty)}`}</Btn>
      </div>
    }>
      <OptionGroups product={product} value={picked} onValue={setPicked} />
    </Sheet>
  )
}
