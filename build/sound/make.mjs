// Gera os sons do Grimório: node build/sound/make.mjs <pasta das gravações> [só,estes]
// Entrada: pacotes CC0 (ver CREDITS.md), descompactados em subpastas. Saída: web/public/snd/<som>.bin (as versões do som em
// mp3, seguidas) e web/src/sndbank.js (índice: som → versões [início, tamanho, duração ms]; v muda quando os sons mudam). Precisa de um ffmpeg (FFMPEG="docker exec -i bazarr ffmpeg").
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join, basename, extname } from 'node:path'
import * as D from './dsp.mjs'
const { SR, rnd, pick, hp, lp, bp, sweep, env, hump, fade, drive, reverse, rate, cut, gain, white, osc, whoosh, boom, thump, modal, bell, glass, metal, gong, wood, shimmer, choir, brass, strings, pluck, crackle, zap, fire, wind, chirp, mix, reverb, master } = D
const SRC = process.argv[2], ONLY = process.argv[3]?.split(',')
const FF = (process.env.FFMPEG || 'docker exec -i bazarr ffmpeg').split(' ')
const OUT = new URL('../../web/public/snd/', import.meta.url).pathname, JS = new URL('../../web/src/sndbank.js', import.meta.url).pathname
const ff = (args, input) => { const r = spawnSync(FF[0], [...FF.slice(1), '-hide_banner', '-loglevel', 'error', ...args], { input, maxBuffer: 1 << 28 }); if (r.status) throw new Error(`ffmpeg: ${r.stderr}`); return r.stdout }
const idx = {}
for (const d of readdirSync(SRC, { withFileTypes: true })) if (d.isDirectory()) for (const f of readdirSync(join(SRC, d.name))) idx[`${d.name.replace(/^oga-/, '')}/${basename(f, extname(f)).replace(/^(sfx100v2_|bfh1_)/, '')}`] = join(SRC, d.name, f)
const cache = {}
// gravação: mono, sem o silêncio do início, com pico a 0,9
function S(name, r = 1, a = 0, len) {
  if (!cache[name]) {
    if (!idx[name]) throw new Error(`gravação em falta: ${name}`)
    const o = ff(['-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', String(SR), 'pipe:1'], readBin(idx[name])), x = new Float32Array(o.buffer.slice(o.byteOffset, o.byteOffset + (o.length & ~3)))
    let m = 0; for (const v of x) m = Math.max(m, Math.abs(v))
    let s = 0; while (s < x.length && Math.abs(x[s]) < m * 0.02) s++
    cache[name] = x.slice(Math.max(0, s - 40)).map(v => (v / (m || 1)) * 0.9)
  }
  let x = cache[name]
  if (r !== 1) x = rate(x, r)
  return a || len ? cut(x, a, len) : new Float32Array(x)
}
import { readFileSync } from 'node:fs'
const readBin = p => readFileSync(p)
const of = (base, n, pad = 2) => Array.from({ length: n }, (_, k) => `${base}${String(k + 1).padStart(pad, '0')}`)
const V = xs => r => xs[r % xs.length]  // versão r → gravação r
const UI = -31, TINY = -28, SMALL = -24, MID = -20.5, BIG = -17, HUGE = -14.5
const CH = { W: [76, 83, 88], U: [69, 76, 81], B: [45, 52, 56], R: [57, 64, 69], G: [55, 62, 67], M: [64, 71, 76, 83], C: [62, 69, 74] }

const slide = V(of('k-casino/card-slide-', 8, 1)), place = V(of('k-casino/card-place-', 4, 1)), shove = V(of('k-casino/card-shove-', 4, 1))
const chips = V(of('k-casino/chips-collide-', 4, 1)), coins = V(of('rpg/item_coins_', 4)), gem = V(of('rpg/item_gem_', 4)), stone = V(of('rpg/item_stone_', 4)), blade = V(of('rpg/blade_', 3))
const splash = V(of('water/splash_', 15)), slime = V(of('water/slime_', 16)), bubble = V(of('water/bubble_', 3)), glassB = V(of('break/glass_breaking_', 6)), glassH = V(of('break/glass_hit_', 2))
const rockB = V(of('break/rock_breaking_', 3)), rockF = V(of('break/rock_falling_', 9)), woodB = V(of('break/wood_breaking_', 4)), woodH = V(of('woodmetal/wood_hit_', 9)), metalH = V(of('break/metal_hit_', 6)), metalF = V(of('break/metal_falling_', 5)), hitB = V(of('break/hit_', 13))
const fireS = V(of('rpg/spell_fire_', 7)), spell = V(of('rpg/spell_', 2)), cloth = V(of('k-rpg/cloth', 4, 1)), chain = V(of('rpg/chain_', 3)), slam = V(of('100/slam_', 7)), paper = V(of('100/paper_', 4)), book = V(of('rpg/book_', 4))

// camadas por cor: a textura de cada cor de mana
const color = {
  W: (s = 0.9) => [[0, choir(s, [64, 71, 76], { att: 0.12, f: [800, 1300, 2900] }), 0.5], [0.02, shimmer(s, CH.W, 16), 0.7], [0, gain(bell(88, s), 0.18)]],
  U: (s = 0.9) => [[0, whoosh(s, 350, 1500, 1.6, 0.4), 0.45], [0.03, shimmer(s, [81, 88, 93], 14), 0.55], [0.1, rate(S(bubble(Math.floor(rnd(3)))), 1.3), 0.35]],
  B: (s = 0.9) => [[0, choir(s, [40, 46, 47], { att: 0.15, f: [420, 800, 2200], bright: 0.4 }), 0.8], [0, lp(whoosh(s, 900, 160, 0.9, 0.6), 1400), 0.6], [0.05, reverse(env(shimmer(s * 0.6, [62, 63, 69], 8), 0.01, 3)), 0.35]],
  R: (s = 0.9) => [[0, fade(fire(s, 1100), 0.03, s * 0.6), 0.8], [0, S(fireS(Math.floor(rnd(7)))), 0.7], [0.02, boom(0.4, 90, 40), 0.3]],
  G: (s = 0.9) => [[0, hump(sweep(white(s), 1800, 4200, 0.6), 0.35), 0.28], [0.02, S(woodB(Math.floor(rnd(4))), 0.8), 0.22], [0.05, strings(s, [43, 50, 55], { att: 0.1, top: 1500 }), 0.45], [0.1, shimmer(s * 0.8, [67, 74, 79], 7), 0.3]],
  M: (s = 1) => [[0, shimmer(s, [64, 71, 76, 80, 83], 26), 0.8], [0, choir(s, [57, 64, 69], { att: 0.15 }), 0.4], [0, whoosh(s, 300, 3000, 1.4, 0.6), 0.25]],
  C: (s = 0.8) => [[0, metal(310, s), 0.25], [0, osc(s, 110, 108, 'tri').map((v, i, a) => v * Math.exp(-4 * i / a.length)), 0.35], [0.03, shimmer(s, [69, 74, 81], 6), 0.4]],
}
const RV = { small: { t60: 0.5, wet: 0.12, size: 0.6 }, room: { t60: 0.9, wet: 0.2 }, hall: { t60: 1.7, wet: 0.28, size: 1.3 }, cave: { t60: 2.4, wet: 0.34, damp: 3200, size: 1.6 } }

// ---------- os sons: nome: [versões, nível dB, r → camadas, reverberação] ----------
const K = {
  // interface
  ui_click: [3, UI, r => [[0, S(`k-ui/click${[1, 2, 4][r]}`), 1], [0, wood(900 + 120 * r, 0.06), 0.15]]],
  ui_tab: [2, UI, r => [[0, S(shove(r), 1.5), 0.8], [0, wood(700, 0.08), 0.2]]],
  ui_on: [2, UI, r => [[0, S(`k-ui/switch${[3, 7][r]}`), 1], [0.01, pluck(79, 0.25), 0.12]]],
  ui_off: [2, UI, r => [[0, S(`k-ui/switch${[4, 8][r]}`), 1], [0.01, pluck(72, 0.25), 0.12]]],
  ui_open: [3, UI, r => [[0, S(`k-rpg/bookFlip${r + 1}`, 1.15), 1], [0, whoosh(0.22, 500, 1900, 1, 0.4), 0.15]]],
  ui_close: [2, UI, r => [[0, S(['k-rpg/bookClose', 'k-rpg/bookPlace1'][r], 1.2), 1]]],
  ui_ok: [2, TINY, r => [[0, pluck(76 + r, 0.5), 0.5], [0.09, pluck(83 + r, 0.7), 0.5], [0.09, gem_(r), 0.1]], RV.small],
  ui_err: [2, TINY, r => [[0, wood(190 - 20 * r, 0.18), 0.9], [0.11, wood(150 - 15 * r, 0.22), 0.9]], RV.small],
  ui_note: [2, TINY, r => [[0, bell(86 + 2 * r, 0.9), 0.5], [0.07, bell(91 + 2 * r, 1), 0.35]], RV.small],
  zoom: [2, UI, r => [[0, S(slide(r + 3), 1.4), 0.5], [0, whoosh(0.18, 500, 2400, 1.2, 0.5), 0.5]]],
  click: [2, UI, r => [[0, S(`k-ui/click${r + 1}`), 1]]],
  deck_add: [4, TINY, r => [[0, S(slide(r), 1.1), 0.5], [0.06, S(place(r)), 1]]],
  deck_remove: [3, TINY, r => [[0, S(shove(r), 1.1), 1], [0.05, whoosh(0.18, 1600, 500, 1, 0.4), 0.2]]],
  deck_save: [2, TINY, r => [[0, S(['k-rpg/bookClose', 'rpg/book_04'][r]), 1], [0.12, bell(79, 0.8), 0.2]], RV.small],
  deck_open: [2, TINY, r => [[0, S(['k-rpg/bookOpen', 'rpg/book_01'][r]), 1], [0.1, S(`k-rpg/bookFlip${r + 1}`), 0.5]], RV.small],
  pack_open: [2, SMALL, r => [[0, S(`k-casino/cards-pack-open-${r + 1}`), 1], [0.35, S(`k-casino/cards-pack-take-out-${r + 1}`), 0.8], [0.4, shimmer(0.7, CH.M, 10), 0.4]], RV.small],
  pick: [3, SMALL, r => [[0, S(slide(r + 2)), 0.9], [0.1, S(place(r)), 0.8], [0.1, gem_(r), 0.25]], RV.small],
  msg: [2, TINY, r => [[0, pluck(79 + 3 * r, 0.4, 0.2), 0.6], [0.06, pluck(84 + 3 * r, 0.5, 0.2), 0.5]], RV.small],
  join: [2, SMALL, r => [[0, S(`k-rpg/doorOpen_${r + 1}`), 0.7], [0.25, bell(79, 0.9), 0.35], [0.33, bell(83, 0.9), 0.3]], RV.room],
  leave: [2, SMALL, r => [[0, S(`k-rpg/doorClose_${r + 1}`), 1]], RV.room],
  your_turn: [2, SMALL, r => [[0, bell(74, 1.3), 0.5], [0.12, bell(81 + r * 2, 1.5), 0.5], [0, whoosh(0.4, 300, 1200, 1, 0.5), 0.2]], RV.room],
  clock_tick: [2, TINY, r => [[0, wood(1500 - 300 * r, 0.06), 1], [0, S('k-rpg/metalClick', 1.3), 0.35]]],
  clock_end: [1, MID, () => [[0, gong(140, 1.8), 0.6], [0, metal(880, 0.5), 0.3], [0.18, metal(880, 0.5), 0.3], [0.36, metal(880, 0.6), 0.3]], RV.room],
  coins: [4, SMALL, r => [[0, S(coins(r)), 1], [0.08, S(['k-rpg/handleCoins', 'k-rpg/handleCoins2'][r % 2]), 0.5]], RV.small],
  bet: [3, SMALL, r => [[0, S(`k-casino/chips-stack-${r + 1}`), 1], [0.12, S(chips(r)), 0.5]]],
  trophy: [1, BIG, () => [[0, brass(0.45, [60, 64, 67]), 0.6], [0.28, brass(1.5, [64, 67, 72, 76], { top: 3400, hold: 0.5 }), 0.8], [0.28, shimmer(1.5, CH.W, 26), 0.5], [0.28, S(coins(1)), 0.3], [0.28, boom(0.8, 90, 45), 0.4]], RV.hall],
  tour_start: [1, BIG, () => [[0, gong(98, 2.6), 0.6], [0, boom(0.8, 80, 40), 0.5], [0.15, brass(1.1, [50, 57, 62], { top: 1900 }), 0.6]], RV.hall],
  tick: [3, TINY, r => [[0, wood(1100 + 200 * r, 0.05), 0.8], [0, S(`k-ui/click${r + 3}`), 0.5]]],

  // cartas e mesa
  draw: [8, SMALL, r => [[0, S(slide(r), rnd(0.96, 1.06)), 1]]],
  draw_many: [3, SMALL, r => [0, 1, 2].map(k => [k * 0.1, S(slide(r * 2 + k), rnd(0.95, 1.1)), 1])],
  tap: [6, TINY, r => [[0, S(r < 4 ? shove(r) : place(r - 4), rnd(1.05, 1.2)), 1]]],
  untap: [3, TINY, r => [[0, S(`k-casino/card-fan-${1 + r % 2}`, 1 + 0.1 * r), 1]]],
  discard: [4, SMALL, r => [[0, S(slide(r), 0.9), 0.7], [0.08, S(paper(r)), 0.5], [0.16, S(place(r), 0.85), 0.9]]],
  mill: [3, SMALL, r => [0, 1, 2, 3].map(k => [k * 0.055, S(slide(r + k), rnd(1.1, 1.3)), 0.8])],
  shuffle: [3, SMALL, r => [[0, S('k-casino/card-shuffle', 1 + 0.07 * r), 1], [0.5, S(`k-casino/card-fan-${1 + r % 2}`), 0.5]]],
  mulligan: [2, SMALL, r => [[0, S(`k-casino/cards-pack-take-out-${r + 1}`), 0.8], [0.25, S('k-casino/card-shuffle', 1.05), 1]]],
  land: [4, MID, r => [[0, S(place(r)), 0.7], [0.02, thump(0.25, 130, 60), 0.6]]],
  land_W: [3, MID, r => [[0, S(place(r)), 0.5], [0, fade(wind(1.3, 700), 0.15, 0.7), 0.7], [0.15, shimmer(1, [76, 81, 88], 7), 0.35]], RV.room],
  land_U: [3, MID, r => [[0, S(place(r)), 0.4], [0.02, S(splash(r * 3 + 1)), 0.9], [0, fade(S('water/loop_water_02', 1, 0.2 * r, 1.2), 0.1, 0.6), 0.45]], RV.room],
  land_B: [3, MID, r => [[0, S(place(r), 0.85), 0.4], [0.02, S(slime(r * 4 + 2), 0.75), 0.6], [0.1, S(bubble(r), 0.7), 0.5], [0, lp(choir(1.2, [38, 44], { f: [350, 700, 1900], bright: 0.2 }), 900), 0.6]], RV.cave],
  land_R: [3, MID, r => [[0, S(rockF(r * 2)), 0.8], [0.03, boom(0.7, 75, 32), 0.7], [0.1, S(rockF(r + 4), 0.8), 0.4]], RV.room],
  land_G: [3, MID, r => [[0, S(woodH(r + 2), 0.85), 0.5], [0, hump(sweep(white(1.1), 2400, 3600, 0.5), 0.3), 0.22], ...[0.35, 0.5, 0.62].map(t => [t + 0.05 * r, chirp(3000 + 300 * r), 0.12, 0.4]), [0.02, thump(0.2, 110, 60), 0.4]], RV.room],
  token: [4, SMALL, r => [[0, S(`k-casino/chip-lay-${1 + r % 3}`), 0.8], [0.03, S(place(r), 1.1), 0.5], [0.02, shimmer(0.4, CH.C, 5), 0.3]], RV.small],
  treasure: [3, SMALL, r => [[0, S(coins(r)), 1], [0.05, S(gem(r)), 0.6], [0.06, shimmer(0.6, [88, 93, 95], 7), 0.35]], RV.small],
  food: [2, SMALL, r => [[0, S(`creature/eat_0${r + 1}`), 0.8], [0, S('k-rpg/cloth1'), 0.4]]],
  clue: [2, SMALL, r => [[0, S(paper(r)), 1], [0.12, bell(84, 0.7), 0.2]], RV.small],
  blood: [2, SMALL, r => [[0, S(slime(r + 8), 0.8), 0.8], [0.05, boom(0.3, 70, 45), 0.4]], RV.small],
  counters: [4, SMALL, r => [[0, S(gem(r)), 0.7], [0.02, pluck(72 + 2 * r, 0.5), 0.5]], RV.small],
  counters_minus: [3, SMALL, r => [[0, S(slime(r), 0.9), 0.5], [0.02, pluck(60 - 2 * r, 0.5), 0.6], [0, whoosh(0.3, 1200, 300, 1, 0.3), 0.3]], RV.small],
  pump: [3, SMALL, r => [[0, sweep(drive(osc(0.5, 70, 190, 'saw'), 1.5), 250, 2200, 1, 'lp').map((v, i, a) => v * Math.min(1, i / 2000) * (1 - i / a.length)), 0.5], [0, whoosh(0.5, 300, 2000, 1.2, 0.7), 0.5], [0.28, S(hitB(r)), 0.3]], RV.small],
  attach: [3, SMALL, r => [[0, S(chain(r)), 0.6], [0.1, S(`k-rpg/${['beltHandle1', 'clothBelt', 'handleSmallLeather'][r]}`), 0.7], [0.18, metal(900 + 150 * r, 0.3), 0.2]], RV.small],
  transform: [3, MID, r => [[0, reverse(env(shimmer(0.5, CH.M, 10), 0.005, 2)), 0.6], [0, whoosh(0.7, 250, 3200, 1.6, 0.7), 0.6], [0.5, S(`k-rpg/bookFlip${r + 1}`), 0.4], [0.5, shimmer(0.9, CH.M, 16), 0.7], [0.5, boom(0.4, 100, 50), 0.35]], RV.room],
  scry: [2, SMALL, r => [[0, S(slide(r)), 0.5], [0.02, shimmer(0.8, [81, 86, 93], 9), 0.6], [0, whoosh(0.6, 1500, 2600, 2, 0.5), 0.2]], RV.room],
  energy: [3, SMALL, r => [[0, zap(0.25, 1500 + 400 * r), 0.5], [0, osc(0.3, 200, 1700, 'saw').map((v, i, a) => v * (1 - i / a.length)), 0.12], [0.1, shimmer(0.4, [91, 98], 5), 0.4]], RV.small],

  // magias
  ...Object.fromEntries('WUBRGMC'.split('').map(c => [`cast_${c}`, [3, MID, r => [[0, S(slide(r)), 0.35], ...color[c](0.95 + 0.1 * r)], c === 'B' ? RV.cave : RV.hall]])),
  cast: [2, MID, r => [[0, S(slide(r)), 0.4], ...color.C(0.8)], RV.room],
  resolve: [3, SMALL, r => [[0, S(place(r)), 0.7], [0, lp(whoosh(0.35, 1500, 400, 0.8, 0.3), 2500), 0.5], [0.02, thump(0.18, 110, 60), 0.4]], RV.small],
  etb_creature: [4, MID, r => [[0, S(place(r), 0.9), 0.5], [0.01, thump(0.3, 120, 48), 0.8], [0.02, S(`k-rpg/footstep0${r + 1}`, 0.8), 0.5]], RV.small],
  etb_big: [3, BIG, r => [[0, boom(0.7, 85, 34), 0.8], [0.01, S(slam(r * 2), 0.8), 0.6], [0.05, S(rockF(r + 1), 0.9), 0.35]], RV.room],
  etb_artifact: [3, MID, r => [[0, S(metalH(r)), 0.7], [0.02, metal(220 + 60 * r, 0.8), 0.35], [0.1, S('k-rpg/metalLatch'), 0.3]], RV.room],
  etb_enchantment: [3, MID, r => [[0, shimmer(1.2, [71, 76, 83, 88], 18), 0.8], [0, choir(1.2, [59, 64], { att: 0.3 }), 0.35], [0, glass(88 + r, 0.9), 0.15]], RV.hall],
  etb_planeswalker: [2, BIG, r => [[0, gong(110 + 12 * r, 2.4), 0.5], [0.05, brass(1.3, [50, 57, 62], { top: 2200, att: 0.15 }), 0.6], [0, whoosh(1, 200, 2600, 1.3, 0.8), 0.4], [0.1, shimmer(1.4, CH.M, 16), 0.4]], RV.hall],
  etb_battle: [1, BIG, () => [[0, boom(0.8, 70, 36), 0.8], [0.2, boom(0.8, 70, 36), 0.6], [0.1, brass(1, [45, 52], { top: 1500 }), 0.6]], RV.hall],
  etb_vehicle: [2, MID, r => [[0, S(`100/machine_0${r + 1}`, 0.9, 0, 1), 0.6], [0.05, S(metalH(r + 2), 0.8), 0.5]], RV.room],
  spell_instant: [3, MID, r => [[0, whoosh(0.4, 500, 3600, 1.5, 0.35), 0.8], [0.12, S(spell(r)), 0.4], [0.14, shimmer(0.5, CH.C, 8), 0.4]], RV.room],
  spell_sorcery: [3, MID, r => [[0, whoosh(0.8, 250, 2200, 1.2, 0.7), 0.7], [0.5, boom(0.5, 95, 42), 0.5], [0.5, S(spell(r)), 0.5]], RV.hall],
  counter: [3, MID, r => [[0, reverse(env(shimmer(0.35, [81, 88], 8), 0.004, 2)), 0.5], [0.3, S(glassH(r)), 0.7], [0.3, zap(0.25, 2000), 0.25]], RV.room],
  countered: [4, MID, r => [[0, S(glassB(r)), 0.8], [0.02, whoosh(0.6, 3800, 300, 1, 0.15), 0.5], [0.05, gain(choir(0.6, [62, 63], { att: 0.02 }), 0.25)]], RV.room],
  trigger: [4, TINY, r => [[0, glass(88 + [0, 3, 5, 7][r], 0.6), 0.6], [0.02, shimmer(0.4, [93, 95], 4), 0.4]], RV.small],
  activate: [3, TINY, r => [[0, S('k-rpg/metalClick', 1 + 0.1 * r), 0.5], [0.01, whoosh(0.3, 700, 2200, 1.4, 0.4), 0.5], [0.06, pluck(74 + 2 * r, 0.4), 0.3]], RV.small],

  // combate
  combat: [2, MID, r => [[0, boom(0.5, 92, 46), 0.9], [0.16, boom(0.45, 84, 44), 0.7], [0.4, boom(0.6, 98, 46), 1], [0.4, S(slam(r)), 0.25]], RV.hall],
  attack: [4, MID, r => [[0, whoosh(0.32, 400, 2800, 1.4, 0.6), 0.8], [0.02, S(blade(r)), 0.45], [0.2, thump(0.2, 110, 50), 0.4]], RV.room],
  block: [4, MID, r => [[0, S(woodH(r * 2)), 0.6], [0, S(metalH(r)), 0.6], [0, thump(0.2, 130, 60), 0.6]], RV.small],
  damage: [5, MID, r => [[0, S(hitB(r)), 0.9], [0, thump(0.2, 140, 55), 0.6]], RV.small],
  damage_mid: [4, BIG, r => [[0, S(hitB(r + 5)), 0.9], [0, S(slam(r)), 0.4], [0, boom(0.4, 110, 40, 3), 0.8]], RV.room],
  damage_big: [3, HUGE, r => [[0, S(slam(r + 3), 0.85), 0.8], [0, boom(0.8, 95, 30, 4), 1], [0.02, S(rockB(r)), 0.4], [0.01, S(hitB(r + 9), 0.8), 0.6]], RV.hall],
  damage_huge: [2, HUGE, r => [[0, S('100/explosion', 0.85 + 0.1 * r), 0.8], [0, boom(1.3, 85, 24, 5), 1], [0.03, S(rockB(r), 0.8), 0.5], [0.1, S(rockF(r + 5), 0.8), 0.4]], RV.cave],
  burn: [3, MID, r => [[0, S(fireS(r + 1)), 1], [0.04, fade(fire(0.7, 1200), 0.02, 0.5), 0.5], [0.05, thump(0.25, 120, 50), 0.4]], RV.room],
  poison: [3, MID, r => [[0, S(slime(r + 4), 0.8), 0.8], [0.06, S(bubble(r), 0.8), 0.6], [0, whoosh(0.5, 500, 250, 1.5, 0.4), 0.3]], RV.room],
  lifegain: [3, MID, r => [[0, choir(0.9, [64, 67, 71], { att: 0.1 }), 0.4], [0.02, ...[shimmer(0.9, [76, 79, 83, 88], 14)], 0.8], [0.05, pluck(76 + r, 0.8), 0.35], [0.16, pluck(80 + r, 0.8), 0.35], [0.27, pluck(83 + r, 0.9), 0.35]], RV.hall],
  lifeloss: [3, MID, r => [[0, boom(0.4, 90, 45), 0.6], [0, whoosh(0.5, 1300, 260, 1, 0.2), 0.5], [0.02, S(`creature/hurt_0${r + 1}`, 0.8), 0.12]], RV.room],
  destroy: [4, MID, r => [[0, S(hitB(r + 2)), 0.5], [0.01, S(woodB(r)), 0.6], [0.02, S(rockF(r), 0.95), 0.4], [0, boom(0.35, 90, 40), 0.5]], RV.room],
  destroy_artifact: [3, MID, r => [[0, S(metalF(r)), 0.8], [0, S(metalH(r + 2)), 0.5], [0, boom(0.3, 100, 45), 0.4]], RV.room],
  destroy_enchantment: [3, MID, r => [[0, S(glassB(r + 2)), 0.8], [0.05, shimmer(0.8, [88, 83, 76], 12, { up: -10 }), 0.5]], RV.hall],
  destroy_land: [2, BIG, r => [[0, S(rockB(r)), 0.8], [0.05, S(rockF(r + 3), 0.75), 0.7], [0, boom(0.9, 70, 28), 0.8]], RV.cave],
  die_creature: [4, MID, r => [[0, S(hitB(r + 6)), 0.5], [0.03, S(['rpg/creature_die_01', 'creature/hurt_03', 'creature/hurt_04', 'rpg/creature_hurt_02'][r], 0.85), 0.4], [0.18, thump(0.3, 95, 45), 0.6]], RV.room],
  exile: [3, MID, r => [[0, reverse(env(choir(0.7, [64, 69, 76], { att: 0.02 }), 0.002, 3)), 0.6], [0, whoosh(0.9, 300, 6500, 2, 0.8), 0.5], [0.65, shimmer(0.9, [88, 93, 100], 12), 0.6], [0.66, bell(88 + r, 1), 0.2]], RV.hall],
  bounce: [3, MID, r => [[0, whoosh(0.35, 400, 2600, 1.3, 0.7), 0.8], [0.26, S(slide(r + 4)), 0.6]], RV.small],
  goad: [2, MID, r => [[0, brass(0.6, [45, 51], { top: 1700 }), 0.8], [0.05, S(`creature/grunt_0${r + 1}`, 0.75), 0.4]], RV.room],
  eliminated: [2, BIG, r => [[0, gong(73 - 5 * r, 3), 0.8], [0, boom(1.2, 70, 28, 3), 0.7], [0.1, brass(1.4, [38, 45, 50], { top: 1200, att: 0.1 }), 0.5]], RV.cave],
  sacrifice: [2, MID, r => [[0, S(blade(r)), 0.4], [0.1, S(slime(r + 9), 0.7), 0.5], [0, choir(0.9, [41, 47], { f: [380, 760, 2000], bright: 0.2 }), 0.5]], RV.cave],

  // momentos do jogo
  turn: [3, SMALL, r => [[0, whoosh(0.5, 220, 1100, 0.9, 0.5), 0.5], [0.14, boom(0.35, 75, 42), 0.6], [0.14, pluck(50 + [0, 2, 5][r], 1, 0.6), 0.3]], RV.room],
  turn_me: [3, SMALL, r => [[0, whoosh(0.5, 260, 1500, 0.9, 0.5), 0.5], [0.14, boom(0.35, 85, 46), 0.6], [0.14, bell(62 + [0, 2, 5][r], 1.2), 0.4]], RV.room],
  crown: [2, MID, r => [[0, brass(0.4, [67, 74]), 0.5], [0.16, brass(0.9, [71, 74, 79], { top: 3200 }), 0.6], [0.1, shimmer(1, [83, 88, 91], 14), 0.5], [0, S(coins(r)), 0.2]], RV.hall],
  win: [2, BIG, r => [[0, brass(0.22, [60, 64]), 0.6], [0.18, brass(0.22, [62, 67]), 0.6], [0.36, brass(1.8, [60, 64, 67, 72 + 4 * r], { top: 3600, hold: 0.45 }), 0.9], [0.36, strings(1.9, [48, 55, 60], { att: 0.1 }), 0.5], [0.36, choir(1.9, [60, 64, 67]), 0.4], [0.36, boom(1, 85, 40), 0.6], [0.36, shimmer(1.8, [84, 88, 91, 96], 26), 0.45]], RV.hall],
  loss: [2, BIG, r => [[0, strings(1.1, [57, 60, 64]), 0.5], [0.7, strings(1.1, [53, 57, 60]), 0.5], [1.4, strings(1.9, [50, 53, 57 - r], { att: 0.2 }), 0.6], [1.4, gong(65, 2.6), 0.4], [1.4, boom(1.2, 60, 28), 0.6]], RV.cave],
  tie: [1, BIG, () => [[0, gong(110, 2.2), 0.5], [0, strings(1.6, [55, 62, 67]), 0.5], [0.1, boom(0.6, 80, 40), 0.4]], RV.hall],
  match: [2, MID, r => [[0, brass(0.28, [62, 67]), 0.6], [0.22, brass(0.9, [67, 71, 74 + 2 * r], { top: 3000 }), 0.7], [0.22, boom(0.5, 90, 45), 0.4]], RV.hall],
  champion: [1, HUGE, () => [[0, brass(0.2, [60, 67]), 0.5], [0.17, brass(0.2, [60, 67]), 0.5], [0.34, brass(0.5, [64, 67, 72]), 0.7], [0.78, brass(2.4, [60, 67, 72, 76, 79], { top: 4000, hold: 0.5 }), 1], [0.78, strings(2.6, [48, 55, 64], { att: 0.1 }), 0.5], [0.78, choir(2.6, [60, 64, 67, 72]), 0.5], [0.78, boom(1.4, 80, 34), 0.7], [0.78, gong(120, 2.6), 0.3], [0.8, shimmer(2.4, [84, 88, 91, 96], 40), 0.5], [0.9, S(coins(2)), 0.25]], RV.hall],
  slab: [3, HUGE, r => [[0, S(slam(r * 2), 0.6), 0.8], [0, boom(0.9, 72, 26, 4), 1], [0.005, S(rockB(r), 0.75), 0.7], [0.12, S(rockF(r + 4), 0.9), 0.45], [0.3, S(`rpg/stones_0${r + 1}`), 0.3]], RV.cave],
  slab_win: [1, HUGE, () => [[0, S(slam(3), 0.55), 0.9], [0, boom(1.4, 70, 22, 5), 1], [0.005, S(rockB(1), 0.65), 0.8], [0.12, S(rockF(6), 0.8), 0.5], [0.12, gong(98, 2.4), 0.3], [0.16, brass(1.3, [55, 62, 67, 71], { top: 3000 }), 0.55], [0.2, shimmer(1.3, [79, 83, 86], 18), 0.35]], RV.cave],

  // dados e moeda
  dice: [4, SMALL, r => [[0, S(`k-casino/dice-shake-${1 + r % 3}`), 0.8], [0.42, S(`k-casino/dice-throw-${1 + r % 3}`), 1]]],
  diceHit: [4, TINY, r => [[0, S(`k-casino/die-throw-${r + 1}`, 1, 0, 0.22), 1]]],
  coin: [3, SMALL, r => [[0, modal(2500 + 120 * r, D.METAL, 0.9).map((v, i) => v * (0.55 + 0.45 * Math.sin(i / SR * 2 * Math.PI * 26))), 0.6], [0.55, S(coins(r), 1.15), 0.35], [0.62, metal(1900, 0.4), 0.3]], RV.small],

  // a esfera de vida (vidro)
  orbGrab: [3, TINY, r => [[0, glass(79 + 2 * r, 0.5), 0.6], [0, S(cloth(r), 1.2), 0.2]], RV.small],
  orbThrow: [2, TINY, r => [[0, whoosh(0.35, 400, 2200, 1.2, 0.5), 1], [0, glass(74 + 3 * r, 0.4), 0.2]]],
  orbBounce: [4, SMALL, r => [[0, glass(72 + 2 * r, 0.5), 0.7], [0, S(glassH(r), 0.9), 0.4], [0, thump(0.12, 200, 90), 0.3]], RV.small],
  orbHit: [4, MID, r => [[0, S(glassH(r), 0.8), 0.7], [0, glass(64 + 2 * r, 0.8), 0.5], [0, boom(0.35, 120, 50), 0.6]], RV.room],
  orbGain: [3, MID, r => [[0, shimmer(0.9, [76, 81, 88], 14), 0.8], [0, glass(84 + r, 1), 0.3], [0, choir(0.8, [64, 69], { att: 0.08 }), 0.25]], RV.hall],
  orbPoison: [3, SMALL, r => [[0, S(slime(r + 1), 0.85), 0.7], [0.1, S(bubble(r)), 0.6], [0.02, glass(62, 0.4), 0.15]], RV.room],
  orbBurst: [3, HUGE, r => [[0, S(glassB(r + 3), 0.85), 0.9], [0, S(glassB(r), 1.1), 0.5], [0, boom(1, 95, 28, 4), 0.9], [0.15, S('break/glass_falling_0' + (r + 1)), 0.5], [0.05, shimmer(1.4, [88, 83, 79, 74], 18, { up: -14 }), 0.4]], RV.cave],
  orbHeart: [2, SMALL, r => [[0, boom(0.22, 68, 42), 1], [0.17 + 0.02 * r, boom(0.28, 58, 38), 0.75]]],
  orbDrip: [3, TINY, r => [[0, S(bubble(r), 1.5, 0, 0.25), 1]], RV.room],
  orbZap: [3, SMALL, r => [[0, zap(0.35, 1200 + 300 * r), 0.8], [0.02, crackle(0.4, 60, 4200), 0.5]], RV.room],
  orbWind: [2, SMALL, r => [[0, fade(wind(1.1, 600 + 200 * r), 0.2, 0.6), 1]], RV.room],
  orbFire: [3, SMALL, r => [[0, fade(fire(0.8, 900), 0.04, 0.5), 0.9], [0, S(fireS(r)), 0.4]], RV.room],
  orbStomp: [2, MID, r => [[0, boom(0.6, 62, 30, 3), 1], [0.02, S(slam(r), 0.7), 0.4], [0.1, S(rockF(r)), 0.25]], RV.room],
  orbDark: [2, SMALL, r => [[0, choir(1, [38, 44, 45], { f: [380, 720, 1900], bright: 0.2 }), 0.8], [0, whoosh(0.9, 900, 180, 1, 0.5), 0.4]], RV.cave],
  orbStone: [3, SMALL, r => [[0, S(stone(r)), 0.8], [0.02, S(rockF(r + 2)), 0.5], [0, thump(0.2, 120, 60), 0.4]], RV.small],
  atk_claws: [3, MID, r => [0, 0.07, 0.14].map((t, k) => [t, S(['k-rpg/knifeSlice', 'k-rpg/knifeSlice2'][(r + k) % 2], 1.1 + 0.1 * k), 0.8]).concat([[0.02, S(`creature/monster_0${r + 1}`, 1.2), 0.2]]), RV.small],
  atk_sword: [3, MID, r => [[0, whoosh(0.22, 900, 4200, 1.6, 0.6), 0.6], [0.12, S(blade(r)), 0.8], [0.16, metal(1500 + 200 * r, 0.5), 0.25]], RV.room],
  atk_arrow: [3, MID, r => [0, 0.08, 0.16, 0.24].flatMap((t, k) => [[t, whoosh(0.12, 2600, 1000, 2, 0.4), 0.5], [t + 0.1, S(woodH(r + k), 1.3), 0.4]]), RV.small],
  atk_bite: [3, MID, r => [[0, S(`rpg/creature_roar_0${r + 1}`, 1.15, 0, 0.5), 0.5], [0.16, S(`creature/eat_0${r + 1}`, 0.85), 0.8]], RV.small],
  atk_blood: [2, MID, r => [[0, S(`creature/eat_0${r + 2}`, 0.8), 0.6], [0.06, S(slime(r + 10), 0.85), 0.6], [0.2, S(bubble(r), 1.2), 0.3]], RV.room],
  atk_horn: [2, MID, r => [[0, S(`creature/grunt_0${r + 2}`, 0.6), 0.5], [0.08, boom(0.4, 100, 40, 3), 0.9], [0.08, S(hitB(r)), 0.6]], RV.room],
  atk_smash: [3, BIG, r => [[0, S(slam(r + 2), 0.7), 0.8], [0, boom(0.6, 80, 30, 4), 1], [0.03, S(rockB(r)), 0.5]], RV.room],
  atk_dive: [2, MID, r => [[0, whoosh(0.45, 300, 3000, 1.2, 0.85), 1], [0.38, S(hitB(r + 3)), 0.6], [0.38, thump(0.2, 130, 55), 0.5]], RV.room],
  atk_thunder: [2, HUGE, r => [[0, zap(0.3, 1800), 0.8], [0.02, S('100b/thunder_01', 1 + 0.12 * r), 0.9], [0.03, boom(1.6, 70, 24, 3), 0.7]], RV.cave],
  atk_fire: [3, MID, r => [[0, S(fireS(r + 3)), 0.9], [0, fade(fire(0.9, 1000), 0.03, 0.6), 0.6], [0.04, boom(0.5, 85, 38), 0.4]], RV.room],
  atk_ice: [3, MID, r => [[0, S(glassB(r), 1.25), 0.5], [0, shimmer(0.7, [93, 98, 100], 14), 0.7], [0, whoosh(0.4, 2500, 5200, 1.6, 0.3), 0.3]], RV.hall],
  atk_leaf: [2, MID, r => [[0, hump(sweep(white(0.6), 1800, 4200, 0.6), 0.4), 0.6], [0.2, S(woodB(r)), 0.4]], RV.room],
  atk_holy: [2, MID, r => [[0, choir(1.1, [64, 71, 76], { att: 0.06 }), 0.6], [0, bell(88 + r, 1.3), 0.4], [0.04, shimmer(1, CH.W, 18), 0.6], [0, boom(0.4, 110, 55), 0.3]], RV.hall],
  atk_prism: [2, MID, r => [[0, shimmer(1, [71, 76, 80, 83, 88, 92], 26), 1], [0, glass(83 + r, 1), 0.3], [0, whoosh(0.5, 500, 4500, 1.5, 0.4), 0.3]], RV.hall],
  atk_metal: [3, MID, r => [[0, S(metalH(r)), 0.8], [0, metal(520 + 90 * r, 0.6), 0.4], [0.1, S(metalF(r)), 0.35]], RV.room],
  atk_goo: [3, MID, r => [[0, S(slime(r * 3)), 0.9], [0.04, S(splash(r + 4), 0.8), 0.4], [0, boom(0.25, 110, 60), 0.3]], RV.small],
  atk_rot: [2, MID, r => [[0, S(slime(r + 6), 0.65), 0.7], [0, choir(0.8, [41, 46], { f: [400, 780, 2000], bright: 0.2 }), 0.5], [0.1, S('creature/bug_0' + (r + 1)), 0.3]], RV.cave],

  // mana: sai da fonte, junta-se à esfera ou rebenta por usar
  mana_W: [3, TINY, r => [[0, glass(91 + 2 * r, 0.5), 0.5], [0.02, shimmer(0.4, CH.W, 5), 0.4]], RV.small],
  mana_U: [3, TINY, r => [[0, S(bubble(r), 1.5, 0, 0.3), 0.8], [0.02, glass(86 + r, 0.4), 0.25]], RV.small],
  mana_B: [3, TINY, r => [[0, S(bubble(r), 0.9, 0, 0.35), 0.7], [0, osc(0.3, 92, 70).map((v, i, a) => v * (1 - i / a.length)), 0.4]], RV.small],
  mana_R: [3, TINY, r => [[0, crackle(0.3, 70, 2400), 0.7], [0, fade(fire(0.3, 1300), 0.01, 0.2), 0.5]], RV.small],
  mana_G: [3, TINY, r => [[0, S(woodH(r + 3), 1.4, 0, 0.2), 0.6], [0.02, hump(sweep(white(0.25), 2200, 3600, 0.6), 0.3), 0.3]], RV.small],
  mana_C: [3, TINY, r => [[0, metal(1300 + 160 * r, 0.35), 0.5], [0.01, glass(84 + r, 0.4), 0.3]], RV.small],
  mana_in: [4, TINY, r => [[0, whoosh(0.2, 600, 2400, 1.6, 0.7), 0.4], [0.14, glass(79 + [0, 3, 5, 7][r], 0.5), 0.6]], RV.small],
  mana_pop: [4, SMALL, r => [[0, S(bubble(r), 1.9, 0, 0.2), 0.7], [0, S(glassH(r), 1.5, 0, 0.3), 0.35], [0.01, shimmer(0.35, [91, 86, 84], 5, { up: -12 }), 0.4]], RV.small],

  // vozes das criaturas ao entrar
  v_dragon: [3, BIG, r => [[0, S(`creature/roar_0${r + 1}`, 0.7), 0.9], [0.05, S(`rpg/creature_roar_0${r + 1}`, 0.6), 0.5], [0.25, fade(fire(0.8, 800), 0.1, 0.5), 0.3]], RV.cave],
  v_beast: [3, MID, r => [[0, S(`rpg/creature_roar_0${r + 1}`, 0.9), 1]], RV.room],
  v_dino: [3, BIG, r => [[0, S(`creature/roar_0${r + 1}`, 0.85), 0.9], [0.02, boom(0.4, 70, 34), 0.4]], RV.room],
  v_wolf: [2, MID, r => [[0, r ? S('creature/barking_01', 0.85) : S('creature/howl', 1, 0, 1.6), 0.9]], RV.hall],
  v_cat: [2, MID, r => [[0, S(`creature/cute_0${[2, 5][r]}`, 0.7), 0.5], [0.05, S(`rpg/creature_misc_0${r + 1}`, 1.1), 0.5]], RV.room],
  v_demon: [3, BIG, r => [[0, S(`creature/monster_0${r + 1}`, 0.65), 0.9], [0, choir(1.1, [38, 44], { f: [360, 700, 1900], bright: 0.2 }), 0.4]], RV.cave],
  v_zombie: [3, MID, r => [[0, S(`creature/${['breath', 'monster_05', 'monster_06'][r]}`, 0.75, 0, 1.4), 0.9]], RV.cave],
  v_spirit: [2, MID, r => [[0, reverse(env(choir(0.9, [71, 72, 76], { att: 0.05 }), 0.002, 2)), 0.6], [0.3, gain(S(`creature/scream_0${r + 1}`, 0.6, 0, 1), 0.2)], [0, whoosh(1, 600, 1800, 2, 0.6), 0.3]], RV.cave],
  v_giant: [2, MID, r => [[0, S(`creature/troll_0${r + 1}`, 0.7), 0.8], [0.02, boom(0.5, 66, 32), 0.7]], RV.room],
  v_goblin: [3, MID, r => [[0, S(`creature/grunt_0${r + 1}`, 1.25), 0.8], [0.05, S(`k-rpg/footstep0${r + 4}`, 1.2), 0.3]], RV.small],
  v_bug: [3, MID, r => [[0, S(`creature/bug_0${r + 1}`), 0.9]], RV.small],
  v_slime: [3, MID, r => [[0, S(`rpg/creature_slime_0${r + 1}`), 0.9], [0.05, S(slime(r)), 0.4]], RV.small],
  v_eldrazi: [2, BIG, r => [[0, S(`creature/alien_0${r + 1}`, 0.55), 0.8], [0, gong(55, 2), 0.3], [0, choir(1.4, [36, 42, 43], { f: [350, 900, 2400] }), 0.4]], RV.cave],
  v_angel: [2, MID, r => [[0, choir(1.3, [67, 71, 74, 79], { att: 0.18 }), 0.7], [0.05, shimmer(1.2, CH.W, 16), 0.5], [0, whoosh(0.8, 500, 1500, 0.8, 0.4), 0.3]], RV.hall],
  v_bird: [2, MID, r => [[0, whoosh(0.22, 700, 1600, 0.9, 0.5), 0.6], [0.18, whoosh(0.22, 700, 1500, 0.9, 0.5), 0.6], ...[0.1, 0.22, 0.33].map(t => [t, chirp(2300 + 500 * r), 0.35])], RV.room],
  v_soldier: [3, MID, r => [[0, S(`k-rpg/drawKnife${r + 1}`), 0.7], [0.1, S(chain(r)), 0.35], [0.12, S(`k-rpg/footstep0${r + 1}`), 0.4]], RV.small],
  v_knight: [3, MID, r => [[0, S(blade(r)), 0.7], [0.08, S(metalH(r), 1.1), 0.4], [0.02, S(chain(r)), 0.4]], RV.room],
  v_elf: [2, MID, r => [[0, hump(sweep(white(0.5), 1800, 3800, 0.6), 0.4), 0.3], [0.08, pluck(74, 0.9), 0.4], [0.16, pluck(79 + r, 0.9), 0.4]], RV.room],
  v_wizard: [2, MID, r => [[0, S(spell(r)), 0.5], [0.02, shimmer(0.8, [76, 81, 86], 12), 0.6], [0, S(cloth(r)), 0.3]], RV.room],
  v_vampire: [2, MID, r => [[0, S('k-rpg/cloth3', 0.7), 0.6], [0.05, choir(1, [45, 48, 52], { f: [420, 820, 2200], bright: 0.4 }), 0.5], [0.2, S('creature/breath', 1.1, 0, 0.8), 0.35]], RV.cave],
  v_merfolk: [3, MID, r => [[0, S(splash(r + 2)), 0.8], [0.1, S(bubble(r)), 0.4], [0.05, shimmer(0.6, [81, 88], 6), 0.25]], RV.room],
  v_sea: [2, BIG, r => [[0, S(splash(r + 9), 0.65), 0.9], [0.05, S(`creature/burble_0${r + 1}`, 0.55), 0.6], [0, boom(0.8, 60, 30), 0.5]], RV.cave],
  v_elemental: [2, MID, r => [[0, whoosh(0.9, 300, 2000, 1, 0.5), 0.6], [0.05, S(rockF(r + 2)), 0.4], [0, fade(fire(0.8, 700), 0.1, 0.5), 0.3]], RV.room],
  v_machine: [3, MID, r => [[0, S(`100/machine_0${r + 1}`, 1.1, 0, 0.8), 0.5], [0, S(metalH(r + 1)), 0.5], [0.12, zap(0.15, 2000), 0.15]], RV.room],
  v_pirate: [2, MID, r => [[0, S(`k-rpg/creak${r + 1}`), 0.6], [0.1, S(splash(r), 1.1), 0.35], [0.15, S(blade(r)), 0.4]], RV.room],
  v_dwarf: [2, MID, r => [[0, S(`woodmetal/hammer_0${r + 1}`), 0.8], [0.02, metal(700 + 90 * r, 0.4), 0.3]], RV.room],
  v_rat: [2, MID, r => [[0, S(`creature/cute_0${[7, 9][r]}`, 1.5), 0.7]], RV.small],
  v_horse: [2, MID, r => [0, 0.11, 0.26, 0.37].map((t, k) => [t, S(`k-rpg/footstep0${(r + k) % 9}`, 0.75), 0.8]), RV.small],
  v_plant: [2, MID, r => [[0, S(`woodmetal/wood_cracking_0${r + 1}`, 0.8), 0.6], [0, hump(sweep(white(0.7), 1600, 3400, 0.5), 0.4), 0.35]], RV.room],
  v_human: [3, TINY + 4, r => [[0, S(`k-rpg/footstep0${r + 2}`), 0.7], [0.12, S(`k-rpg/footstep0${r + 5}`), 0.6], [0.05, S(cloth(r)), 0.5]], RV.small],
}
function gem_(r) { return S(`rpg/item_gem_0${1 + r % 4}`) }

const bank = [], index = {}, hash = createHash('sha1')
let total = 0, secs = 0
if (!ONLY) rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const stats = []
for (const [k, [n, db, f, rv]] of Object.entries(K)) {
  if (ONLY && !ONLY.includes(k)) continue
  index[k] = []
  const parts = []
  let at = 0
  for (let r = 0; r < n; r++) {
    D.setSeed(1 + r * 977 + [...k].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7))
    let b = mix(f(r).filter(x => Array.isArray(x) && x[1]).map(([t, x, g, p]) => [t, x, g ?? 1, p ?? (rv ? rnd(-0.25, 0.25) : 0)]))
    if (rv) b = reverb(b, rv)
    b = master(b, db)
    const [L, R] = b, st = !!rv, pcm = new Float32Array(L.length * (st ? 2 : 1))
    for (let i = 0; i < L.length; i++) if (st) { pcm[2 * i] = L[i]; pcm[2 * i + 1] = R[i] } else pcm[i] = (L[i] + R[i]) / 2
    let peak = 0, rms = 0; for (const v of pcm) { if (!Number.isFinite(v)) throw new Error(`${k}/${r}: valor inválido`); peak = Math.max(peak, Math.abs(v)); rms += v * v }
    const mp3 = ff(['-f', 'f32le', '-ar', String(SR), '-ac', st ? '2' : '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-q:a', st ? '7' : '5', '-joint_stereo', '1', '-f', 'mp3', '-id3v2_version', '0', 'pipe:1'], Buffer.from(pcm.buffer))
    index[k].push([at, mp3.length, Math.round(L.length / SR * 1000)]); bank.push(mp3); parts.push(mp3); hash.update(mp3); total += mp3.length; at += mp3.length; secs += L.length / SR
    stats.push([k, r, (L.length / SR).toFixed(2), (20 * Math.log10(peak)).toFixed(1), (20 * Math.log10(Math.sqrt(rms / pcm.length))).toFixed(1), mp3.length])
  }
  writeFileSync(join(OUT, `${k}.bin`), Buffer.concat(parts))
}
if (!ONLY) writeFileSync(JS, `// gerado por build/sound/make.mjs — não editar: som → versões [início, tamanho, duração em ms] em snd/<som>.bin\nexport const v = '${hash.digest('hex').slice(0, 8)}'\nexport const bank = ${JSON.stringify(index)}\n`)
if (process.env.STATS) writeFileSync(process.env.STATS, stats.map(x => x.join('\t')).join('\n'))
console.log(`${Object.keys(index).length} sons, ${bank.length} versões, ${secs.toFixed(0)} s, ${(total / 1e6).toFixed(2)} MB`)
