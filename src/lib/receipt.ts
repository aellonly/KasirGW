import { num } from './format'

const W = 760
const PAD = 60
const SANS = 'Manrope, system-ui, sans-serif'
const MONO = "'Roboto Mono', 'Droid Sans Mono', 'Cascadia Mono', Consolas, monospace"
const INK = '#191917'
const RULE = /^-+$/
const TOTAL = /^TOTAL\s+(Rp -?[\d.]+)$/

/** Logo yang gagal dimuat tidak boleh menggagalkan struknya. */
async function loadLogo(url: string) {
  const img = new Image()
  // Tanpa ini, kanvas yang berisi gambar dari alamat lain tidak bisa disimpan.
  img.crossOrigin = 'anonymous'
  img.src = url
  return img.decode().then(() => img, () => null)
}

/** Menggambar struk dari teks yang sama dengan cetakan, supaya isinya selalu cocok. */
export async function drawReceipt(text: string, store: string, logo = ''): Promise<HTMLCanvasElement> {
  const picture = logo ? await loadLogo(logo) : null
  await Promise.all([document.fonts.load(`800 40px ${SANS}`), document.fonts.load(`500 20px ${SANS}`)]).catch(() => {})
  const lines = text.split('\n')
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!

  const cols = Math.max(32, ...lines.map((l) => l.length))
  g.font = `500 100px ${MONO}`
  const size = Math.min(33, ((W - PAD * 2) / (cols * g.measureText('0').width)) * 100)
  const row = Math.round(size * 1.52)
  const x0 = (W - (g.measureText('0').width / 100) * size * cols) / 2

  // Nama toko dipisah dari alamat dan telepon di bawahnya.
  const squash = (s: string) => s.replace(/\s+/g, '')
  let head = 0
  for (let got = ''; head < lines.length && !RULE.test(lines[head]) && got !== squash(store); head++) got += squash(lines[head])
  const firstRule = lines.findIndex((l) => RULE.test(l))
  if (!store || head > firstRule) head = 1

  type Item = { h: number; draw: (y: number) => void }
  const fit = (s: string, weight: number, max: number, width: number) => {
    g.font = `${weight} ${max}px ${SANS}`
    const w = g.measureText(s).width
    if (w > width) g.font = `${weight} ${(max * width) / w}px ${SANS}`
  }
  const name = (store || lines[0]).trim()
  const items: Item[] = []
  if (picture) {
    const k = Math.min(280 / picture.width, 150 / picture.height)
    const [w, h] = [picture.width * k, picture.height * k]
    items.push({ h: h + 14, draw: (y) => g.drawImage(picture, (W - w) / 2, y, w, h) })
  }
  items.push(
    {
      h: 78,
      draw: (y) => {
        fit(name, 800, 50, W - PAD * 2 - 20)
        const w = g.measureText(name).width
        g.fillText(name, (W - w) / 2, y + 48)
        g.fillStyle = '#fa492c'
        g.fillText('.', (W + w) / 2, y + 48)
        g.fillStyle = INK
      },
    },
  )
  lines.slice(head).forEach((l, i) => {
    const total = TOTAL.exec(l)
    if (RULE.test(l))
      items.push({
        h: 34,
        draw: (y) => {
          g.save()
          g.strokeStyle = '#85827a'
          g.lineWidth = 2
          g.setLineDash([8, 7])
          g.beginPath()
          g.moveTo(x0, y + 15)
          g.lineTo(W - x0, y + 15)
          g.stroke()
          g.restore()
        },
      })
    else if (total)
      items.push({
        h: 72,
        draw: (y) => {
          fit(total[1], 800, 46, W - x0 * 2 - 150)
          g.fillText(total[1], W - x0 - g.measureText(total[1]).width, y + 48)
          g.font = `800 32px ${SANS}`
          g.fillText('Total', x0, y + 48)
        },
      })
    else if (head + i < firstRule)
      items.push({
        h: 33,
        draw: (y) => {
          const s = l.trim()
          fit(s, 500, 23, W - PAD * 2)
          g.fillText(s, (W - g.measureText(s).width) / 2, y + 23)
        },
      })
    else
      items.push({
        h: row,
        draw: (y) => {
          g.font = `500 ${size}px ${MONO}`
          g.fillText(l, x0, y + size)
        },
      })
  })

  const M = 34
  const H = items.reduce((n, i) => n + i.h, 0) + PAD * 2 + M * 2
  // Kanvas HP dibatasi, jadi struk yang sangat panjang diperkecil.
  const k = Math.min(1, 12_000 / H)
  c.width = Math.round(W * k)
  c.height = Math.round(H * k)
  g.scale(k, k)
  g.fillStyle = '#ddd7c8'
  g.fillRect(0, 0, W, H)
  // Kertas dengan tepi sobekan di atas dan bawah.
  const teeth = 40
  const step = (W - 48) / teeth
  g.fillStyle = '#fdfcf8'
  g.beginPath()
  g.moveTo(24, M)
  for (let i = 0; i < teeth; i++) g.lineTo(24 + step * (i + 0.5), M - 10), g.lineTo(24 + step * (i + 1), M)
  g.lineTo(W - 24, H - M)
  for (let i = teeth; i > 0; i--) g.lineTo(24 + step * (i - 0.5), H - M + 10), g.lineTo(24 + step * (i - 1), H - M)
  g.fill()
  g.fillStyle = INK
  let y = M + PAD
  for (const i of items) {
    i.draw(y)
    y += i.h
  }
  return c
}

export const receiptName = (no: string) => `struk-${no.replace(/[^\w-]/g, '-')}.png`
export const receiptAlt = (no: string, total: number) => `Struk ${no}, total Rp ${num(total)}`
