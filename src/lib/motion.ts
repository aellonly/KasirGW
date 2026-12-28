const media = matchMedia('(prefers-reduced-motion: reduce)')
/** Animasi dimatikan lewat perangkat atau lewat Atur, lalu Tampilan. */
const calm = { get matches() { return media.matches || document.documentElement.hasAttribute('data-calm') } }
export const EASE = 'cubic-bezier(0.2, 0.75, 0.2, 1)'
const SPRING = 'cubic-bezier(0.3, 1.6, 0.5, 1)'

/** Semua gerak lewat transform dan opacity, jadi tidak memicu tata letak ulang. */
export function animate(el: Element | null | undefined, frames: Keyframe[], opt: KeyframeAnimationOptions) {
  if (!el || calm.matches) return null
  return el.animate(frames, { easing: EASE, ...opt })
}

const visible = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.offsetWidth > 0)

export const bump = () =>
  void animate(visible('[data-cart]'), [{ transform: 'none' }, { transform: 'scale(1.035)' }, { transform: 'none' }], { duration: 280 })

export const shake = (sel: string) =>
  void animate(document.querySelector(sel), [0, -10, 9, -6, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 340, easing: 'ease-out' })

let flying = 0
/** Bulatan merah meloncat dari produk yang diketuk ke keranjang. */
export function fly(x: number, y: number) {
  if (calm.matches) return
  // Ketukan sangat cepat tidak menumpuk elemen.
  if (flying >= 5) return bump()
  flying++
  requestAnimationFrame(() => {
    const to = visible('[data-cart]')?.getBoundingClientRect()
    if (!to) return void flying--
    const dot = document.createElement('i')
    dot.className = 'fly'
    document.body.append(dot)
    // Saat ukuran tampilan diubah, titik sentuh dan ukuran elemen memakai satuan berbeda.
    const k = dot.getBoundingClientRect().width / 18 || 1
    x /= k
    y /= k
    const dx = (to.left + Math.min(40, to.width / 2)) / k - x
    const dy = (to.top + to.height / 2) / k - y
    const at = (kx: number, ky: number, s: number) => `translate(${x + dx * kx}px, ${y + dy * ky}px) scale(${s})`
    const lift = 46 / Math.max(Math.abs(dy), 46)
    dot.animate(
      [
        { transform: at(0, 0, 0.4), easing: 'ease-out' },
        { transform: at(0.3, dy > 0 ? -lift : 0.3 + lift, 1.15), easing: 'ease-in', offset: 0.4 },
        { transform: at(1, 1, 0.5) },
      ],
      { duration: 420 },
    ).onfinish = () => {
      dot.remove()
      flying--
      bump()
    }
  })
}

/** Lembar yang ditutup meninggalkan salinan yang turun lalu hilang. */
export function leave(d: HTMLDialogElement) {
  if (calm.matches || document.documentElement.classList.contains('scanning')) return
  const g = d.cloneNode(true) as HTMLElement
  g.removeAttribute('open')
  g.removeAttribute('aria-labelledby')
  g.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'))
  g.setAttribute('popover', 'manual')
  g.setAttribute('aria-hidden', 'true')
  g.inert = true
  g.classList.add('leaving')
  g.style.height = `${d.offsetHeight}px`
  document.body.append(g)
  g.showPopover()
  setTimeout(() => g.remove(), 240)
}

/** Angka berjalan dari nilai lama ke nilai baru. */
export function count(el: HTMLElement, from: number, to: number, text: (v: number) => string) {
  if (calm.matches || from === to) return
  const t0 = performance.now()
  let id = 0
  const tick = (t: number) => {
    const k = Math.min(1, Math.max(0, (t - t0) / 320))
    el.textContent = text(k === 1 ? to : Math.round(from + (to - from) * (1 - (1 - k) ** 3)))
    if (k < 1) id = requestAnimationFrame(tick)
  }
  id = requestAnimationFrame(tick)
  return () => {
    cancelAnimationFrame(id)
    el.textContent = text(to)
  }
}

export const pop = (el: Element | null) =>
  void animate(el, [{ transform: 'scale(0.6)' }, { transform: 'none' }], { duration: 240, easing: SPRING })
