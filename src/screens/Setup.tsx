import { useState } from 'react'
import { api, device } from '../lib/api'
import { useApp } from '../lib/store'
import type { Config } from '../lib/types'
import { ActionBtn, Btn, Choice, Field, Label, Title } from '../ui'

const kinds = {
  shop: { name: 'Toko atau warung', text: 'Barang satuan, barcode, dan stok', set: { rounding: 100 } },
  food: { name: 'Kafe atau makanan', text: 'Pesanan meja, catatan, dan pajak daerah', set: { tax_name: 'PB1', tax_bp: 1000 } },
  service: { name: 'Jasa', text: 'Laundry, salon, bengkel, dan sejenisnya', set: {} },
} satisfies Record<string, { name: string; text: string; set: Partial<Config> }>

export default function Setup() {
  const { config, saveConfig, reload, boot, say } = useApp()
  const [step, setStep] = useState(0)
  const [name, setName] = useState(config.store_name)
  const [kind, setKind] = useState<keyof typeof kinds>('shop')
  const [tax, setTax] = useState<'none' | 'add' | 'in'>('none')

  const finish = async (sample: boolean) => {
    if (sample) await api('sample_products')
    await reload()
    await saveConfig({
      ...kinds[kind].set,
      store_name: name,
      tax_enabled: tax !== 'none',
      tax_inclusive: tax === 'in',
      setup_done: true,
    })
  }

  return (
    <div className="setup" key={step}>
      {step === 0 && (
        <>
          <Title>
            Siap{' '}
            <span className="stroke">
              jualan
              <svg viewBox="0 0 250 30" preserveAspectRatio="none" aria-hidden>
                <path fill="var(--red)" d="M0 21Q103 -9 245 10Q255 13 241 16Q114 10 7 29Z" />
              </svg>
            </span>
          </Title>
          <Field label="Nama usaha" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} hint="Tampil di bagian atas struk." />
          <Btn kind="main" wide disabled={!name.trim()} onClick={() => setStep(1)}>Lanjut</Btn>
          <ActionBtn kind="text" run={async () => { await device.restore(); await boot(); say('Cadangan dipulihkan') }}>Sudah punya cadangan? Pulihkan</ActionBtn>
        </>
      )}
      {step === 1 && (
        <>
          <Label>Langkah 2 dari 3</Label>
          <Title>Jenis usahanya</Title>
          <div className="pick" role="radiogroup" aria-label="Jenis usaha">
            {Object.entries(kinds).map(([k, v]) => (
              <button key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k as keyof typeof kinds)}>
                <span><b>{v.name}</b><small>{v.text}</small></span>
              </button>
            ))}
          </div>
          <div className="btns">
            <Btn onClick={() => setStep(0)}>Kembali</Btn>
            <Btn kind="main" onClick={() => setStep(2)}>Lanjut</Btn>
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <Label>Langkah 3 dari 3</Label>
          <Title>Pakai pajak</Title>
          <div className="stack">
            <Choice label="Pajak" value={tax} onValue={setTax} options={[['none', 'Tanpa pajak'], ['add', 'Ditambahkan ke harga'], ['in', 'Sudah termasuk harga']]} />
            <small>Semua pilihan ini bisa diubah kapan saja di menu Atur.</small>
          </div>
          <div className="stack">
            <ActionBtn kind="main" wide run={() => finish(false)}>Mulai pakai</ActionBtn>
            <ActionBtn wide run={() => finish(true)}>Coba dengan produk contoh</ActionBtn>
            <Btn kind="text" onClick={() => setStep(1)}>Kembali</Btn>
          </div>
        </>
      )}
    </div>
  )
}
