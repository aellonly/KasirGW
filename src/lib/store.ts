import { create } from 'zustand'
import { palettes } from '../palettes'
import { api, Cancelled, device, isAndroid } from './api'
import type { Boot, Cart, CartLine, Category, Config, Product, Sale, Shift, Totals } from './types'

export type Tab = 'pos' | 'history' | 'products' | 'report' | 'settings'

const emptyCart = (): Cart => ({ lines: [], discount_kind: 'amount', discount_value: 0, customer: '', note: '' })
const CART = 'kasir.cart'
const CASHIER = 'kasir.cashier'

const savedCart = (): Cart => {
  try {
    const c: Cart = { ...emptyCart(), ...JSON.parse(localStorage.getItem(CART) || '{}') }
    // Isi yang rusak dibuang, supaya aplikasi tidak gagal setiap kali dibuka.
    const ok = (l: CartLine) => typeof l?.name === 'string' && [l.price, l.qty, l.discount].every(Number.isSafeInteger)
    return { ...c, lines: c.lines.filter(ok) }
  } catch {
    return emptyCart()
  }
}

type State = {
  ready: boolean
  failed: string
  config: Config
  hasPin: boolean
  qrisVer: number
  shift: Shift | null
  products: Product[]
  categories: Category[]
  tab: Tab
  cashier: string
  cart: Cart
  totals: Totals | null
  toast: { text: string; bad: boolean; id: number; undo?: () => void } | null

  boot: () => Promise<void>
  reload: () => Promise<void>
  go: (tab: Tab) => void
  saveConfig: (patch: Partial<Config>) => Promise<void>
  setCashier: (name: string) => void
  add: (p: Product) => void
  /** Mengurangi satu, langsung dari kartu produk. */
  less: (productId: number) => void
  addLine: (l: CartLine) => void
  setLine: (i: number, patch: Partial<CartLine>) => void
  setCart: (patch: Partial<Cart>) => void
  clear: () => void
  say: (text: string, bad?: boolean, undo?: () => void) => void
}

export const useApp = create<State>((set, get) => ({
  ready: false,
  failed: '',
  config: null as unknown as Config,
  hasPin: false,
  qrisVer: 0,
  shift: null,
  products: [],
  categories: [],
  tab: 'pos',
  cashier: localStorage.getItem(CASHIER) || '',
  cart: savedCart(),
  totals: null,
  toast: null,

  boot: async () => {
    try {
      const b = await api<Boot>('boot')
      // Kasir yang sudah dihapus dari pengaturan tidak boleh tetap tercatat di struk.
      if (b.config.cashiers.length && !b.config.cashiers.includes(get().cashier)) get().setCashier('')
      set({ config: b.config, hasPin: b.has_pin, qrisVer: b.qris_ver, shift: b.shift })
      await get().reload()
      set({ ready: true, failed: '' })
    } catch (e) {
      set({ failed: (e as Error).message })
    }
  },
  reload: async () => {
    const c = await api<{ products: Product[]; categories: Category[] }>('catalog')
    set(c)
    // Harga dan nama di keranjang mengikuti data terbaru, produk terhapus dikeluarkan.
    const byId = new Map(c.products.map((p) => [p.id, p]))
    const lines = get().cart.lines.flatMap((l) => {
      if (l.product_id === null) return [l]
      const p = byId.get(l.product_id)
      return p ? [{ ...l, name: p.name, price: p.price }] : []
    })
    get().setCart({ lines })
  },
  go: (tab) => set({ tab }),
  saveConfig: async (patch) => {
    const config = await api<Config>('save_config', { config: { ...get().config, ...patch } })
    set({ config })
    if (config.cashiers.length && !config.cashiers.includes(get().cashier)) get().setCashier('')
    get().setCart({})
  },
  setCashier: (cashier) => {
    localStorage.setItem(CASHIER, cashier)
    set({ cashier })
  },
  add: (p) => {
    const { cart, config, say } = get()
    const i = cart.lines.findIndex((l) => l.product_id === p.id)
    const qty = (cart.lines[i]?.qty ?? 0) + 1
    if (p.stock !== null && qty > p.stock && !config.allow_negative_stock)
      return say(p.stock > 0 ? `Stok ${p.name} tinggal ${p.stock}` : `Stok ${p.name} habis`, true)
    if (i >= 0) get().setLine(i, { qty })
    else get().addLine({ product_id: p.id, name: p.name, price: p.price, qty: 1, discount: 0, note: '' })
  },
  less: (id) => {
    const { cart, setLine } = get()
    const i = cart.lines.findIndex((l) => l.product_id === id)
    if (i >= 0) setLine(i, { qty: cart.lines[i].qty - 1 })
  },
  addLine: (l) => get().setCart({ lines: [...get().cart.lines, l] }),
  setLine: (i, patch) =>
    get().setCart({
      lines: get()
        .cart.lines.map((l, k) => (k === i ? { ...l, ...patch } : l))
        .filter((l) => l.qty > 0),
    }),
  setCart: (patch) => {
    const cart = { ...get().cart, ...patch }
    localStorage.setItem(CART, JSON.stringify(cart))
    // totals dikosongkan sampai hitungan baru datang, supaya tombol bayar tidak memakai angka lama.
    set({ cart, totals: null })
    if (!cart.lines.length) return
    api<Totals>('quote', { cart })
      .then((totals) => get().cart === cart && set({ totals }))
      .catch((e) => get().say(e.message, true))
  },
  clear: () => get().setCart(emptyCart()),
  say: (text, bad = false, undo) => set({ toast: { text, bad, undo, id: Date.now() } }),
}))

/** Menjalankan aksi dan menampilkan pesan yang bisa dimengerti jika gagal. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn()
  } catch (e) {
    if (!(e instanceof Cancelled)) useApp.getState().say((e as Error).message, true)
    return undefined
  }
}

/** Berbagi teks di HP, atau menyalinnya di komputer. */
export async function shareText(text: string, copied: string) {
  await device.share(text)
  if (!isAndroid) useApp.getState().say(copied)
}

/** Mengisi keranjang dengan pesanan dari transaksi lama, memakai harga sekarang. */
export async function sellAgain(id: number) {
  const { cart, setCart, reload, go, say } = useApp.getState()
  const sale = await api<Sale>('sale', { id })
  // Pesanan yang sedang dibuat tidak boleh hilang tertimpa.
  if (cart.lines.length) await api('hold', { label: cart.customer || 'Pesanan sebelumnya', cart })
  setCart({ ...emptyCart(), customer: sale.customer, lines: sale.lines.map(({ product_id, name, price, qty, discount, note }) => ({ product_id, name, price, qty, discount, note })) })
  await reload()
  const left = useApp.getState().cart.lines.length
  if (!left) return say('Semua produknya sudah tidak dijual', true)
  go('pos')
  say(left < sale.lines.length ? 'Sebagian produk sudah tidak dijual' : cart.lines.length ? 'Pesanan tadi disimpan, pesanan lama dimuat' : 'Pesanan dimuat lagi')
}

const media = matchMedia('(prefers-color-scheme: dark)')
const LOOK = 'kasir.tampilan'
type Look = { theme: Config['theme']; palette: string }
const lastLook = (): Look => {
  try {
    return { theme: 'system', palette: 'kasir', ...JSON.parse(localStorage.getItem(LOOK) || '{}') }
  } catch {
    return { theme: 'system', palette: 'kasir' }
  }
}
let applied = ''
/** `preview` dipakai saat tema dicoba sebelum disimpan. */
export function applyTheme(preview?: Look) {
  // Sebelum data terbuka, tema terakhir dipakai supaya layar tidak berkedip.
  const config = useApp.getState().config as Config | null
  const { theme: t, palette } = preview ?? config ?? lastLook()
  const p = palettes.find((x) => x.id === palette) ?? palettes[0]
  if (!preview && config) localStorage.setItem(LOOK, JSON.stringify({ theme: t, palette }))
  const dark = t === 'dark' || (t === 'system' && media.matches)
  const key = `${t}${dark}${p.id}`
  if (applied === key) return
  applied = key
  document.documentElement.dataset.palette = p.id
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  void device.bars(dark, t === 'system', dark ? p.dark : p.light)
}
media.addEventListener('change', () => applyTheme())
applyTheme()
