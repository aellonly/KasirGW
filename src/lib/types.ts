export type Method = { id: string; name: string; kind: 'cash' | 'qris' | 'debt' | 'other'; enabled: boolean }

export type Printer = {
  kind: 'none' | 'bluetooth' | 'windows' | 'network'
  address: string
  name: string
  paper: number
  auto_print: boolean
  cut: boolean
  open_drawer: boolean
  copies: number
  kitchen: boolean
  large_total: boolean
}

export type SavedDiscount = { name: string; kind: 'amount' | 'percent'; value: number; min: number }

export type Config = {
  setup_done: boolean
  store_name: string
  store_address: string
  store_phone: string
  tax_enabled: boolean
  tax_name: string
  tax_bp: number
  tax_inclusive: boolean
  service_bp: number
  rounding: number
  methods: Method[]
  cashiers: string[]
  receipt_header: string
  receipt_footer: string
  invoice_prefix: string
  queue_numbers: boolean
  points_per: number
  point_value: number
  printer: Printer
  require_shift: boolean
  allow_negative_stock: boolean
  theme: 'light' | 'dark' | 'system'
  palette: string
  sound: boolean
  daily_target: number
  product_sort: 'name' | 'sold' | 'price'
  show_photos: boolean
  product_view: 'grid' | 'big' | 'list'
  hide_empty: boolean
  text_size: number
  calm: boolean
  keep_awake: boolean
  vibrate: boolean
  order_types: string[]
  quick_notes: string[]
  discounts: SavedDiscount[]
  require_customer: boolean
  require_cashier: boolean
  lock_minutes: number
  staff_void: boolean
  staff_discount_bp: number
  receipt_cashier: boolean
  receipt_savings: boolean
}

export type OptionGroup = { name: string; required: boolean; multi: boolean; items: { name: string; price: number }[] }
export type Choice = { group: string; name: string }
export type Tier = { qty: number; price: number }
export type Promo = { price: number | null; from: string | null; to: string | null }

export type Product = {
  id: number
  name: string
  price: number
  cost: number | null
  category_id: number | null
  barcode: string | null
  unit: string
  stock: number | null
  min_stock: number
  favorite: boolean
  photo_ver: number
  options: OptionGroup[]
  tiers: Tier[]
  promo: Promo
  /** Harga hari ini, setelah promo. */
  now_price: number
  hidden: boolean
  expires: string | null
}

export type Category = { id: number; name: string }

export type CartLine = {
  product_id: number | null
  name: string
  price: number
  qty: number
  discount: number
  note: string
  /** Kosong pada pesanan yang disimpan sebelum versi 2. */
  choices?: Choice[]
}

export type Cart = {
  lines: CartLine[]
  discount_kind: 'amount' | 'percent'
  discount_value: number
  /** Nama diskon tersimpan, atau kosong jika diketik sendiri. */
  discount_name: string
  order_type: string
  points: number
  customer: string
  note: string
}

export type Totals = {
  items: number
  subtotal: number
  discount: number
  points_used: number
  points_value: number
  prices: number[]
  service: number
  tax: number
  total: number
  cash_rounding: number
  cash_total: number
}

export type Sale = {
  id: number
  no: string
  at: number
  time: string
  cashier: string
  customer: string
  note: string
  items: number
  discount: number
  order_type: string
  discount_name: string
  total: number
  method: string
  method_kind: string
  paid: number
  change: number
  void_at: number | null
  void_reason: string
  split_cash: number
  main_method: string
  points_earned: number
  points_used: number
  points_value: number
  queue: number
  /** Kosong di daftar, terisi saat satu transaksi dibuka. */
  lines: { product_id: number | null; name: string; price: number; qty: number; discount: number; note: string; choices: Choice[] }[]
}

export type Customer = { name: string; phone: string; note: string; visits: number; total: number; last: number; points: number; balance: number }
export type AutoBackup = { name: string; at: number; size: number }
export type PriceChange = { name: string; old: number; new: number }
export type Debt = { customer: string; balance: number; at: number }
export type DebtEntry = { sale_id: number | null; payment_id: number | null; label: string; amount: number; at: number }
export type Expense = { id: number; day: string; amount: number; category: string; note: string; from_drawer: boolean }

export type Held = { id: number; label: string; at: number; cart: Cart }

export type Shift = {
  id: number
  cashier: string
  opened_at: number
  opening_cash: number
  closed_at: number | null
  counted_cash: number | null
  expected_cash: number
  cash_sales: number
  other_sales: number
  sales_count: number
  note: string
  moves: { amount: number; note: string; at: number }[]
}

export type Report = {
  total: number
  net: number
  profit: number
  tax: number
  service: number
  discount: number
  count: number
  items: number
  void_count: number
  series: { key: string; total: number }[]
  methods: { name: string; qty: number; total: number }[]
  products: { name: string; qty: number; total: number; profit: number }[]
  categories: { name: string; qty: number; total: number }[]
  unsold: string[]
  order_types: { name: string; qty: number; total: number }[]
  customers: { name: string; qty: number; total: number }[]
  cashiers: { name: string; qty: number; total: number }[]
  debt: number
  debt_paid: number
  expenses: number
  previous: number
  cash_in: number
  cash_out: number
  moves: Shift['moves']
}

export type CalendarData = { days: { day: string; total: number; profit: number; count: number }[]; first: string | null }

export type ImportResult = { added: number; updated: number; skipped: string[] }
export type StockMove = { delta: number; after: number; reason: string; at: number }
export type Boot = { config: Config; has_pin: boolean; unlocked: boolean; qris_ver: number; logo_ver: number; shift: Shift | null }
