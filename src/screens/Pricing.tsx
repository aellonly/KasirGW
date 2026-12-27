import { useState } from 'react'
import { dateText, num } from '../lib/format'
import type { OptionGroup, Promo, Tier } from '../lib/types'
import { Btn, Field, IconBtn, MoneyField, Sheet, Toggle } from '../ui'

type Props<T> = { value: T; onSave: (v: T) => void; onClose: () => void }
const Save = ({ onClick }: { onClick: () => void }) => <Btn kind="main" wide onClick={onClick}>Pakai</Btn>
const swap = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, k) => (k === i ? { ...x, ...patch } : x))

export const optionsText = (g: OptionGroup[]) => g.map((x) => x.name).join(', ') || 'Ukuran, rasa, atau topping'
export const tiersText = (t: Tier[]) => t.map((x) => `${num(x.qty)} ke atas ${num(x.price)}`).join(', ') || 'Lebih murah jika beli banyak'
export const promoText = (p: Promo) =>
  p.price === null ? 'Harga khusus pada tanggal tertentu' : [num(p.price), p.from && `dari ${dateText(p.from)}`, p.to && `sampai ${dateText(p.to)}`].filter(Boolean).join(' ')

export function OptionsEditor({ value, onSave, onClose }: Props<OptionGroup[]>) {
  const blank = (): OptionGroup => ({ name: '', required: true, multi: false, items: [{ name: '', price: 0 }] })
  const [groups, setGroups] = useState(value.length ? value : [blank()])
  const set = (i: number, patch: Partial<OptionGroup>) => setGroups(swap(groups, i, patch))
  return (
    <Sheet title="Varian dan tambahan" onClose={onClose} foot={<Save onClick={() => onSave(groups)} />}>
      <p>Kasir memilih ini saat produknya diketuk. Harga pilihan ditambahkan ke harga jual.</p>
      {groups.map((g, i) => (
        <section className="stack line-top" key={i}>
          <div className="with-btn">
            <Field label="Nama kelompok" value={g.name} maxLength={30} placeholder="Ukuran, Rasa, Topping" onChange={(e) => set(i, { name: e.target.value })} />
            <IconBtn icon="close" label={`Hapus kelompok ${g.name}`} onClick={() => setGroups(groups.filter((_, k) => k !== i))} />
          </div>
          {g.items.map((it, k) => (
            <div className="option-row" key={k}>
              <Field label="Pilihan" value={it.name} maxLength={30} placeholder="Besar" onChange={(e) => set(i, { items: swap(g.items, k, { name: e.target.value }) })} />
              <MoneyField label="Tambah harga" value={it.price} onValue={(price) => set(i, { items: swap(g.items, k, { price }) })} />
              <IconBtn icon="close" label={`Hapus pilihan ${it.name}`} onClick={() => set(i, { items: g.items.filter((_, x) => x !== k) })} />
            </div>
          ))}
          <Btn kind="text" style={{ justifySelf: 'start' }} onClick={() => set(i, { items: [...g.items, { name: '', price: 0 }] })}>+ Pilihan</Btn>
          <div>
            <Toggle label="Wajib dipilih" value={g.required} onValue={(required) => set(i, { required })} />
            <Toggle label="Boleh lebih dari satu" hint="Cocok untuk topping" value={g.multi} onValue={(multi) => set(i, { multi })} />
          </div>
        </section>
      ))}
      <Btn onClick={() => setGroups([...groups, blank()])}>Tambah kelompok</Btn>
    </Sheet>
  )
}

export function TiersEditor({ value, onSave, onClose, price }: Props<Tier[]> & { price: number }) {
  const [rows, setRows] = useState(value.length ? value : [{ qty: 0, price: 0 }])
  return (
    <Sheet title="Harga grosir" onClose={onClose} foot={<Save onClick={() => onSave(rows.filter((r) => r.qty || r.price))} />}>
      <p>Harga satuan biasa {num(price)}. Jika jumlahnya tercapai, semua barang memakai harga grosir.</p>
      {rows.map((r, i) => (
        <div className="option-row" key={i}>
          <MoneyField label="Beli minimal" prefix="" value={r.qty} onValue={(qty) => setRows(swap(rows, i, { qty }))} />
          <MoneyField label="Harga satuan" value={r.price} onValue={(v) => setRows(swap(rows, i, { price: v }))} />
          <IconBtn icon="close" label="Hapus baris" onClick={() => setRows(rows.filter((_, k) => k !== i))} />
        </div>
      ))}
      <Btn onClick={() => setRows([...rows, { qty: 0, price: 0 }])}>Tambah tingkat harga</Btn>
    </Sheet>
  )
}

export function PromoEditor({ value, onSave, onClose, price }: Props<Promo> & { price: number }) {
  const [p, setP] = useState(value)
  return (
    <Sheet title="Promo" onClose={onClose} foot={<Save onClick={() => onSave(p)} />}>
      <Toggle label="Pakai harga promo" value={p.price !== null} onValue={(on) => setP({ ...p, price: on ? price : null })} />
      {p.price !== null && (
        <>
          <MoneyField label="Harga promo" value={p.price} onValue={(v) => setP({ ...p, price: v })} hint={p.price < price ? `Lebih murah ${num(price - p.price)}` : 'Harus lebih rendah dari harga jual supaya berlaku'} />
          <div className="two">
            <Field label="Mulai" type="date" value={p.from ?? ''} onChange={(e) => setP({ ...p, from: e.target.value || null })} />
            <Field label="Berakhir" type="date" value={p.to ?? ''} onChange={(e) => setP({ ...p, to: e.target.value || null })} />
          </div>
          <small>Tanggal boleh kosong. Harga kembali normal sendiri setelah promonya berakhir.</small>
        </>
      )}
    </Sheet>
  )
}
