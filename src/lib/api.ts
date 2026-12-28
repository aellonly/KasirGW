import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core'
import type { AutoBackup } from './types'

/** Pengguna menutup layar PIN atau pemilih berkas. Bukan kesalahan, jadi tidak perlu pesan. */
export class Cancelled extends Error {}

let askPin: () => Promise<boolean> = async () => false
export const onLocked = (fn: typeof askPin) => {
  askPin = fn
}
/** Beberapa permintaan yang terkunci bersamaan cukup menunggu satu layar PIN. */
let asking: Promise<boolean> | null = null
const unlocked = () => (asking ??= askPin().finally(() => (asking = null)))

const tz = () => -new Date().getTimezoneOffset()

async function send(req: object): Promise<unknown> {
  if (isTauri()) return invoke('api', { req, tz: tz() })
  const r = await fetch('/core', { method: 'POST', body: JSON.stringify({ req, tz: tz() }) })
  const body = await r.json().catch(() => 'Server inti belum berjalan. Jalankan: npm run dev:core')
  if (!r.ok) throw body
  return body
}

/** Memanggil inti Rust. Jika aksi terkunci, PIN diminta lalu aksi diulang sekali. */
export async function api<T = null>(cmd: string, args?: object): Promise<T> {
  const req = args ? { cmd, args } : { cmd }
  try {
    return (await send(req)) as T
  } catch (e) {
    if (e !== 'TERKUNCI') throw new Error(String(e))
  }
  if (!(await unlocked())) throw new Cancelled()
  try {
    return (await send(req)) as T
  } catch (e) {
    throw new Error(String(e))
  }
}

async function native<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new Error('Fitur ini hanya tersedia di aplikasi yang terpasang')
  try {
    return await invoke<T>(cmd, args)
  } catch (e) {
    if (e === 'TERKUNCI') {
      if (await unlocked()) return native(cmd, args)
      throw new Cancelled()
    }
    if (e === 'BATAL') throw new Cancelled()
    throw new Error(String(e))
  }
}

const png64 = (c: HTMLCanvasElement) => c.toDataURL('image/png').split(',')[1]

export type Device = { name: string; address: string }

export const device = {
  /** `copies` nol: tanpa struk, misalnya hanya membuka laci. */
  print: (id: number, what: { copies?: number; kitchen?: boolean; openDrawer?: boolean }) =>
    native<null>('print_sale', { id, copies: 0, kitchen: false, openDrawer: false, ...what, tz: tz() }),
  printTest: () => native<null>('print_test'),
  printers: () => native<Device[]>('list_printers'),
  share: (text: string) => (isAndroid ? native<null>('share_text', { text }) : navigator.clipboard.writeText(text)),
  shareImage: (c: HTMLCanvasElement) => native<null>('share_image', { png: png64(c) }),
  saveImage: (name: string, c: HTMLCanvasElement) => native<null>('save_image', { name, png: png64(c) }),
  copyImage: (c: HTMLCanvasElement) =>
    navigator.clipboard.write([
      new ClipboardItem({ 'image/png': new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Gambar gagal dibuat'))), 'image/png')) }),
    ]),
  exportSales: (from: string, to: string) => native<null>('export_sales', { from, to, tz: tz() }),
  exportProducts: () => native<null>('export_products'),
  backup: () => native<null>('export_backup', { name: `kasirgw-${new Date().toISOString().slice(0, 10)}.kasir` }),
  restore: () => native<null>('import_backup'),
  autoBackup: () => (isTauri() ? native<boolean>('auto_backup', { tz: tz() }).catch(() => false) : false),
  autoBackups: () => native<AutoBackup[]>('auto_backups'),
  restoreAuto: (name: string) => native<null>('restore_auto', { name }),
  bars: (dark: boolean, system: boolean, color: string) => (isTauri() ? native<null>('set_bars', { dark, system, color }).catch(() => null) : null),
  keepAwake: (on: boolean) => native<null>('keep_awake', { on }),
  background: () => native<null>('to_background'),
}

export const isAndroid = isTauri() && /android/i.test(navigator.userAgent)
export const isDesktop = !/android|iphone|ipad/i.test(navigator.userAgent)

export const assetUrl = (key: string, ver: number) =>
  `${isTauri() ? convertFileSrc(key, 'foto') : `/asset/${key}`}?v=${ver}`

/** Mengecilkan gambar di HP sebelum disimpan, supaya database tetap ringan. */
export async function shrinkImage(file: File, max: number, quality: number): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error('Gambar tidak bisa dibuka. Coba JPG atau PNG')
  })
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  return c.toDataURL('image/webp', quality).split(',')[1]
}

/** Memindai satu barcode dengan kamera. Halaman dibuat tembus supaya kamera terlihat. */
export async function scanBarcode(): Promise<string> {
  const s = await import('@tauri-apps/plugin-barcode-scanner')
  let p = await s.checkPermissions()
  if (p !== 'granted') p = await s.requestPermissions()
  if (p !== 'granted') throw new Error('Izin kamera belum diberikan. Aktifkan lewat pengaturan HP')
  document.documentElement.classList.add('scanning')
  try {
    return (await s.scan({ windowed: true, formats: [] })).content
  } catch (e) {
    if (/cancel/i.test(String(e))) throw new Cancelled()
    throw new Error('Kamera tidak bisa dipakai. Tutup aplikasi kamera lain, lalu coba lagi')
  } finally {
    document.documentElement.classList.remove('scanning')
  }
}
export const cancelScan = async () => (await import('@tauri-apps/plugin-barcode-scanner')).cancel()
