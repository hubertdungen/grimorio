// Tempo dos jogos: o limite de cada jogo entre bots (Laboratório e torneios), o que acontece quando acaba, e quanto tempo
// uma pessoa tem para decidir na mesa estrita (Online). Uma escolha só, guardada neste browser e igual em todos os
// sítios onde aparece; cada torneio ou sala fica com a do momento em que foi criado.
import { useSyncExternalStore } from 'react'
import { tx } from './i18n.js'

const K = 'grimorio.gametime', D = { clock: 0, onTime: 'auto', afk: 5 }  // minutos; clock 0 = automático
const subs = new Set()
let cur = (() => { try { return { ...D, ...JSON.parse(localStorage.getItem(K) || '{}') } } catch { return D } })()
const save = p => { cur = { ...cur, ...p }; try { localStorage.setItem(K, JSON.stringify(cur)) } catch { /* sem armazenamento */ } subs.forEach(f => f()) }
export const useGameTime = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => cur)

// o que vai no pedido: torneio ou sala, e um jogo do Laboratório (auto = os segundos automáticos desse jogo)
export const timeBody = () => ({ ...(cur.clock && { clock: cur.clock * 60 }), ...(cur.onTime !== 'auto' && { on_time: cur.onTime }), afk: cur.afk * 60 })
export const simTime = auto => ({ clock: cur.clock ? cur.clock * 60 : auto, ...(cur.clock && { clock_exact: true }), ...(cur.onTime !== 'auto' && { on_time: cur.onTime }) })

const CLOCKS = [5, 10, 15, 25, 40, 60, 90, 180], AFKS = [1, 2, 3, 5, 10, 15, 30, 60]
const minL = m => (m === 180 ? tx('Sem limite (pára às 3 h)') : tx('{n} min', { n: m }))
const onL = () => ({ auto: tx('Automático'), draw: tx('Conta como empate'), life: tx('Ganha quem tem mais vida'), redo: tx('Não conta e repete-se') })
export const clockL = secs => minL(Math.round(secs / 60))
export const onTimeL = r => (r === 'auto' ? tx('Mesas de 3–4 repetem o jogo; a dois conta como empate.') : onL()[r] || '')

export function GameTime({ bots = true, online = false }) {
  const t = useGameTime()
  return <div className="gtime">
    {bots && <>
      <label><span>{tx('Tempo máximo por jogo')}</span><select value={t.clock} onChange={e => save({ clock: +e.target.value })}>
        <option value={0}>{tx('Automático')}</option>{CLOCKS.map(m => <option key={m} value={m}>{minL(m)}</option>)}</select>
        {!t.clock && <small>{tx('A dois 5 min (Commander 10); mesas de 3–4, 15 min (Commander 25).')}</small>}</label>
      <label><span>{tx('Quando o tempo acaba')}</span><select value={t.onTime} onChange={e => save({ onTime: e.target.value })}>{Object.entries(onL()).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {t.onTime === 'auto' && <small>{tx('Mesas de 3–4 repetem o jogo; a dois conta como empate.')}</small>}</label>
    </>}
    {online && <label><span>{tx('Online (mesa estrita): tempo para decidir')}</span><select value={t.afk} onChange={e => save({ afk: +e.target.value })}>{AFKS.map(m => <option key={m} value={m}>{tx('{n} min', { n: m })}</option>)}</select></label>}
  </div>
}

// porque acabou um jogo sem vencedor: {t: título, why: o que se passou, places: os lugares valem} ou null (empate normal).
// Nos guardados antes desta versão só há «crashed»: com a duração igual a um dos limites de então, foi o tempo.
export function endWhy(game) {
  if (!game || (!game.time && !game.crashed)) return null
  const s = Math.round((game.ms || 0) / 1000), old = [300, 600, 900, 1500, 1800].find(x => Math.abs(x - s) <= 3)
  const tm = game.time || (old ? { secs: old, rule: 'redo' } : null)
  if (!tm) return { t: tx('Jogo interrompido'), why: tx('O Forge falhou a meio do jogo. Não conta: num torneio, repete-se.') }
  const m = { m: clockL(tm.secs) }
  return { t: tx('⏱ Acabou o tempo ({m})', m), places: tm.rule === 'life',
    why: tm.rule === 'redo' ? tx('O jogo chegou ao limite sem vencedor. Não conta: num torneio, repete-se.') : tm.rule === 'life' && game.winner !== 'draw' ? tx('Ganhou quem tinha mais vida.') : tx('O jogo chegou ao limite sem vencedor e conta como empate.') }
}
