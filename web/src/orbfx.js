// Golpes na esfera da vida «à maneira de quem bateu»: garras de uma fera, espadas de um soldado, flechas de um arqueiro,
// dentadas de um vampiro, cornadas, atropelar que esmaga pedra, voo picado, raio com trovão, fogo, gelo, folhas e
// espinhos, halo de luz (encantamentos brancos), ataque multicolor, metal e engrenagens (artefactos), gosma negra.
// Escolhe-se pela carta (subtipos, cores, palavras-chave, tipo) e ao acaso entre os que lhe servem, para não ser
// sempre igual; às vezes (≈30 %) fica o golpe simples. Cada estilo tem desenho (camada por cima da esfera), som
// (sfx.js atk*) e um efeito na esfera 3D (orb3d.js lê data-fx3: rachar, partir ao meio, abrir e verter, apodrecer,
// espinhos).
import { play } from './sfx.js'

// acaso com semente (o mesmo golpe dá o mesmo estilo em todos os ecrãs: mesa online, réplicas)
export function seeded(seed) { let h = [...String(seed ?? Math.random())].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7) >>> 0
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const SUB = (c, re) => re.test(String(c?.t || '').split('—')[1] || '')
export function attackStyle(c, kind, kw, seed) {
  const rnd = seeded(seed)
  if (!c || rnd() < 0.3) return null
  const o = String(c.o || ''), t = String(c.t || ''), cols = [...new Set(String(c.co ?? c.ci ?? '').replace(/[^WUBRG]/g, ''))]
  const opts = []
  if (kw === 'zap') opts.push('thunder', 'thunder')
  if (SUB(c, /\b(Vampire|Bat)\b/)) opts.push('bite', 'blood')
  if (SUB(c, /\b(Beast|Cat|Bear|Wolf|Dog|Dinosaur|Dragon|Hydra|Wurm|Lizard|Rat|Hound|Elemental|Kavu|Hellion|Nightmare|Horror)\b/)) opts.push('claws', 'claws')
  if (SUB(c, /\b(Soldier|Knight|Warrior|Samurai|Berserker|Pirate|Mercenary|Barbarian)\b/)) opts.push('sword', 'sword')
  if (SUB(c, /\b(Archer|Scout|Ranger)\b/) || /\breach\b/i.test(o)) opts.push('arrow')
  if (SUB(c, /\b(Minotaur|Rhino|Goat|Ox|Elk|Boar|Bull|Unicorn|Satyr)\b/)) opts.push('horn', 'horn')
  if (SUB(c, /\b(Snake|Spider|Insect|Zombie|Shark|Crocodile|Fish)\b/)) opts.push('bite')
  if (kw === 'trample' || /\bTrample\b/.test(o)) opts.push('smash')
  if (kw === 'flying' || /\bFlying\b/.test(o)) opts.push(...(SUB(c, /\b(Dragon|Demon|Bat|Vampire|Devil|Imp|Gargoyle|Wyvern|Drake|Horror|Nightmare)\b/) ? ['bat', 'bat'] : ['dive', 'dive']))
  if (kw === 'deathtouch' || kw === 'infect' || kind === 'psn') opts.push('goo', 'rot')
  if (/Artifact/.test(t) || /\baffinity\b/i.test(o)) opts.push('metal')
  if (/Enchantment/.test(t) && cols.includes('W')) opts.push('holy')
  if (cols.length >= 2) opts.push('prism')
  const bycol = { R: 'fire', U: 'ice', G: 'leaf', B: 'goo', W: 'holy' }
  for (const k of cols) opts.push(bycol[k])
  if (!opts.length) return null
  return opts[Math.floor(rnd() * opts.length)]
}
// o efeito na esfera 3D (e na clássica, por CSS) de cada estilo
const FX3 = { claws: 'crack', sword: 'split', arrow: 'spikes', bite: 'spill', blood: 'spill', horn: 'crack', smash: 'split', dive: 'crack', thunder: 'crack',
  fire: 'burn', ice: 'frost', leaf: 'spikes', holy: 'glow', prism: 'glow', metal: 'spikes', goo: 'rot', rot: 'rot' }
// desenhos próprios (traço luminoso, sem emojis: mudavam de aparelho para aparelho e pareciam bonecos)
const svg = (vb, body) => `<svg viewBox="${vb}" aria-hidden="true">${body}</svg>`
const WING = '<path d="M97 6C80-5 40-4 3 20c11 0 18 2 23 6-9 2-15 6-20 13 11-4 19-4 26-1-6 4-9 9-11 16 9-6 17-8 25-6-4 4-6 9-6 15 9-9 21-14 34-21 15-8 25-20 23-36Z"/><path class="l" d="M90 12C66 12 44 16 26 26M86 20C66 24 48 30 32 38M82 28C66 34 56 40 46 48"/>'
const BAT = '<path d="M98 8C84 2 62-2 40 4 26 8 12 14 2 24c10-1 16 2 20 8 2 5 2 10 1 16 8-8 16-9 23-5 4 3 6 8 7 14 6-9 14-13 23-12 8-6 20-18 22-37Z"/><path class="l" d="M94 12C70 8 40 10 4 24M92 16C66 18 40 26 23 46M90 22C74 28 60 40 53 56"/>'
const BEAK = '<path d="M50 2c16 20 24 44 12 76-4 10-9 16-13 20 0-8-2-14-7-20C32 62 30 30 50 2Z"/><path class="l" d="M50 8c8 24 8 46 0 74"/>'
const GEAR = 'M50 4l7 14 15-5 2 16 16 3-6 14 11 11-13 9 3 16-16 1-5 15-14-8-14 8-5-15-16-1 3-16L5 57l11-11-6-14 16-3 2-16 15 5Z M50 36a14 14 0 1 0 .1 0Z'
const DRAW = {
  dive: [svg('0 0 100 62', WING), svg('0 0 100 62', WING), svg('0 0 100 100', BEAK)],
  bat: [svg('0 0 100 60', BAT), svg('0 0 100 60', BAT), svg('0 0 100 100', BEAK)],
  arrow: [svg('0 0 100 24', '<path d="M6 12H78"/><path class="f" d="M74 4l24 8-24 8 6-8Z"/><path class="f" d="M2 4l14 8L2 20l4-8Z"/>')],
  thunder: [svg('0 0 60 120', '<path d="M38 0 12 56h16L8 120 56 44H36L54 0Z"/>'), svg('0 0 60 120', '<path d="M30 0 8 48h18L14 92 52 36H32L48 0Z"/>')],
  fire: [svg('0 0 60 80', '<path d="M32 0c4 18 26 26 26 50 0 18-12 30-28 30S2 68 2 52c0-12 8-18 12-28 4 6 6 10 6 16C28 32 34 18 32 0Z"/><path class="in" d="M31 40c2 10 13 14 13 25 0 8-6 13-14 13s-13-6-13-13c0-10 12-13 14-25Z"/>')],
  ice: [svg('0 0 40 90', '<path d="M20 0 38 30 24 90 4 34Z"/><path class="l" d="M20 0 22 88M20 0 4 34 24 40 38 30"/>')],
  leaf: [svg('0 0 50 90', '<path d="M25 0C50 24 50 60 25 90 0 60 0 24 25 0Z"/><path class="l" d="M25 8V86M25 34 38 24M25 34 12 24M25 54 38 43M25 54 12 43"/>')],
  metal: [svg('0 0 100 100', `<path fill-rule="evenodd" d="${GEAR}"/>`), svg('0 0 60 60', '<path d="M4 20 34 2 56 26 30 58Z"/><path class="l" d="M34 2 30 58M4 20 56 26"/>')],
  smash: [svg('0 0 60 60', '<path d="M8 22 26 2 50 10 58 36 38 58 12 50Z"/><path class="l" d="M26 2 30 30 12 50M30 30 58 36"/>'), svg('0 0 60 60', '<path d="M4 30 20 6 48 4 56 30 42 54 16 54Z"/><path class="l" d="M20 6 34 28 16 54M34 28 56 30"/>')],
  blood: [svg('0 0 40 60', '<path d="M20 0c4 18 20 24 20 40a20 20 0 0 1-40 0C0 24 16 18 20 0Z"/><path class="in" d="M12 36a9 9 0 0 0 8 14"/>')],
  prism: [svg('0 0 60 60', '<path d="M30 0c3 20 7 25 30 30-23 5-27 10-30 30-3-20-7-25-30-30 23-5 27-10 30-30Z"/>')],
  rot: [svg('0 0 60 60', '<circle cx="30" cy="30" r="15"/><circle cx="14" cy="18" r="8"/><circle cx="46" cy="20" r="6"/><circle cx="20" cy="46" r="7"/><circle cx="44" cy="44" r="9"/>')],
}
const GLYPH = { sword: '🗡' }
const N = { claws: 3, sword: 2, arrow: 4, bite: 2, blood: 8, horn: 2, smash: 9, dive: 3, bat: 3, thunder: 3, fire: 8, ice: 9, leaf: 9, holy: 1, prism: 6, metal: 7, goo: 7, rot: 6 }

// a camada do golpe por cima da esfera (posição do ecrã; dx/dy = de onde veio)
export function attackFx(orb, style, dx = 0, dy = 1, seed, card = false) {  // card: numa criatura (mais pequeno, sem mexer na esfera)
  const rnd = seeded(`${seed}|fx`)
  const el = orb?._proxy || orb, r = el?.getBoundingClientRect()
  if (!r?.width) return
  const host = document.fullscreenElement || document.webkitFullscreenElement || document.body, box = document.createElement('div')
  box.className = `atkfx atk-${style} ${card ? 'on-card' : ''}`
  const L = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy / L, dx / L) * 180 / Math.PI
  Object.assign(box.style, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, width: `${r.width}px`, height: `${r.height}px` })
  box.style.setProperty('--ang', `${ang}deg`)
  for (let i = 0; i < (N[style] || 4); i++) {
    const p = document.createElement('i')
    p.style.setProperty('--i', i); p.style.setProperty('--rx', (rnd() - 0.5).toFixed(2)); p.style.setProperty('--ry', (rnd() - 0.5).toFixed(2))
    if (DRAW[style]) p.innerHTML = DRAW[style][i % DRAW[style].length]
    else if (GLYPH[style]) p.textContent = GLYPH[style]
    box.append(p)
  }
  host.append(box)
  setTimeout(() => box.remove(), 1600)
  // a esfera reage (3D e clássica): rachar, partir ao meio, verter, apodrecer, espinhos, gelar, arder, brilhar
  const base = style === 'bat' ? 'dive' : style, fx = FX3[base]  // bat: o voo picado com asas de membrana
  if (orb && !card) { orb._inkDir = [dx, dy]; orb.dataset.ink = ''; void orb.offsetWidth; orb.dataset.ink = base; clearTimeout(orb._ink); orb._ink = setTimeout(() => { delete orb.dataset.ink }, 6500) }
  if (fx && orb && !card) { orb.dataset.fx3 = fx; clearTimeout(orb._fx3); orb._fx3 = setTimeout(() => { delete orb.dataset.fx3 }, 1500) }
  play(`atk_${base}`)
}
