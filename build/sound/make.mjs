// Sons discretos de mesa: node build/sound/make.mjs <pasta das gravações>   (FFMPEG="docker exec -i bazarr ffmpeg")
// Gravações CC0 e sons do Stable Audio Open (ia/<som>_<n>.wav) (CREDITS.md), secos e curtos: sem camadas, sem reverberação. Cada
// um começa no acontecimento principal, é cortado ao tempo pedido e nivelado. Saída: web/public/snd/<som>.bin (versões em mp3) e web/src/sndbank.js (índice).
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
const ia = k => [0, 1, 2].map(i => `ia/${k}_${i}`)
const K = {
  draw: [[...ia('draw'), ...n(C + 'card-slide-', 8)], 0.35, -30], land: [[...ia('land'), ...n(C + 'card-place-', 4)], 0.3, -27], cast: [[...ia('stack_in'), ...ia('spell'), ...n(C + 'card-slide-', 4)], 0.6, -29], resolve: [n(C + 'card-place-', 4), 0.25, -29],
  tap: [[...ia('tap'), ...n(C + 'card-shove-', 4)], 0.25, -32], token: [n(C + 'chip-lay-', 3), 0.2, -29], treasure: [[R + 'handleCoins', R + 'handleCoins2'], 0.4, -30], discard: [n(C + 'card-shove-', 4), 0.3, -30], mill: [n(C + 'card-fan-', 2), 0.4, -31],
  shuffle: [[...ia('shuffle'), C + 'card-shuffle'], 0.9, -30], counters: [n(C + 'chip-lay-', 3), 0.18, -31, 1.1], attach: [[R + 'clothBelt', R + 'clothBelt2'], 0.35, -30], transform: [n(R + 'bookFlip', 3), 0.4, -30],
  turn: [n(R + 'bookFlip', 3), 0.4, -33], attack: [[...ia('attack'), R + 'knifeSlice', R + 'drawKnife2', ...n(C + 'card-shove-', 2)], 0.45, -28], block: [[...ia('block'), R + 'chop', R + 'metalPot1', ...n(C + 'chips-collide-', 2)], 0.35, -28], damage: [[...ia('damage'), R + 'chop', ...n(R + 'bookPlace', 3)], 0.35, -26], damage_big: [[...ia('damage_big'), ...n(R + 'bookPlace', 3)], 0.6, -23],
  destroy: [[...ia('destroy'), R + 'dropLeather', R + 'bookClose'], 0.5, -28], exile: [n(C + 'card-slide-', 6), 0.35, -29, 0.8], bounce: [n(C + 'card-slide-', 5), 0.3, -29, 1.1], lifegain: [[...ia('lifegain'), C + 'chips-stack-1'], 0.8, -31],
  stack_trig: [ia('stack_trig'), 0.25, -32], stack_act: [ia('stack_act'), 0.3, -31], stack_out: [ia('stack_out'), 0.35, -31], countered: [ia('countered'), 0.4, -27],
  ...Object.fromEntries([['k_haste', 0.4], ['k_flying', 0.6], ['k_trample', 0.6, -25], ['k_first', 0.35], ['k_double', 0.5], ['k_death', 0.4], ['k_lifelink', 0.5], ['k_menace', 0.6], ['k_vigil', 0.4], ['k_big', 0.6, -24]].map(([k, t, d]) => [k, [ia(k), t, d || -28]])),
  ...Object.fromEntries('claws bite sword arrow horn smash dive thunder fire ice leaf holy metal goo rot blood prism'.split(' ').map(k => [`atk_${k}`, [ia(`atk_${k}`), 0.5, -26]])),
  dice: [n(C + 'dice-throw-', 3), 0.8, -25], diceHit: [n(C + 'die-throw-', 4), 0.18, -29], coin: [[R + 'handleCoins2'], 0.4, -27], slab: [[...ia('slab'), ...n(R + 'bookPlace', 2), R + 'doorClose_1'], 0.8, -21],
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
    // o acontecimento principal: da janela mais forte para trás, até ficar 18 dB abaixo
    const Q = 441, E = []; for (let i = 0; i + Q <= x.length; i += Q) { let s = 0; for (let j = 0; j < Q; j++) s += x[i + j] ** 2; E.push(Math.sqrt(s / Q)) }
    const top = Math.max(...E), pk0 = E.indexOf(top); let a = pk0; while (a > 0 && E[a - 1] > top * 0.18 && pk0 - a < 12) a--
    if (!f.startsWith('ia/')) { a = 0; while (a < E.length && E[a] < m * 0.02) a++ }
    x = x.slice(Math.max(0, (a - 1) * Q), Math.max(0, (a - 1) * Q) + Math.round(max * SR))
    for (let i = 0; i < 88 && i < x.length; i++) x[i] *= i / 88
    const fade = Math.min(x.length >> 1, Math.round(Math.min(0.2, max * 0.35) * SR)); for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade
    let r = 1e-9; const W = Math.round(0.05 * SR); for (let i = 0; i < x.length; i += W >> 1) { let s = 0; for (let j = i; j < Math.min(x.length, i + W); j++) s += x[j] * x[j]; r = Math.max(r, Math.sqrt(s / W)) }
    let pk = 1e-9; for (const v of x) pk = Math.max(pk, Math.abs(v))
    const g = Math.min(10 ** (db / 20) / r, 0.5 / pk)  // nunca acima de −6 dB de pico
    const mp3 = ff(['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-q:a', '4', '-f', 'mp3', '-id3v2_version', '0', 'pipe:1'], Buffer.from(x.map(v => v * g).buffer))
    const isIa = f.startsWith('ia/'), nth = files.slice(0, files.indexOf(f) + 1).filter(y => y.startsWith('ia/') === isIa).length
    index[k].push([at, mp3.length, Math.round(x.length / SR * 1000), (isIa ? 'ia' : 'g') + nth]); parts.push(mp3); hash.update(mp3); at += mp3.length; total += mp3.length; many++
  }
  writeFileSync(join(OUT, `${k}.bin`), Buffer.concat(parts))
}
writeFileSync(JS, `// gerado por build/sound/make.mjs — não editar: som → versões [início, tamanho, duração em ms] em snd/<som>.bin\nexport const v = '${hash.digest('hex').slice(0, 8)}'\nexport const bank = ${JSON.stringify(index)}\n`)
console.log(`${Object.keys(index).length} sons, ${many} versões, ${(total / 1e3).toFixed(0)} KB`)
