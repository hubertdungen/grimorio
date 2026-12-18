// Modelo de estado do jogo (puro e serializável): a repetição aplica os eventos do Forge (sim.py, parse_game)
// um a um; no futuro, jogadas humanas usam o mesmo modelo. Nada aqui toca no DOM nem no React.
//
// O Forge não regista compras, a mão, o desvirar nem as mortes por dano letal: isso é inferido aqui, com honestidade
// (campos *Est / est marcam o que é estimativa):
// - desvirar e enjoo de invocação: no início do turno de cada jogador; dano, +X/+X e combate limpam no fim do turno;
// - compra do passo de compra: 1 por turno (exceto o 1.º turno do jogo); biblioteca = tamanho do deck − mão inicial;
// - mão conhecida: cartas que o jogador vai jogar/descartar neste turno (turn.reveal) — estavam lá de certeza;
// - morte por dano: dano ≥ resistência e o Forge nunca mais a mostra em jogo (damage.gone), ou toque mortífero;
// - marcadores ao entrar (Modular N, "enters with N … counters", lealdade inicial) lidos do texto da carta.
//
// Jogos exatos (game.exact: o nosso lançador do Forge, sim.py) trazem a verdade e nada disto é estimado:
// ev.hd {a: [nomes]} = a mão depois do evento, ev.lib = a biblioteca, ev.zn = mudanças de zona do Forge
// (id, de/para, de quem), turn.ut = o que desvirou, e tap/untap/counters/attach com x: 1. Aí os eventos do
// registo só animam a pilha e o combate; as zonas mudam só pelo zn.

import { tx } from './i18n.js'
import { tokenCard, bareToken } from './tokens.js'

export const PHASES = ['untap', 'upkeep', 'draw', 'main1', 'combat', 'main2', 'end']
const N = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

// lados: 'a' (o teu deck) e 'b' num jogo a dois; com mais jogadores (setup.c / setup.d) também 'c' e 'd'
export const sidesOf = setup => ['a', 'b', ...['c', 'd'].filter(k => setup?.[k])]

export function initialState(life = 20, setup = null) {
  const sides = sidesOf(setup)
  const side = k => {
    const cmd = setup?.[k]?.commanders || []
    const size = setup?.[k]?.size
    return {
      life, poison: 0, energy: 0, monarch: false, initiative: false, emblems: [], emText: {}, speed: 0, pctr: {}, ring: 0, dungeon: null,
      hand: 7, known: [], library: size ? size - 7 : null, perms: [], graveyard: [], exile: [],
      command: cmd.map(name => ({ name, casts: 0, out: false })), cmdDmg: {},
    }
  }
  return { i: 0, turn: 0, active: null, phase: null, first: null, sides, ...Object.fromEntries(sides.map(k => [k, side(k)])), stack: [], seq: 0, last: null, fx: null, over: null }
}

const real = (data, n) => (n ? data.byName.get(n) || data.byLower?.get(String(n).toLowerCase()) : null)
// pelo nome: a carta e, se não há carta com esse nome, a ficha do índice (build/tokens.py): «Goblin Shaman Token», «Jace
// Token», masmorras… têm imagem em todo o lado (pilha, zonas, carta em grande), não só na mesa
export const lookup = (data, n) => real(data, n) || (n ? tokenCard(n) : null)
// a carta de uma permanente: numa ficha só conta a carta real com o nome inteiro igual (uma ficha «Blood» apanhava a
// face de «Flesh // Blood», com a imagem e o tipo de feitiço dela); senão a ficha do índice que bate com nome, P/R,
// carta que a criou (src) e cores (col, do Forge Play); null = a ficha desenhada
export const permCard = (data, p) => {
  // uma ficha que é cópia de uma carta («Jace, Cunning Castaway Token»): a carta verdadeira, sem o « Token»
  const nm = String(p?.name || ''), bare = bareToken(nm)
  const c = real(data, nm) || (p?.token && bare !== nm.toLowerCase() ? real(data, bare) : null)
  if (c && !(p.token && c.n.toLowerCase() !== bare)) return c
  return p?.token ? tokenCard(nm, p.pt, p.src, p.col) : null
}
// nomes dos marcadores (tabuleiro e menus da mesa livre)
export const CT = { '+1/+1': '+1/+1', '-1/-1': '−1/−1', loyalty: tx('lealdade'), lore: tx('capítulo'), charge: tx('carga'), stun: tx('atordoamento'), shield: tx('escudo'), oil: tx('óleo'), time: tx('tempo'), defense: tx('defesa'), poison: tx('veneno'),
  fade: tx('desvanecer'), age: tx('idade'), level: tx('nível'), finality: tx('finalidade'), bounty: tx('recompensa'), energy: tx('energia'), experience: tx('experiência'), rad: tx('radiação'), ticket: tx('bilhete') }
// ícone de cada marcador na carta (o número ao lado; o nome por extenso no título)
export const CT_ICON = { lore: '📜', charge: '⚡', stun: '💫', shield: '🛡', oil: '🛢', time: '⏳', fade: '⏳', age: '⏳', level: '★', finality: '✝', bounty: '🎯', rad: '☢', experience: '✦', ticket: '🎟' }
const faces = n => String(n || '').split(' // ')
// como se vira a carta: 'df' = duas faces (transformar/MDFC: a imagem de trás), 'flip' = carta flip de Kamigawa (a mesma
// imagem rodada 180°), null = não se vira
// protótipo (BRO): «Prototype {1}{U}{U} — 2/1» -> '2/1' (o P/R pequeno com que se pode lançar)
export const protoPt = c => (c && /\bPrototype (?:\{[^}]+\})+ — (\d+\/\d+)/.exec(c.o || '')?.[1]) || null
// meld (Eldritch Moon, Brothers' War…): a que tem «… then meld them into R.» é a principal, a outra diz «(Melds with X.)».
// of: nome de cada metade -> { with: a outra, into: R }; parts: R -> [principal, outra]
const MELD = new WeakMap()
export function meldIndex(data) {
  let m = data && MELD.get(data)
  if (m || !data?.byName) return m || { of: new Map(), parts: new Map() }
  m = { of: new Map(), parts: new Map() }
  const into = new Map()
  for (const c of data.byName.values()) { const r = /then meld them into ([^.]+)\./.exec(c.o || ''); if (r) into.set(c.n, r[1].trim()) }
  for (const c of data.byName.values()) {
    const w = /\(Melds with ([^)]+?)\.\)/.exec(c.o || ''), r = w && into.get(w[1])
    if (!r) continue
    m.of.set(c.n, { with: w[1], into: r }); m.of.set(w[1], { with: c.n, into: r }); m.parts.set(r, [w[1], c.n])
  }
  MELD.set(data, m)
  return m
}
// do exílio ainda se lança: plot, warp, foretell, suspender (com marcadores de tempo) ou um efeito («may»: airbend, aventura, impulso…)
export const EXILE_WAY = { plot: tx('plot: lança-se num turno seguinte sem pagar'), warp: tx('warp: lança-se num turno seguinte'), foretell: tx('foretell: lança-se pelo custo de profecia'),
  suspend: tx('suspender: lança-se quando sair o último marcador de tempo'), may: tx('pode ser lançada daqui (airbend, aventura, impulso…)') }
export const flipKind = c => (!c ? null : c.df ? 'df' : c.n.includes(' // ') && /\bflip (?!a coin|that coin|coins)/i.test(c.o || '') ? 'flip' : null)
export const typeOf = (data, perm) => {
  const c = permCard(data, perm)
  const tl = c ? c.t.split(' // ')[perm.flipped && c.t.includes(' // ') ? 1 : 0] : ''
  return tl || (perm.token ? (perm.pt ? tx('Ficha de criatura') : tx('Ficha')) : '')
}
// notCre: impressa como criatura mas agora não é — Enduring Vitality/Innocence/Curiosity… voltam do cemitério «It's an
// enchantment. (It's not a creature.)»; no Forge Play o Forge diz-o sempre (Imprisoned in the Moon, deuses sem devoção…)
// impending (Duskmourn): enquanto tem marcadores de tempo não é criatura (os Overlords lançados por impending)
const impending = (data, perm) => perm.counters?.time > 0 && /\bImpending\b/.test(permCard(data, perm)?.o || '')
export const isCreature = (data, perm) => !perm.dormant && !perm.notCre && !impending(data, perm) && (perm.crewed || perm.animated || /Creature/.test(typeOf(data, perm)) || (perm.token && !!perm.pt))
// volta do cemitério e o texto diz que deixa de ser criatura (o ciclo Enduring de Duskmourn e afins)
const comesBackNonCreature = c => /It's not a creature/i.test(c?.o || '')
// deuses de Theros: «As long as your devotion to blue is less than five, Thassa isn't a creature.» — devoção = símbolos
// dessa(s) cor(es) nos custos das permanentes do dono (um híbrido conta uma vez)
const COL_W = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }
const NUM_W = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 }
export function devotionGate(data, perm) {
  const c = permCard(data, perm)
  const m = c && /as long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than (\w+)/i.exec(c.o)
  return m ? { cols: [m[1], m[2]].filter(Boolean).map(x => COL_W[x.toLowerCase()]), need: NUM_W[m[3].toLowerCase()] || +m[3] || 0 } : null
}
export function devotion(data, perms, cols) {
  let n = 0
  for (const p of perms) { const c = !p.token && lookup(data, p.name); for (const sym of (c?.mc || '').split(' // ')[0].match(/\{[^}]+\}/g) || []) if (cols.some(k => sym.includes(k))) n++ }
  return n
}
// Blood Moon / Magus of the Moon em jogo (de qualquer lado): os terrenos não básicos são Montanhas e só dão {R}
const MOON = /^(Blood Moon|Magus of the Moon)$/
export function markMoon(data, perms, all) {
  if (!all.some(p => MOON.test(p.name) && !p.phased && !p.faceDown)) return perms
  return perms.map(p => { const t = typeOf(data, p); return /\bLand\b/.test(t) && !/\bBasic\b/.test(t) && !p.faceDown ? { ...p, moon: true } : p })
}
// marca os deuses abaixo da devoção (não são criaturas: saem da fila das criaturas e mostram «devoção 3/5»)
export function markDormant(data, perms) {
  return perms.map(p => { const g = devotionGate(data, p); if (!g) return p; const d = devotion(data, perms, g.cols); return d < g.need ? { ...p, dormant: { d, need: g.need, cols: g.cols } } : p })
}
export const isLand = (data, perm) => perm.land || /\bLand\b/.test(typeOf(data, perm))

// P/R atual: base (do Forge ou da carta) + marcadores +1/+1 e −1/−1 + efeitos até ao fim do turno
export function powTough(data, perm) {
  const c = permCard(data, perm)
  const base = perm.pt || ((perm.animated || perm.crewed) && perm.apt) || (c && /\//.test(c.pt) ? c.pt : null)  // apt: P/R de um terreno animado (earthbend, manlands)
  if (!base) return null
  let [p, t] = base.split('/').map(x => parseInt(x, 10))
  if (Number.isNaN(p) || Number.isNaN(t)) return null
  const k = perm.counters || {}
  const plus = (k['+1/+1'] || 0) - (k['-1/-1'] || 0)
  p += plus + (perm.pump?.[0] || 0); t += plus + (perm.pump?.[1] || 0)
  return { p, t, boosted: plus > 0 || perm.pump?.[0] > 0 || perm.pump?.[1] > 0, hurt: plus < 0 || perm.pump?.[0] < 0 || perm.pump?.[1] < 0 }
}

// mesa livre (sem motor de regras): o que equipamentos/auras presos e os «anthems» dão a uma criatura, lido do texto.
// attached = as presas a ela; mine = as permanentes de quem a controla; theirs = as dos outros. -> [p, t] ou null
// ponytail: só os padrões estáticos simples («gets +N/+N»); «for each», «until end of turn» e custos de ativação ficam de fora
export function staticPump(data, perm, attached = [], mine = [], theirs = []) {
  if (!isCreature(data, perm)) return null
  const types = typeOf(data, perm)
  const lines = q => (permCard(data, q)?.o || '').split('\n//\n')[0].split(/[.\n]/).filter(l => !/for each|until end of turn|:/i.test(l))
  let p = 0, t = 0
  const add = m => { p += +m[1]; t += +m[2] }
  for (const a of attached) for (const l of lines(a)) { const m = /(?:equipped|enchanted) creature gets ([+-]\d+)\/([+-]\d+)/i.exec(l); if (m) add(m) }
  for (const q of mine) for (const l of lines(q)) {
    const m = /\b(other )?(?:([A-Z][a-z]+) )?creatures you control get ([+-]\d+)\/([+-]\d+)/i.exec(l)
    if (!m || (m[1] && q.key === perm.key) || (m[2] && !new RegExp(`\\b${m[2]}\\b`).test(types))) continue
    add([0, m[3], m[4]])
  }
  for (const q of theirs) for (const l of lines(q)) { const m = /creatures your opponents control get ([+-]\d+)\/([+-]\d+)/i.exec(l); if (m) add(m) }
  return p || t ? [p, t] : null
}

// mesa livre: o que um feitiço faz ao resolver, lido do texto (os casos mais comuns) -> { cmds, say } ou null.
// tg: { seat, who } (um jogador) | { card: perm (com id), spell: na pilha? } | null; os cmds são comandos da mesa livre
// ponytail: só alvo único e efeitos diretos (dano, destruir, exilar, devolver, anular, comprar, vida); o resto faz-se à mão
export function spellFx(data, name, tg) {
  const c = lookup(data, name)
  if (!c) return null
  const o = (c.o || '').split('\n//\n')[0].toLowerCase().replace(/\([^)]*\)/g, '')
  const cmds = [], say = [], num = w => N[w] ?? (+w || 0)
  const gone = (to, line) => { cmds.push({ c: 'move', id: tg.card.id, to }); say.push(line) }
  const tn = tg?.card?.name || tx('a carta')
  if (tg?.spell) {
    if (/counter target [^.]*spell/.test(o)) gone('graveyard', tx('anula {c}', { c: tn }))
  } else if (tg?.card) {
    const pt = powTough(data, tg.card), dm = /deals? (\d+) damage to (?:any target|target (?:creature|planeswalker|permanent|attacking|blocking)[^.]*|any one target)/.exec(o)
    const mm = /target creature (?:gets|an opponent controls gets) ([+-]\d+)\/([+-]\d+)/.exec(o)
    if (/exile target/.test(o)) gone('exile', tx('exila {c}', { c: tn }))
    else if (/destroy target/.test(o)) gone('graveyard', tx('destrói {c}', { c: tn }))
    else if (/return target [^.]*to (?:its|their) owner'?s?'? hands?/.test(o)) gone('hand', tx('devolve {c} à mão', { c: tn }))
    else if (/put target [^.]*on (?:the )?top of (?:its|their) owner'?s?'? library/.test(o)) gone('library', tx('põe {c} no topo da biblioteca', { c: tn }))
    else if (dm && pt && +dm[1] >= pt.t) gone('graveyard', tx('{n} de dano: {c} morre', { n: dm[1], c: tn }))
    else if (dm) say.push(tx('{n} de dano a {c}', { n: dm[1], c: tn }))
    else if (mm && pt && pt.t + +mm[2] <= 0) gone('graveyard', tx('{c} fica com {p}/{t} e morre', { c: tn, p: pt.p + +mm[1], t: pt.t + +mm[2] }))
  } else if (tg?.seat != null) {
    const dm = /deals? (\d+) damage to (?:any target|target (?:player|opponent)|target player or planeswalker|target opponent or planeswalker|any one target)/.exec(o)
    const ll = /target (?:player|opponent) loses (\d+) life/.exec(o)
    const n = dm ? +dm[1] : ll ? +ll[1] : 0
    if (n) { cmds.push({ c: 'life', seat: tg.seat, d: -n }); say.push(tx('{n} de dano a {p}', { n, p: tg.who || '' })) }
  }
  const dr = /(?:^|[.\n] *)draw (a|one|two|three|four|five|\d+) cards?/.exec(o)
  if (dr) { cmds.push({ c: 'draw', n: num(dr[1]) }); say.push(tx('compras {n}', { n: num(dr[1]) })) }
  const gl = /\byou gain (\d+) life/.exec(o)
  if (gl) { cmds.push({ c: 'life', self: true, d: +gl[1] }); say.push(tx('ganhas {n} de vida', { n: gl[1] })) }
  return cmds.length || say.length ? { cmds, say: say.join(' · ') } : null
}

// a conta do poder/resistência de uma criatura na mesa: o impresso, os marcadores +1/+1 e −1/−1 e o resto (auras,
// anthems, até ao fim do turno) = o que falta para o total. printed/other null quando a carta não tem P/R impresso (fichas)
export function ptExplain(data, perm) {
  const pt = powTough(data, perm)
  if (!pt) return null
  const c = permCard(data, perm), m = /^(\d+)\/(\d+)$/.exec(c?.pt || '')
  const printed = m && !perm.token ? [+m[1], +m[2]] : null
  const k = perm.counters || {}, plus = k['+1/+1'] || 0, minus = k['-1/-1'] || 0
  const other = printed ? [pt.p - printed[0] - plus + minus, pt.t - printed[1] - plus + minus] : null
  return { printed, plus, minus, other, total: [pt.p, pt.t] }
}

function etbCounters(c) {
  const out = {}
  if (!c) return out
  const o = c.o.split('\n//\n')[0]
  const mod = o.match(/Modular (\d+)/)
  if (mod) out['+1/+1'] = +mod[1]
  const w = o.match(/enters(?: the battlefield)? with (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) ([+-]\d\/[+-]\d|[a-z]+) counters? on/)
  if (w) out[w[2]] = (out[w[2]] || 0) + (N[w[1]] || +w[1] || 0)
  if (/Planeswalker/.test(c.t.split(' // ')[0]) && /^\d+$/.test(c.pt)) out.loyalty = +c.pt
  if (/\bBattle\b/.test(c.t.split(' // ')[0]) && /^\d+$/.test(c.pt)) out.defense = +c.pt  // batalha: entra com a defesa (dados novos)
  if (/Saga/.test(c.t)) out.lore = 1
  return out
}

// habilidade de lealdade usada: a linha do texto da carta com mais palavras em comum com o texto da resolução
function loyaltyCost(c, txt) {
  if (!c) return null
  const abil = c.o.split('\n').map(l => l.match(/^([+−-]?\d+|[+−-]X): (.*)$/)).filter(Boolean)
  if (!abil.length) return null
  const words = s => new Set(s.toLowerCase().match(/[a-z]{4,}/g)?.map(w => w.slice(0, 5)) || [])
  const tw = words(txt)
  let best = null, bs = -1
  for (const a of abil) { const sc = [...words(a[2])].filter(w => tw.has(w)).length; if (sc > bs) { bs = sc; best = a } }
  const v = parseInt(best[1].replace('−', '-'), 10)
  return Number.isNaN(v) ? null : v
}

export function applyEvent(s0, ev, data) {
  const S = s0.sides || ['a', 'b']
  const s = { ...s0, ...Object.fromEntries(S.map(k => [k, { ...s0[k] }])), last: ev, i: s0.i + 1, fx: { keys: [], pops: [] } }
  const fx = s.fx
  const other = p => (S.length === 2 ? (p === 'a' ? 'b' : 'a') : null)  // com 3+ jogadores não há «o outro»
  const X = s.exact
  // o que morreu no passo anterior já fez a animação de saída
  for (const k of S) if (s[k].perms.some(x => x.dying)) s[k].perms = s[k].perms.filter(x => !x.dying)
  const look = n => lookup(data, n)
  const upd = (k, key, fn) => { s[k].perms = s[k].perms.map(x => (x.key === key ? fn({ ...x }) : x)) }
  const touch = (key, pop) => { if (key && !fx.keys.includes(key)) fx.keys.push(key); if (pop) fx.pops.push({ key, ...pop }) }
  const find = (id, name, pref, filt = () => true) => {
    if (id != null) for (const k of S) { const x = s[k].perms.find(y => y.fid === id && !y.dying); if (x) return [k, x] }
    if (!name) return null
    const order = pref ? [pref, ...S.filter(k => k !== pref)] : S
    for (const k of order) {
      const ok = s[k].perms.filter(y => !y.dying && y.name === name && (id == null || y.fid == null) && filt(y))
      if (ok.length) return [k, ok[0]]
    }
    return null
  }
  const make = (k, name, extra = {}) => {
    const c = look(name)
    const perm = {
      key: `${k}${++s.seq}`, fid: null, name, tapped: false, counters: extra.token ? {} : etbCounters(c), damage: 0, pump: null,
      token: false, flipped: false, attacking: null, atkKey: null, atkName: null, blocking: null, sick: false, attachedTo: null, pt: null, kw: null, ...extra,
    }
    if (extra.sick == null) perm.sick = !perm.land && isCreature(data, perm) && !(c?.kw || perm.kw || []).includes('Haste')
    s[k].perms = [...s[k].perms, perm]
    s.ent = [...(s.ent || []), [k, perm.key]]  // entrou desde o último feitiço/habilidade (ver «tapped and attacking»)
    touch(perm.key)
    return perm
  }
  // garante que a permanente existe (o Forge mostra-a em jogo): adota uma sem id com o mesmo nome, ou cria-a
  const ensure = (id, name, pref, extra = {}) => {
    const f = find(id, name, pref)
    if (f) {
      if (id != null && f[1].fid == null) { upd(f[0], f[1].key, x => ({ ...x, fid: id })); return [f[0], { ...f[1], fid: id }] }
      return f
    }
    if (!name || X) return null  // exato: tudo o que está em jogo veio do Forge (zn); não se inventam cartas
    const k = pref || 'a'
    const c = look(name)
    // terreno procurado na biblioteca (fetch): o Forge só o nomeia quando dá mana
    if (c && /\bLand\b/.test(c.t.split(' // ')[0])) {
      const ph = s[k].perms.find(y => y.hidden)
      if (ph) { upd(k, ph.key, x => ({ ...x, hidden: false, name, fid: id ?? null })); touch(ph.key); return [k, { ...ph, name, fid: id }] }
    }
    return [k, make(k, name, { fid: id ?? null, est: true, sick: false, land: !!(c && /\bLand\b/.test(c.t.split(' // ')[0])), ...extra })]
  }
  const toZone = (k, name, zone, token) => {
    if (token || !k) return
    const z = s[k]
    const cmd = z.command.find(c => c.name === name)
    if (cmd && (zone === 'graveyard' || zone === 'exile')) { z.command = z.command.map(c => (c.name === name ? { ...c, out: false } : c)); return }
    if (zone === 'graveyard') z.graveyard = [...z.graveyard, name]
    else if (zone === 'exile') z.exile = [...z.exile, name]
    else if (zone === 'hand') { z.hand += 1; z.known = [...z.known, name] }
    else if (zone === 'library' && z.library != null) z.library += 1
  }
  const leave = (k, perm, zone, to = zone) => {  // zone null: só sai do campo (exato: a pilha de destino muda no zn)
    upd(k, perm.key, x => ({ ...x, dying: to }))
    touch(perm.key)
    // auras caem com a criatura; equipamentos ficam soltos
    for (const kk of S) for (const x of s[kk].perms) if (x.attachedTo === perm.key) {
      const isAura = !X && /Aura/.test(look(x.name)?.t || '')  // exato: a aura sai pela sua própria mudança de zona
      if (isAura) { upd(kk, x.key, y => ({ ...y, dying: 'graveyard' })); toZone(kk, x.name, 'graveyard', x.token) } else upd(kk, x.key, y => ({ ...y, attachedTo: null }))
    }
    toZone(k, perm.name, zone, perm.token)
  }
  const handOut = (k, name) => {
    const z = s[k]
    z.hand = Math.max(0, z.hand - 1)
    const j = z.known.indexOf(name)
    if (j >= 0) z.known = z.known.filter((_, x) => x !== j)
  }
  // mudança de zona exata do Forge: sai de onde estava (campo, cemitério, exílio, comando) e entra onde vai;
  // a mão e a biblioteca vêm inteiras em ev.hd / ev.lib
  // uma terra que entra virada: o Forge não regista o «tap» de quem entra já virada (os jogos novos trazem-no à parte, do
  // GrimorioSim). Nos já gravados deduz-se pelo texto da carta: sempre viradas, fast/slow/check lands pelas terras que o
  // jogador já tem, e as shock lands ficam desviradas só se o jogador perdeu 2 de vida mesmo antes (pagou)
  const etbTapped = (k, c) => {
    const o = c?.o?.split('\n//\n')[0] || ''
    if (!/enters(?: the battlefield)? tapped/.test(o)) return false
    const lands = s[k]?.perms.filter(p => p.land && !p.dying) || []
    let m
    if (/you may pay 2 life\. If you don't, it enters tapped/.test(o)) {  // a perda de 2 paga uma terra só
      const paid = !!(s.loss && s.loss.p === k && s.loss.n === 2 && s.i - s.loss.i <= 4)
      if (paid) s.loss = null
      return !paid
    }
    if ((m = /tapped unless you control (two|three) or fewer other lands/.exec(o))) return lands.length > (m[1] === 'two' ? 2 : 3)
    if ((m = /tapped unless you control (two|three) or more other lands/.exec(o))) return lands.length < (m[1] === 'two' ? 2 : 3)
    if ((m = /tapped unless you control an? (\w+) or an? (\w+)/.exec(o))) return !lands.some(p => new RegExp(`\\b(${m[1]}|${m[2]})\\b`).test(typeOf(data, p)))
    if (/tapped unless|you may|If you don't|if you control/i.test(o)) return false  // outras condições: na dúvida, desvirada
    return true
  }
  const offStack = name => {  // sai da pilha sem «resolve» (anulado ou sem alvo): a carta deixa o meio da mesa
    for (let x = s.stack.length - 1; x >= 0; x--) if (s.stack[x].card === name) { s.stack = s.stack.filter((_, y) => y !== x); return }
  }
  const moveExact = z => {
    if (z.from === 'stack') offStack(z.card)
    if (z.from === 'battlefield') { const f = find(z.id, null); if (f) leave(f[0], f[1], null, z.to) }
    else if ((z.from === 'graveyard' || z.from === 'exile') && s[z.fp]) {
      const pile = s[z.fp][z.from], j = pile.lastIndexOf(z.card)
      if (j >= 0) s[z.fp][z.from] = pile.filter((_, x) => x !== j)
    }
    if (z.to === 'battlefield' && s[z.tp] && !find(z.id, null)) {
      const halves = z.from === 'exile' && s[z.fp] && meldIndex(data).parts.get(z.card)  // fundidas: as duas metades saem do exílio (o Forge só move a principal)
      if (halves) for (const h of halves) { const pile = s[z.fp].exile, j = pile.lastIndexOf(h); if (j >= 0) s[z.fp].exile = pile.filter((_, x) => x !== j) }
      const c = look(z.card), host = z.att != null ? find(z.att, null) : null
      const land = !!(c && /\bLand\b/.test(c.t.split(' // ')[0]))
      make(z.tp, z.card, { src: z.tok ? ev.card || s.stack.at(-1)?.card : undefined, fid: z.id, token: !!z.tok, pt: z.pt || null, kw: z.kw || null, counters: { ...z.ctr }, land, notCre: z.from === 'graveyard' && comesBackNonCreature(c), tapped: land && etbTapped(z.tp, c), attachedTo: host ? host[1].key : null })
    } else if ((z.to === 'graveyard' || z.to === 'exile') && s[z.tp] && !z.tok) s[z.tp][z.to] = [...s[z.tp][z.to], z.card]
    for (const [k, out] of [[z.fp, false], [z.tp, true]]) {
      const zone = out ? z.to : z.from
      if (zone === 'command' && s[k]) s[k].command = s[k].command.map(c => (c.name === z.card ? { ...c, out: !out } : c))
    }
  }
  const me = S.includes(ev.p) ? ev.p : null
  if (ev.k === 'cast' || ev.k === 'trigger' || ev.k === 'activate') s.ent = []

  switch (ev.k) {
    case 'turn': {
      s.turn = ev.t; s.active = ev.p; s.phase = 'untap'; s.phn = (s.phn || 0) + 1
      if (s.stack.length) s.stack = []
      if (s.first == null) s.first = ev.p
      const ut = new Set(ev.ut || [])
      for (const k of S) {
        s[k].perms = s[k].perms.map(x => {
          const mine = k === ev.p
          const untap = mine && x.tapped && (!X || ut.has(x.fid))  // exato: só o que o Forge desvirou
          const lore = !X && mine && x.counters?.lore != null
          if (!x.damage && !x.pump && !x.attacking && !x.blocking && !x.crewed && !x.deathtouched && !untap && !(mine && x.sick) && !(x.goaded && x.goaded === ev.p) && !lore) return x
          const y = { ...x, damage: 0, pump: null, attacking: null, atkKey: null, atkName: null, blocking: null, crewed: false, deathtouched: false, apt: x.animated ? x.apt : null }
          if (mine) y.sick = false
          if (untap) y.tapped = false
          if (y.goaded === ev.p) y.goaded = null
          if (lore && s.turn > 1) y.counters = { ...x.counters, lore: x.counters.lore + 1 }
          return y
        })
      }
      if (X) break
      // quem acabou o turno ficou com 7 ou menos (o Forge regista as descartas da limpeza): corrige a estimativa
      if (me && s0.active && s0.active !== me) { const z = s[s0.active]; z.hand = Math.min(z.hand, Math.max(7, z.known.length)) }
      if (me && ev.t > 1) { const z = s[me]; z.hand += 1; if (z.library != null) z.library -= 1 }
      for (const [k, names] of Object.entries(ev.reveal || {})) if (s[k]) {
        const z = s[k]
        z.known = [...z.known, ...names]
        z.hand = Math.max(z.hand, z.known.length)
      }
      break
    }
    // a pilha esvazia antes de a fase avançar; o Forge às vezes não regista o «resolve» (ex.: Solitude) e a carta
    // ficava no meio da mesa o jogo todo. O que sobrevive a uma fase inteira sai (o registo às vezes chega um passo
    // atrasado, por isso não à primeira); no turno seguinte a pilha começa vazia
    case 'phase': s.phase = ev.ph; s.phn = (s.phn || 0) + 1; if (s.stack.some(x => x.ph < s.phn - 1)) s.stack = s.stack.filter(x => x.ph >= s.phn - 1); break
    case 'mulligan': if (me && ev.n && !X) { const z = s[me]; if (z.library != null) z.library += z.hand - ev.n; z.hand = ev.n } break
    case 'land': if (me && !X) {
      handOut(me, ev.card)
      const f = ev.id != null && find(ev.id, null)
      if (!f) make(me, ev.card, { fid: ev.id ?? null, land: true, tapped: !!ev.tapped || etbTapped(me, look(ev.card)), flipped: !!ev.bk })
      break
    } break
    case 'tap': case 'untap': {
      const f = ev.x ? find(ev.id, null) : ensure(ev.id, ev.card, me)
      if (f) { upd(f[0], f[1].key, x => ({ ...x, tapped: ev.k === 'tap' })); touch(f[1].key) }
      break
    }
    case 'cast': if (me) {
      const z = s[me]
      const cmd = z.command.find(c => c.name === ev.card && !c.out)
      if (cmd) z.command = z.command.map(c => (c === cmd ? { ...c, casts: c.casts + 1, out: true } : c))
      else if (!X) handOut(me, ev.card)
      s.stack = [...s.stack, { uid: ++s.seq, p: me, card: ev.card, kind: 'cast', target: ev.target, ph: s.phn || 0 }]
      break
    } break
    case 'trigger': case 'activate': {
      s.stack = [...s.stack, { uid: ++s.seq, p: me, card: ev.card, kind: ev.k, target: ev.target, ph: s.phn || 0 }]
      if (ev.k === 'activate' && me && ev.card) {
        const f = find(ev.id, ev.card, me)
        const c = look(ev.card)
        if (f && c) {
          const costs = c.o.split('\n').map(l => l.match(/^([^:"]{1,60}):/)?.[1]).filter(x => x && !/^[+−-]?[\dX]+$/.test(x) && !/Add \{/.test(x))
          if (/Vehicle/.test(c.t)) { upd(f[0], f[1].key, x => ({ ...x, crewed: true, sick: false })); touch(f[1].key) }
          else if (costs.length && costs.every(x => x.includes('{T}'))) { upd(f[0], f[1].key, x => ({ ...x, tapped: true })); touch(f[1].key) }
        }
      }
      break
    }
    case 'resolve': case 'counter': {
      let j = -1
      for (let x = s.stack.length - 1; x >= 0; x--) if (ev.card ? s.stack[x].card === ev.card : s.stack[x].kind !== 'cast') { j = x; break }
      const top = j >= 0 ? s.stack[j] : null
      if (top) s.stack = s.stack.filter((_, x) => x !== j)
      const owner = top?.p || me
      if (top?.kind === 'cast' && owner && !X) {
        const c = look(top.card)
        const tl = c ? c.t.split(' // ')[0] : ''
        if (ev.k === 'resolve' && (/Creature|Artifact|Enchantment|Planeswalker|Battle|Land/.test(tl) || ev.pt)) {
          const ex = find(ev.id, null)
          if (!ex) make(owner, top.card, { fid: ev.id ?? null, pt: ev.pt || null })
        } else toZone(owner, top.card, 'graveyard')
      }
      // reanimar/recuperar em jogos antigos (Persist, Unearth…): o Forge só o diz no texto da resolução
      const rm = !X && /Return (.+?) \((\d+)\) from (?:\w+(?:'s)? )?graveyard to (?:\w+(?:'s)? )?(battlefield|hand)/.exec(ev.txt || '')
      if (rm) {
        const [, name, fid, dest] = rm
        const k = S.find(q => s[q].graveyard.includes(name)) || (s[owner]?.graveyard.includes(null) ? owner : null)
        if (k) {
          const gy = [...s[k].graveyard]; gy.splice(gy.lastIndexOf(gy.includes(name) ? name : null), 1); s[k].graveyard = gy
        }
        const to = k || owner
        if (dest === 'hand') { if (to) toZone(to, name, 'hand') } else if (to && !find(+fid, null)) make(owner || to, name, { fid: +fid, notCre: comesBackNonCreature(look(name)) })
      }
      // passa a criatura (earthbend; «becomes a 2/2 … creature» de manlands e feitiços que animam terrenos): o Forge só o diz no
      // texto da resolução — o alvo («Targeting: [[Nome (id)]]») ou a própria carta («Mutavault (12) - …»). «Until end of turn»
      // volta a ser só terreno no fim do turno (crewed); o earthbend fica criatura enquanto estiver no campo (animated)
      if (ev.k === 'resolve') {  // também no modo exato: as mudanças de zona não dizem que passou a criatura
        const t0 = ev.txt || '', eb = /\bearthbend\b/i.test(t0), bm = /becomes? an? (\d+|X)\/(\d+|X)\b[^.]{0,80}?\bcreature/i.exec(t0)
        if (eb || bm) {
          const tg = [...(t0.split('(Targeting:')[1] || '').matchAll(/([^[\]]+?) \((\d+)\)/g)].map(m => [+m[2], m[1].trim()])
          const self = /^(.+?) \((\d+)\) - /.exec(t0)
          const ids = tg.length ? tg : self ? [[+self[2], self[1]]] : ev.id != null ? [[ev.id, ev.card]] : []
          const eot = /until end of turn/i.test(t0), apt = eb ? '0/0' : `${bm[1] === 'X' ? 0 : bm[1]}/${bm[2] === 'X' ? 0 : bm[2]}`
          for (const [fid, name] of ids) {
            const f = find(fid, name)
            if (f) { upd(f[0], f[1].key, x => ({ ...x, apt, sick: eb ? false : x.sick, ...(eot ? { crewed: true } : { animated: true }) })); touch(f[1].key) }
          }
        }
      }
      // lealdade: a habilidade do planeswalker resolve agora (o Forge não diz o custo; lê-se do texto da carta)
      if (top?.kind === 'activate' && ev.card && !X) {
        const f = find(ev.id, ev.card, owner)
        if (f && f[1].counters?.loyalty != null) {
          const d = loyaltyCost(look(ev.card), ev.txt || '')
          if (d) { upd(f[0], f[1].key, x => ({ ...x, counters: { ...x.counters, loyalty: Math.max(0, x.counters.loyalty + d) } })); touch(f[1].key, { n: d, kind: 'loyalty' }) }
        }
      }
      break
    }
    case 'countered': {
      if (s.stack.length >= 2) {
        const j = s.stack.length - 2, x = s.stack[j]
        s.stack = s.stack.filter((_, y) => y !== j)
        if (x.kind === 'cast' && !X) toZone(x.p, x.card, ev.to === 'exile' ? 'exile' : 'graveyard')
      }
      break
    }
    case 'attack': {
      const f = ensure(ev.id, ev.card, me)
      if (f) {
        const vig = (look(ev.card)?.kw || f[1].kw || []).includes('Vigilance')
        const pw = ev.tid != null && find(ev.tid, ev.target)  // planeswalker ou batalha atacada: a etiqueta «⚔ nome» e a linha até ele
        upd(f[0], f[1].key, x => ({ ...x, attacking: ev.tid != null ? `#${ev.tid}` : ev.target || other(f[0]) || true, atkKey: pw ? pw[1].key : null, atkName: pw ? pw[1].name : null, tapped: vig ? x.tapped : true, sick: false }))
        touch(f[1].key)
        if (pw) touch(pw[1].key)
      }
      break
    }
    case 'block': {
      const att = ev.tid != null ? find(ev.tid, ev.target) : null
      const f = ensure(ev.id, ev.card, me)
      if (f) { upd(f[0], f[1].key, x => ({ ...x, blocking: att ? att[1].key : true })); touch(f[1].key); if (att) touch(att[1].key) }
      break
    }
    case 'damage': {
      const src = ev.combat && ev.id != null ? ensure(ev.id, ev.card, me) : find(ev.id, ev.card, me)
      if (src) touch(src[1].key)
      if (S.includes(ev.target)) {
        fx.player = { p: ev.target, n: ev.n, psn: !!ev.psn }
        const z = s[ev.target]
        if (S.some(k => k !== ev.target && s[k].command.some(c => c.name === ev.card)) && ev.combat) z.cmdDmg = { ...z.cmdDmg, [ev.card]: (z.cmdDmg[ev.card] || 0) + ev.n }
      } else if (ev.tid != null || ev.target) {
        const t = ensure(ev.tid, ev.target, me ? other(me) : null)
        if (!t) break
        const [k, x] = t
        const lk = x.counters?.loyalty != null ? 'loyalty' : x.counters?.defense != null ? 'defense' : null  // planeswalker / batalha
        if (lk && !isCreature(data, x)) {
          const loy = X ? x.counters[lk] : Math.max(0, x.counters[lk] - ev.n)  // exato: o Forge tira os marcadores
          upd(k, x.key, y => ({ ...y, counters: { ...y.counters, [lk]: loy } }))
          touch(x.key, { n: -ev.n, kind: 'dmg', ct: lk })
          if (loy <= 0 && ev.gone) leave(k, x, 'graveyard')
          break
        }
        const dmg = (x.damage || 0) + ev.n
        upd(k, x.key, y => ({ ...y, damage: dmg, deathtouched: y.deathtouched || !!ev.dt }))
        touch(x.key, { n: -ev.n, kind: 'dmg' })
        const pt = powTough(data, x)
        const indestr = (look(x.name)?.kw || []).includes('Indestructible')
        if (ev.gone && !indestr && (ev.dt || !pt || dmg >= pt.t)) leave(k, { ...x }, 'graveyard')
      }
      break
    }
    case 'poison': if (S.includes(ev.target)) {  // Two-Headed Giant: o veneno é da equipa (o Forge só o diz de quem levou)
      for (const k of s.giant ? S.filter(x => s.giant[x] === s.giant[ev.target]) : [ev.target]) s[k].poison += ev.n || 0
      fx.player = { p: ev.target, n: ev.n, psn: true }
    } break
    case 'life': if (me && ev.n != null) { const z = s[me]; fx.life = { p: me, d: ev.n - z.life }; if (ev.n < z.life) s.loss = { p: me, n: z.life - ev.n, i: s.i }; z.life = ev.n } break
    case 'destroy': case 'exile': case 'bounce': case 'other': {
      const fz = ev.k === 'other' && /^(.+?) (?:ability )?fizzles/.exec(ev.txt || '')
      if (fz) { offStack(ev.card || fz[1]); break }
      const m = !ev.x && /^battlefield>(\w+)$/.exec(ev.target || '')
      if (!m) break
      const zone = m[1]
      const f = find(ev.id, ev.card, me)
      if (f) leave(f[0], f[1], zone)
      else toZone(me, ev.card, zone, /\bToken$/.test(ev.card || ''))
      break
    }
    case 'discard': if (me && !X) { handOut(me, ev.card); toZone(me, ev.card, 'graveyard') } break
    case 'token': if (me && !ev.x && !/^(?!.*\bcreate).*\bCounter target\b/i.test((ev.txt || '').split('(Targeting:')[0])) {  // jogos antigos: o texto do alvo anulado não cria fichas
      for (let x = 0; x < Math.min(ev.n || 0, 40); x++) make(me, ev.card, { token: true, pt: ev.pt || null, kw: ev.kw || null, src: ev.src || s.stack.at(-1)?.card })
      break
    } break
    case 'counters': {
      const f = ev.x ? find(ev.id, null) : ev.card || ev.id != null ? ensure(ev.id, ev.card, me) : null
      if (f) {
        upd(f[0], f[1].key, x => {
          const c = { ...x.counters, [ev.ct]: ev.abs ?? (x.counters?.[ev.ct] || 0) + ev.n }
          if (c[ev.ct] <= 0) delete c[ev.ct]
          return { ...x, counters: c }
        })
        touch(f[1].key, { n: ev.n, kind: 'ctr', ct: ev.ct })
      }
      break
    }
    case 'pump': {
      const add = (ev.pt || '+0/+0').split('/').map(x => parseInt(x, 10) || 0)
      const apply = (k, x) => { upd(k, x.key, y => ({ ...y, pump: [(y.pump?.[0] || 0) + add[0], (y.pump?.[1] || 0) + add[1]] })); touch(x.key, { kind: 'pump', pt: ev.pt }) }
      if (ev.all && me) { for (const x of s[me].perms) if (!x.dying && isCreature(data, x)) apply(me, x) } else {
        const f = ensure(ev.id, ev.card, me)
        if (f) apply(f[0], f[1])
      }
      break
    }
    case 'attach': {
      const src = ev.x ? find(ev.id, null) : ensure(ev.id, ev.card, me)
      const tg = ev.x ? find(ev.tid, null) : ensure(ev.tid, ev.target, null)
      if (src && tg) { upd(src[0], src[1].key, x => ({ ...x, attachedTo: tg[1].key })); touch(src[1].key); touch(tg[1].key) }
      break
    }
    case 'transform': {
      const f = ensure(ev.id, ev.card, me)
      if (f) {
        const fs = faces(look(ev.card)?.n || ev.card)
        upd(f[0], f[1].key, x => ({ ...x, flipped: fs.length > 1 ? ev.to === fs[1] : !x.flipped, face: ev.to }))
        touch(f[1].key, { kind: 'flip' })
      }
      break
    }
    case 'goad': { const f = find(ev.id, ev.card, null); if (f) { upd(f[0], f[1].key, x => ({ ...x, goaded: s.active })); touch(f[1].key) } break }
    case 'draw': if (me && !ev.x) { const z = s[me]; z.hand += ev.n || 1; if (z.library != null) z.library = Math.max(0, z.library - (ev.n || 1)) } break
    case 'search': if (me) {
      const z = s[me]
      if (z.library != null) z.library = Math.max(0, z.library - 1)
      if (ev.to === 'battlefield') make(me, null, { hidden: true, land: true, est: true })
      else if (ev.to === 'hand') z.hand += 1
      else if (ev.to === 'graveyard') z.graveyard = [...z.graveyard, null]
      break
    } break
    case 'mill': if (me && !ev.x) {
      const z = s[me], n = ev.n || 1
      if (z.library != null) z.library = Math.max(0, z.library - n)
      z.graveyard = [...z.graveyard, ...Array(n).fill(null)]
      break
    } break
    case 'player': if (me) {
      const z = s[me]
      if (ev.to === 'monarch' || ev.to === 'initiative') { for (const k of S) if (k !== me) s[k] = { ...s[k], [ev.to]: false }; z[ev.to] = true }
      else if (ev.to === 'emblem') z.emblems = [...z.emblems, ev.card || 'Emblema']
      else if (ev.to === 'energy') z.energy += ev.n || 1
      break
    } break
    // mecânicas do GrimorioSim (linhas D/S/P/R/V/E/X): dia/noite, velocidade, marcadores de jogador, Anel, masmorra,
    // emblemas (a lista inteira, com o texto) e o estado de uma carta no campo (virada para baixo, nível, Caso, portas…)
    case 'day': s.day = ev.v; break
    case 'speed': if (me) s[me].speed = ev.n || 0; break
    case 'ring': if (me) s[me].ring = ev.n || 0; break
    case 'marks': if (me) { const z = s[me], mk = ev.mk || []; z.monarch = mk.includes('monarch'); z.initiative = mk.includes('initiative'); z.blessing = mk.includes('blessing') } break
    case 'pctr': if (me) {
      const z = s[me]
      if (ev.ct === 'energy') z.energy = ev.abs || 0
      else { const c = { ...z.pctr, [ev.ct]: ev.abs }; if (!ev.abs) delete c[ev.ct]; z.pctr = c }
      break
    } break
    case 'dungeon': if (me) s[me].dungeon = ev.card ? { n: ev.card, room: ev.to || '' } : null; break
    case 'exways': if (me) s[me].exWay = Object.fromEntries((ev.list || []).map(x => [x.n, x.w])); break
    case 'emblems': if (me) { s[me].emblems = (ev.list || []).map(x => x.n); s[me].emText = Object.fromEntries((ev.list || []).filter(x => x.t).map(x => [x.n, x.t])) } break
    case 'state': {
      const f = find(ev.id, null)
      if (f) {
        const st = ev.st || {}
        upd(f[0], f[1].key, x => ({ ...x, faceDown: !!st.fd, lvl: st.lvl || 0, solved: !!st.solved, ringb: !!st.ring, doors: st.doors || null, phased: !!st.ph, exh: st.exh || 0, eot: !!st.eot }))
        touch(f[1].key, !!st.fd !== !!f[1].faceDown ? { kind: 'flip' } : null)
      }
      break
    }
    case 'outcome': if (me) {
      const won = / has won/.test(ev.txt || '')
      s.over = { ...s.over, [won ? 'winner' : 'loser']: me }
      if (!won && S.length > 2) s[me] = { ...s[me], out: ev.t || s.turn }  // eliminado a meio do jogo (multijogador)
      break
    } break
    default: break
  }
  if (X) {
    for (const [k, names] of Object.entries(ev.hd || {})) if (s[k]) { s[k].known = names; s[k].hand = names.length }
    for (const [k, n] of Object.entries(ev.lib || {})) if (s[k]) s[k].library = n
    for (const z of ev.zn || []) moveExact(z)
  }
  // ninjutsu, Kaalia, Mobilize, Hero of Bladehold…: o que a habilidade pôs em jogo entra virado e a atacar (o Forge não
  // regista ataque nem viragem): ataca quem o atacante da habilidade ataca; o ninja, quem atacava a criatura devolvida
  if (ev.k === 'resolve') {
    if (/tapped and attacking|onto the battlefield attacking/.test(ev.txt || '')) {
      const src = /\[Attacker: [^\]]*?\((\d+)\)\]/.exec(ev.txt)
      const by = src && find(+src[1], null)
      for (const [k, key] of s.ent || []) {
        const tgt = by?.[1].attacking || other(k) || s[k].perms.find(y => y.attacking)?.attacking || true
        upd(k, key, x => ({ ...x, tapped: true, attacking: tgt, sick: false }))
      }
    }
    s.ent = []
  }
  // jogos antigos (sem as mudanças de zona do Forge): «Ai(1)-A may search their library for a basic land card, put that
  // card onto the battlefield» (Path to Exile e afins) — o registo não diz se foi buscar; a IA do Forge vai quase sempre
  // (169 em 187 nos jogos exatos), por isso fica um terreno estimado (≈) do lado de quem perdeu a criatura
  if (!X && ev.k === 'resolve') {
    const m = /Ai\(\d\)-([A-D]) may search (?:their|his or her) library for a basic land card, put (?:that card|it) onto the battlefield( tapped)?/.exec(ev.txt || '')
    const k = m && m[1].toLowerCase()
    if (k && s[k]) { if (s[k].library != null) s[k].library = Math.max(0, s[k].library - 1); make(k, null, { hidden: true, land: true, est: true, tapped: !!m[2] }) }
  }
  // protótipo: a resolução diz o P/R com que entrou («Arcane Proxy - Creature 2 / 1»); o tabuleiro usa-o em vez do impresso
  if (ev.k === 'resolve' && ev.pt && ev.card && protoPt(look(ev.card)) === ev.pt.replace(/\s/g, '')) {
    const f = find(ev.id, ev.card, me)
    if (f) upd(f[0], f[1].key, x => ({ ...x, pt: protoPt(look(ev.card)), proto: true }))
  }
  // marcadores com que a carta entra, ditos pelo Forge ("enters with three loyalty counters")
  if (ev.ctr) {
    const f = find(ev.id, ev.card, me)
    if (f) upd(f[0], f[1].key, x => ({ ...x, counters: { ...x.counters, ...ev.ctr } }))
  }
  return s
}

// Two-Headed Giant: o Forge dá um turno a cada jogador e os parceiros jogam seguidos; a réplica conta-os como um turno
// da equipa (muda quando joga a outra equipa). Devolve o jogo com ev.t e turns renumerados, ou o mesmo jogo se não é 2HG.
export function giantTurns(game) {
  if (game?.mode !== '2hg' || !game.teams || !game.events) return game
  const map = {}
  let n = 0, team = null
  for (const e of game.events) if (e.k === 'turn' && map[e.t] == null) {
    if (game.teams[e.p] !== team) { n++; team = game.teams[e.p] }
    map[e.t] = n
  }
  // a vida passa ao parceiro: o Forge regista as duas linhas seguidas; a segunda (tm) não aparece no registo
  const E = game.events, echo = (e, q) => e.k === 'life' && q?.k === 'life' && q.p !== e.p && q.n === e.n && game.teams[q.p] === game.teams[e.p]
  // a equipa que começa não compra: a carta comprada volta ao topo (GrimorioSim Giant) — uma só linha, «não compra»
  const undone = new Set(), hide = new Set()
  E.forEach((e, j) => {
    if (e.k !== 'zone' || e.target !== 'hand>library' || e.t > 2) return
    const d = E.findLastIndex((q, i) => i < j && q.k === 'draw' && q.id === e.id && q.t === e.t)
    if (d >= 0) { undone.add(j); hide.add(d) }
  })
  return {
    ...game, turns: game.turns && (map[game.turns] ?? n),
    events: E.map((e, j) => ({ ...e, ...(map[e.t] && { t: map[e.t] }), ...((echo(e, E[j - 1]) || hide.has(j)) && { tm: 1 }), ...(undone.has(j) && { k: 'nodraw' }) })),
  }
}

// todos os estados de um jogo (o índice i é o estado depois de i eventos)
export function replayStates(events, data, life = 20, setup = null, exact = false, giant = null) {
  const out = [{ ...initialState(life, setup), exact, giant }]
  for (const e of events) out.push(applyEvent(out[out.length - 1], e, data))
  return out
}

// Troca o lado `x` com 'a' em todo o jogo (eventos, vencedor, lugares, equipas, resumos…): o deck de quem vê fica em
// baixo, no lugar do jogador. Só mexe em textos que são exatamente uma letra de lado e em chaves de lado; o texto livre
// dos eventos (txt, card, name…) fica igual.
const SIDE_KEYS = new Set(['a', 'b', 'c', 'd']), KEEP = new Set(['txt', 'card', 'name', 'k', 'ph', 'reason', 'mc', 'pt'])
export function swapSide(v, x) {
  if (!x || x === 'a') return v
  const sw = s => (s === x ? 'a' : s === 'a' ? x : s)
  const walk = (o, key) => {
    if (typeof o === 'string') return KEEP.has(key) ? o : SIDE_KEYS.has(o) ? sw(o) : o
    if (Array.isArray(o)) return o.map(e => walk(e, key))
    if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, e]) => [SIDE_KEYS.has(k) ? sw(k) : k, KEEP.has(k) ? e : walk(e, k)]))
    return o
  }
  return walk(v, '')
}

// uma réplica vista do lado de x: x passa para baixo (o lugar «a») e tudo o que é por lado acompanha (nomes, apostas, placar…)
export function seatView(p, x) {
  if (!x || x === 'a' || !p.game) return p
  const sw = k => (k === x ? 'a' : k === 'a' ? x : k), keys = o => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [sw(k), v]))
  const { decks, ...g } = p.game, n = keys({ a: p.deckName, b: g.opp, ...g.opps }), { a, ...opps } = n
  const score = !p.score ? p.score : g.teams ? (g.teams[x] === g.teams.a ? p.score : swapSide(p.score, 'b')) : swapSide(p.score, x)  // 2 contra 2: o placar é das equipas
  const maps = Object.fromEntries(['owns', 'bets', 'bots', 'formats', 'arts'].filter(k => p[k]).map(k => [k, keys(p[k])]))
  return { ...p, ...maps, score, deckName: a, pov: p.pov ? sw(p.pov) : p.pov, game: { ...swapSide(g, x), opp: n.b, ...(g.opps && { opps }), ...(decks && { decks: keys(decks) }) } }
}

// Quem fica em baixo ao ver um jogo (seats: participantes pela ordem dos lugares). O Forge sorteia quem se senta primeiro:
// sem isto, o lado mudava de jogo para jogo. pin = escolhido à mão nesta partida; me = o meu deck; favs = os ★; bets = onde
// apostei; last = quem estava em baixo no jogo anterior; order = a partida (sempre a mesma ordem nos jogos dela)
export function pickSeat(seats, { pin, me, favs = [], bets = [], last, order = [] } = {}) {
  const i = [pin, me, ...favs, ...bets, last, ...order].find(q => q != null && seats.includes(q))
  return i ?? seats[0]
}

// Torneio ao vivo: que jogo abrir quando o que se está a ver acaba. fl = jogos acabados por ordem (cada um com m = partida),
// i = índice do que se vê, mode = 'jogador' | 'ultimo' | 'ordem' | 'mesa', home = { mid, gid, pl, favs } (a mesa seguida, o último jogo
// dela visto, quem está em baixo e os ★). 'jogador': os jogos dele; eliminado, os de quem o venceu (e assim até à final); à espera
// da próxima partida dele, outro ★ que já tenha jogo;
// done(mid) = a partida dessa mesa já acabou. Devolve { x, away } (away: espreita outra mesa e volta) ou null (esperar).
export function nextGame(fl, i, mode, home, done) {
  if (i < 0 || !fl[i]) return null
  if (mode === 'ordem') return fl[i + 1] ? { x: fl[i + 1] } : null
  if (mode === 'mesa') {
    const same = fl.find(x => x.m.id === home.mid && x.id > home.gid && x.id !== fl[i].id)
    if (same) return { x: same }
    return fl[i + 1] ? { x: fl[i + 1], away: !done(home.mid) } : null
  }
  if (mode === 'jogador') {
    const cur = fl[i], after = q => fl.find(x => x.id > cur.id && x.m.p.includes(q)), seen = new Set()
    for (let q = home.pl; q != null && q >= 0 && !seen.has(q);) {
      seen.add(q)
      const x = after(q)
      if (x) return { x, pl: q }  // pl: quem fica em baixo (o vencedor, se quem se seguia caiu)
      const m = fl.filter(y => y.m.p.includes(q)).at(-1)?.m  // a última partida dele: quem a ganhou é quem se segue
      q = m?.st === 'done' ? m.win : null
    }
    const f = (home.favs || []).map(after).filter(Boolean).sort((x, y) => x.id - y.id)[0]
    return f ? { x: f } : null
  }
  const last = fl[fl.length - 1]
  return last.id !== fl[i].id ? { x: last } : null
}

// Gerador de torneios: o tipo sai primeiro, com a mesma probabilidade entre os permitidos, e o formato escolhe-se depois,
// entre os que servem esse tipo (mesas: Commander a 4, se houver; gauntlet: onde tenho decks meus; os outros: fora do
// Commander a 4, se houver). Antes saía primeiro o formato (Commander obrigava a mesas: 1 em cada 5 com 5 formatos; sem
// Commander nunca havia mesas) e o nº de decks marcado tirava os tipos que não o aceitavam (com 20–32 decks só sobravam
// suíço, gauntlet, rei e equipas); agora o nº ajusta-se ao tipo. types/formats: os candidatos; multi(f): Commander a 4;
// ownIn(f): há decks meus de f.
export function genShape({ types, formats, multi, ownIn }, rnd = Math.random) {
  const pick = a => a[Math.floor(rnd() * a.length)]
  const fmtsFor = k => {
    const fs = k === 'gauntlet' ? formats.filter(ownIn) : formats
    const pref = fs.filter(f => (k === 'mesas') === multi(f))
    return pref.length ? pref : fs
  }
  const ok = types.filter(k => fmtsFor(k).length)
  const type = pick(ok.length ? ok : ['elim'])
  return { type, format: pick(fmtsFor(type).length ? fmtsFor(type) : formats) }
}

// «Preencher» com mistura: pool = [[src, deck], …] já baralhado (src 'meus' ou 'meta'; deck.community = da comunidade),
// want = quantos faltam, w = {meu, com, meta} pesos (só os das fontes ligadas), minMeta = parte mínima do meta (0,2 nos
// torneios não casuais). Cada fonte leva a sua parte; se uma não tiver decks que cheguem, as outras completam.
export function mixTake(pool, want, w, minMeta = 0) {
  const kind = ([s, o]) => (s === 'meta' ? 'meta' : o.friend ? 'ami' : o.community ? 'com' : 'meu')
  const keys = Object.keys(w).filter(k => w[k] > 0), sum = keys.reduce((a, k) => a + w[k], 0) || 1
  const by = Object.fromEntries(keys.map(k => [k, pool.filter(x => kind(x) === k)]))
  const raw = keys.map(k => [k, (want * w[k]) / sum]), tgt = Object.fromEntries(raw.map(([k, x]) => [k, Math.floor(x)]))
  for (const [k] of raw.sort((a, b) => (b[1] % 1) - (a[1] % 1)).slice(0, want - Object.values(tgt).reduce((a, b) => a + b, 0))) tgt[k]++
  if (minMeta && 'meta' in tgt) {
    const need = Math.ceil(want * minMeta - 1e-9)
    while (tgt.meta < need) { const k = keys.filter(x => x !== 'meta' && tgt[x] > 0).sort((a, b) => tgt[b] - tgt[a])[0]; if (!k) break; tgt[k]--; tgt.meta++ }
  }
  const out = keys.flatMap(k => by[k].slice(0, tgt[k]))
  const rest = keys.sort((a, b) => w[b] - w[a]).flatMap(k => by[k].slice(tgt[k]))
  return [...out, ...rest].slice(0, want)
}

// Dados: um número leva traço por baixo se, virado ao contrário, se ler como outro número desse dado (6/9; no d100
// também 66, 68, 86, 89, 98, 99…), como nos dados a sério.
const TURN = { 0: '0', 1: '1', 6: '9', 8: '8', 9: '6' }
export function needsMark(v, n) {
  const s = String(v)
  if (s === '6' || s === '9') return true  // mesmo onde o outro não existe (num d8, um 6 virado lê-se «9»)
  if ([...s].some(d => !(d in TURN))) return false
  const r = [...s].reverse().map(d => TURN[d]).join('')
  return r[0] !== '0' && r !== s && +r >= 1 && +r <= n
}

// ---------- dano do combate marcado nas cartas até ao fim do combate ----------
// dmg = {out: {chave: dano feito}, in: {chave: dano levado}, tr: {chave: o que passou com atropelar}, pl: {lado: dano levado}}
export const addDmg = (D, { from, to, n, trample }) => {
  if (from) D.out[from] = (D.out[from] || 0) + n
  if (to?.card != null) D.in[to.card] = (D.in[to.card] || 0) + n
  if (to?.side) D.pl[to.side] = (D.pl[to.side] || 0) + n
  if (trample && from) D.tr[from] = (D.tr[from] || 0) + n
  return D
}
// réplicas: os eventos de dano de combate desde o início do combate até ao evento i (fora do combate: nada)
export function replayDmg(evs, i, states) {
  const D = { out: {}, in: {}, tr: {}, pl: {} }, got = []
  for (let j = i - 1; j >= 0; j--) {
    const e = evs[j]
    if (e.k === 'turn' || (e.k === 'phase' && e.ph !== 'combat')) return D
    if (e.k === 'phase') break
    if (e.k === 'damage' && e.combat) got.push(j)
  }
  for (const j of got) {
    const e = evs[j], s0 = states[j] || states[i]
    if (!s0?.sides) continue  // ao vivo: o estado deste evento ainda não existe
    const all = s0.sides.flatMap(k => s0[k]?.perms || [])
    const src = (e.id != null && all.find(p => p.fid === e.id)) || all.find(p => p.name === e.card && p.attacking)
    const side = s0.sides.includes(e.target) ? e.target : null
    const tp = !side && ((e.tid != null && all.find(p => p.fid === e.tid)) || all.find(p => p.name === e.target))
    const blocked = src && all.some(p => p.blocking === src.key)
    addDmg(D, { from: src?.key, to: side ? { side } : tp ? { card: tp.key } : null, n: e.n || 0, trample: !!(blocked && side) })
  }
  return D
}
