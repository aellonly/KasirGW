import { lazy, Suspense, useEffect, type CSSProperties } from 'react'
import { cancelScan, device, isAndroid } from './lib/api'
import { listenBack } from './lib/back'
import { applyTheme, useApp, type Tab } from './lib/store'
import { PinGate } from './screens/Pin'
import { Pos } from './screens/Pos'
import { Btn, Empty, Icon, Toast, type IconName } from './ui'

// Layar selain kasir dimuat saat dibuka, supaya aplikasi cepat siap berjualan.
const Setup = lazy(() => import('./screens/Setup'))
const History = lazy(() => import('./screens/History'))
const Products = lazy(() => import('./screens/Products'))
const Report = lazy(() => import('./screens/Report'))
const Settings = lazy(() => import('./screens/Settings'))

const tabs: [Tab, string][] = [
  ['pos', 'Kasir'],
  ['history', 'Riwayat'],
  ['products', 'Produk'],
  ['report', 'Laporan'],
  ['settings', 'Atur'],
]
const at = (t: Tab) => tabs.findIndex(([id]) => id === t)
const screens = { history: History, products: Products, report: Report, settings: Settings }

function Main() {
  const tab = useApp((s) => s.tab)
  const go = useApp((s) => s.go)
  const Screen = tab === 'pos' ? null : screens[tab]
  return (
    <div className="app">
      <main className={Screen ? 'screen' : undefined} style={Screen ? undefined : { minHeight: 0 }} key={tab}>
        {Screen ? (
          <Suspense>
            <Screen />
          </Suspense>
        ) : (
          <Pos />
        )}
      </main>
      <nav className="nav" aria-label="Menu utama" style={{ '--i': at(tab) } as CSSProperties}>
        <i className="puck" aria-hidden />
        {tabs.map(([id, text]) => (
          <button key={id} type="button" aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
            <Icon name={id as IconName} />
            <span>{text}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

export function App() {
  const { ready, failed, config, boot } = useApp()
  useEffect(() => {
    listenBack()
    void boot()
  }, [boot])
  useEffect(() => applyTheme(), [config])
  const awake = ready && config.keep_awake
  useEffect(() => {
    if (isAndroid) return void device.keepAwake(awake).catch(() => null)
    if (!awake || !navigator.wakeLock) return
    let lock: WakeLockSentinel | null = null
    let live = true
    // Kunci layar dilepas sistem setiap kali jendela disembunyikan.
    const ask = async () => {
      if (document.visibilityState !== 'visible') return
      const got = await navigator.wakeLock.request('screen').catch(() => null)
      if (live) lock = got
      else void got?.release()
    }
    void ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [awake])
  useEffect(() => {
    if (!ready) return
    // Ditunda sebentar supaya tidak mengganggu saat aplikasi baru dibuka.
    const first = setTimeout(device.autoBackup, 4_000)
    const next = setInterval(device.autoBackup, 3_600_000)
    return () => {
      clearTimeout(first)
      clearInterval(next)
    }
  }, [ready])
  useEffect(() => {
    // Menu klik kanan bawaan browser tidak berguna di aplikasi kasir, kecuali saat mengisi teks.
    const f = (e: Event) => {
      if (!(e.target as Element).closest('input, textarea, img')) e.preventDefault()
    }
    addEventListener('contextmenu', f)
    return () => removeEventListener('contextmenu', f)
  }, [])

  return (
    <>
      {failed ? (
        <div className="setup">
          <Empty title="Data belum terbuka" text={failed}>
            <Btn kind="main" onClick={boot}>Coba lagi</Btn>
          </Empty>
        </div>
      ) : ready ? (
        config.setup_done ? <Main /> : <Suspense><Setup /></Suspense>
      ) : null}
      <PinGate />
      <Toast />
      <div className="scan-ui">
        <div />
        <Btn kind="main" onClick={cancelScan}>Batal memindai</Btn>
      </div>
    </>
  )
}
