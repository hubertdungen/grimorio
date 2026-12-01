// Efeitos sonoros. O banco (sndbank.js + public/snd/*.bin, feito por build/sound/make.mjs: gravações CC0 misturadas com
// síntese, nada de terceiros a pagar) tem várias versões de cada som, escolhidas pelo contexto: cor da mana, tipo de terreno,
// de criatura, tamanho do dano… Cada ficheiro só se descarrega quando é preciso; até lá (ou em Definições › Som ›
// Clássicos) soa a versão sintetizada na hora com Web Audio (as receitas R em baixo).
// Liga-se à repetição do tabuleiro por playEvent(ev, s, data, {speed}).
//
// Preferências em localStorage 'grimorio.sfx' = {on, vol}. Por omissão: ligado a 0,5 — com a curva vol² é metade do
// ganho máximo: discreto ao lado de música ou de um vídeo, mas ouve-se; desliga-se num toque.
// O AudioContext só nasce depois do primeiro gesto do utilizador (os browsers bloqueiam o autoplay); até lá, play()
// não faz nada. Fora do browser (node, SSR) tudo é no-op.

import { bank, v as BANK_V } from './sndbank.js'

const KEY = 'grimorio.sfx'
const HAS = typeof window !== 'undefined'
let cfg = { on: true, vol: 0.5, g: {}, off: {}, pack: 'new' }  // off: sons calados um a um; pack: 'new' (gravações) | 'old' (sintetizados); g: volume de cada grupo (0 = calado), Definições › Som
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(KEY)) } } catch { /* sem armazenamento */ }
let ctx = null, master = null

// ---------- síntese ----------
const hz = m => 440 * 2 ** ((m - 69) / 12)  // nota MIDI → Hz (69 = Lá4)
const NOISE = new WeakMap()
function noiseBuf(c) {
  let b = NOISE.get(c)
  if (!b) {
    b = c.createBuffer(1, c.sampleRate, c.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    NOISE.set(c, b)
  }
  return b
}
// envelope: sobe em `a` até `g`, cai exponencialmente até ao fim de `dur`
function env(c, t, a, g, dur) {
  const v = c.createGain()
  v.gain.setValueAtTime(0, t)
  v.gain.linearRampToValueAtTime(g, t + a)
  v.gain.exponentialRampToValueAtTime(1e-4, t + dur)
  return v
}
function filt(c, t, type, f, f2, dur, q = 0.7) {
  const fl = c.createBiquadFilter()
  fl.type = type; fl.Q.value = q
  fl.frequency.setValueAtTime(f, t)
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur)
  return fl
}
// tom: oscilador com glissando opcional (f → f2) e passa-baixo opcional (lp → lp2)
function tone(c, out, t, { f, f2, type = 'sine', dur = 0.2, a = 0.005, g = 0.1, lp, lp2, det = 0 }) {
  const o = c.createOscillator()
  o.type = type; o.detune.value = det
  o.frequency.setValueAtTime(f, t)
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur)
  const v = env(c, t, a, g, dur)
  if (lp) o.connect(filt(c, t, 'lowpass', lp, lp2, dur)).connect(v)
  else o.connect(v)
  v.connect(out)
  o.start(t); o.stop(t + dur + 0.02)
}
// ruído filtrado (folha de papel, espada no ar, crepitar…)
function noise(c, out, t, { f = 1000, f2, q = 1, type = 'bandpass', dur = 0.15, a = 0.004, g = 0.1 }) {
  const s = c.createBufferSource()
  s.buffer = noiseBuf(c)
  const v = env(c, t, a, g, dur)
  s.connect(filt(c, t, type, f, f2, dur, q)).connect(v).connect(out)
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02)
}
// carta: o estalo do papel a soltar-se + o deslizar na mesa
function card(c, out, t, g = 0.08) {
  noise(c, out, t, { type: 'highpass', f: 3000, dur: 0.035, a: 0.001, g })
  noise(c, out, t + 0.01, { f: 1800, f2: 3800, q: 0.7, dur: 0.12, a: 0.03, g: g * 0.5 })
}
// baque: pancada surda na mesa / tambor (seno a cair + ruído grave)
function thud(c, out, t, g = 0.2, f = 110, dur = 0.2) {
  tone(c, out, t, { f, f2: f * 0.42, dur, a: 0.002, g })
  noise(c, out, t, { type: 'lowpass', f: 700, dur: 0.06, a: 0.001, g: g * 0.45 })
}
// sopro: ruído com o filtro a varrer (espada, magia a passar), a crescer até meio
const whoosh = (c, out, t, f, f2, dur, g, q = 1.2) => noise(c, out, t, { f, f2, q, dur, a: dur * 0.45, g })
// metal: ruído por filtros estreitos (escudo, fivela) — soa a metal sem ser um apito
function clank(c, out, t, g = 0.1, fs = [1700, 2950, 4300]) { fs.forEach((f, i) => noise(c, out, t, { f, q: 18, dur: 0.18 - i * 0.03, a: 0.001, g: g * (1 - i * 0.25) })) }
// metais: dentes-de-serra desafinados com o filtro a fechar (trompa, fanfarra)
function brass(c, out, t, notes, dur = 0.5, g = 0.035) {
  for (const m of notes) for (const det of [-7, 6]) tone(c, out, t, { type: 'sawtooth', f: hz(m), dur, a: 0.04, g, lp: 2400, lp2: 700, det })
}
const ticks = (c, out, t, n, gap, o) => { for (let i = 0; i < n; i++) noise(c, out, t + i * gap, { ...o, g: o.g * (1 - i / (n + 2)) }) }

// magia: um acorde suave que cresce (a cor da carta) + a textura da cor (W brilho, U água, B sombra, R fogo, G madeira)
const CHORD = { W: [76, 83, 88], U: [69, 76, 81], B: [45, 52, 57], R: [57, 64, 69], G: [55, 62, 67], M: [64, 71, 76, 83], C: [72, 79] }
function magic(c, out, t, col, g = 0.03, dur = 0.55) {
  ;(CHORD[col] || CHORD.C).forEach((m, i) => tone(c, out, t + i * 0.015, { type: 'triangle', f: hz(m), dur, a: dur * 0.35, g: g / (1 + i * 0.3), det: i % 2 ? 7 : -7 }))
  if (col === 'W') noise(c, out, t, { type: 'highpass', f: 7000, dur: 0.45, a: 0.15, g: 0.02 })
  else if (col === 'U') whoosh(c, out, t, 400, 1200, 0.45, 0.05, 2)
  else if (col === 'B') noise(c, out, t, { type: 'lowpass', f: 250, dur: 0.5, a: 0.15, g: 0.08 })
  else if (col === 'R') { whoosh(c, out, t, 600, 2800, 0.35, 0.07); ticks(c, out, t + 0.05, 5, 0.05, { f: 2600, q: 3, dur: 0.025, g: 0.04 }) }
  else if (col === 'G') thud(c, out, t, 0.08, 220, 0.12)
}
const colOf = col => (!col ? 'C' : col.length > 1 ? 'M' : col)

// receitas: (c, out, t, o) → duração nominal em segundos. o = {amount, colour, type, side}
const R = {
  click: (c, out, t) => (noise(c, out, t, { type: 'highpass', f: 2500, dur: 0.025, a: 0.001, g: 0.05 }), 0.03),
  zoom: (c, out, t) => (whoosh(c, out, t, 500, 2200, 0.16, 0.05), 0.16),
  tap: (c, out, t) => (card(c, out, t, 0.035), 0.12),
  untap: (c, out, t) => (card(c, out, t, 0.02), 0.12),
  draw: (c, out, t, o) => { const n = Math.min(o.amount || 1, 4); for (let i = 0; i < n; i++) noise(c, out, t + i * 0.08, { f: 1500, f2: 3200, q: 0.8, dur: 0.11, a: 0.03, g: 0.07 }); return 0.11 + (n - 1) * 0.08 },
  land: (c, out, t) => (card(c, out, t, 0.04), thud(c, out, t + 0.02, 0.2, 95), 0.22),
  cast: (c, out, t, o) => {
    const ty = o.type || ''
    card(c, out, t, 0.05); magic(c, out, t + 0.03, colOf(o.colour))
    if (/Creature/.test(ty)) thud(c, out, t + 0.32, 0.16, 120)  // a criatura chega à mesa
    else if (/Planeswalker/.test(ty)) brass(c, out, t + 0.1, [45, 52], 0.6, 0.025)
    else if (/Artifact/.test(ty)) clank(c, out, t + 0.3, 0.05)
    else if (/Instant|Sorcery/.test(ty)) whoosh(c, out, t, 600, 3000, 0.3, 0.06)
    return 0.6
  },
  resolve: (c, out, t) => (noise(c, out, t, { type: 'lowpass', f: 1500, f2: 400, dur: 0.2, a: 0.02, g: 0.05 }), 0.2),
  counter: (c, out, t) => (whoosh(c, out, t, 3000, 500, 0.22, 0.09, 2), clank(c, out, t + 0.12, 0.07), 0.32),
  countered: (c, out, t) => (noise(c, out, t, { type: 'highpass', f: 4000, f2: 600, dur: 0.38, a: 0.01, g: 0.07 }), ticks(c, out, t + 0.03, 6, 0.05, { f: 3500, q: 4, dur: 0.02, g: 0.05 }), 0.4),
  trigger: (c, out, t) => (noise(c, out, t, { f: 5200, q: 8, dur: 0.14, a: 0.03, g: 0.025 }), 0.14),
  activate: (c, out, t) => (card(c, out, t, 0.03), whoosh(c, out, t + 0.02, 700, 1800, 0.14, 0.04), 0.16),
  attack: (c, out, t) => (whoosh(c, out, t, 500, 2600, 0.24, 0.14, 1.5), thud(c, out, t + 0.14, 0.14, 75), 0.34),
  block: (c, out, t) => (thud(c, out, t, 0.14, 140), clank(c, out, t, 0.09), 0.25),
  damage: (c, out, t, o) => {  // escala com a quantidade (1–10+): mais grave, mais forte, mais longo
    const n = Math.min(Math.max(o.amount || 1, 1), 10)
    thud(c, out, t, 0.18 + n * 0.02, 105 - n * 4, 0.18 + n * 0.02)
    noise(c, out, t, { type: 'lowpass', f: 2600, dur: 0.05, a: 0.001, g: 0.08 + n * 0.01 })
    if (n >= 5) tone(c, out, t, { f: 55, f2: 35, dur: 0.4, a: 0.01, g: 0.12 })
    return n >= 5 ? 0.4 : 0.18 + n * 0.02
  },
  poison: (c, out, t) => { [0, 0.08, 0.15].forEach((d, i) => noise(c, out, t + d, { f: 350 + i * 90, f2: 900 + i * 150, q: 14, dur: 0.07, a: 0.005, g: 0.09 })); noise(c, out, t, { type: 'lowpass', f: 300, dur: 0.4, a: 0.1, g: 0.05 }); return 0.42 },
  lifegain: (c, out, t) => (magic(c, out, t, 'W', 0.035, 0.6), 0.6),
  lifeloss: (c, out, t) => (thud(c, out, t, 0.1, 90), whoosh(c, out, t, 1200, 300, 0.3, 0.04), 0.3),
  destroy: (c, out, t) => (noise(c, out, t, { type: 'lowpass', f: 3000, f2: 200, dur: 0.4, a: 0.002, g: 0.16 }), ticks(c, out, t + 0.02, 5, 0.04, { f: 1800, q: 2, dur: 0.04, g: 0.07 }), thud(c, out, t, 0.18, 80), 0.42),
  exile: (c, out, t) => (whoosh(c, out, t, 300, 6000, 0.55, 0.09, 3), noise(c, out, t + 0.25, { type: 'highpass', f: 6500, dur: 0.35, a: 0.05, g: 0.025 }), 0.6),
  bounce: (c, out, t) => (whoosh(c, out, t, 400, 2400, 0.2, 0.08), card(c, out, t + 0.15, 0.03), 0.27),
  token: (c, out, t, o) => { const n = Math.min(o.amount || 1, 3); for (let i = 0; i < n; i++) { thud(c, out, t + i * 0.08, 0.08, 240, 0.12); noise(c, out, t + i * 0.08, { f: 2500, q: 3, dur: 0.04, a: 0.001, g: 0.04 }) } return 0.12 + (n - 1) * 0.08 },
  counters: (c, out, t, o) => (noise(c, out, t, { f: (o.amount ?? 1) >= 0 ? 3200 : 2200, q: 6, dur: 0.035, a: 0.001, g: 0.06 }), 0.05),
  pump: (c, out, t) => (tone(c, out, t, { type: 'sawtooth', f: 90, f2: 180, dur: 0.3, a: 0.06, g: 0.05, lp: 250, lp2: 1400 }), whoosh(c, out, t, 300, 1500, 0.3, 0.04), 0.3),
  attach: (c, out, t) => (card(c, out, t, 0.03), clank(c, out, t + 0.05, 0.05, [2400, 3900]), 0.2),
  transform: (c, out, t) => (whoosh(c, out, t, 300, 3000, 0.5, 0.07, 2), magic(c, out, t + 0.1, 'M', 0.03, 0.5), 0.6),
  discard: (c, out, t) => (card(c, out, t, 0.05), noise(c, out, t + 0.03, { f: 2200, f2: 900, dur: 0.12, a: 0.01, g: 0.04 }), 0.15),
  mill: (c, out, t, o) => { const n = Math.min(o.amount || 1, 5); for (let i = 0; i < n; i++) noise(c, out, t + i * 0.05, { f: 2200, f2: 3600, q: 0.8, dur: 0.07, a: 0.01, g: 0.05 }); return 0.07 + (n - 1) * 0.05 },
  shuffle: (c, out, t) => (ticks(c, out, t, 10, 0.022, { f: 3200, q: 1, dur: 0.025, g: 0.045 }), 0.24),
  mulligan: (c, out, t) => (R.shuffle(c, out, t), R.shuffle(c, out, t + 0.28), 0.52),
  turn: (c, out, t, o) => (whoosh(c, out, t, 250, 900, 0.3, 0.035), thud(c, out, t + 0.12, o.side === 'a' ? 0.1 : 0.07, o.side === 'a' ? 70 : 60, 0.3), 0.42),
  combat: (c, out, t) => (thud(c, out, t, 0.16, 70, 0.3), thud(c, out, t + 0.16, 0.12, 65, 0.3), 0.46),  // tambores de guerra; as outras fases não soam
  goad: (c, out, t) => (brass(c, out, t, [45, 52], 0.35, 0.03), 0.35),
  crown: (c, out, t) => (brass(c, out, t, [67, 74], 0.45, 0.025), magic(c, out, t, 'W', 0.025, 0.5), 0.5),  // monarca, iniciativa, emblema
  energy: (c, out, t) => (noise(c, out, t, { type: 'highpass', f: 3500, dur: 0.08, a: 0.002, g: 0.05 }), tone(c, out, t, { type: 'sawtooth', f: 200, f2: 1600, dur: 0.12, g: 0.03, lp: 2500 }), 0.13),
  eliminated: (c, out, t) => (brass(c, out, t, [50, 57], 0.5, 0.035), brass(c, out, t + 0.3, [45, 52], 0.7, 0.035), thud(c, out, t + 0.3, 0.16, 55, 0.5), 1),
  win: (c, out, t) => {
    brass(c, out, t, [60, 67], 0.22, 0.04); brass(c, out, t + 0.18, [64, 72], 0.22, 0.04)
    brass(c, out, t + 0.36, [60, 67, 72, 76], 1, 0.035); thud(c, out, t + 0.36, 0.2, 70, 0.6)
    noise(c, out, t + 0.36, { type: 'highpass', f: 6000, dur: 1, a: 0.01, g: 0.04 })  // prato
    return 1.36
  },
  loss: (c, out, t) => (brass(c, out, t, [57, 64], 0.5, 0.035), brass(c, out, t + 0.4, [53, 60], 0.5, 0.035), brass(c, out, t + 0.8, [50, 57], 0.9, 0.03), thud(c, out, t + 0.8, 0.16, 50, 0.6), 1.7),
  // pedra do lugar a bater na mesa: baque muito grave, estalo da pedra e cascalho a cair (o 1.º bate mais forte e fica a soar)
  slab: (c, out, t, o) => {
    const k = Math.max(0.5, 1.15 - 0.15 * (o.amount || 1))
    thud(c, out, t, 0.34 * k, 58 + (o.amount || 1) * 8, 0.5); thud(c, out, t + 0.012, 0.16 * k, 130, 0.14)
    noise(c, out, t, { type: 'lowpass', f: 2600, f2: 160, dur: 0.38, a: 0.001, g: 0.26 * k })
    noise(c, out, t, { type: 'bandpass', f: 1500, f2: 700, q: 1.4, dur: 0.07, a: 0.001, g: 0.16 * k })
    ticks(c, out, t + 0.09, 9, 0.045, { f: 1300, q: 2.2, dur: 0.045, g: 0.06 * k })
    if (o.amount === 1) { thud(c, out, t + 0.02, 0.24, 38, 1.1); brass(c, out, t + 0.16, [55, 62, 67], 0.7, 0.026) }
    return o.amount === 1 ? 1.2 : 0.6
  },
  tie: (c, out, t) => (brass(c, out, t, [62, 69], 0.5, 0.035), thud(c, out, t, 0.12, 70, 0.4), thud(c, out, t + 0.25, 0.1, 70, 0.4), 0.65),
  match: (c, out, t) => (brass(c, out, t, [67, 74], 0.25, 0.035), brass(c, out, t + 0.2, [72, 79], 0.5, 0.035), thud(c, out, t + 0.2, 0.14, 70, 0.4), 0.7),  // partida de torneio acabada
  // mesa (contador de vida e dados)
  dice: (c, out, t, o) => { const n = Math.min(o.amount || 1, 8); for (let i = 0; i < 6 + n * 2; i++) noise(c, out, t + i * 0.028 + Math.random() * 0.012, { f: 2200 + Math.random() * 1800, q: 4, dur: 0.03, a: 0.001, g: 0.05 }); thud(c, out, t, 0.06, 140, 0.12); return 0.25 + n * 0.05 },
  diceHit: (c, out, t, o) => (noise(c, out, t, { f: 2600 + Math.random() * 1400, q: 5, dur: 0.035, a: 0.001, g: 0.03 + 0.06 * Math.min(o.amount ?? 1, 1) }), thud(c, out, t, 0.04 * Math.min(o.amount ?? 1, 1), 160, 0.08), 0.06),
  coin: (c, out, t) => (tone(c, out, t, { type: 'triangle', f: 2350, f2: 2300, dur: 0.7, a: 0.002, g: 0.05 }), tone(c, out, t, { type: 'sine', f: 3520, dur: 0.45, a: 0.002, g: 0.03 }), 0.7),
  // a esfera da vida (vidro): agarrar, bater nas bordas/cartas, golpes, vida, veneno, rebentar
  orbGrab: (c, out, t) => (whoosh(c, out, t, 300, 1200, 0.14, 0.035), tone(c, out, t, { type: 'sine', f: 1180, f2: 1250, dur: 0.18, a: 0.004, g: 0.02 }), 0.18),
  orbBounce: (c, out, t, o) => { const k = Math.min(1, o.amount ?? 0.5); clank(c, out, t, 0.025 + 0.05 * k, [2600, 4100, 5900]); thud(c, out, t, 0.04 * k, 180, 0.08); return 0.16 },
  orbHit: (c, out, t, o) => { const k = Math.min(1, (o.amount ?? 3) / 8); thud(c, out, t, 0.1 + 0.12 * k, 85 - 25 * k, 0.25 + 0.2 * k); clank(c, out, t + 0.01, 0.04 + 0.05 * k, [1900, 3100, 4700]); noise(c, out, t, { type: 'lowpass', f: 900, f2: 200, dur: 0.3, a: 0.003, g: 0.05 * k }); return 0.35 },
  orbGain: (c, out, t) => (magic(c, out, t, 'W', 0.03, 0.5), tone(c, out, t + 0.05, { type: 'sine', f: 1568, f2: 2093, dur: 0.4, a: 0.01, g: 0.025 }), 0.5),
  orbPoison: (c, out, t) => { [0, 0.07, 0.15, 0.22].forEach((d, i) => tone(c, out, t + d, { type: 'sine', f: 300 + i * 70, f2: 520 + i * 90, dur: 0.09, a: 0.005, g: 0.05 })); return 0.32 },
  orbBurst: (c, out, t, o) => {  // o vidro estoura: rachar, estalar e os cacos a cair
    ticks(c, out, t, 5, 0.06, { f: 2600, q: 3, dur: 0.03, g: 0.04 })
    noise(c, out, t + 0.32, { type: 'highpass', f: 2500, f2: 9000, dur: 0.5, a: 0.002, g: 0.16 })
    thud(c, out, t + 0.32, 0.22, o.side === 'a' ? 60 : 70, 0.5)
    ticks(c, out, t + 0.45, 12, 0.045, { f: 4200, q: 6, dur: 0.03, g: 0.05 })
    return 1.1
  },
  // o coração da esfera com pouca vida («lub-dub»), atirar, pingar sangue e cada golpe à maneira de quem bateu
  orbHeart: (c, out, t, o) => { const k = Math.min(1, o.amount ?? 0.6); thud(c, out, t, 0.12 + 0.1 * k, 52, 0.16); thud(c, out, t + 0.17, 0.08 + 0.07 * k, 46, 0.18); return 0.4 },
  orbThrow: (c, out, t, o) => (whoosh(c, out, t, 400, 2200 + 1600 * Math.min(1, o.amount ?? 0.5), 0.3, 0.05 + 0.05 * Math.min(1, o.amount ?? 0.5), 1.6), 0.3),
  // pingo de sangue: um «plop» grave e molhado (antes era um tom agudo a descer — parecia um passarinho a piar)
  orbDrip: (c, out, t) => (tone(c, out, t, { type: 'sine', f: 190 + Math.random() * 40, f2: 85, dur: 0.09, a: 0.003, g: 0.06 }), noise(c, out, t, { type: 'lowpass', f: 700, f2: 250, dur: 0.06, a: 0.002, g: 0.03 }), 0.1),
  orbZap: (c, out, t) => (noise(c, out, t, { type: 'highpass', f: 3000, dur: 0.18, a: 0.001, g: 0.12 }), ticks(c, out, t, 8, 0.018, { f: 5200, q: 3, dur: 0.02, g: 0.06 }), thud(c, out, t + 0.05, 0.16, 60, 0.4), 0.45),
  orbWind: (c, out, t) => (whoosh(c, out, t, 1800, 500, 0.45, 0.07, 0.8), 0.45),
  orbFire: (c, out, t) => (noise(c, out, t, { type: 'lowpass', f: 2500, f2: 600, dur: 0.5, a: 0.03, g: 0.09 }), ticks(c, out, t + 0.05, 6, 0.05, { f: 1800, q: 2, dur: 0.03, g: 0.04 }), 0.5),
  orbStomp: (c, out, t) => (thud(c, out, t, 0.24, 48, 0.4), thud(c, out, t + 0.09, 0.12, 40, 0.3), 0.45),
  orbDark: (c, out, t) => (tone(c, out, t, { type: 'sawtooth', f: 110, f2: 55, dur: 0.6, a: 0.05, g: 0.05, lp: 500, lp2: 200 }), whoosh(c, out, t, 900, 200, 0.6, 0.04), 0.6),
  // golpes na esfera à maneira de quem bateu (orbfx.js)
  atk_claws: (c, out, t) => { [0, 0.07, 0.14].forEach(d => noise(c, out, t + d, { type: 'bandpass', f: 3800, f2: 1200, q: 2, dur: 0.12, a: 0.004, g: 0.08 })); return 0.3 },
  atk_sword: (c, out, t) => (whoosh(c, out, t, 900, 4200, 0.18, 0.08, 2), clank(c, out, t + 0.16, 0.08, [2200, 3700, 5200]), 0.45),
  atk_arrow: (c, out, t) => { [0, 0.08, 0.16, 0.24].forEach(d => { whoosh(c, out, t + d, 2400, 900, 0.1, 0.04, 3); thud(c, out, t + d + 0.1, 0.06, 160, 0.06) }); return 0.4 },
  atk_bite: (c, out, t) => (noise(c, out, t, { type: 'lowpass', f: 900, dur: 0.08, a: 0.002, g: 0.14 }), ticks(c, out, t + 0.05, 5, 0.02, { f: 1500, q: 3, dur: 0.02, g: 0.06 }), 0.2),
  atk_blood: (c, out, t) => { R.atk_bite(c, out, t); for (let i = 0; i < 4; i++) R.orbDrip(c, out, t + 0.12 + i * 0.1 + Math.random() * 0.04); return 0.6 },
  atk_horn: (c, out, t) => (thud(c, out, t, 0.2, 70, 0.3), noise(c, out, t, { type: 'lowpass', f: 600, dur: 0.15, a: 0.002, g: 0.08 }), 0.3),
  atk_smash: (c, out, t) => (thud(c, out, t, 0.26, 45, 0.45), ticks(c, out, t + 0.03, 9, 0.03, { f: 900, q: 1.5, dur: 0.05, g: 0.07 }), 0.45),
  atk_dive: (c, out, t) => (whoosh(c, out, t, 300, 2600, 0.4, 0.09, 1), thud(c, out, t + 0.36, 0.12, 90, 0.2), 0.55),
  atk_thunder: (c, out, t) => { R.orbZap(c, out, t); thud(c, out, t + 0.25, 0.2, 38, 1.2); noise(c, out, t + 0.25, { type: 'lowpass', f: 300, f2: 60, dur: 1.4, a: 0.05, g: 0.12 }); return 1.5 },
  atk_fire: (c, out, t) => R.orbFire(c, out, t),
  atk_ice: (c, out, t) => { for (let i = 0; i < 7; i++) tone(c, out, t + i * 0.04, { type: 'triangle', f: 2400 + Math.random() * 2400, dur: 0.06, a: 0.001, g: 0.03 }); return 0.35 },
  atk_leaf: (c, out, t) => (noise(c, out, t, { type: 'bandpass', f: 2600, q: 0.7, dur: 0.5, a: 0.08, g: 0.05 }), 0.5),
  atk_holy: (c, out, t) => (magic(c, out, t, 'W', 0.04, 0.7), 0.7),
  atk_prism: (c, out, t) => (magic(c, out, t, 'WUBRG', 0.035, 0.6), 0.6),
  atk_metal: (c, out, t) => (clank(c, out, t, 0.12, [1100, 1900, 2900]), clank(c, out, t + 0.12, 0.08, [1500, 2600]), 0.35),
  atk_goo: (c, out, t) => (tone(c, out, t, { type: 'sine', f: 140, f2: 60, dur: 0.35, a: 0.03, g: 0.1 }), noise(c, out, t, { type: 'lowpass', f: 500, dur: 0.3, a: 0.05, g: 0.05 }), 0.35),
  atk_rot: (c, out, t) => R.orbPoison(c, out, t),
  orbStone: (c, out, t) => (thud(c, out, t, 0.14, 55, 0.6), noise(c, out, t, { type: 'lowpass', f: 600, f2: 120, dur: 0.6, a: 0.01, g: 0.06 }), 0.6),
  tick: (c, out, t, o) => (noise(c, out, t, { f: (o.amount ?? 1) >= 0 ? 3400 : 1900, q: 7, dur: 0.03, a: 0.001, g: 0.05 }), 0.04),
  champion: (c, out, t) => {
    brass(c, out, t, [60, 67], 0.18, 0.04); brass(c, out, t + 0.15, [60, 67], 0.18, 0.04); brass(c, out, t + 0.3, [64, 72], 0.18, 0.04)
    brass(c, out, t + 0.45, [60, 67, 72, 76, 79], 1.3, 0.03); thud(c, out, t + 0.3, 0.12, 65, 0.3); thud(c, out, t + 0.45, 0.22, 65, 0.8)
    noise(c, out, t + 0.45, { type: 'highpass', f: 5500, dur: 1.4, a: 0.01, g: 0.05 })
    return 1.85
  },
}
export const kinds = Object.keys(R)
export const allKinds = [...new Set([...Object.keys(bank), ...kinds])]

// ---------- cadeia de saída e contexto ----------
// volume (curva vol², ×2 de ganho) → passa-baixo (tira o agudo que cansa) → compressor/limitador → saída;
// cada voz manda ainda um pouco para uma sala (reverb de ruído a decair): os sons ficam com espaço, não «secos»
const amp = v => 2 * v * v
function room(c, secs = 1.1) {
  const n = Math.floor(c.sampleRate * secs), b = c.createBuffer(2, n, c.sampleRate)
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.5 }
  return b
}
function chain(c, vol) {
  const g = c.createGain(), lp = c.createBiquadFilter(), comp = c.createDynamicsCompressor(), rev = c.createConvolver(), send = c.createGain()
  g.gain.value = amp(vol)
  lp.type = 'lowpass'; lp.frequency.value = 15000
  comp.threshold.value = -14; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.15
  g.connect(lp).connect(comp).connect(c.destination)
  rev.buffer = room(c); send.gain.value = 0.22
  send.connect(rev).connect(g)
  g.send = send
  return g
}
function ensure() {
  if (!HAS || !cfg.on) return null
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return null
    ctx = new AC({ latencyHint: 'interactive' })
    master = chain(ctx, cfg.vol)
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {})
  return ctx
}
if (HAS) {
  // o primeiro gesto desbloqueia o áudio; voltar ao separador retoma-o (iOS/Chrome suspendem-no)
  for (const e of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(e, ensure, { capture: true, passive: true })
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else ensure() })
}

// ---------- limite de ritmo ----------
// no máximo MAX sons por 100 ms; o mesmo tipo repetido dentro do seu intervalo junta-se ao anterior (não soa)
const MAX = 3, GAP = { tap: 70, untap: 70, draw: 60, damage: 50, counters: 60, pump: 60, mill: 80, token: 80, trigger: 60, shuffle: 120, combat: 300 }
const VIP = new Set(['turn', 'win', 'loss', 'tie', 'eliminated', 'match', 'champion'])  // passam sempre (exceto repetição < 1,2 s)
const recent = [], lastAt = {}
function admit(kind, now) {
  if (now - (lastAt[kind] ?? -1e9) < (VIP.has(kind) ? 1200 : GAP[kind] ?? 35)) return false
  while (recent.length && now - recent[0] > 100) recent.shift()
  if (!VIP.has(kind) && recent.length >= MAX) return false
  recent.push(now); lastAt[kind] = now
  return true
}

const PAN = { a: -0.2, b: 0.2, c: 0.35, d: -0.35 }
function voice(c, dest, side) {  // panorâmica por jogador; liga ao seco e à sala
  const v = side && c.createStereoPanner ? c.createStereoPanner() : c.createGain()
  if (v.pan) v.pan.value = PAN[side] ?? 0
  v.connect(dest); if (dest.send) v.connect(dest.send)
  return v
}

// ---------- banco de sons ----------
const clips = {}  // som → {st: 'load'|'ok'|'bad', b: [AudioBuffer], lead: [s], last}
function loadClip(kind, then) {
  const c = ensure(), x = clips[kind]
  if (!c || !bank[kind] || typeof fetch === 'undefined') return
  if (x) { if (then && x.st === 'load') x.then = then; return }
  const n = clips[kind] = { st: 'load', b: [], lead: [], last: -1, then }
  fetch(`${import.meta.env?.BASE_URL || '/'}snd/${kind}.bin?v=${BANK_V}`).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer() })
    .then(ab => Promise.all(bank[kind].map(([o, l]) => c.decodeAudioData(ab.slice(o, o + l)))))
    .then(bs => {
      n.b = bs
      n.lead = bs.map(b => { const d = b.getChannelData(0); let i = 0; while (i < d.length && i < 4000 && Math.abs(d[i]) < 0.004) i++; return Math.max(0, i - 40) / b.sampleRate })  // o silêncio que o mp3 põe no início
      n.st = 'ok'; n.then?.(); n.then = null
    }).catch(() => { n.st = 'bad'; setTimeout(() => delete clips[kind], 60000) })
}
// os mais usados, um a um, com o browser desocupado
const WARM = ['draw', 'tap', 'land', 'resolve', 'damage', 'attack', 'ui_click', 'ui_tab', 'trigger', 'turn', 'turn_me', 'etb_creature', 'block', 'deck_add', 'counters', 'combat', 'mana_in']
let warmed = false
function warm() {
  if (warmed || cfg.pack === 'old') return
  warmed = true
  const q = WARM.filter(k => bank[k]), next = () => { const k = q.shift(); if (k) { loadClip(k); setTimeout(next, 350) } }
  setTimeout(next, 1200)
}
function playClip(kind, { gain = 1, side, dest, rate = 1, when = 0 } = {}) {
  const n = clips[kind], c = ctx
  if (n?.st !== 'ok' || !c) return false
  let k = Math.floor(Math.random() * n.b.length)
  if (n.b.length > 1 && k === n.last) k = (k + 1) % n.b.length  // nunca a mesma versão duas vezes seguidas
  n.last = k
  const src = c.createBufferSource(), v = c.createGain()
  src.buffer = n.b[k]; src.playbackRate.value = rate * (0.97 + Math.random() * 0.06)
  v.gain.value = gain * (0.92 + Math.random() * 0.14)
  let out = v
  if (side && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = PAN[side] ?? 0; v.connect(p); out = p }
  src.connect(v); out.connect(dest)
  src.start(c.currentTime + when, n.lead[k])
  return true
}
// ---------- que sons, conforme o contexto: [[som, ganho, atraso], …] ----------
const VOICES = [
  [/\bEldrazi\b/, 'v_eldrazi'], [/\bDragon|Wyvern|Drake\b/, 'v_dragon'], [/\bDinosaur\b/, 'v_dino'], [/\b(Angel|Archon)\b/, 'v_angel'], [/\b(Demon|Devil|Horror|Nightmare|Imp)\b/, 'v_demon'],
  [/\b(Kraken|Leviathan|Octopus|Whale|Serpent|Squid|Hippo|Turtle)\b/, 'v_sea'], [/\b(Merfolk|Fish|Frog|Crab|Shark|Siren)\b/, 'v_merfolk'], [/\b(Zombie|Skeleton|Mutant)\b/, 'v_zombie'], [/\b(Spirit|Specter|Wraith|Shade|Illusion|Ghost)\b/, 'v_spirit'],
  [/\b(Vampire|Bat)\b/, 'v_vampire'], [/\b(Giant|Troll|Ogre|Cyclops|Golem|Titan)\b/, 'v_giant'], [/\b(Goblin|Orc|Kobold|Minotaur|Barbarian|Berserker)\b/, 'v_goblin'], [/\b(Insect|Spider|Scorpion|Worm|Wurm|Sliver|Snake)\b/, 'v_bug'], [/\b(Ooze|Slug|Fungus|Saproling)\b/, 'v_slime'],
  [/\b(Wolf|Werewolf|Dog|Hound|Fox|Jackal)\b/, 'v_wolf'], [/\b(Cat|Leonin)\b/, 'v_cat'], [/\b(Rat|Squirrel|Mouse|Rabbit|Otter|Raccoon|Weasel|Badger)\b/, 'v_rat'], [/\b(Bird|Phoenix|Griffin|Pegasus|Sphinx|Faerie|Hippogriff)\b/, 'v_bird'], [/\b(Horse|Unicorn|Elk|Goat|Ox|Sheep|Camel)\b/, 'v_horse'],
  [/\b(Treefolk|Plant|Dryad)\b/, 'v_plant'], [/\b(Beast|Bear|Boar|Hydra|Lizard|Crocodile|Ape|Elephant|Rhino|Hellion|Kavu|Baloth)\b/, 'v_beast'], [/\bElemental\b/, 'v_elemental'], [/\b(Construct|Robot|Thopter|Servo|Myr|Juggernaut|Assembly-Worker|Autobot|Transformer)\b/, 'v_machine'],
  [/\bPirate\b/, 'v_pirate'], [/\b(Dwarf|Artificer|Smith)\b/, 'v_dwarf'], [/\bKnight\b/, 'v_knight'], [/\b(Soldier|Warrior|Samurai|Ninja|Assassin|Mercenary|Rogue)\b/, 'v_soldier'], [/\b(Elf|Druid|Ranger|Scout|Archer)\b/, 'v_elf'], [/\b(Wizard|Shaman|Cleric|Warlock|Sorcerer|Advisor)\b/, 'v_wizard'], [/\bHuman\b/, 'v_human'],
]
export const voiceOf = t => VOICES.find(([re]) => re.test(String(t || '').split('—')[1] || ''))?.[1] || null
const colOne = co => { const c = String(co || '').replace(/[^WUBRG]/g, ''); return c.length > 1 ? 'M' : c || 'C' }
const LANDT = [[/\bPlains\b/, 'W'], [/\bIsland\b/, 'U'], [/\bSwamp\b/, 'B'], [/\bMountain\b/, 'R'], [/\bForest\b/, 'G']]
function etb(o) {
  const t = o.type || ''
  if (/Land/.test(t)) return pickSounds('land', o)
  if (/Planeswalker/.test(t)) return [['etb_planeswalker', 1]]
  if (/Battle/.test(t)) return [['etb_battle', 1]]
  if (/Creature/.test(t)) { const v = voiceOf(t); return [[o.pow >= 5 ? 'etb_big' : 'etb_creature', 0.85], ...(v ? [[v, 0.8, 0.12]] : [])] }
  if (/Vehicle/.test(t)) return [['etb_vehicle', 1]]
  if (/Enchantment/.test(t)) return [['etb_enchantment', 1]]
  if (/Artifact/.test(t)) return [['etb_artifact', 1]]
  return null
}
export function pickSounds(kind, o = {}) {
  const t = o.type || '', n = Math.abs(o.amount || 0)
  switch (kind) {
    case 'land': { const b = LANDT.filter(([re]) => re.test(t)).map(x => x[1]), c = b[0] || (colOne(o.colour) in { W: 1, U: 1, B: 1, R: 1, G: 1 } ? colOne(o.colour) : null); return [[c ? `land_${c}` : 'land', 1]] }
    case 'cast': return [[`cast_${colOne(o.colour)}`, 1], ...(/Instant/.test(t) ? [['spell_instant', 0.6, 0.04]] : /Sorcery/.test(t) ? [['spell_sorcery', 0.55, 0.04]] : [])]
    case 'resolve': return etb(o) || [['resolve', 1]]
    case 'etb': return etb(o) || [['resolve', 0.8]]
    case 'damage': return [[n >= 10 ? 'damage_huge' : n >= 6 ? 'damage_big' : n >= 3 ? 'damage_mid' : 'damage', 1], ...(o.burn ? [['burn', 0.9]] : [])]
    case 'token': return [[/Treasure|Gold|Coin/i.test(o.name || '') ? 'treasure' : /Food/i.test(o.name || '') ? 'food' : /Clue|Map\b/i.test(o.name || '') ? 'clue' : /Blood/i.test(o.name || '') ? 'blood' : 'token', 1], ...((v => (v ? [[v, 0.45, 0.1]] : []))(voiceOf(t)))]
    case 'counters': return [[(o.amount ?? 1) < 0 ? 'counters_minus' : 'counters', 1]]
    case 'turn': return [[o.side === 'a' ? 'turn_me' : 'turn', 1]]
    case 'draw': return [[n >= 3 ? 'draw_many' : 'draw', 1]]
    case 'slab': return [[o.amount === 1 ? 'slab_win' : 'slab', 1]]
    case 'destroy': return [[/Creature/.test(t) ? 'die_creature' : /Land/.test(t) ? 'destroy_land' : /Artifact/.test(t) ? 'destroy_artifact' : /Enchantment/.test(t) ? 'destroy_enchantment' : 'destroy', 1]]
    case 'search': return [['shuffle', 1]]
    default: return [[kind, 1]]
  }
}

// play('damage', {amount: 3, side: 'b'}); opts: amount, colour ('R', 'WU'…), type (linha de tipo), name, pow, burn, side ('a'…'d')
export function play(kind, opts = {}) {
  const fn = R[kind], gv = cfg.g?.[groupOf(kind)] ?? GDEF[groupOf(kind)] ?? 1
  const list = cfg.pack === 'old' ? [] : pickSounds(kind, opts).filter(([k]) => bank[k])
  if (gv <= 0 || cfg.off?.[kind] || (!fn && !list.length)) return false  // esse tipo de som está calado
  const c = ensure()
  if (!c || c.state !== 'running') return false  // suspenso: não se acumula para soar tudo de uma vez depois
  if (!admit(kind, performance.now())) return false
  try {
    let dest = master
    if (gv < 1) {  // o volume do grupo: um ganho entre a voz e o resto (seco e sala)
      dest = c.createGain(); dest.gain.value = gv; dest.connect(master)
      if (master.send) { dest.send = c.createGain(); dest.send.gain.value = gv; dest.send.connect(master.send) }
    }
    if (list.length) {
      warm()
      const go = ([k, g, d]) => { if (!cfg.off?.[k] && (cfg.g?.[groupOf(k)] ?? 1) > 0) playClip(k, { gain: g * (groupOf(k) === groupOf(kind) ? 1 : cfg.g?.[groupOf(k)] ?? 1), side: opts.side, dest, when: d || 0 }) }
      const main = list[0], t0 = performance.now()
      for (const x of list) {
        if (clips[x[0]]?.st === 'ok') { go(x); continue }
        loadClip(x[0], () => { if (performance.now() - t0 < 400) go(x) })  // a 1.ª vez: ainda vai a tempo se chegar depressa
      }
      if (clips[main[0]]?.st === 'ok' || (!fn && clips[main[0]]?.st === 'load')) return true
      if (!fn) return false
    }
    if (fn) fn(c, voice(c, dest, opts.side), c.currentTime + 0.005, opts)  // sem banco (ainda): a versão sintetizada
  } catch { return false }
  return true
}
// Definições › Som: ouvir um som do banco, sem o limite de ritmo
export function preview(kind) {
  const c = ensure()
  if (!c) return
  c.resume?.()
  if (!bank[kind]) { const fn = R[kind]; if (fn) fn(c, voice(c, master), c.currentTime + 0.01, { amount: 3 }); return }
  if (clips[kind]?.st === 'ok') playClip(kind, { dest: master }); else loadClip(kind, () => playClip(kind, { dest: master }))
}

// ---------- eventos do tabuleiro ----------
// a alta velocidade (≥ 4×) calam-se os sons miúdos; o que muda o jogo continua a soar
const MINOR = new Set(['tap', 'untap', 'phase', 'draw', 'trigger', 'activate', 'resolve', 'counters', 'pump', 'mill', 'search', 'attach', 'goad', 'player'])
const SIMPLE = { land: 'land', counter: 'counter', countered: 'countered', trigger: 'trigger', activate: 'activate', attack: 'attack', block: 'block', poison: 'poison', destroy: 'destroy', exile: 'exile', bounce: 'bounce', discard: 'discard', pump: 'pump', attach: 'attach', transform: 'transform', search: 'shuffle', goad: 'goad', tap: 'tap' }  // destapar (tudo de uma vez, todos os turnos) fica calado
let prevEv = null

// ev = o evento acabado de aplicar; s = o estado depois dele (states[i]); data = cartas (byName) para cor e tipo
// opts.speed: a velocidade da repetição. Não chamar nos saltos (pos.jump): aí não há som nenhum.
export function playEvent(ev, s, data, { speed = 1 } = {}) {
  const last = prevEv
  prevEv = ev
  if (!ev || !cfg.on || (speed >= 4 && MINOR.has(ev.k))) return false
  const side = ev.p, card = ev.card && data?.byName?.get(ev.card)
  const o = { side, colour: card?.co ?? card?.ci, type: card?.t?.split(' // ')[0], name: ev.card, pow: parseInt(card?.pt) || 0 }
  switch (ev.k) {
    case 'turn': return play('turn', { side })
    case 'phase': return ev.ph === 'combat' && play('combat', { side })
    case 'mulligan': return ev.card !== 'kept' && play('mulligan', { side })
    case 'cast': return play('cast', o)
    case 'resolve': return play('resolve', o)
    case 'damage': return play('damage', { amount: ev.n, side: ev.target in PAN ? ev.target : side, burn: !ev.combat && /R/.test(o.colour || '') })
    case 'life': {
      const d = s?.fx?.life?.d ?? 0
      if (d > 0) return play('lifegain', { side })
      // a perda logo a seguir ao dano no mesmo jogador já soou como dano
      return d < 0 && !(last && (last.k === 'damage' || last.k === 'poison') && last.target === side) && play('lifeloss', { side })
    }
    case 'token': return play('token', { amount: ev.n || 1, side, name: ev.card, type: o.type })
    case 'counters': return play('counters', { amount: ev.n, side })
    case 'draw': return play('draw', { amount: ev.n || 1, side })
    case 'mill': return play('mill', { amount: ev.n || 1, side })
    case 'player': return play(ev.to === 'energy' ? 'energy' : 'crown', { side })
    case 'outcome': {
      const won = / has won/.test(ev.txt || ''), multi = (s?.sides?.length || 2) > 2
      if (side === 'a') return play(won ? 'win' : 'loss')
      if (won) return play('loss')
      return play(multi && !s?.over?.winner ? 'eliminated' : 'win', { side })
    }
    default: return SIMPLE[ev.k] ? play(SIMPLE[ev.k], o) : false
  }
}

// ---------- mesas sem eventos: Forge Play (diferença entre dois estados) e mesa livre (o registo das jogadas) ----------
// snapshot do Forge Play (ForgePlay.jsx sfxSnap): {turn, active, combat, att, blk, stack, stackBy, stackCol, over, won,
// sides: {a|b: {life, poison, hand, library, gy, ex, perms: Map id -> {land, token, tapped, ctr}}}}. Cada diferença soa uma
// vez; o admit() do play já corta as repetições em rajada.
export function diffSounds(a, b) {
  const r = [], play = (k, o = {}) => (r.push([k, o]), true)
  if (!a || !b) return r
  if (b.over && !a.over) { play(b.won ? 'win' : 'loss'); return r }
  if (b.turn !== a.turn) play('turn', { side: b.active })
  else if (b.combat && !a.combat) play('combat', { side: b.active })
  if (b.stack > a.stack) play('cast', { side: b.stackBy, colour: b.stackCol })
  else if (b.stack < a.stack) play('resolve', {})
  if (b.att > a.att) play('attack', { side: b.active })
  if (b.blk > a.blk) play('block', {})
  for (const k of Object.keys(b.sides)) {
    const x = a.sides[k], y = b.sides[k]
    if (!x || !y) continue
    const side = k
    let gone = 0, tapped = 0, untapped = 0, ctr = 0
    for (const [id, p] of y.perms) {
      const q = x.perms.get(id)
      if (!q) { if (p.token) play('token', p.ty ? { side, name: p.n, type: p.ty } : { side }); else if (p.land) play('land', p.ty ? { side, type: p.ty, colour: p.co } : { side }); else if (p.ty) play('etb', { side, type: p.ty, colour: p.co, pow: p.pow }); continue }
      if (p.tapped && !q.tapped) tapped++
      if (!p.tapped && q.tapped) untapped++
      if (p.ctr !== q.ctr) ctr++
    }
    let dead = null
    for (const [id, q] of x.perms) if (!y.perms.has(id)) { gone++; dead ||= q.ty }
    if (gone) play(y.ex > x.ex ? 'exile' : y.hand > x.hand ? 'bounce' : 'destroy', dead ? { side, type: dead } : { side })
    if (tapped) play('tap', { side }); else if (untapped > 1) play('untap', { side })
    if (ctr) play('counters', { amount: ctr, side })
    if (y.life > x.life) play('lifegain', { side }); else if (y.life < x.life) play('damage', { amount: x.life - y.life, side })
    if (y.poison > x.poison) play('poison', { side })
    if (y.library < x.library && y.hand > x.hand) play('draw', { amount: x.library - y.library, side })
    else if (y.library < x.library && y.gy > x.gy) play('mill', { amount: x.library - y.library, side })
    if (y.hand < x.hand && y.gy > x.gy && !gone && b.stack <= a.stack) play('discard', { side })
  }
  return r
}
export const playDiff = (a, b) => cfg.on && diffSounds(a, b).forEach(([k, o]) => play(k, o))

// mesa livre: uma entrada nova do registo (freetable.py _log) → o som da réplica. side: o lado da entrada ('a'…);
// isLand(nome): para um terreno soar como terreno ao entrar no campo
export function playFreeLog(e, side, isLand) {
  if (!e || !cfg.on) return false
  const n = Math.abs(+e.d || 0)
  switch (e.k) {
    case 'draw': return play('draw', { amount: e.n || 1, side })
    case 'shuffle': return play('shuffle', { side })
    case 'mulligan': return play('mulligan', { side })
    case 'newturn': return play('turn', { side })
    case 'untapall': return play('untap', { side })
    case 'attack': return play('attack', { side })
    case 'token': return play('token', { side })
    case 'flip': return play('transform', { side })
    case 'attach': return play('attach', { side })
    case 'mark': return play('crown', { side })
    case 'energy': return +e.d > 0 && play('energy', { side })
    case 'poison': return +e.d > 0 && play('poison', { side })
    case 'life': return +e.d > 0 ? play('lifegain', { side }) : +e.d < 0 && play('damage', { amount: n, side })
    case 'cmdmg': return play('damage', { amount: n || 1, side })
    case 'concede': return play('eliminated', { side })
    case 'move': {
      const fr = e.fr, to = e.to
      if (to === 'battlefield') return play(e.tok ? 'token' : e.name && isLand?.(e.name) ? 'land' : 'resolve', { side })
      if (fr === 'library' && to === 'graveyard') return play('mill', { side })
      if (fr === 'hand' && to === 'graveyard') return play('discard', { side })
      if (to === 'graveyard') return play('destroy', { side })
      if (to === 'exile') return play('exile', { side })
      if (fr === 'battlefield' && to === 'hand') return play('bounce', { side })
      if (to === 'library') return play('shuffle', { side })
      return false
    }
    default: return false
  }
}

// ---------- interface: botões, separadores, interruptores (um só ouvinte; na mesa os botões têm os sons do jogo) ----------
if (HAS) document.addEventListener('click', e => {
  if (!e.isTrusted || !cfg.on || cfg.pack === 'old') return
  const el = e.target.closest?.('button, summary, a[href], [role=tab], [role=radio], [role=switch], label.chk, input[type=checkbox], input[type=radio]')
  if (!el || el.disabled || el.closest('.fp-stage, .ml-table, .dice-tray')) return
  const t0 = performance.now(), sw = el.matches('[role=switch]') ? el : el.matches('label.chk') ? el.querySelector('input') : el.matches('input[type=checkbox]') ? el : null
  if (el.matches('label.chk') && e.target.tagName !== 'INPUT') return  // o clique na etiqueta chega outra vez pelo campo
  setTimeout(() => {
    if ((recent.at(-1) || 0) > t0 - 5) return  // o próprio botão já tocou o som dele
    const on = sw ? (sw.checked ?? sw.getAttribute('aria-checked') === 'true') : null
    play(sw ? (on ? 'ui_on' : 'ui_off') : el.matches('[role=tab], [role=radio], .seg button, input[type=radio]') ? 'ui_tab' : el.matches('summary') ? 'ui_open' : /^(✕|×|✖)$/.test((el.textContent || '').trim()) ? 'ui_close' : 'ui_click')
  }, 30)
}, { passive: true })

// ---------- preferências ----------
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)) } catch { /* sem armazenamento */ } }
// grupos de sons (cada um com volume e calar, Definições › Som)
export const SOUND_GROUPS = ['mesa', 'combate', 'vozes', 'esfera', 'dados', 'fim', 'ui']
const GDEF = { ui: 0.6, vozes: 0.85 }  // volume de origem dos grupos que não vêm a 100%
export const groupDefault = g => GDEF[g] ?? 1
const GROUP_OF = {
  combate: ['attack', 'block', 'damage', 'combat', 'destroy', 'exile', 'bounce', 'counter', 'countered', 'lifeloss', 'lifegain', 'poison', 'goad', 'eliminated'],
  dados: ['dice', 'diceHit', 'coin', 'tick'],
  fim: ['slab', 'trophy', 'tour_start', 'win', 'loss', 'tie', 'match', 'champion', 'crown'],
}
export const groupOf = kind => (/^(orb|atk_|mana_)/.test(kind) ? 'esfera' : /^v_/.test(kind) ? 'vozes' : /^(ui_|deck_|clock_|zoom$|click$|msg$|join$|leave$|coins$|bet$|your_turn$)/.test(kind) ? 'ui'
  : Object.keys(GROUP_OF).find(g => GROUP_OF[g].includes(kind) || GROUP_OF[g].includes(kind.split('_')[0])) || 'mesa')
export function setGroupVolume(g, v) { cfg = { ...cfg, g: { ...(cfg.g || {}), [g]: Math.max(0, Math.min(1, +v || 0)) } }; save() }
export const getSettings = () => ({ ...cfg, g: { ...(cfg.g || {}) }, off: { ...(cfg.off || {}) } })
export function setMuted(kind, off) { const o = { ...(cfg.off || {}) }; if (off) o[kind] = 1; else delete o[kind]; cfg = { ...cfg, off: o }; save() }
export function setPack(p) { cfg = { ...cfg, pack: p === 'old' ? 'old' : 'new' }; save() }
export function setEnabled(on) {
  cfg.on = !!on; save()
  if (!ctx) { if (on) ensure(); return }
  if (on) ctx.resume().catch(() => {}); else ctx.suspend().catch(() => {})
}
export function setVolume(v) {
  cfg.vol = Math.max(0, Math.min(1, +v || 0)); save()
  if (master) master.gain.setTargetAtTime(amp(cfg.vol), ctx.currentTime, 0.02)
}

// testes: desenha um som num OfflineAudioContext (com a mesma cadeia) → {buffer, dur nominal}
export async function render(kind, opts = {}, vol = 1, rate = 48000) {
  const c = new OfflineAudioContext(2, rate * 2, rate)
  const dur = R[kind](c, voice(c, chain(c, vol), opts.side), 0, opts)
  return { buffer: await c.startRendering(), dur }
}
