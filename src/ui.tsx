import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react'
import { isDesktop } from './lib/api'
import { useBack } from './lib/back'
import { num } from './lib/format'
import { count, leave } from './lib/motion'
import { attempt, useApp } from './lib/store'

const paths = {
  pos: 'M4 9h16l-1.5 11h-13zM8 9V7a4 4 0 0 1 8 0v2',
  history: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  products: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  report: 'M5 20V11M12 20V4M19 20v-6',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21',
  scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8v8M12 8v8M16 8v8',
  close: 'M5 5l14 14M19 5 5 19',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  next: 'M9 5l7 7-7 7',
  prev: 'M15 5l-7 7 7 7',
  back: 'M21 5H9l-6 7 6 7h12zM12 9.5l5 5M17 9.5l-5 5',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',
  drawer: 'M4 4h16v16H4zM4 12h16M10 16h4',
  check: 'M4 12.5l5.5 5.5L20 7',
}
export type IconName = keyof typeof paths
export const Icon = ({ name, size = 22 }: { name: IconName; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={paths[name]} pathLength={1} />
  </svg>
)

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'line' | 'danger' | 'text'; wide?: boolean }
export const Btn = ({ kind = 'line', wide, className = '', ...p }: BtnProps) => (
  <button type="button" {...p} className={`btn ${kind} ${wide ? 'wide' : ''} ${className}`} />
)

/** Tombol untuk aksi yang butuh waktu. Tidak bisa ditekan dua kali. */
export function ActionBtn({ run, ...p }: BtnProps & { run: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Btn
      {...p}
      disabled={busy || p.disabled}
      aria-busy={busy}
      onClick={async () => {
        setBusy(true)
        await attempt(run)
        setBusy(false)
      }}
    />
  )
}

export const IconBtn = ({ icon, label, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) => (
  <button type="button" aria-label={label} title={label} {...p} className={`icon-btn ${p.className ?? ''}`}>
    <Icon name={icon} />
  </button>
)

export const Title = ({ children, as: As = 'h1' }: { children: ReactNode; as?: 'h1' | 'h2' }) => (
  <As className="title">
    {children}
    <span className="dot">.</span>
  </As>
)

/** Angka yang bergerak ke nilai baru. Saat dihitung ulang, nilai terakhir tetap tampil. */
export function Roll({ value, text }: { value: number | undefined; text: (v: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const last = useRef(value)
  const shown = value ?? last.current
  useLayoutEffect(() => {
    const from = last.current
    last.current = shown
    if (ref.current && from !== undefined && shown !== undefined) return count(ref.current, from, shown, text)
  }, [shown, text])
  return <span ref={ref} className="num">{shown === undefined ? '…' : text(shown)}</span>
}

export const Label = ({ children }: { children: ReactNode }) => <p className="label">{children}</p>

export function Sheet({ title, onClose, children, foot, size = '' }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; size?: '' | 'large' | 'small' }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useBack(true, onClose)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    const first = d.querySelector<HTMLElement>('[data-focus]')
    if (first && isDesktop) {
      first.focus()
      if (first instanceof HTMLInputElement) first.select()
    }
    return () => {
      leave(d)
      d.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`sheet ${size}`}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-in">
        <header className="sheet-head">
          <h2 id={id} className="title">
            {title}
            <span className="dot">.</span>
          </h2>
          <IconBtn icon="close" label="Tutup" onClick={onClose} />
        </header>
        <div className="sheet-body">{children}</div>
        {foot && <footer className="sheet-foot">{foot}</footer>}
      </div>
    </dialog>
  )
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} autoComplete="off" {...p} aria-describedby={hint ? `${id}h` : undefined} />
      {hint && <small id={`${id}h`}>{hint}</small>}
    </div>
  )
}

export function MoneyField({ label, value, onValue, prefix = 'Rp', hint, focus }: { focus?: boolean; label: string; value: number; onValue: (v: number) => void; prefix?: string; hint?: string }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="affix">
        {prefix && <span>{prefix}</span>}
        <input
          id={id}
          inputMode="numeric"
          data-focus={focus || undefined}
          autoComplete="off"
          placeholder="0"
          value={value ? num(value) : ''}
          onChange={(e) => onValue(Number(e.target.value.replace(/\D/g, '').slice(0, 10)))}
        />
      </div>
      {hint && <small>{hint}</small>}
    </div>
  )
}

/** Persen dengan koma, disimpan sebagai persen dikali 100. */
export function PercentField({ label, value, onValue }: { label: string; value: number; onValue: (bp: number) => void }) {
  const [text, setText] = useState(value ? String(value / 100).replace('.', ',') : '')
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="affix">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={text}
          onChange={(e) => {
            const t = e.target.value.replace(/[^\d.,]/g, '').slice(0, 6)
            setText(t)
            onValue(Math.min(10000, Math.round((parseFloat(t.replace(',', '.')) || 0) * 100)))
          }}
        />
        <span>%</span>
      </div>
    </div>
  )
}

export const Toggle = ({ label, hint, value, onValue }: { label: string; hint?: string; value: boolean; onValue: (v: boolean) => void }) => (
  <label className="toggle">
    <span>
      <b>{label}</b>
      {hint && <small>{hint}</small>}
    </span>
    <input type="checkbox" role="switch" checked={value} onChange={(e) => onValue(e.target.checked)} />
  </label>
)

export function Choice<T extends string | number>({ label, options, value, onValue }: { label: string; options: [T, string][]; value: T; onValue: (v: T) => void }) {
  return (
    <div className="chips" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className="chip" onClick={() => onValue(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** Jenis pesanan, misalnya makan di tempat. Tidak tampil jika tidak dipakai. */
export function OrderType() {
  const { config, cart, mark } = useApp()
  const all = config.order_types
  if (!all.length) return null
  return <Choice label="Jenis pesanan" value={all.includes(cart.order_type) ? cart.order_type : all[0]} onValue={(order_type) => mark({ order_type })} options={all.map((t) => [t, t])} />
}

export const Row = ({ title, sub, right, onClick, dim }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; dim?: boolean }) => {
  const inner = (
    <>
      <span className="row-main">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {right !== undefined && <span className="row-right">{right}</span>}
      {onClick && <Icon name="next" size={18} />}
    </>
  )
  const cls = `row ${dim ? 'dim' : ''}`
  return onClick ? <button type="button" className={cls} onClick={onClick}>{inner}</button> : <div className={cls}>{inner}</div>
}

export const Empty = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="empty">
    <Title as="h2">{title}</Title>
    <p>{text}</p>
    {children}
  </div>
)

export function Confirm({ title, text, action, onYes, onClose }: { title: string; text: string; action: string; onYes: () => Promise<unknown>; onClose: () => void }) {
  return (
    <Sheet title={title} onClose={onClose} size="small" foot={<ActionBtn kind="danger" wide run={onYes}>{action}</ActionBtn>}>
      <p>{text}</p>
    </Sheet>
  )
}

export function Keypad({ onKey, extra }: { onKey: (k: string) => void; extra?: string }) {
  const ref = useRef(onKey)
  ref.current = onKey
  const pad = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      // Angka yang diketik di kolom lain bukan untuk keypad.
      if (e.target instanceof HTMLInputElement) return
      if (/^\d$/.test(e.key)) ref.current(e.key)
      else if (e.key === 'Backspace') ref.current('back')
      else if (e.key === 'Enter') {
        // Tombol utama sempat nonaktif saat angka diketik, jadi fokusnya tidak bisa diandalkan.
        e.preventDefault()
        if (!e.repeat) pad.current?.closest('dialog')?.querySelector<HTMLElement>('.sheet-foot .btn.main')?.click()
      }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [])
  return (
    <div className="keypad" ref={pad}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', extra ?? "", "0", "back"].map((k) =>
        k ? (
          <button key={k} type="button" onClick={() => onKey(k)} aria-label={k === 'back' ? 'Hapus angka' : k}>
            {k === 'back' ? <Icon name="back" /> : k}
          </button>
        ) : (
          <span key="kosong" />
        ),
      )}
    </div>
  )
}

export function Toast() {
  const toast = useApp((s) => s.toast)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!toast || !el) return
    // Popover menempatkan pesan di atas dialog yang sedang terbuka.
    el.hidePopover?.()
    el.showPopover?.()
    const t = setTimeout(() => el.hidePopover?.(), toast.undo ? 6000 : toast.bad ? 4500 : 2500)
    return () => clearTimeout(t)
  }, [toast])
  return (
    <div ref={ref} popover="manual" className={`toast ${toast?.bad ? 'bad' : ''}`} role={toast?.bad ? 'alert' : 'status'}>
      {toast?.text}
      {toast?.undo && <button type="button" onClick={() => { toast.undo!(); ref.current?.hidePopover?.() }}>Urungkan</button>}
    </div>
  )
}
