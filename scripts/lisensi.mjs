// Mengumpulkan lisensi pustaka yang ikut di dalam aplikasi ke src/lisensi.txt.
// Jalankan setelah menambah atau memperbarui pustaka: npm run lisensi
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const cargo = (...a) => execFileSync('cargo', a, { encoding: 'utf8', maxBuffer: 1 << 28 })
const used = new Set()
for (const t of ['x86_64-pc-windows-msvc', 'aarch64-linux-android', 'armv7-linux-androideabi'])
  for (const l of cargo('tree', '-p', 'kasir', '-e', 'normal', '--target', t, '--prefix', 'none', '-f', '{p}').split('\n')) {
    const [name, ver] = l.split(' ')
    if (ver) used.add(`${name} ${ver.slice(1)}`)
  }
const libs = JSON.parse(cargo('metadata', '--format-version', '1', '--locked')).packages
  .filter((p) => p.source && used.has(`${p.name} ${p.version}`))
  .map((p) => ({ name: `${p.name} ${p.version}`, license: p.license ?? 'lihat berkas', dir: dirname(p.manifest_path) }))
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages
for (const [dir, p] of Object.entries(lock))
  if (dir && !p.dev && !p.optional && existsSync(dir)) libs.push({ name: `${dir.replace(/.*node_modules\//, '')} ${p.version}`, license: p.license ?? '', dir })

// Teks yang sama persis cukup ditulis sekali.
const texts = new Map()
const without = []
for (const l of libs) {
  const files = readdirSync(l.dir).filter((f) => /^(licen[sc]e|copying|notice|unlicense)/i.test(f) && /^[^.]+(\.(txt|md))?$/i.test(f))
  if (!files.length) without.push(`${l.name} (${l.license})`)
  for (const f of files) {
    const t = readFileSync(join(l.dir, f), 'utf8').replace(/\r\n/g, '\n').trim()
    texts.set(t, [...(texts.get(t) ?? []), l.name])
  }
}
const line = '-'.repeat(48)
let out = `KasirGW memakai ${libs.length} pustaka sumber terbuka.\nVersi Android juga memakai AndroidX dan Material Components (Apache License 2.0) serta Google ML Kit.\n`
for (const [t, names] of [...texts].sort((a, b) => (a[1][0] < b[1][0] ? -1 : 1))) out += `\n${line}\n${[...new Set(names)].sort().join(', ')}\n\n${t}\n`
if (without.length) out += `\n${line}\nTanpa berkas lisensi di paketnya:\n${without.sort().join('\n')}\n`
writeFileSync('src/lisensi.txt', out)
console.log(libs.length, 'pustaka,', Math.round(out.length / 1024), 'KB,', without.length, 'tanpa berkas')
