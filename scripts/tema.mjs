// Membuat semua warna tema. Pakai: npm run tema
// Tambah tema: tulis satu baris di `daftar`, lalu jalankan lagi. Kontras tiap tema diperiksa di sini.
import { writeFileSync } from 'node:fs'

// [id, nama, rona latar, kepekatan latar, rona aksen, kepekatan aksen, terang aksen]
const daftar = [
  ['jeruk', 'Jeruk', 75, 0.03, 52, 0.19, 0.72],
  ['madu', 'Madu', 92, 0.035, 85, 0.16, 0.8],
  ['kopi', 'Kopi', 62, 0.026, 55, 0.1, 0.66],
  ['matcha', 'Matcha', 118, 0.028, 128, 0.15, 0.72],
  ['hutan', 'Hutan', 155, 0.02, 155, 0.14, 0.68],
  ['mint', 'Mint', 180, 0.02, 182, 0.12, 0.74],
  ['laut', 'Laut', 230, 0.018, 235, 0.14, 0.68],
  ['biru', 'Biru', 262, 0.017, 262, 0.19, 0.65],
  ['lavender', 'Lavender', 300, 0.02, 300, 0.17, 0.68],
  ['anggur', 'Anggur', 330, 0.018, 330, 0.2, 0.66],
  ['mawar', 'Mawar', 8, 0.018, 5, 0.19, 0.68],
  ['abu', 'Abu', 260, 0.003, 260, 0.004, 0.66],
  ['malam', 'Kontras tinggi', 90, 0, 90, 0.17, 0.84],
]

const lin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const unlin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const rgb = (L, C, H) => {
  const [a, b] = [C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)]
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}
/** Kepekatan diturunkan sampai warnanya ada di layar biasa. */
const hex = (L, C, H) => {
  let c = C
  while (c > 0 && rgb(L, c, H).some((v) => v < -0.0005 || v > 1.0005)) c -= 0.002
  return '#' + rgb(L, Math.max(c, 0), H).map((v) => Math.round(lin(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')
}
const lum = (h) => [1, 3, 5].map((i) => unlin(parseInt(h.slice(i, i + 2), 16) / 255)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
const beda = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
/** Menggeser terang warna sampai cukup beda dari semua latarnya. */
const cukup = (L, C, H, latar, min, arah) => {
  let l = L
  while (latar.some((b) => beda(hex(l, C, H), b) < min) && l > 0 && l < 1) l += arah * 0.005
  return hex(l, C, H)
}

function buat([id, , h, c, ah, ac, al]) {
  const pekat = id === 'malam'
  const t = { background: pekat ? '#ffffff' : hex(0.972, c, h), surface: pekat ? '#ffffff' : hex(0.99, c / 3, h), dock: hex(0.925, c * 1.4, h) }
  t.ink = pekat ? '#000000' : hex(0.215, Math.min(c, 0.02), h)
  const lt = [t.background, t.surface]
  t.secondary = cukup(pekat ? 0.35 : 0.44, c / 2, h, [...lt, t.dock], 5.5, -1)
  t.red = cukup(al, ac, ah, lt, 3, -1)
  t.interactive = cukup(al, ac, ah, lt, 5.2, -1)
  t.line = hex(pekat ? 0.6 : 0.83, c * 0.8, h)
  t.control = cukup(0.62, c * 0.8, h, lt, 3.6, -1)
  Object.assign(t, { success: '#2c6e49', warning: '#805300', error: '#a3161a', 'dock-line': hex(0.86, c * 1.5, h), pill: t.ink, 'pill-ink': t.background })

  const d = { background: pekat ? '#000000' : hex(0.2, c * 0.9, h), surface: pekat ? '#111111' : hex(0.25, c, h), dock: pekat ? '#161616' : hex(0.268, c * 1.1, h) }
  d.ink = pekat ? '#ffffff' : hex(0.972, c / 2, h)
  const dk = [d.background, d.surface]
  d.secondary = cukup(pekat ? 0.88 : 0.78, c, h, [...dk, d.dock], 6, 1)
  d.red = cukup(al, ac, ah, dk, 4, 1)
  d.interactive = cukup(al + 0.04, ac * 0.85, ah, dk, 6, 1)
  d.line = hex(pekat ? 0.45 : 0.345, c * 1.1, h)
  d.control = cukup(0.6, c, h, dk, 3.6, 1)
  Object.assign(d, { success: '#7cc79a', warning: '#e5b657', error: '#ff9a94', 'dock-line': d.line, pill: hex(pekat ? 0.3 : 0.355, c * 1.2, h), 'pill-ink': d.ink })
  return [t, d]
}

const bawaan = [
  { background: '#faf7ef', surface: '#fdfcf8', ink: '#191917', secondary: '#51514d', red: '#fa492c', interactive: '#bf3117', line: '#c9c6bf', control: '#85827a', success: '#2c6e49', warning: '#8a5a00', error: '#a3161a', dock: '#eee7d7', 'dock-line': '#d8d0bd', pill: '#191917', 'pill-ink': '#faf7ef' },
  { background: '#171613', surface: '#23211d', ink: '#faf7ef', secondary: '#b9b5aa', red: '#fa492c', interactive: '#ff8068', line: '#3b3933', control: '#858177', success: '#7cc79a', warning: '#e5b657', error: '#ff9a94', dock: '#282520', 'dock-line': '#3b3933', pill: '#3d3932', 'pill-ink': '#faf7ef' },
]

let gagal = 0
const css = ['/* Dibuat oleh scripts/tema.mjs. Jangan diubah langsung, jalankan: npm run tema */']
const ts = ['// Dibuat oleh scripts/tema.mjs. Jangan diubah langsung, jalankan: npm run tema', 'export const palettes = [']
for (const p of [['kasir', 'Merah Kasir'], ...daftar]) {
  const [id, nama] = p
  const mode = id === 'kasir' ? bawaan : buat(p)
  mode.forEach((v, gelap) => {
    v['on-red'] = '#191917'
    // Titik di sakelar yang menyala berada di atas warna tinta.
    v.knob = beda(v.red, v.ink) >= 3 ? v.red : v.background
    const cek = [
      ['ink', 'background', 7], ['ink', 'surface', 7], ['ink', 'dock', 7], ['secondary', 'background', 4.5], ['secondary', 'surface', 4.5], ['secondary', 'dock', 4.5],
      ['interactive', 'background', 4.5], ['interactive', 'surface', 4.5], ['red', 'background', 3], ['on-red', 'red', 4.5], ['control', 'background', 3], ['control', 'surface', 3],
      ['success', 'background', 4.5], ['warning', 'background', 4.5], ['error', 'background', 4.5], ['error', 'surface', 4.5], ['pill-ink', 'pill', 7], ['knob', 'ink', 3],
    ]
    for (const [a, b, min] of cek)
      if (beda(v[a], v[b]) < min) {
        gagal++
        console.error(`${nama} ${gelap ? 'gelap' : 'terang'}: ${a} di ${b} hanya ${beda(v[a], v[b]).toFixed(2)}, perlu ${min}`)
      }
    const sel = gelap ? `[data-theme='dark'][data-palette='${id}'], [data-theme='dark'] [data-palette='${id}']` : `${id === 'kasir' ? ':root, ' : ''}[data-palette='${id}']`
    css.push(`${sel} { ${Object.entries(v).map(([k, x]) => `--${k}: ${x};`).join(' ')} }`)
  })
  ts.push(`  { id: '${id}', name: '${nama}', light: '${mode[0].background}', dark: '${mode[1].background}' },`)
}
ts.push(']', '')
if (gagal) process.exit(1)
writeFileSync('src/themes.css', css.join('\n') + '\n')
writeFileSync('src/palettes.ts', ts.join('\n'))
console.log(`${daftar.length + 1} tema, terang dan gelap, kontrasnya lolos semua.`)
