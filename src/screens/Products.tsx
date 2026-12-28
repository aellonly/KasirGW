import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { api, assetUrl, device, isAndroid, scanBarcode, shrinkImage } from '../lib/api'
import { clock, dateText, dayKey, daysAgo, num, rp } from '../lib/format'
import { attempt, shareText, useApp } from '../lib/store'
import type { OptionGroup, Tier, Promo, Category, ImportResult, Product, StockMove } from '../lib/types'
import { ActionBtn, Btn, Choice, Confirm, Empty, Field, IconBtn, MoneyField, Row, Sheet, Title, Toggle } from '../ui'
import { OptionsEditor, optionsText, PromoEditor, promoText, TiersEditor, tiersText } from './Pricing'
import { BulkPrice, StockCount, StockIn } from './Stock'

type Tool = 'new' | 'categories' | 'file' | 'in' | 'count' | 'price'

const PAGE = 100

export default function Products() {
  const { products, categories, reload } = useApp()
  const [text, setText] = useState('')
  const q = useDeferredValue(text).trim().toLowerCase()
  const [filter, setFilter] = useState<'all' | 'low' | 'old' | 'hidden'>('all')
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<Product | Tool | null>(null)
  const low = useMemo(() => products.filter((p) => p.stock !== null && p.stock <= p.min_stock), [products])
  const old = useMemo(() => {
    const soon = daysAgo(-30)
    return products.filter((p) => p.expires && p.expires <= soon).sort((a, b) => a.expires!.localeCompare(b.expires!))
  }, [products])
  const hidden = useMemo(() => products.filter((p) => p.hidden), [products])
  const rows = { all: products, low, old, hidden }[filter]
  // Selama terkunci harga modalnya kosong, jadi nilainya tidak ditampilkan.
  const worth = useMemo(() => products.reduce((n, p) => n + Math.max(0, p.stock ?? 0) * (p.cost ?? 0), 0), [products])
  const cats = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories])
  const shown = rows.filter((p) => !q || p.name.toLowerCase().includes(q) || p.barcode?.includes(q))
  const close = () => setOpen(null)

  // Membuka data produk butuh pemilik, karena harga modal terlihat di sana.
  const edit = (p: Product | Tool) =>
    attempt(async () => {
      if (typeof p !== 'string') await api('stock_history', { id: p.id })
      // Harga modal kosong selama terkunci, padahal dipakai di layar ini.
      if (p === 'in' && useApp.getState().products.some((x) => x.cost === null)) {
        await api('shifts', { day: null })
        await reload()
      }
      if (typeof p !== 'string' && p.cost === null) await reload()
      setOpen(typeof p === 'string' ? p : (useApp.getState().products.find((x) => x.id === p.id) ?? null))
    })

  return (
    <div className="page">
      <div className="page-head">
        <Title>Produk</Title>
        <Btn kind="main" onClick={() => edit('new')}>Tambah produk</Btn>
      </div>
      <Field label="Cari produk" type="search" value={text} placeholder="Nama atau barcode" onChange={(e) => setText(e.target.value)} />
      <div className="btns" style={{ justifyContent: 'space-between' }}>
        <Choice label="Saring" value={filter} onValue={setFilter} options={[['all', `Semua (${num(products.length)})`], ['low', `Stok menipis (${num(low.length)})`], ...(old.length || filter === 'old' ? [['old', `Kedaluwarsa (${num(old.length)})`] as ['old', string]] : []), ...(hidden.length || filter === 'hidden' ? [['hidden', `Disembunyikan (${num(hidden.length)})`] as ['hidden', string]] : [])]} />
        <div className="chips">
          <button type="button" className="chip" onClick={() => edit('in')}>Barang masuk</button>
          <button type="button" className="chip" onClick={() => edit('count')}>Stok opname</button>
          <button type="button" className="chip" onClick={() => edit('price')}>Ubah harga</button>
          <button type="button" className="chip" onClick={() => edit('categories')}>Kategori</button>
          <button type="button" className="chip" onClick={() => edit('file')}>Impor atau ekspor</button>
        </div>
      </div>
      {shown.length === 0 ? (
        products.length === 0 ? (
          <Empty title="Mulai dari satu" text="Tambahkan produk pertamamu. Cukup nama dan harga." />
        ) : filter === 'low' && !q ? (
          <Empty title="Stok aman" text="Produk muncul di sini saat stoknya mencapai batas minimum." />
        ) : filter !== 'all' && !q ? (
          <Empty title="Tidak ada" text={filter === 'old' ? 'Tidak ada produk yang kedaluwarsa dalam 30 hari.' : 'Semua produk tampil di layar kasir.'} />
        ) : (
          <Empty title="Tidak ketemu" text="Coba kata lain." />
        )
      ) : (
        <>
        {filter === 'all' && !q && worth > 0 && <div className="sum"><span>Nilai stok (harga modal)</span><b className="num">{rp(worth)}</b></div>}
        <div className="list">
          {shown.slice(0, limit).map((p) => (
            <Row
              key={p.id}
              title={p.name}
              sub={[p.hidden && 'Disembunyikan', p.expires && p.expires <= daysAgo(-30) && `${p.expires < dayKey() ? 'Kedaluwarsa' : 'Berlaku sampai'} ${dateText(p.expires)}`, p.favorite && 'Favorit', cats.get(p.category_id ?? 0), p.stock !== null && `Stok ${num(p.stock)} ${p.unit}`.trim(), p.options.length > 0 && 'Ada varian', p.tiers.length > 0 && 'Ada grosir', p.now_price < p.price && 'Promo'].filter(Boolean).join(' · ') || undefined}
              right={p.now_price ? num(p.now_price) : 'Gratis'}
              onClick={() => edit(p)}
            />
          ))}
        </div>
        </>
      )}
      {filter === 'low' && low.length > 0 && (
        <ActionBtn run={() => shareText(`Daftar belanja\n${low.map((p) => `- ${p.name} (sisa ${num(p.stock!)}${p.unit && ` ${p.unit}`})`).join('\n')}`, 'Daftar belanja disalin')}>Bagikan daftar belanja</ActionBtn>
      )}
      {shown.length > limit && <Btn onClick={() => setLimit(limit + PAGE)}>Tampilkan lebih banyak</Btn>}
      {open === 'categories' && <Categories onClose={close} />}
      {open === 'file' && <Files onClose={close} />}
      {open === 'in' && <StockIn onClose={close} />}
      {open === 'count' && <StockCount onClose={close} />}
      {open === 'price' && <BulkPrice onClose={close} />}
      {open && (open === 'new' || typeof open !== 'string') && <Editor key={open === 'new' ? 0 : open.id} product={open === 'new' ? null : open} onClose={close} />}
    </div>
  )
}

function Editor({ product: original, onClose }: { product: Product | null; onClose: () => void }) {
  // Salinan disimpan sebagai produk baru, tanpa foto dan barcode aslinya.
  const [copy, setCopy] = useState(false)
  const product = copy ? null : original
  const { categories, reload, say } = useApp()
  const [p, setP] = useState({
    name: product?.name ?? '',
    price: product?.price ?? 0,
    cost: product?.cost ?? 0,
    category_id: product?.category_id ?? 0,
    barcode: product?.barcode ?? '',
    unit: product?.unit ?? '',
    stock: product?.stock ?? 0,
    min_stock: product?.min_stock ?? 0,
    favorite: product?.favorite ?? false,
    options: product?.options ?? ([] as OptionGroup[]),
    tiers: product?.tiers ?? ([] as Tier[]),
    hidden: product?.hidden ?? false,
    expires: product?.expires ?? '',
    promo: product?.promo ?? ({ price: null, from: null, to: null } as Promo),
  })
  const [track, setTrack] = useState(product ? product.stock !== null : false)
  // Harga kosong biasanya lupa diisi, jadi produk gratis harus dipilih dengan sengaja.
  const [free, setFree] = useState(product?.price === 0)
  const [photo, setPhoto] = useState<string | null>(null)
  const [removed, setRemoved] = useState(false)
  const [sub, setSub] = useState<'' | 'stock' | 'delete' | 'category' | 'options' | 'tiers' | 'promo'>('')
  const file = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<typeof p>) => setP((old) => ({ ...old, ...patch }))
  const picture = photo ? `data:image/webp;base64,${photo}` : product?.photo_ver && !removed ? assetUrl(`p${product.id}`, product.photo_ver) : ''
  const margin = p.price - p.cost

  if (sub === 'stock' && product) return <Stock product={product} onClose={() => setSub('')} onDone={(stock) => { set({ stock }); setSub('') }} />
  if (sub === 'delete' && product)
    return <Confirm title="Hapus produk" text={`${product.name} hilang dari daftar jualan. Transaksi lama tetap tersimpan.`} action="Hapus produk" onClose={() => setSub('')} onYes={async () => { await api('delete_product', { id: product.id }); await reload(); say('Produk dihapus'); onClose() }} />
  const back = () => setSub('')
  if (sub === 'options') return <OptionsEditor value={p.options} onClose={back} onSave={(options) => { set({ options: options.filter((g) => g.name.trim() || g.items.some((i) => i.name.trim())) }); back() }} />
  if (sub === 'tiers') return <TiersEditor value={p.tiers} price={p.price} onClose={back} onSave={(tiers) => { set({ tiers }); back() }} />
  if (sub === 'promo') return <PromoEditor value={p.promo} price={p.price} onClose={back} onSave={(promo) => { set({ promo }); back() }} />
  if (sub === 'category') return <CategoryName onClose={() => setSub('')} onDone={(id) => { set({ category_id: id }); setSub('') }} />

  return (
    <Sheet
      title={product ? 'Ubah produk' : copy ? 'Salinan produk' : 'Produk baru'}
      size="large"
      onClose={onClose}
      foot={
        <ActionBtn kind="main" wide disabled={!p.name.trim() || (!p.price && !free)} run={async () => {
          await api('save_product', {
            product: { ...p, id: product?.id ?? null, category_id: p.category_id || null, stock: track ? p.stock : null, remove_photo: removed && !photo },
            photo,
          })
          await reload()
          say('Produk disimpan')
          onClose()
        }}>Simpan produk</ActionBtn>
      }
    >
      <div className="cols">
        <div className="stack">
          <Field label="Nama" value={p.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
          <div className="two">
            <MoneyField label="Harga jual" value={p.price} onValue={(price) => set({ price })} hint={p.price ? undefined : free ? 'Dijual gratis' : 'Wajib diisi'} />
            <MoneyField label="Harga modal" value={p.cost} onValue={(cost) => set({ cost })} hint={p.cost ? `Untung ${num(margin)}` : 'Untuk menghitung laba'} />
          </div>
          {!p.price && <Toggle label="Produk gratis" hint="Untuk bonus atau sampel, harganya Rp 0" value={free} onValue={setFree} />}
          <div className="field">
            <label>Kategori</label>
            <div className="chips">
              {[{ id: 0, name: 'Tanpa kategori' }, ...categories].map((c) => (
                <button key={c.id} type="button" className="chip" aria-pressed={p.category_id === c.id} onClick={() => set({ category_id: c.id })}>{c.name}</button>
              ))}
              <button type="button" className="chip" onClick={() => setSub('category')}>+ Baru</button>
            </div>
          </div>
          <div className="list">
            <Row title="Varian dan tambahan" sub={optionsText(p.options)} onClick={() => setSub('options')} />
            <Row title="Harga grosir" sub={tiersText(p.tiers)} onClick={() => setSub('tiers')} />
            <Row title="Promo" sub={promoText(p.promo)} onClick={() => setSub('promo')} />
          </div>
        </div>
        <div className="stack">
          <div className="bar" style={{ gap: 14 }}>
            {picture && <img src={picture} alt="Foto produk" style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 6 }} />}
            <Btn onClick={() => file.current?.click()}>{picture ? 'Ganti foto' : 'Tambah foto'}</Btn>
            {picture && <Btn kind="text" onClick={() => { setPhoto(null); setRemoved(true) }}>Hapus foto</Btn>}
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (f) void attempt(async () => setPhoto(await shrinkImage(f, 480, 0.8)))
            }} />
          </div>
          <div className="with-btn">
            <Field label="Barcode" value={p.barcode} maxLength={48} placeholder="Ketik atau pindai" onChange={(e) => set({ barcode: e.target.value })} />
            {isAndroid && <IconBtn icon="scan" label="Pindai barcode" className="edge" onClick={() => attempt(async () => set({ barcode: await scanBarcode() }))} />}
          </div>
          <Toggle label="Hitung stok" hint="Berkurang otomatis saat terjual" value={track} onValue={setTrack} />
          {track && (
            <div className="two">
              <MoneyField label="Stok" prefix="" value={p.stock} onValue={(stock) => set({ stock })} />
              <MoneyField label="Ingatkan saat sisa" prefix="" value={p.min_stock} onValue={(min_stock) => set({ min_stock })} />
              <Field label="Satuan" value={p.unit} maxLength={16} placeholder="pcs, botol, porsi" onChange={(e) => set({ unit: e.target.value })} />
            </div>
          )}
          <Field label="Tanggal kedaluwarsa" type="date" value={p.expires} hint="Boleh kosong. Diingatkan 30 hari sebelumnya di menu Produk." onChange={(e) => set({ expires: e.target.value })} />
          <Toggle label="Favorit" hint="Tampil paling atas di layar kasir" value={p.favorite} onValue={(favorite) => set({ favorite })} />
          <Toggle label="Sembunyikan dari kasir" hint="Untuk menu yang sedang tidak dijual" value={p.hidden} onValue={(hidden) => set({ hidden })} />
          {product && (
            <div className="btns">
              {product.stock !== null && <Btn onClick={() => setSub('stock')}>Stok masuk atau keluar</Btn>}
              <Btn kind="text" onClick={() => { setCopy(true); setPhoto(null); set({ name: `${p.name} (salinan)`, barcode: '', stock: 0 }) }}>Gandakan</Btn>
              <Btn kind="text" onClick={() => setSub('delete')}>Hapus produk</Btn>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  )
}

function Stock({ product, onClose, onDone }: { product: Product; onClose: () => void; onDone: (stock: number) => void }) {
  const [dir, setDir] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState(0)
  const [reason, setReason] = useState('')
  const [moves, setMoves] = useState<StockMove[]>([])
  const reload = useApp((s) => s.reload)
  useEffect(() => void attempt(async () => setMoves(await api<StockMove[]>('stock_history', { id: product.id }))), [product.id])
  return (
    <Sheet title="Stok" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!amount} run={async () => {
        const after = await api<number>('adjust_stock', { id: product.id, delta: dir === 'in' ? amount : -amount, reason: reason || (dir === 'in' ? 'Barang masuk' : 'Barang keluar') })
        await reload()
        onDone(after)
      }}>Simpan stok</ActionBtn>
    }>
      <Choice label="Arah stok" value={dir} onValue={setDir} options={[['in', 'Barang masuk'], ['out', 'Barang keluar']]} />
      <div className="two">
        <MoneyField label="Jumlah" prefix="" value={amount} onValue={setAmount} />
        <Field label="Keterangan" value={reason} maxLength={60} placeholder={dir === 'in' ? 'Barang masuk' : 'Rusak, hilang'} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="list">
        {moves.map((m, i) => <Row key={i} title={m.reason} sub={`${dateText(m.at)}, ${clock(m.at)}`} right={<>{m.delta > 0 ? '+' : ''}{num(m.delta)}<small>sisa {num(m.after)}</small></>} />)}
      </div>
    </Sheet>
  )
}

function CategoryName({ category, onClose, onDone }: { category?: Category; onClose: () => void; onDone: (id: number) => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const reload = useApp((s) => s.reload)
  return (
    <Sheet title={category ? 'Ubah kategori' : 'Kategori baru'} size="small" onClose={onClose} foot={
      <ActionBtn kind="main" wide disabled={!name.trim()} run={async () => { const id = await api<number>('save_category', { id: category?.id ?? null, name }); await reload(); onDone(id) }}>Simpan kategori</ActionBtn>
    }>
      <Field label="Nama kategori" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      {category && <ActionBtn kind="text" run={async () => { await api('delete_category', { id: category.id }); await reload(); onDone(0) }}>Hapus kategori, produknya tetap ada</ActionBtn>}
    </Sheet>
  )
}

function Categories({ onClose }: { onClose: () => void }) {
  const { categories, products } = useApp()
  const [edit, setEdit] = useState<Category | 'new' | null>(null)
  if (edit) return <CategoryName category={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} onDone={() => setEdit(null)} />
  return (
    <Sheet title="Kategori" onClose={onClose} foot={<Btn kind="main" wide onClick={() => setEdit('new')}>Tambah kategori</Btn>}>
      {categories.length === 0 && <p>Kategori membuat produk lebih cepat ditemukan di layar kasir.</p>}
      <div className="list">
        {categories.map((c) => <Row key={c.id} title={c.name} right={num(products.filter((p) => p.category_id === c.id).length)} onClick={() => setEdit(c)} />)}
      </div>
    </Sheet>
  )
}

function Files({ onClose }: { onClose: () => void }) {
  const { reload, say } = useApp()
  const file = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  return (
    <Sheet title="Impor atau ekspor" onClose={onClose}>
      <p>Pakai berkas CSV dari Excel atau Google Sheets. Baris pertama berisi judul kolom:</p>
      <pre className="paper">{'nama,harga,modal,kategori,barcode,stok,satuan'}</pre>
      <p>Hanya nama dan harga yang wajib. Produk dengan barcode atau nama yang sama akan diperbarui.</p>
      <div className="btns">
        <Btn kind="main" onClick={() => file.current?.click()}>Pilih berkas CSV</Btn>
        <ActionBtn run={async () => { await device.exportProducts(); say('Daftar produk disimpan') }}>Ekspor semua produk</ActionBtn>
      </div>
      {/* Tanpa accept: beberapa HP menyembunyikan CSV jika jenisnya disaring. */}
      <input ref={file} type="file" hidden onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) void attempt(async () => {
          if (f.size > 5_000_000) throw new Error('Berkas terlalu besar. Maksimal 5 MB')
          setResult(await api<ImportResult>('import_products', { text: await f.text() }))
          await reload()
        })
      }} />
      {result && (
        <div className="stack line-top" role="status">
          <b>{num(result.added)} ditambahkan, {num(result.updated)} diperbarui</b>
          {result.skipped.length > 0 && <div>{result.skipped.slice(0, 20).map((s) => <p key={s}><small>{s}</small></p>)}</div>}
        </div>
      )}
    </Sheet>
  )
}
