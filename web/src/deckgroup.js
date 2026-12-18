// Agrupamento das cartas do deck (Sem agrupamento / Tipo / Subtipo / Tipo → Subtipo), igual na lista, na grelha e nas pilhas.
// Cada carta cai num só grupo (a quantidade conta uma vez): supertipos (Lendário…) ignoram-se, uma carta multitipo vai
// para o tipo principal (mainType) e, com vários subtipos, para o mais comum no deck (empate: o primeiro da linha de tipo).
import { useSyncExternalStore } from 'react'
import { tx, LANG } from './i18n.js'
import { TYPES, TYPE_LABEL, subsOf } from './data.js'

export const GROUP_MODES = [['tipo', tx('Tipo')], ['none', tx('Sem agrupamento')], ['subtipo', tx('Subtipo')], ['tiposub', tx('Tipo → Subtipo')]]
const K = 'grimorio.deckGroup', subs = new Set()
let mode = (() => { try { const v = localStorage.getItem(K); return GROUP_MODES.some(m => m[0] === v) ? v : 'tipo' } catch { return 'tipo' } })()
export const useGroupMode = () => [
  useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => mode),
  m => { mode = m; try { localStorage.setItem(K, m) } catch { /* sem storage */ } subs.forEach(f => f()) },
]

const PT = { Human: 'Humano', Wall: 'Muro', Dragon: 'Dragão', Elf: 'Elfo', Goblin: 'Goblin', Zombie: 'Zombie', Vampire: 'Vampiro', Angel: 'Anjo', Demon: 'Demónio', Wizard: 'Mago',
  Warrior: 'Guerreiro', Soldier: 'Soldado', Knight: 'Cavaleiro', Cleric: 'Clérigo', Rogue: 'Ladino', Shaman: 'Xamã', Beast: 'Besta', Bird: 'Ave', Spirit: 'Espírito', Merfolk: 'Tritão',
  Elemental: 'Elemental', Dinosaur: 'Dinossauro', Cat: 'Gato', Dog: 'Cão', Rat: 'Rato', Insect: 'Inseto', Construct: 'Constructo', Equipment: 'Equipamento', Aura: 'Aura', Saga: 'Saga',
  Forest: 'Floresta', Island: 'Ilha', Plains: 'Planície', Swamp: 'Pântano', Mountain: 'Montanha', Treasure: 'Tesouro', Vehicle: 'Veículo', Artificer: 'Artífice', Druid: 'Druida', Skeleton: 'Esqueleto' }
export const subLabel = s => (LANG === 'pt' && PT[s]) || s
const SING = LANG === 'pt' ? { Creature: 'Criatura', Instant: 'Instantâneo', Sorcery: 'Feitiço', Artifact: 'Artefacto', Enchantment: 'Encantamento', Planeswalker: 'Planeswalker', Land: 'Terreno', Battle: 'Batalha' } : {}
const NONE = '\u0000'  // subtipo vazio: ordena-se no fim

// entradas: [[carta, qtd], …] → [{ key, label, items }] na ordem de mostrar; as chaves servem às categorias fechadas
export function groupCards(entries, m) {
  if (m === 'none') return entries.length ? [{ key: 'g:all', label: tx('Todas as cartas'), items: entries }] : []
  const cnt = {}
  for (const [c] of entries) for (const s of new Set(subsOf(c))) cnt[s] = (cnt[s] || 0) + 1
  const subOf = c => subsOf(c).reduce((b, s) => (cnt[s] > (cnt[b] || 0) ? s : b), '') || NONE
  const g = new Map()
  for (const e of entries) {
    const c = e[0], t = c.mt, s = subOf(c)
    const key = m === 'tipo' ? t : m === 'subtipo' ? `g:s:${s}` : `g:${t}:${s}`
    if (!g.has(key)) g.set(key, { key, t, s, items: [] })
    g.get(key).items.push(e)
  }
  const ti = t => { const i = TYPES.indexOf(t); return i < 0 ? 99 : i }
  const L = x => (x.s === NONE ? tx('Sem subtipo') : subLabel(x.s))
  return [...g.values()].map(x => ({ ...x, label: m === 'tipo' ? TYPE_LABEL[x.t] || x.t : m === 'subtipo' ? L(x) : `${SING[x.t] || x.t} → ${L(x)}` }))
    .sort((a, b) => (m === 'subtipo' ? 0 : ti(a.t) - ti(b.t)) || (a.s === NONE) - (b.s === NONE) || a.label.localeCompare(b.label))
}
