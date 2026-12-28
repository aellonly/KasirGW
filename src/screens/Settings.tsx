import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, assetUrl, device, isAndroid, isDesktop, shrinkImage, type Device } from '../lib/api'
import { changelog, hasNews, newsSeen } from '../changelog'
import { clock, dateText, pct, rp } from '../lib/format'
import { palettes } from '../palettes'
import { applyTheme, attempt, useApp } from '../lib/store'
import type { AutoBackup, Config, Method, SavedDiscount } from '../lib/types'
import { ActionBtn, Btn, Choice, Confirm, Field, Icon, IconBtn, MoneyField, PercentField, Row, Sheet, Title, Toggle } from '../ui'
import { NewPin } from './Pin'

type Key = 'order' | 'discount' | 'access' | 'sell' | 'store' | 'points' | 'tax' | 'pay' | 'receipt' | 'printer' | 'staff' | 'pin' | 'look' | 'data' | 'news' | 'about'
const BACKUP = 'kasir.cadangan'
const backupAt = () => Number(localStorage.getItem(BACKUP)) || 0

type Edit = { c: Config; set: (p: Partial<Config>) => void }

export default function Settings() {
  const { config: c, hasPin, go } = useApp()
  const [open, setOpen] = useState<Key | null>(null)
  const saved = backupAt()
  const late = Date.now() - saved > 7 * 86_400_000
  const list: [string, [Key, string, string, string?][]][] = [
    ['Usaha', [
      ['store', 'Profil usaha', c.store_name],
      ['tax', 'Pajak dan layanan', [c.tax_enabled ? `${c.tax_name} ${pct(c.tax_bp)}` : 'Tanpa pajak', c.service_bp ? `Layanan ${pct(c.service_bp)}` : ''].filter(Boolean).join(', ')],
      ['pay', 'Cara bayar', c.methods.filter((m) => m.enabled).map((m) => m.name).join(', ')],
      ['order', 'Pesanan', c.order_types.join(', ') || 'Jenis pesanan dan catatan cepat'],
      ['discount', 'Diskon tersimpan', c.discounts.map((d) => d.name).join(', ') || 'Belum ada'],
      ['points', 'Poin pelanggan', c.points_per ? `1 poin tiap ${rp(c.points_per)}` : 'Tidak dipakai'],
      ['staff', 'Kasir, kas, dan stok', c.cashiers.join(', ') || 'Satu kasir'],
    ]],
    ['Struk', [
      ['receipt', 'Isi struk', c.receipt_footer.split('\n')[0] || 'Tanpa penutup'],
      ['printer', 'Printer', c.printer.kind === 'none' ? 'Belum diatur' : c.printer.name || c.printer.address],
    ]],
    ['Aplikasi', [
      ['pin', 'PIN pemilik', hasPin ? 'Aktif' : 'Tidak aktif'],
      ['access', 'Akses kasir', hasPin ? [c.staff_discount_bp < 10_000 ? `Diskon sampai ${pct(c.staff_discount_bp)}` : 'Diskon bebas', c.staff_void ? 'boleh membatalkan' : ''].filter(Boolean).join(', ') : 'Berlaku setelah PIN dipasang'],
      ['sell', 'Layar kasir', { grid: 'Kartu', big: 'Kartu besar', list: 'Daftar' }[c.product_view]],
      ['look', 'Tampilan', `${palettes.find((p) => p.id === c.palette)?.name ?? palettes[0].name}, ${{ light: 'terang', dark: 'gelap', system: 'ikut perangkat' }[c.theme]}`],
      ['data', 'Cadangan dan data', saved ? `Cadangan terakhir ${dateText(saved)}` : 'Belum pernah dicadangkan', late ? 'Perlu' : undefined],
      ['news', 'Yang baru', `Pembaruan versi ${changelog[0].version}`, hasNews() ? 'Baru' : undefined],
      ['about', 'Tentang aplikasi', `KasirGW ${__VERSI__}`],
    ]],
  ]
  const close = () => setOpen(null)
  return (
    <div className="page">
      <div className="page-head">
        <Title>Atur</Title>
        {hasPin && <ActionBtn run={async () => { await api('lock'); await useApp.getState().reload(); useApp.getState().say('Terkunci'); go('pos') }}>Kunci sekarang</ActionBtn>}
      </div>
      {list.map(([title, rows]) => (
        <section className="section" key={title}>
          <h2>{title}</h2>
          <div className="list">{rows.map(([k, t, s, tag]) => <Row key={k} title={t} sub={s} right={tag && <span className="tag">{tag}</span>} onClick={() => setOpen(k)} />)}</div>
        </section>
      ))}
      {open === 'store' && <Form title="Profil usaha" onClose={close}>{Store}</Form>}
      {open === 'tax' && <Form title="Pajak dan layanan" onClose={close}>{Tax}</Form>}
      {open === 'pay' && <Form title="Cara bayar" onClose={close}>{(e) => <Payment {...e} />}</Form>}
      {open === 'receipt' && <Form title="Isi struk" onClose={close}>{(e) => <Receipt {...e} />}</Form>}
      {open === 'order' && <Form title="Pesanan" onClose={close}>{Order}</Form>}
      {open === 'discount' && <Form title="Diskon tersimpan" onClose={close}>{(e) => <Discounts {...e} />}</Form>}
      {open === 'access' && <Form title="Akses kasir" onClose={close}>{Access}</Form>}
      {open === 'sell' && <Form title="Layar kasir" onClose={close}>{Sell}</Form>}
      {open === 'points' && <Form title="Poin pelanggan" onClose={close}>{Points}</Form>}
      {open === 'printer' && <Form title="Printer" onClose={close}>{(e) => <PrinterForm {...e} />}</Form>}
      {open === 'staff' && <Form title="Kasir, kas, dan stok" onClose={close}>{(e) => <Staff {...e} />}</Form>}
      {open === 'look' && <Form title="Tampilan" onClose={close}>{(e) => <Look {...e} />}</Form>}
      {open === 'pin' && <Pin onClose={close} />}
      {open === 'data' && <DataSheet onClose={close} />}
      {open === 'news' && <News onClose={close} />}
      {open === 'about' && <About onClose={close} />}
    </div>
  )
}

function Form({ title, onClose, children }: { title: string; onClose: () => void; children: (e: Edit) => ReactNode }) {
  const { config, saveConfig, say } = useApp()
  const [draft, setDraft] = useState(config)
  return (
    <Sheet title={title} onClose={onClose} foot={
      <ActionBtn kind="main" wide run={async () => { await saveConfig(draft); say('Pengaturan disimpan'); onClose() }}>Simpan pengaturan</ActionBtn>
    }>
      {children({ c: draft, set: (p) => setDraft((d) => ({ ...d, ...p })) })}
    </Sheet>
  )
}

const Area = ({ label, value, onValue, hint }: { label: string; value: string; onValue: (v: string) => void; hint?: string }) => (
  <label className="field" style={{ fontWeight: 700 }}>
    {label}
    <textarea rows={3} maxLength={240} value={value} style={{ fontWeight: 500 }} onChange={(e) => onValue(e.target.value)} />
    {hint && <small>{hint}</small>}
  </label>
)

const Store = ({ c, set }: Edit) => (
  <>
    <Field label="Nama usaha" value={c.store_name} maxLength={60} onChange={(e) => set({ store_name: e.target.value })} />
    <Area label="Alamat" value={c.store_address} onValue={(store_address) => set({ store_address })} />
    <Field label="Telepon atau WhatsApp" type="tel" value={c.store_phone} maxLength={30} onChange={(e) => set({ store_phone: e.target.value })} />
    <MoneyField label="Target penjualan per hari" value={c.daily_target} onValue={(daily_target) => set({ daily_target })} hint="Kemajuannya tampil di Laporan. Kosongkan jika tidak dipakai." />
  </>
)

const Tax = ({ c, set }: Edit) => (
  <>
    <Toggle label="Pakai pajak" value={c.tax_enabled} onValue={(tax_enabled) => set({ tax_enabled })} />
    {c.tax_enabled && (
      <>
        <div className="two">
          <Field label="Nama pajak" value={c.tax_name} maxLength={16} hint="PPN, PB1, atau lainnya" onChange={(e) => set({ tax_name: e.target.value })} />
          <PercentField label="Besar pajak" value={c.tax_bp} onValue={(tax_bp) => set({ tax_bp })} />
        </div>
        <Toggle label="Harga sudah termasuk pajak" hint="Total tidak bertambah, pajak tetap tercatat" value={c.tax_inclusive} onValue={(tax_inclusive) => set({ tax_inclusive })} />
      </>
    )}
    <PercentField label="Biaya layanan" value={c.service_bp} onValue={(service_bp) => set({ service_bp })} />
    <small>Tarif pajak berbeda menurut daerah dan jenis usaha. Pastikan angkanya sesuai kewajibanmu.</small>
  </>
)

function Payment({ c, set }: Edit) {
  const { qrisVer, say } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const patch = (id: string, p: Partial<Method>) => set({ methods: c.methods.map((m) => (m.id === id ? { ...m, ...p } : m)) })
  const builtin = ['cash', 'qris', 'transfer', 'card', 'debt']
  return (
    <>
      <div className="list">
        {c.methods.map((m) => (
          <div className="bar" key={m.id} style={{ borderBottom: '1px solid var(--line)' }}>
            <div style={{ flex: 1 }}><Toggle label={m.name} hint={m.kind === 'debt' ? 'Bayar nanti. Daftarnya ada di Riwayat' : undefined} value={m.enabled} onValue={(enabled) => patch(m.id, { enabled })} /></div>
            {!builtin.includes(m.id) && <IconBtn icon="close" label={`Hapus ${m.name}`} onClick={() => set({ methods: c.methods.filter((x) => x.id !== m.id) })} />}
          </div>
        ))}
      </div>
      <div className="with-btn">
        <Field label="Cara bayar lain" value={name} maxLength={24} placeholder="Misalnya: Voucher" onChange={(e) => setName(e.target.value)} />
        <Btn disabled={!name.trim()} onClick={() => { set({ methods: [...c.methods, { id: `m${Date.now()}`, name: name.trim(), kind: 'other', enabled: true }] }); setName('') }}>Tambah</Btn>
      </div>
      <div className="stack line-top">
        <b>Gambar QRIS toko</b>
        {qrisVer > 0 && <img className="qris" style={{ width: 180, margin: 0 }} src={assetUrl('qris', qrisVer)} alt="Kode QRIS toko" />}
        <div className="btns">
          <Btn onClick={() => file.current?.click()}>{qrisVer ? 'Ganti gambar' : 'Pilih gambar'}</Btn>
          {qrisVer > 0 && <ActionBtn kind="text" run={async () => useApp.setState({ qrisVer: await api<number>('set_asset', { key: 'qris', data: null }) })}>Hapus gambar</ActionBtn>}
        </div>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void attempt(async () => {
            useApp.setState({ qrisVer: await api<number>('set_asset', { key: 'qris', data: await shrinkImage(f, 1000, 0.95) }) })
            say('Gambar QRIS dipasang')
          })
        }} />
        <small>Aplikasi tidak memeriksa uang masuk. Kasir tetap perlu melihat pemberitahuan dari penyedia QRIS.</small>
      </div>
      <div className="stack line-top">
        <b>Pembulatan tunai</b>
        <Choice label="Pembulatan tunai" value={c.rounding} onValue={(rounding) => set({ rounding })} options={[[0, 'Tidak ada'], [100, 'Rp 100'], [500, 'Rp 500'], [1000, 'Rp 1.000']]} />
      </div>
    </>
  )
}

/** Daftar kata yang bisa ditambah dan dihapus. */
function Words({ label, placeholder, value, onValue, max = 30 }: { label: string; placeholder: string; value: string[]; onValue: (v: string[]) => void; max?: number }) {
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim()
    if (t && !value.includes(t)) onValue([...value, t])
    setText('')
  }
  return (
    <>
      <div className="with-btn">
        <Field label={label} value={text} maxLength={max} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <Btn disabled={!text.trim()} onClick={add}>Tambah</Btn>
      </div>
      {value.length > 0 && (
        <div className="list">
          {value.map((n) => <Row key={n} title={n} right={<IconBtn icon="close" label={`Hapus ${n}`} onClick={() => onValue(value.filter((x) => x !== n))} />} />)}
        </div>
      )}
    </>
  )
}

const Order = ({ c, set }: Edit) => (
  <>
    <Toggle label="Jenis pesanan" hint="Dipilih kasir, lalu tampil di struk dan Laporan" value={c.order_types.length > 0} onValue={(on) => set({ order_types: on ? ['Makan di tempat', 'Bawa pulang'] : [] })} />
    {c.order_types.length > 0 && (
      <>
        <Words label="Tambah jenis" placeholder="Misalnya: Antar" value={c.order_types} onValue={(order_types) => set({ order_types })} max={24} />
        <small>{c.order_types[0]} terpilih otomatis di setiap pesanan baru.</small>
      </>
    )}
    <div className="stack line-top">
      <Words label="Catatan cepat" placeholder="Misalnya: Tidak pedas" value={c.quick_notes} onValue={(quick_notes) => set({ quick_notes })} />
      <small>Tampil sebagai tombol saat barang di pesanan diketuk.</small>
    </div>
    <div className="line-top">
      <Toggle label="Wajib isi nama pelanggan" value={c.require_customer} onValue={(require_customer) => set({ require_customer })} />
      <Toggle label="Wajib pilih kasir" hint={c.cashiers.length ? 'Pembayaran ditahan sampai kasir dipilih' : 'Tambahkan nama di Kasir, kas, dan stok dulu'} value={c.require_cashier} onValue={(require_cashier) => set({ require_cashier })} />
    </div>
  </>
)

function Discounts({ c, set }: Edit) {
  const put = (i: number, p: Partial<SavedDiscount>) => set({ discounts: c.discounts.map((d, k) => (k === i ? { ...d, ...p } : d)) })
  return (
    <>
      <p>Kasir tinggal memilihnya di Diskon, tanpa mengetik angka dan tanpa terkena batas diskon kasir.</p>
      {c.discounts.map((d, i) => (
        <section className="stack line-top" key={i}>
          <div className="with-btn">
            <Field label="Nama diskon" value={d.name} maxLength={18} placeholder="Misalnya: Member" onChange={(e) => put(i, { name: e.target.value })} />
            <IconBtn icon="close" label={`Hapus diskon ${d.name}`} onClick={() => set({ discounts: c.discounts.filter((_, k) => k !== i) })} />
          </div>
          <Choice label="Jenis diskon" value={d.kind} onValue={(kind) => kind !== d.kind && put(i, { kind, value: 0 })} options={[['percent', 'Persen'], ['amount', 'Rupiah']]} />
          <div className="two">
            {d.kind === 'percent' ? <PercentField key="p" label="Besar diskon" value={d.value} onValue={(value) => put(i, { value })} /> : <MoneyField label="Besar diskon" value={d.value} onValue={(value) => put(i, { value })} />}
            <MoneyField label="Minimal belanja" value={d.min} onValue={(min) => put(i, { min })} />
          </div>
        </section>
      ))}
      <Btn onClick={() => set({ discounts: [...c.discounts, { name: '', kind: 'percent', value: 0, min: 0 }] })}>Tambah diskon</Btn>
      {c.discounts.some((d) => !d.name.trim() || !d.value) && <small>Diskon tanpa nama atau tanpa besarnya tidak ikut disimpan.</small>}
    </>
  )
}

const Access = ({ c, set }: Edit) => {
  const limited = c.staff_discount_bp < 10_000
  return (
    <>
      <p>Mengatur apa yang bisa dilakukan kasir tanpa PIN pemilik. Tanpa PIN, semua orang dianggap pemilik.</p>
      <div>
        <Toggle label="Batasi diskon kasir" hint="Diskon yang lebih besar meminta PIN saat membayar" value={limited} onValue={(on) => set({ staff_discount_bp: on ? 1_000 : 10_000 })} />
        {limited && <PercentField label="Diskon terbesar tanpa PIN" value={c.staff_discount_bp} onValue={(v) => set({ staff_discount_bp: Math.min(v, 9_999) })} />}
        <Toggle label="Kasir boleh membatalkan transaksi" hint="Alasannya tetap tercatat di Riwayat" value={c.staff_void} onValue={(staff_void) => set({ staff_void })} />
      </div>
      <div className="field">
        <b>Kunci otomatis</b>
        <Choice label="Kunci otomatis" value={c.lock_minutes} onValue={(lock_minutes) => set({ lock_minutes })} options={[[1, '1 menit'], [5, '5 menit'], [15, '15 menit'], [30, '30 menit'], [60, '1 jam']]} />
        <small>Dihitung sejak pemilik terakhir memakai menu yang terkunci.</small>
      </div>
    </>
  )
}

const Sell = ({ c, set }: Edit) => (
  <>
    <div className="field">
      <b>Bentuk daftar produk</b>
      <Choice label="Bentuk daftar produk" value={c.product_view} onValue={(product_view) => set({ product_view })} options={[['grid', 'Kartu'], ['big', 'Kartu besar'], ['list', 'Daftar']]} />
      <small>Daftar memuat paling banyak produk per layar.</small>
    </div>
    <div className="field">
      <b>Urutan produk</b>
      <Choice label="Urutan produk" value={c.product_sort} onValue={(product_sort) => set({ product_sort })} options={[['name', 'Nama'], ['sold', 'Paling laku'], ['price', 'Termurah']]} />
      <small>Favorit tetap paling atas. Paling laku dihitung dari 30 hari terakhir.</small>
    </div>
    <div>
      <Toggle label="Tampilkan foto produk" value={c.show_photos} onValue={(show_photos) => set({ show_photos })} />
      <Toggle label="Sembunyikan produk yang habis" hint="Muncul lagi setelah stoknya diisi" value={c.hide_empty} onValue={(hide_empty) => set({ hide_empty })} />
      <Toggle label="Bunyi" hint="Saat produk masuk pesanan dan pembayaran selesai" value={c.sound} onValue={(sound) => set({ sound })} />
      {!isDesktop && <Toggle label="Getar" hint="Saat produk masuk pesanan dan pembayaran selesai" value={c.vibrate} onValue={(vibrate) => set({ vibrate })} />}
      <Toggle label="Layar tetap menyala" hint="Selama aplikasi terbuka. Baterai lebih cepat habis" value={c.keep_awake} onValue={(keep_awake) => set({ keep_awake })} />
    </div>
  </>
)

const Points = ({ c, set }: Edit) => (
  <>
    <p>Pelanggan yang namanya diisi saat membayar mendapat poin, lalu bisa menukarnya menjadi potongan harga.</p>
    <Toggle label="Pakai poin" value={c.points_per > 0} onValue={(on) => set({ points_per: on ? 10_000 : 0 })} />
    {c.points_per > 0 && (
      <>
        <div className="two">
          <MoneyField label="Belanja untuk 1 poin" value={c.points_per} onValue={(v) => set({ points_per: Math.max(1, v) })} />
          <MoneyField label="Nilai 1 poin" value={c.point_value} onValue={(point_value) => set({ point_value })} />
        </div>
        <small>Belanja {rp(100_000)} mendapat {Math.floor(100_000 / c.points_per)} poin, senilai {rp(Math.floor(100_000 / c.points_per) * c.point_value)}. Belanja dengan bon tidak mendapat poin.</small>
      </>
    )}
  </>
)

function Logo() {
  const { logoVer, say } = useApp()
  const file = useRef<HTMLInputElement>(null)
  return (
    <div className="stack">
      <b>Logo</b>
      {logoVer > 0 && <img src={assetUrl('logo', logoVer)} crossOrigin="anonymous" alt="Logo toko" style={{ maxWidth: 160, maxHeight: 100, justifySelf: 'start', background: '#fdfcf8', borderRadius: 10, padding: 8 }} />}
      <div className="btns">
        <Btn onClick={() => file.current?.click()}>{logoVer ? 'Ganti logo' : 'Pilih logo'}</Btn>
        {logoVer > 0 && <ActionBtn kind="text" run={async () => useApp.setState({ logoVer: await api<number>('set_asset', { key: 'logo', data: null }) })}>Hapus logo</ActionBtn>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) void attempt(async () => {
          useApp.setState({ logoVer: await api<number>('set_asset', { key: 'logo', data: await shrinkImage(f, 560, 0.92) }) })
          say('Logo dipasang')
        })
      }} />
      <small>Tampil di struk gambar. Struk cetak tetap memakai nama usaha.</small>
    </div>
  )
}

const Receipt = ({ c, set }: Edit) => (
  <>
    <Logo />
    <div>
    <Toggle label="Nomor antrean" hint="Mulai dari 1 setiap hari, tampil di struk" value={c.queue_numbers} onValue={(queue_numbers) => set({ queue_numbers })} />
    <Toggle label="Nama kasir" value={c.receipt_cashier} onValue={(receipt_cashier) => set({ receipt_cashier })} />
    <Toggle label="Jumlah hemat" hint="Tampil jika ada potongan harga" value={c.receipt_savings} onValue={(receipt_savings) => set({ receipt_savings })} />
    </div>
    <Area label="Tulisan atas" value={c.receipt_header} onValue={(receipt_header) => set({ receipt_header })} hint="Di bawah nama dan alamat. Boleh kosong." />
    <Area label="Tulisan penutup" value={c.receipt_footer} onValue={(receipt_footer) => set({ receipt_footer })} />
    <Field label="Awalan nomor transaksi" value={c.invoice_prefix} maxLength={8} placeholder="Boleh kosong" onChange={(e) => set({ invoice_prefix: e.target.value })} hint="Berguna jika punya lebih dari satu cabang." />
  </>
)

function PrinterForm({ c, set }: Edit) {
  const [found, setFound] = useState<Device[] | null>(null)
  const { saveConfig } = useApp()
  const p = c.printer
  const put = (x: Partial<Config['printer']>) => set({ printer: { ...p, ...x } })
  return (
    <>
      <Choice label="Jenis printer" value={p.kind} onValue={(kind) => { setFound(null); put({ kind, address: '', name: '' }) }} options={[['none', 'Tanpa printer'], isAndroid ? ['bluetooth', 'Bluetooth'] : ['windows', 'Printer Windows'], ['network', 'Wi-Fi atau LAN']]} />
      {p.kind === 'bluetooth' && (
        <>
          <p>Sambungkan printer lewat pengaturan Bluetooth HP dulu, lalu pilih di sini.</p>
          {p.address && <div className="sum"><span>Dipilih</span><b>{p.name}</b></div>}
          <ActionBtn disabled={!isAndroid} run={async () => setFound(await device.printers())}>Cari printer</ActionBtn>
          {found?.length === 0 && <p>Belum ada perangkat Bluetooth yang tersambung ke HP ini.</p>}
          {found && <div className="list">{found.map((d) => <Row key={d.address} title={d.name} sub={d.address} right={d.address === p.address ? 'Dipilih' : undefined} onClick={() => put(d)} />)}</div>}
        </>
      )}
      {p.kind === 'windows' && (
        <>
          <p>Pasang printer struk di Windows dulu, lewat USB atau Bluetooth, lalu pilih di sini. Hanya untuk printer struk (ESC/POS).</p>
          {p.address && <div className="sum"><span>Dipilih</span><b>{p.name}</b></div>}
          <ActionBtn run={async () => setFound(await device.printers())}>Cari printer</ActionBtn>
          {found?.length === 0 && <p>Belum ada printer yang terpasang di Windows.</p>}
          {found && <div className="list">{found.map((d) => <Row key={d.address} title={d.name} right={d.address === p.address ? 'Dipilih' : undefined} onClick={() => put(d)} />)}</div>}
        </>
      )}
      {p.kind === 'network' && <Field label="Alamat IP printer" value={p.address} inputMode="decimal" placeholder="192.168.1.50" hint="Port 9100 dipakai jika tidak ditulis." onChange={(e) => put({ address: e.target.value.trim(), name: '' })} />}
      {p.kind !== 'none' && (
        <>
          <Choice label="Lebar kertas" value={p.paper} onValue={(paper) => put({ paper })} options={[[58, 'Kertas 58 mm'], [80, 'Kertas 80 mm']]} />
          <div>
            <Toggle label="Cetak otomatis setelah bayar" value={p.auto_print} onValue={(auto_print) => put({ auto_print })} />
            {p.auto_print && <Choice label="Jumlah struk" value={p.copies} onValue={(copies) => put({ copies })} options={[[1, '1 lembar'], [2, '2 lembar'], [3, '3 lembar']]} />}
            <Toggle label="Cetak pesanan dapur" hint="Daftar pesanan tanpa harga, dicetak setelah bayar" value={p.kitchen} onValue={(kitchen) => put({ kitchen })} />
            <Toggle label="Total berhuruf besar" value={p.large_total} onValue={(large_total) => put({ large_total })} />
            <Toggle label="Potong kertas" hint="Untuk printer yang punya pemotong" value={p.cut} onValue={(cut) => put({ cut })} />
            <Toggle label="Buka laci uang" hint="Saat menerima pembayaran tunai" value={p.open_drawer} onValue={(open_drawer) => put({ open_drawer })} />
          </div>
          <ActionBtn disabled={!p.address} run={async () => { await saveConfig(c); await device.printTest() }}>Simpan dan coba cetak</ActionBtn>
        </>
      )}
    </>
  )
}

function Staff({ c, set }: Edit) {
  return (
    <>
      <Words label="Nama kasir" placeholder="Tambah nama" value={c.cashiers} onValue={(cashiers) => set({ cashiers })} />
      <div>
        <Toggle label="Wajib buka kas" hint="Pembayaran ditahan sampai kas dibuka" value={c.require_shift} onValue={(require_shift) => set({ require_shift })} />
        <Toggle label="Boleh jual saat stok habis" hint="Stok akan menjadi minus" value={c.allow_negative_stock} onValue={(allow_negative_stock) => set({ allow_negative_stock })} />
      </div>
    </>
  )
}

function Look({ c, set }: Edit) {
  // Tema langsung terlihat saat dicoba, dan kembali seperti semula jika tidak disimpan.
  useEffect(() => applyTheme(c), [c.theme, c.palette, c.text_size, c.calm])
  useEffect(() => () => applyTheme(), [])
  return (
    <>
      <Choice label="Mode" value={c.theme} onValue={(theme) => set({ theme })} options={[['system', 'Ikut perangkat'], ['light', 'Terang'], ['dark', 'Gelap']]} />
      <div className="field">
        <b>Ukuran tampilan</b>
        <Choice label="Ukuran tampilan" value={c.text_size} onValue={(text_size) => set({ text_size })} options={[[90, 'Kecil'], [100, 'Biasa'], [110, 'Besar'], [120, 'Sangat besar']]} />
      </div>
      <Toggle label="Tanpa animasi" hint="Lebih ringan untuk HP lama" value={c.calm} onValue={(calm) => set({ calm })} />
      <div className="swatches" role="radiogroup" aria-label="Warna tema">
        {palettes.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === c.palette} data-palette={p.id} className="swatch" onClick={() => set({ palette: p.id })}>
            <span aria-hidden><i /><i /><i /></span>
            <b>{p.name}</b>
            {p.id === c.palette && <Icon name="check" size={20} />}
          </button>
        ))}
      </div>
    </>
  )
}

function Pin({ onClose }: { onClose: () => void }) {
  const { hasPin, say, config } = useApp()
  const [edit, setEdit] = useState(false)
  if (edit) return <NewPin onClose={onClose} />
  return (
    <Sheet title="PIN pemilik" onClose={onClose} foot={
      <div className="btns">
        {hasPin && <ActionBtn run={async () => { await api('set_pin', { pin: null }); useApp.setState({ hasPin: false }); say('PIN dilepas'); onClose() }}>Lepas PIN</ActionBtn>}
        <ActionBtn kind="main" run={async () => { if (hasPin) await api('shifts', { day: null }); setEdit(true) }}>{hasPin ? 'Ganti PIN' : 'Pasang PIN'}</ActionBtn>
      </div>
    }>
      <p>Dengan PIN, kasir hanya bisa berjualan dan melihat riwayat. Laporan, harga modal, perubahan produk, pembatalan, dan pengaturan meminta PIN.</p>
      <p>Setelah dibuka, akses terkunci lagi jika tidak dipakai selama {config.lock_minutes === 60 ? '1 jam' : `${config.lock_minutes} menit`}. Lamanya bisa diubah di Akses kasir.</p>
    </Sheet>
  )
}

function News({ onClose }: { onClose: () => void }) {
  useEffect(newsSeen, [])
  return (
    <Sheet title="Yang baru" onClose={onClose}>
      <div>
        {changelog.map((r, i) => (
          <details key={r.version} className="news" open={i === 0}>
            <summary><b>{r.version}</b><small>{r.version === __VERSI__ ? 'Versi ini' : dateText(r.date)}</small></summary>
            <ul>{r.items.map(([t, s]) => <li key={t}><b>{t}</b><small>{s}</small></li>)}</ul>
          </details>
        ))}
      </div>
    </Sheet>
  )
}

function About({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('')
  return (
    <Sheet title="KasirGW" onClose={onClose}>
      <div className="sum"><span>Versi</span><b>{__VERSI__}</b></div>
      <div className="sum"><span>Situs</span><b>kasirgw.web.id</b></div>
      <div className="sum"><span>Dibuat oleh</span><b>aell (aelldev.com)</b></div>
      {text ? (
        <pre className="paper" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</pre>
      ) : (
        <ActionBtn run={async () => setText((await import('../lisensi.txt?raw')).default)}>Lisensi pustaka</ActionBtn>
      )}
    </Sheet>
  )
}

function DataSheet({ onClose }: { onClose: () => void }) {
  const { boot, say, go, clear } = useApp()
  const [ask, setAsk] = useState<'' | 'restore' | 'reset' | AutoBackup>('')
  const [auto, setAuto] = useState<AutoBackup[] | null>(null)
  if (ask === 'restore')
    return <Confirm title="Pulihkan cadangan" text="Semua data di perangkat ini diganti dengan isi cadangan. Simpan cadangan baru dulu jika data sekarang masih dibutuhkan." action="Pilih berkas dan ganti data" onClose={() => setAsk('')} onYes={async () => { await device.restore(); clear(); await boot(); say('Cadangan dipulihkan'); go('pos') }} />
  if (ask === 'reset')
    return <Confirm title="Hapus semua data" text="Produk, transaksi, laporan, dan pengaturan dihapus permanen dari perangkat ini. Cadangan otomatisnya juga. Tidak bisa dibatalkan." action="Hapus semua data" onClose={() => setAsk('')} onYes={async () => { await api('reset'); clear(); go('pos'); await boot() }} />
  if (ask)
    return <Confirm title="Pulihkan cadangan" text={`Data dikembalikan ke keadaan ${dateText(ask.at)} pukul ${clock(ask.at)}. Perubahan setelah itu hilang dari aplikasi, tetapi data sekarang disimpan dulu di daftar ini.`} action="Pulihkan" onClose={() => setAsk('')} onYes={async () => { await device.restoreAuto(ask.name); clear(); await boot(); say('Cadangan dipulihkan'); go('pos') }} />
  return (
    <Sheet title="Cadangan dan data" onClose={onClose}>
      <p>Data hanya ada di perangkat ini. Simpan cadangan secara rutin ke Google Drive atau flashdisk, supaya aman jika perangkat rusak atau hilang. Berkasnya bisa dipulihkan di Android maupun Windows.</p>
      <div className="stack">
        <ActionBtn kind="main" wide run={async () => { await device.backup(); localStorage.setItem(BACKUP, String(Date.now())); say('Cadangan disimpan') }}>Simpan cadangan</ActionBtn>
        <Btn wide onClick={() => setAsk('restore')}>Pulihkan dari cadangan</Btn>
      </div>
      <section className="section line-top">
        <h2>Cadangan otomatis</h2>
        <p>Dibuat sekali sehari di perangkat ini, dan tujuh hari terakhir disimpan. Berguna saat data salah ubah, tetapi ikut hilang jika perangkatnya hilang.</p>
        {auto ? (
          auto.length ? (
            <div className="list">
              {auto.map((b) => <Row key={b.name} title={`${dateText(b.at)}, ${clock(b.at)}`} sub={`${b.name.startsWith('otomatis') ? 'Harian' : b.name.startsWith('sebelum-pulih') ? 'Sebelum pemulihan terakhir' : 'Sebelum pembaruan aplikasi'} · ${(b.size / 1_048_576).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`} right="Pulihkan" onClick={() => setAsk(b)} />)}
            </div>
          ) : <small>Belum ada. Cadangan pertama dibuat beberapa detik setelah aplikasi dibuka.</small>
        ) : (
          <ActionBtn run={async () => setAuto(await device.autoBackups())}>Lihat cadangan otomatis</ActionBtn>
        )}
      </section>
      <Btn kind="text" onClick={() => setAsk('reset')}>Hapus semua data</Btn>
    </Sheet>
  )
}
