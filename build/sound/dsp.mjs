// Estúdio em Node sem dependências para os sons do Grimório: gravações CC0 + síntese + reverberação (ver make.mjs).
export const SR = 44100
let seed = 1
export const setSeed = s => { seed = s >>> 0 || 1 }
export const rnd = (a = 1, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; const x = seed / 4294967296; return b === undefined ? x * a : a + x * (b - a) }
export const pick = xs => xs[Math.floor(rnd(xs.length))]
const N = s => Math.max(1, Math.round(s * SR)), buf = s => new Float32Array(N(s))
export const hz = m => 440 * 2 ** ((m - 69) / 12)

// ---------- filtros e envelopes ----------
export function biquad(x, type, f, q = 0.707) {
  const w = 2 * Math.PI * Math.min(f, SR * 0.45) / SR, cs = Math.cos(w), al = Math.sin(w) / (2 * q)
  let b0, b1, b2
  if (type === 'lp') { b1 = 1 - cs; b0 = b2 = b1 / 2 } else if (type === 'hp') { b1 = -(1 + cs); b0 = b2 = (1 + cs) / 2 } else { b0 = al; b1 = 0; b2 = -al }
  const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al, y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v }
  return y
}
export const lp = (x, f, q) => biquad(x, 'lp', f, q), hp = (x, f, q) => biquad(x, 'hp', f, q), bp = (x, f, q) => biquad(x, 'bp', f, q)
// banda a varrer f → f2 (filtro de estado, estável ao mudar)
export function sweep(x, f, f2, q = 1, mode = 'bp') {
  const y = new Float32Array(x.length)
  let l = 0, b = 0
  for (let i = 0; i < x.length; i++) {
    const fr = f * (f2 / f) ** (i / x.length), g = Math.tan(Math.PI * Math.min(fr, SR * 0.45) / SR), k = 1 / q, a1 = 1 / (1 + g * (g + k))
    const h = (x[i] - (g + k) * b - l) * a1, bd = g * h + b, lw = g * bd + l
    b = g * h + bd; l = g * bd + lw
    y[i] = mode === 'lp' ? lw : mode === 'hp' ? h : bd * k
  }
  return y
}
export const gain = (x, g) => x.map(v => v * g)
export function env(x, a = 0.004, curve = 5) { const n = x.length, A = N(a); for (let i = 0; i < n; i++) x[i] *= Math.min(1, i / A) * Math.exp(-curve * i / n); return fade(x, 0, 0.02) }
export function hump(x, peak = 0.5, p = 2) { const n = x.length, P = peak * n; for (let i = 0; i < n; i++) x[i] *= (i < P ? i / P : 1 - (i - P) / (n - P)) ** p; return x }
export function fade(x, a = 0.003, r = 0.02) { const A = N(a), R = Math.min(N(r), x.length); for (let i = 0; i < A && i < x.length && a; i++) x[i] *= i / A; for (let i = 0; i < R; i++) x[x.length - 1 - i] *= i / R; return x }
export const drive = (x, d = 2) => x.map(v => Math.tanh(v * d) / Math.tanh(d))
export const reverse = x => new Float32Array(x).reverse()
export function rate(x, r) { const n = Math.floor(x.length / r), y = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), f = p - k; y[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f } return y }
export function cut(x, a = 0, len) { const y = x.slice(N(a) - 1 < 1 ? 0 : N(a), len ? N(a + len) : undefined); return fade(new Float32Array(y), 0.002, Math.min(0.06, (len || 1) * 0.3)) }

// ---------- síntese ----------
export const white = s => { const b = buf(s); for (let i = 0; i < b.length; i++) b[i] = rnd(-1, 1); return b }
export function osc(s, f, f2 = f, type = 'sine', vib = 0) {
  const b = buf(s)
  let p = rnd(1)
  for (let i = 0; i < b.length; i++) {
    p += f * (f2 / f) ** (i / b.length) * (1 + vib * Math.sin(2 * Math.PI * 5.4 * i / SR) * Math.min(1, i / (0.25 * SR))) / SR; p -= Math.floor(p)
    b[i] = type === 'sine' ? Math.sin(2 * Math.PI * p) : type === 'saw' ? 2 * p - 1 : type === 'tri' ? 4 * Math.abs(p - 0.5) - 1 : p < 0.5 ? 1 : -1
  }
  return b
}
export const whoosh = (s, f, f2, q = 1.2, peak = 0.5) => hump(sweep(white(s), f, f2, q), peak)
export const boom = (s = 0.5, f = 110, f2 = 38, d = 2) => drive(env(osc(s, f, f2), 0.002, 5), d)
export const thump = (s = 0.2, f = 170, f2 = 70) => { const x = boom(s, f, f2, 1.5), n = env(lp(white(0.03), 1800), 0.001, 4); for (let i = 0; i < n.length; i++) x[i] += n[i] * 0.5; return x }
// corpo modal: parciais [razão, ganho, queda s]
export function modal(f, parts, s) { const b = buf(s); for (const [r, g, d] of parts) { const p = rnd(6.28), w = 2 * Math.PI * f * r * (1 + rnd(-0.002, 0.002)) / SR; for (let i = 0; i < b.length; i++) b[i] += g * Math.sin(p + w * i) * Math.exp(-i / (d * SR)) } return fade(b, 0.0008, 0.05) }
export const BELL = [[0.5, 0.5, 1.2], [1, 1, 0.9], [1.19, 0.5, 0.7], [1.5, 0.35, 0.6], [2, 0.6, 0.5], [2.52, 0.25, 0.35], [3, 0.3, 0.3], [4.1, 0.15, 0.2], [5.4, 0.1, 0.12]]
export const GLASS = [[1, 1, 0.5], [2.32, 0.6, 0.35], [4.25, 0.4, 0.22], [6.63, 0.25, 0.14], [9.4, 0.12, 0.09]]
export const METAL = [[1, 1, 0.35], [1.48, 0.8, 0.3], [2.11, 0.7, 0.24], [2.77, 0.5, 0.2], [3.9, 0.45, 0.14], [5.3, 0.3, 0.1], [7.1, 0.2, 0.06]]
export const GONG = [[0.5, 0.8, 2.6], [1, 1, 2], [1.36, 0.8, 1.7], [1.71, 0.6, 1.4], [2.09, 0.5, 1.1], [2.6, 0.4, 0.8], [3.4, 0.3, 0.5], [4.6, 0.2, 0.3]]
export const WOOD = [[1, 1, 0.07], [2.6, 0.5, 0.04], [4.9, 0.25, 0.025]]
export const bell = (m, s = 1.4) => modal(hz(m), BELL, s), glass = (m, s = 0.7) => modal(hz(m), GLASS, s), metal = (f, s = 0.5) => modal(f, METAL, s), gong = (f = 92, s = 3) => modal(f, GONG, s), wood = (f = 420, s = 0.2) => modal(f, WOOD, s)
// cintilar: grãos de sino ao acaso num acorde
export function shimmer(s, notes, n = 18, { late = 0.6, up = 0 } = {}) { const b = buf(s); for (let k = 0; k < n; k++) { const t = rnd(0, s * late), m = pick(notes) + (rnd(1) < 0.35 ? 12 : 0) + up * (t / s), g = modal(hz(m), [[1, 1, 0.16], [2.01, 0.3, 0.09], [3.02, 0.12, 0.05]], Math.min(0.6, s - t)); const o = N(t), a = rnd(0.25, 1) / n * 4; for (let i = 0; i < g.length && o + i < b.length; i++) b[o + i] += g[i] * a } return b }
// coro: serras desafinadas por formantes (a «ah»)
export function choir(s, notes, { att = 0.25, f = [700, 1150, 2600], bright = 1 } = {}) {
  const b = buf(s)
  for (const m of notes) for (const d of [-0.09, 0.02, 0.1]) { const o = osc(s, hz(m + d), hz(m + d), 'saw', 0.006); for (let i = 0; i < b.length; i++) b[i] += o[i] / notes.length }
  const y = buf(s); f.forEach((x, k) => { const z = bp(b, x, 7); for (let i = 0; i < y.length; i++) y[i] += z[i] * [1, 0.7, 0.3 * bright][k] })
  return fade(y, att, s * 0.45)
}
// metais de orquestra: serras desafinadas com o filtro a abrir e a fechar
export function brass(s, notes, { att = 0.05, top = 2600, hold = 0.6 } = {}) {
  const b = buf(s)
  for (const m of notes) for (const d of [-0.08, 0, 0.07]) { const o = osc(s, hz(m + d), hz(m + d), 'saw', 0.004); for (let i = 0; i < b.length; i++) b[i] += o[i] / notes.length / 2 }
  let l = 0; const y = buf(s), A = att * SR, H = hold * b.length
  for (let i = 0; i < b.length; i++) { const e = Math.min(1, i / A) * (i > H ? Math.max(0, 1 - (i - H) / (b.length - H)) ** 1.5 : 1), c = 200 + top * e ** 1.6, g = 1 - Math.exp(-2 * Math.PI * c / SR); l += g * (b[i] - l); y[i] = l * e }
  return fade(y, 0.004, 0.06)
}
export function strings(s, notes, { att = 0.3, top = 3200 } = {}) { const b = buf(s); for (const m of notes) for (const d of [-0.1, -0.03, 0.04, 0.11]) { const o = osc(s, hz(m + d), hz(m + d), 'saw', 0.005); for (let i = 0; i < b.length; i++) b[i] += o[i] / notes.length / 3 } return fade(lp(b, top), att, s * 0.4) }
export const pluck = (m, s = 0.9, soft = 0.5) => { const f = hz(m), P = Math.max(2, Math.round(SR / f)), b = buf(s), d = lp(white((P + 1) / SR), 9000 * (1 - soft * 0.7)); for (let i = 0; i < b.length; i++) b[i] = i < P ? d[i] || 0 : 0.498 * (b[i - P] + (b[i - P - 1] || 0)); return fade(b, 0.001, 0.08) }
export function crackle(s, dens = 40, f = 2400) { const b = buf(s); for (let k = 0; k < dens * s; k++) { const o = N(rnd(0, s * 0.95)), g = rnd(0.2, 1), n = N(rnd(0.002, 0.012)); for (let i = 0; i < n && o + i < b.length; i++) b[o + i] += g * rnd(-1, 1) * Math.exp(-5 * i / n) } return bp(b, f, 0.6) }
export function zap(s = 0.3, f = 900) { const b = buf(s); let v = 0, n = 0; for (let i = 0; i < b.length; i++) { if (n-- <= 0) { v = rnd(-1, 1); n = rnd(6, 70) } b[i] = v * (0.4 + 0.6 * (rnd(1) < 0.5 ? 1 : 0.3)) } return env(hp(drive(b, 3), f), 0.001, 4) }
export const fire = (s, f = 900) => { const x = sweep(white(s), f * 1.6, f * 0.5, 0.7, 'lp'), c = crackle(s, 55, 2600); let m = 0; for (let i = 0; i < x.length; i++) { m += 0.002 * (rnd(-1, 1) - m); x[i] = x[i] * (0.6 + 6 * Math.abs(m)) + c[i] * 0.8 } return x }
export const wind = (s, f = 500) => { const x = white(s), y = new Float32Array(x.length); let l = 0, b = 0, w = 0; for (let i = 0; i < x.length; i++) { w += 0.00025 * (rnd(-1, 1) - w); const g = Math.tan(Math.PI * Math.max(80, f * (1 + 22 * w)) / SR), a1 = 1 / (1 + g * (g + 0.35)), h = (x[i] - (g + 0.35) * b - l) * a1, bd = g * h + b, lw = g * bd + l; b = g * h + bd; l = g * bd + lw; y[i] = bd * 0.35 } return y }
export const chirp = (f = 3200) => { const s = rnd(0.06, 0.1), x = osc(s, f, f * rnd(1.1, 1.5)); return hump(x, 0.4, 1) }

// ---------- mistura ----------
// camadas [t, som, ganho, pan −1…1] → estéreo
export function mix(layers, tail = 0) {
  const n = Math.max(...layers.map(([t, x]) => N(t || 0.00002) + x.length)) + N(tail || 0.00002), L = new Float32Array(n), R = new Float32Array(n)
  for (const [t, x, g = 1, p = 0] of layers) { const o = t ? N(t) : 0, gl = g * Math.cos((p + 1) * Math.PI / 4) * Math.SQRT2, gr = g * Math.sin((p + 1) * Math.PI / 4) * Math.SQRT2; for (let i = 0; i < x.length; i++) { L[o + i] += x[i] * gl; R[o + i] += x[i] * gr } }
  return [L, R]
}
// reverberação FDN (8 linhas, Hadamard): t60 s, wet, damp Hz
export function reverb([L, R], { t60 = 1.1, wet = 0.25, damp = 5200, pre = 0.012, size = 1 } = {}) {
  const d = [1123, 1303, 1499, 1693, 1907, 2129, 2357, 2593].map(x => Math.round(x * size)), n = L.length + N(t60), ol = new Float32Array(n), or = new Float32Array(n)
  const lines = d.map(x => new Float32Array(x)), pos = d.map(() => 0), lo = d.map(() => 0), g = d.map(x => 10 ** (-3 * x / SR / t60)), a = 1 - Math.exp(-2 * Math.PI * damp / SR), P = N(pre)
  for (let i = 0; i < n; i++) {
    const il = i >= P && i - P < L.length ? L[i - P] : 0, ir = i >= P && i - P < L.length ? R[i - P] : 0, o = new Array(8)
    for (let k = 0; k < 8; k++) { const v = lines[k][pos[k]]; lo[k] += a * (v - lo[k]); o[k] = lo[k] * g[k] }
    ol[i] = (o[0] + o[2] - o[4] + o[6]) * wet + (i < L.length ? L[i] : 0); or[i] = (o[1] - o[3] + o[5] + o[7]) * wet + (i < R.length ? R[i] : 0)
    for (let s = 1; s < 8; s *= 2) for (let j = 0; j < 8; j += 2 * s) for (let k = j; k < j + s; k++) { const x = o[k], y = o[k + s]; o[k] = x + y; o[k + s] = x - y }
    for (let k = 0; k < 8; k++) { lines[k][pos[k]] = o[k] * 0.35355 + (k % 2 ? ir : il); if (++pos[k] >= d[k]) pos[k] = 0 }
  }
  return [ol, or]
}
// nível: o maior RMS de 60 ms fica em `db` (dBFS); joelho suave até −0,6 dB; corta as pontas em silêncio
export function master([L, R], db) {
  const W = N(0.06), E = i => { let s = 0; for (let k = i; k < Math.min(L.length, i + W); k++) s += (L[k] * L[k] + R[k] * R[k]) / 2; return Math.sqrt(s / W) }
  let m = 1e-9; for (let i = 0; i < L.length; i += W >> 2) m = Math.max(m, E(i))
  const g = 10 ** (db / 20) / m, k = v => { const x = v * g, a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.233 * Math.tanh((a - 0.7) / 0.233)) }
  L = L.map(k); R = R.map(k)
  const th = 10 ** ((db - 46) / 20); let a = 0, z = L.length - 1
  while (a < z && Math.abs(L[a]) < th && Math.abs(R[a]) < th) a++
  while (z > a && Math.abs(L[z]) < th && Math.abs(R[z]) < th) z--
  a = Math.max(0, a - 20); z = Math.min(L.length, z + 400)
  return [fade(L.slice(a, z), 0.0008, 0.025), fade(R.slice(a, z), 0.0008, 0.025)]
}
