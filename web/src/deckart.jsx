// A capa de um deck guardado onde só se conhece o id e o nome da carta da capa (torneios, pódio, ratings, salão): a imagem
// de capa, a arte própria (alter art), a edição escolhida e só depois a arte normal — como na Biblioteca. Os decks vêm de
// /api/decks uma vez para a página toda e voltam a pedir-se quando um ecrã abre (a arte pode ter mudado entretanto).
import { useEffect, useSyncExternalStore } from 'react'
import { img, coverImgOf } from './data.js'

let decks = new Map(), at = 0, busy = null
const subs = new Set()
const subscribe = f => { subs.add(f); return () => subs.delete(f) }
const load = () => {
  if (busy || Date.now() - at < 15000) return
  busy = fetch('/api/decks').then(r => (r.ok ? r.json() : null)).then(l => {
    if (Array.isArray(l)) { decks = new Map(l.map(d => [d.id, d])); subs.forEach(f => f()) }
  }).catch(() => {}).finally(() => { at = Date.now(); busy = null })
}
export function useDeckMap() {
  useEffect(load, [])
  return useSyncExternalStore(subscribe, () => decks)
}
// {src, own}: own = a carta inteira com moldura (arte própria), que se enquadra na ilustração
export function coverSrc(d, c) {
  if (coverImgOf(d)) return { src: coverImgOf(d), own: false }
  if (!c) return null
  return d?.art?.[c.n] ? { src: d.art[c.n], own: true } : { src: img(c, 'art_crop', false, d?.prints?.[c.n]?.id), own: false }
}
export function DeckArt({ data, cover, id = null, deck = null, empty = null }) {  // cover: nome da carta; id: deck meu (null = do meta)
  const map = useDeckMap(), x = coverSrc(deck || (id && map.get(id)) || null, cover && data.byName.get(cover))
  if (!x) return empty
  return x.own ? <span className="deck-own"><img src={x.src} alt="" loading="lazy" /></span> : <img src={x.src} alt="" loading="lazy" />
}
