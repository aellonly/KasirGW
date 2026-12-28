import { useApp } from './store'

let ctx: AudioContext | null = null
/** Bunyi dan getar menurut pengaturan. Bunyi pendek dibuat langsung, tanpa berkas suara. */
export function beep(kind: 'add' | 'done' = 'add') {
  const { sound, vibrate } = useApp.getState().config
  if (vibrate) navigator.vibrate?.(kind === 'add' ? 12 : [18, 60, 18])
  if (!sound) return
  try {
    ctx ??= new AudioContext()
    void ctx.resume()
    const notes = kind === 'add' ? [1320] : [880, 1320]
    notes.forEach((hz, i) => {
      const [o, g, t] = [ctx!.createOscillator(), ctx!.createGain(), ctx!.currentTime + i * 0.11]
      o.frequency.value = hz
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.008)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1)
      o.connect(g).connect(ctx!.destination)
      o.start(t)
      o.stop(t + 0.11)
    })
  } catch {
    // Perangkat tanpa suara tetap bisa berjualan.
  }
}
