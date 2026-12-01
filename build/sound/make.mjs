// Sons discretos de mesa: node build/sound/make.mjs <pasta das gravações>   (FFMPEG="docker exec -i bazarr ffmpeg")
// Só gravações CC0 (CREDITS.md), secas e curtas: sem camadas, sem reverberação, sem síntese. Cada uma perde o silêncio, é
// cortada ao tempo pedido e nivelada. Saída: web/public/snd/<som>.bin (versões em mp3) e web/src/sndbank.js (índice).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
const SR = 44100, SRC = process.argv[2], FF = (process.env.FFMPEG || 'docker exec -i bazarr ffmpeg').split(' ')
const OUT = new URL('../../web/public/snd/', import.meta.url).pathname, JS = new URL('../../web/src/sndbank.js', import.meta.url).pathname
const ff = (args, input) => { const r = spawnSync(FF[0], [...FF.slice(1), '-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 1 << 28 }); if (r.status) throw new Error(String(r.stderr)); return r.stdout }
const idx = {}
for (const d of readdirSync(SRC, { withFileTypes: true })) if (d.isDirectory()) for (const f of readdirSync(join(SRC, d.name))) idx[`${d.name}/${basename(f, extname(f))}`] = join(SRC, d.name, f)
const C = 'k-casino/', R = 'k-rpg/', n = (b, k) => Array.from({ length: k }, (_, i) => `${b}${i + 1}`)
// som: [gravações, segundos no máximo, nível dB, velocidade]
const K = {
  draw: [n(C + 'card-slide-', 8), 0.3, -30], land: [n(C + 'card-place-', 4), 0.25, -27], cast: [n(C + 'card-slide-', 4), 0.35, -29, 0.9], resolve: [n(C + 'card-place-', 4), 0.25, -29],
  token: [n(C + 'chip-lay-', 3), 0.2, -29], treasure: [[R + 'handleCoins', R + 'handleCoins2'], 0.4, -30], discard: [n(C + 'card-shove-', 4), 0.3, -30], mill: [n(C + 'card-fan-', 2), 0.4, -31],
  shuffle: [[C + 'card-shuffle'], 0.8, -30], counters: [n(C + 'chip-lay-', 3), 0.18, -31, 1.1], attach: [[R + 'clothBelt', R + 'clothBelt2'], 0.35, -30], transform: [n(R + 'bookFlip', 3), 0.4, -30],
  turn: [n(R + 'bookFlip', 3), 0.4, -33], attack: [n(C + 'card-shove-', 4), 0.25, -27, 0.85], block: [n(C + 'chips-collide-', 4), 0.2, -29], damage: [n(R + 'bookPlace', 3), 0.3, -26], damage_big: [n(R + 'bookPlace', 3), 0.45, -22, 0.75],
  destroy: [[R + 'dropLeather', R + 'bookClose'], 0.35, -27], exile: [n(C + 'card-slide-', 6), 0.35, -29, 0.8], bounce: [n(C + 'card-slide-', 5), 0.3, -29, 1.1],
  dice: [n(C + 'dice-throw-', 3), 0.8, -25], diceHit: [n(C + 'die-throw-', 4), 0.18, -29], coin: [[R + 'handleCoins2'], 0.4, -27], slab: [n(R + 'bookPlace', 3), 0.6, -19, 0.55],
}
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true })
const index = {}, hash = createHash('sha1')
let total = 0, many = 0
for (const [k, [files, max, db, rate = 1]] of Object.entries(K)) {
  const parts = []; let at = 0; index[k] = []
  for (const f of files) {
    if (!idx[f]) throw new Error(`gravação em falta: ${f}`)
    const o = ff(['-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-af', `asetrate=${Math.round(SR * rate)},aresample=${SR}`, '-ar', String(SR), 'pipe:1'], readFileSync(idx[f]))
    let x = new Float32Array(o.buffer.slice(o.byteOffset, o.byteOffset + (o.length & ~3))), m = 0
    for (const v of x) m = Math.max(m, Math.abs(v))
    let a = 0; while (a < x.length && Math.abs(x[a]) < m * 0.03) a++
    x = x.slice(Math.max(0, a - 60), Math.max(0, a - 60) + Math.round(max * SR))
    const fade = Math.min(x.length >> 1, Math.round(0.08 * SR)); for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade
    let r = 1e-9; const W = Math.round(0.05 * SR); for (let i = 0; i < x.length; i += W >> 1) { let s = 0; for (let j = i; j < Math.min(x.length, i + W); j++) s += x[j] * x[j]; r = Math.max(r, Math.sqrt(s / W)) }
    let pk = 1e-9; for (const v of x) pk = Math.max(pk, Math.abs(v))
    const g = Math.min(10 ** (db / 20) / r, 0.5 / pk)  // nunca acima de −6 dB de pico
    const mp3 = ff(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-q:a', '4', '-f', 'mp3', '-id3v2_version', '0', 'pipe:1'], Buffer.from(x.map(v => v * g).buffer))
    index[k].push([at, mp3.length, Math.round(x.length / SR * 1000)]); parts.push(mp3); hash.update(mp3); at += mp3.length; total += mp3.length; many++
  }
  writeFileSync(join(OUT, `${k}.bin`), Buffer.concat(parts))
}
writeFileSync(JS, `// gerado por build/sound/make.mjs — não editar: som → versões [início, tamanho, duração em ms] em snd/<som>.bin\nexport const v = '${hash.digest('hex').slice(0, 8)}'\nexport const bank = ${JSON.stringify(index)}\n`)
console.log(`${Object.keys(index).length} sons, ${many} versões, ${(total / 1e3).toFixed(0)} KB`)
