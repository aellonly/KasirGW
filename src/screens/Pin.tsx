import { useCallback, useEffect, useRef, useState } from 'react'
import { api, onLocked } from '../lib/api'
import { shake } from '../lib/motion'
import { attempt, useApp } from '../lib/store'
import { ActionBtn, Keypad, Sheet } from '../ui'

const Dots = ({ n }: { n: number }) => (
  <div className="pin-dots" role="status" aria-label={`${n} angka terisi`}>
    {Array.from({ length: Math.max(4, n) }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}
  </div>
)
const press = (pin: string, k: string) => (k === 'back' ? pin.slice(0, -1) : (pin + k).slice(0, 8))

/** Muncul saat aksi pemilik dijalankan dalam keadaan terkunci. */
export function PinGate() {
  const [open, setOpen] = useState(false)
  const [pin, setPin] = useState('')
  const done = useRef<(ok: boolean) => void>(() => {})
  useEffect(() => {
    onLocked(() => new Promise((resolve) => {
      done.current(false)
      done.current = resolve
      setPin('')
      setOpen(true)
    }))
  }, [])
  const finish = useCallback((ok: boolean) => {
    setOpen(false)
    done.current(ok)
    done.current = () => {}
  }, [])
  if (!open) return null
  return (
    <Sheet
      title="PIN pemilik"
      size="small"
      onClose={() => finish(false)}
      foot={
        <ActionBtn
          kind="main"
          wide
          disabled={pin.length < 4}
          run={async () => {
            try {
              await api('unlock', { pin })
            } catch (e) {
              setPin('')
              shake('.pin-dots')
              throw e
            }
            finish(true)
            void attempt(useApp.getState().reload)
          }}
        >
          Buka
        </ActionBtn>
      }
    >
      <Dots n={pin.length} />
      <Keypad onKey={(k) => setPin((p) => press(p, k))} />
    </Sheet>
  )
}

export function NewPin({ onClose }: { onClose: () => void }) {
  const [first, setFirst] = useState('')
  const [pin, setPin] = useState('')
  const say = useApp((s) => s.say)
  return (
    <Sheet
      title={first ? 'Ulangi PIN' : 'PIN baru'}
      size="small"
      onClose={onClose}
      foot={
        <ActionBtn
          kind="main"
          wide
          disabled={pin.length < 4}
          run={async () => {
            if (!first) {
              setFirst(pin)
              return setPin('')
            }
            if (first !== pin) {
              setFirst('')
              setPin('')
              shake('.pin-dots')
              throw new Error('PIN tidak sama. Mulai lagi')
            }
            await api('set_pin', { pin })
            useApp.setState({ hasPin: true })
            say('PIN dipasang')
            onClose()
          }}
        >
          {first ? 'Pasang PIN' : 'Lanjut'}
        </ActionBtn>
      }
    >
      <p>{first ? 'Masukkan sekali lagi.' : 'Pilih 4 sampai 8 angka. Catat di tempat aman, karena PIN yang lupa tidak bisa dipulihkan.'}</p>
      <Dots n={pin.length} />
      <Keypad onKey={(k) => setPin((p) => press(p, k))} />
    </Sheet>
  )
}
