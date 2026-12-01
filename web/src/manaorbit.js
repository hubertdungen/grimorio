// Mana flutuante: as mini-esferas que saíram de uma fonte sem um feitiço à espera andam à volta da esfera da vida (e vão
// atrás dela se ela sair do sítio). Usada, junta-se à esfera (orb._mana: o salpico no líquido); se se perde (a fase
// acabou com ela por usar), rebenta. Quem já tem feitiço na pilha continua a voar direto para ele (Board.jsx manaFly).
// Definições › Mesa liga e desliga (fpPrefs().manaOrbit).
import { play } from './sfx.js'

const MAX = 12  // por lado; a mais vão direto para a esfera
const motes = []  // {k, c, el, st: 'fly'|'orbit'|'join'|'pop', x, y, vx, vy, a, r}
let raf = 0, last = 0
const hostOf = () => document.fullscreenElement || document.webkitFullscreenElement || document.body
export const orbOf = k => [...document.querySelectorAll(`.bside.p-${k} .orb:not(.orb-proxy)`)].find(e => e.getBoundingClientRect().width > 4) || null
export const floating = k => motes.filter(m => m.k === k && (m.st === 'fly' || m.st === 'orbit'))

// a mini-esfera que chegou (ou nasceu) perto da esfera: passa a ser desta folha
export function orbit(k, c, color, x, y, vx = 0, vy = 0, st = 'orbit') {
  const el = document.createElement('i')
  el.className = 'zmana orbit'; el.style.setProperty('--c', color); el.style.left = el.style.top = '0'
  hostOf().append(el)
  const m = { k, c, el, st: floating(k).length >= MAX && st === 'orbit' ? 'join' : st, x, y, vx, vy, a: Math.random() * 6.28, t: performance.now(), tilt: (Math.random() - 0.5) * 0.5 }
  motes.push(m)
  if (!raf) { last = performance.now(); raf = requestAnimationFrame(step) }
  return m
}
export function clearFloating(k) { for (const m of motes.slice()) if (k == null || m.k === k) drop(m) }
function drop(m) { m.el.remove(); const i = motes.indexOf(m); if (i >= 0) motes.splice(i, 1) }

function burst(m) {
  const host = hostOf()
  for (let i = 0; i < 9; i++) {
    const d = document.createElement('i'); d.className = 'zmana bit'; d.style.setProperty('--c', m.el.style.getPropertyValue('--c')); d.style.left = `${m.x}px`; d.style.top = `${m.y}px`
    host.append(d)
    const a = (i / 9) * 6.28 + Math.random(), v = 22 + Math.random() * 34
    d.animate([{ transform: 'translate(-50%, -50%) scale(.5)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * v}px), calc(-50% + ${Math.sin(a) * v + 14}px)) scale(.05)`, opacity: 0 }], { duration: 380 + Math.random() * 260, easing: 'cubic-bezier(.1, .7, .3, 1)' }).onfinish = () => d.remove()
  }
  const w = document.createElement('i'); w.className = 'zmana pop'; w.style.setProperty('--c', m.el.style.getPropertyValue('--c')); w.style.left = `${m.x}px`; w.style.top = `${m.y}px`
  host.append(w); w.animate([{ transform: 'translate(-50%, -50%) scale(.5)', opacity: 1 }, { transform: 'translate(-50%, -50%) scale(2.6)', opacity: 0 }], { duration: 360, easing: 'ease-out' }).onfinish = () => w.remove()
  play('mana_pop', { side: m.k })
  drop(m)
}

function step(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now
  const box = {}
  for (const m of motes.slice()) {
    const orb = box[m.k] === undefined ? (box[m.k] = (o => o && { o, r: (o._proxy?.isConnected ? o._proxy : o).getBoundingClientRect() })(orbOf(m.k))) : box[m.k]
    if (!orb) { m.lost = (m.lost || 0) + dt; m.el.style.opacity = 0; if (m.lost > 1.5) drop(m); continue }  // a esfera não está à vista (gaveta trocada)
    m.lost = 0
    if (m.st === 'pop') { burst(m); continue }
    if (m.el.parentNode !== hostOf()) hostOf().append(m.el)  // entrou ou saiu do ecrã inteiro
    const cx = orb.r.left + orb.r.width / 2, cy = orb.r.top + orb.r.height / 2, R = Math.max(22, orb.r.width * 0.5)
    const peers = motes.filter(x => x.k === m.k && x.st === 'orbit'), i = peers.indexOf(m), n = peers.length || 1
    let tx = cx, ty = cy, z = 1
    if (m.st === 'orbit') {
      const a = now / 1000 * 1.25 + (i / n) * 6.283, ring = R * (1.5 + 0.2 * (i % 2)), tilt = 0.36 + m.tilt * 0.25
      m.a = a; z = Math.sin(a)
      tx = cx + Math.cos(a) * ring; ty = cy + z * ring * tilt + Math.sin(now / 600 + i * 1.7) * R * 0.05
    }
    // mola com amortecimento: atrás da esfera quando ela é arrastada, com um bocadinho de balanço
    const kS = m.st === 'join' ? 150 : 120, dm = m.st === 'join' ? 12 : 11
    m.vx += ((tx - m.x) * kS - m.vx * dm) * dt; m.vy += ((ty - m.y) * kS - m.vy * dm) * dt
    m.x += m.vx * dt; m.y += m.vy * dt
    const sp = Math.min(0.5, Math.hypot(m.vx, m.vy) / 2400), back = m.st === 'orbit' ? (z + 1) / 2 : 1  // por trás da esfera: mais pequena e apagada
    m.el.style.opacity = 0.3 + 0.7 * back
    m.el.style.transform = `translate(${m.x}px, ${m.y}px) translate(-50%, -50%) rotate(${Math.atan2(m.vy, m.vx)}rad) scale(${(0.62 + 0.4 * back) * (1 + sp)}, ${0.62 + 0.4 * back})`
    if (m.st === 'join' && Math.hypot(cx - m.x, cy - m.y) < R * 0.5) { orb.o._mana?.(m.c, [m.x - cx, m.y - cy]); play('mana_in', { side: m.k }); drop(m) }
  }
  raf = motes.length ? requestAnimationFrame(step) : 0
}

// acertar com o estado do jogo. pools: {lado: {W: 1…} | null}; grew: entrou alguma coisa na pilha (ou ativou-se); phase: mudou a fase
// Com a reserva exata (Forge Play) sai o que passa dela; sem ela (réplicas), um feitiço usa tudo e o fim da fase perde tudo
export function settle(sides, pools, grew, phase, before = Infinity) {  // before: sem reserva exata, só a mana que já cá estava
  for (const k of sides) {
    const fl = floating(k)
    if (!fl.length) continue
    const pool = pools[k], end = phase && !grew ? 'pop' : 'join'
    if (!pool) { if (grew || phase) fl.forEach(m => { if (m.t <= before) m.st = end }); continue }
    for (const c of new Set(fl.map(m => m.c))) {
      const xs = fl.filter(m => m.c === c)
      xs.slice(0, Math.max(0, xs.length - (+pool[c] || 0))).forEach(m => { m.st = end })
    }
  }
}
