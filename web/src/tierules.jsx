// Regras de um torneio que mexem no resultado: a condição de vitória de uma partida empatada, a vida inicial (casual) e o
// tempo (gametime.jsx), num bloco dobrável. Igual às contas do servidor (tournament.TIES/TIE_W/life_weight, sim.LIVES).
import { useSyncExternalStore } from 'react'
import { GameTime, useGameTime, clockL } from './gametime.jsx'
import { tx } from './i18n.js'

export const TIES = {
  draw: ['🤝', tx('Empate normal'), tx('Fica empatada (1 ponto a cada). A eliminar joga-se mais e, no fim, passa o melhor seed.')],
  pts: ['★', tx('Por pontos'), tx('Soma o progresso rumo à vitória dos jogos, a mesma conta das estrelas vermelhas.')],
  life: ['♥', tx('Por vida'), tx('Soma a vida com que cada um acabou os jogos; ganha quem tem mais.')],
  clock: ['⏱', tx('Contra-relógio'), tx('Ganha quem venceu um jogo em menos turnos. Em Bo3, quem responde tem de vencer mais depressa; senão perde a partida.')],
  all: ['⚖', tx('Tudo junto'), tx('Pontos, vida e contra-relógio: ganha quem vencer mais critérios.')],
  extra: ['⚔', tx('Prolongamento'), tx('Até 2 jogos a mais; o primeiro a desempatar ganha.')],
  seed: ['🏅', tx('Melhor seed'), tx('Passa quem tem o melhor seed (o lugar na lista).')],
}
const TIE_W = { all: 50, pts: 40, life: 30, clock: 30 }  // % com que a decisão puxa o resultado nos ratings
const LIVES = [20, 30, 40, 50]
const BASE = { commander: 40, predh: 40, paupercommander: 30, brawl: 25, standardbrawl: 25 }
export const lifePct = (life, fmt) => (life ? Math.round(100 * Math.max(0.55, 1 - (0.15 * Math.abs(life - (BASE[fmt] || 20))) / 10)) : 100)
export const tieL = r => (TIES[r] ? `${TIES[r][0]} ${TIES[r][1]}` : '')
// o valor de cada lado numa partida decidida pela condição de vitória: «♥ 24–10»
export const mmss = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
// o turno em que um jogo acabou: no Two-Headed Giant o Forge conta os das duas equipas seguidos (como tournament.fastest)
export const turnOf = (x, table) => (table === '2hg' ? Math.ceil(x.t / 2) : x.t)
export const turnL = t => tx('turno {t}', { t })
export const tieChip = t => `${TIES[t.r]?.[0] || ''} ${t.v.map(v => (t.u === 'ms' ? mmss(v) : t.r === 'pts' ? `${Math.round(v * 100)}%` : v >= 1e6 ? '∞' : v)).join('–')}`
export const tieOk = (tie, type, bo) => tie !== 'draw' && type !== 'mesas' && !(tie === 'clock' && bo === 1)
// rei da colina: voltas (em cada uma todos da fila desafiam uma vez); automático: menos voltas com mais decks
export const loopsOf = (loops, n) => loops || (n <= 8 ? 3 : n <= 16 ? 2 : 1)

const K = 'grimorio.torneio.regras', D = { tie: 'draw', life: 0, loops: 0, open: false, side: true }
const subs = new Set()
let cur = (() => { try { return { ...D, ...JSON.parse(localStorage.getItem(K) || '{}') } } catch { return D } })()
export const setRules = p => { cur = { ...cur, ...p }; try { localStorage.setItem(K, JSON.stringify(cur)) } catch { /* sem armazenamento */ } subs.forEach(f => f()) }
export const useRules = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => cur)
export const rulesBody = ({ type, bo, casual, free, n }) => ({ ...(tieOk(cur.tie, type, bo) && { tie: cur.tie }), ...(casual && !free && cur.life && { life: cur.life }),
  ...(bo > 1 && type !== 'mesas' && !cur.side && { noside: true }), ...(type === 'rei' && { loops: loopsOf(cur.loops, n) }) })

export function MatchRules({ type, bo, casual, fmt, free, online, cmd }) {
  const r = useRules(), t = useGameTime(), tie = tieOk(r.tie, type, bo) ? r.tie : 'draw', life = casual && !free ? r.life : 0, pct = lifePct(life, fmt)
  const sum = [!free && (t.clock ? `⏱ ${clockL(t.clock * 60)}` : `⏱ ${tx('Automático')}`), type !== 'mesas' && tieL(tie), casual && !free && `♥ ${life || tx('das regras')}`, bo > 1 && type !== 'mesas' && !cmd && !r.side && tx('sem sideboard')].filter(Boolean).join(' · ')
  return (
    <details className="tg-rules" open={r.open} onToggle={e => { if (e.currentTarget.open !== r.open) setRules({ open: e.currentTarget.open }) }}>
      <summary><b>⚙ {tx('Regras e tempo')}</b> <span className="muted small">{sum}</span></summary>
      <GameTime bots={!free} online={online} />
      {type !== 'mesas' && <div className="tg-tie"><span className="tg-lab">{tx('Se a partida acabar empatada')}</span>
        <div className="tg-chips" role="radiogroup" aria-label={tx('Se a partida acabar empatada')}>{Object.entries(TIES).map(([k, [ic, l, h]]) => (
          <button key={k} type="button" role="radio" aria-checked={tie === k} className={tie === k ? 'on' : ''} disabled={k === 'clock' && bo === 1} title={k === 'clock' && bo === 1 ? tx('Precisa de mais do que um jogo (Bo2 ou mais).') : h} onClick={() => setRules({ tie: k })}>{ic} {l}</button>))}</div>
        <small className="muted">{TIES[tie][2]}</small></div>}
      {type !== 'mesas' && bo > 1 && !cmd && <label className="chk"><input type="checkbox" checked={r.side} onChange={e => setRules({ side: e.target.checked })} /> {tx('Sideboard entre jogos (bots e pessoas)')}</label>}
      {casual && !free && <div className="tg-tie"><span className="tg-lab">{tx('Vida inicial')}</span>
        <div className="tg-chips" role="radiogroup" aria-label={tx('Vida inicial')}>{[0, ...LIVES].map(v => <button key={v} type="button" role="radio" aria-checked={life === v} className={life === v ? 'on' : ''} onClick={() => setRules({ life: v })}>{v ? `♥ ${v}` : tx('Automática')}</button>)}</div>
        <small className="muted">{tx('Automática: a das regras do formato.')}</small></div>}
      <p className="small muted tg-note">★ {tx('Nas estrelas: cada jogo pesa {p}%', { p: pct })}{TIE_W[tie] ? ` · ${tx('decidir assim puxa o resultado {w}% para quem ganha', { w: TIE_W[tie] })}` : ''} · {tx('um jogo que acaba pelo relógio pesa metade')}</p>
    </details>
  )
}

// fim de uma partida (no último jogo dela): quem a ganhou, porquê e os números de cada critério
const inf = v => (v >= 1e6 ? '∞' : v)
export function MatchEnd({ m, st, names, short = x => x }) {
  const h = m.p.length >> 1, team = k => m.p.slice(k * h, (k + 1) * h).map(i => short(names[i] || '?')).join(' + '), gs = (m.g || []).filter(x => !x.x)
  const of = i => Math.floor(m.p.indexOf(i) / h), win = m.win == null ? null : of(m.win)
  const shared = st.table === '2hg' ? 2 : 1  // Two-Headed Giant: a vida é uma só, os dois lugares trazem-na repetida
  const sum = c => (gs.length && gs.every(x => x[c]) ? [0, 1].map(k => gs.reduce((a, x) => a + x[c][k], 0) / (c === 'l' ? shared : 1)) : null)
  const fast = [0, 1].map(k => Math.min(...gs.filter(x => x.w != null && x.t && of(x.w) === k).map(x => turnOf(x, st.table))))
  const rows = [sum('pr') && ['pts', sum('pr').map(v => `${Math.round(v * 100)}%`), sum('pr')], sum('l') && ['life', sum('l').map(inf), sum('l')],
    fast.some(Number.isFinite) && ['clock', fast.map(v => (Number.isFinite(v) ? turnL(v) : '—')), fast.map(v => -v)]].filter(Boolean)
  const used = m.tie?.r, why = used ? tx('Empatada em jogos: decidida por {r}.', { r: tieL(used) }) : m.tb ? tx('Empatada em jogos: passa o melhor seed.') : win == null ? (st.tie ? tx('Empatada em jogos e também em {r}: empate.', { r: tieL(st.tie) }) : tx('Partida empatada.')) : tx('Ganha por {a}–{b} em jogos.', { a: Math.max(...m.w), b: Math.min(...m.w) })
  return (
    <div className="eb-match">
      <b>{win == null ? `🤝 ${tx('Partida empatada')}` : `🏁 ${tx('{d} ganha a partida', { d: team(win) })}`} <span>{m.w[0]}–{m.w[1]}</span></b>
      <small>{why}</small>
      {(st.tie || used) && rows.length > 0 && <table><thead><tr><th />{[0, 1].map(k => <th key={k} title={team(k)}>{team(k)}</th>)}</tr></thead>
        <tbody>{rows.map(([k, v, n]) => <tr key={k} className={used === k || used === 'all' ? 'use' : ''}><td title={TIES[k][2]}>{TIES[k][0]} {TIES[k][1]}{k === 'clock' ? ` · ${tx('vitória mais rápida')}` : ''}</td>{[0, 1].map(x => <td key={x} className={n[x] > n[1 - x] ? 'best' : ''}>{v[x]}</td>)}</tr>)}
          {used === 'all' && <tr className="use sum"><td>⚖ {tx('Critérios ganhos')}</td>{[0, 1].map(x => <td key={x} className={m.tie.v[x] > m.tie.v[1 - x] ? 'best' : ''}>{m.tie.v[x]}</td>)}</tr>}</tbody></table>}
      {gs.length > 1 && <small className="muted">{gs.map((x, k) => `${tx('J{g}', { g: k + 1 })}: ${x.w == null ? tx('empate') : team(of(x.w))}${x.t ? ` · ${turnL(turnOf(x, st.table))}` : ''}${x.ms ? ` · ${mmss(x.ms)}` : ''}${x.l ? ` · ♥ ${x.l.map(v => inf(v / shared)).join('–')}` : ''}`).join('  |  ')}</small>}
    </div>
  )
}
