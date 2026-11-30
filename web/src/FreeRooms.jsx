// Mesa livre no separador Online: criar a sala (ou jogar a solo), quem está sentado e se está pronto, e com que deck te
// sentas — os teus, um que quem aloja empresta, um do meta ou uma lista colada/um link (fica guardado como deck teu).
import { Fragment, useEffect, useRef, useState } from 'react'
import { FORMAT } from './formats.js'
import { img, coverOf, coverImgOf, colorsOf } from './data.js'
import { parseList } from './deck.js'
import { Mana } from './ui.jsx'
import ProfileImport from './ProfileImport.jsx'
import { tx } from './i18n.js'
import { GameTime, useGameTime, timeBody } from './gametime.jsx'
import { BringMine } from './FriendRoom.jsx'
import { AvFace, PAv } from './avatar.jsx'

async function j(url, opts) {
  const r = await fetch(url, opts)
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.erro || `HTTP ${r.status}`)
  return d
}
const post = (url, body) => j(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
const META_FMT = ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'premodern']  // como o META_PATH do servidor

// a capa de um deck (imagem própria ou a carta da capa), como nos mosaicos do Jogar contra o Forge
export function DeckArt({ d, data }) {
  const c = d && !coverImgOf(d) && coverOf(d, data), src = coverImgOf(d) || (c ? img(c, 'art_crop', false, d.art?.[c.n] || d.prints?.[c.n]?.id) : null)
  return <span className="pv-art">{src ? <img src={src} alt="" loading="lazy" /> : <i>✦</i>}</span>
}

// mosaicos de decks com a capa, o formato e as cores, e pesquisa; kinds = separadores [[k, rótulo, (d) => pertence]]
export function DeckTiles({ decks, value, onPick, data, kinds = null, empty }) {
  const [q, setQ] = useState(''), [src, setSrc] = useState(kinds?.[0]?.[0])
  const n = q.trim().toLowerCase(), inTab = d => !kinds || kinds.find(k => k[0] === src)?.[2](d)
  if (!decks) return <p className="muted small">{tx('a carregar…')}</p>
  const shown = decks.filter(d => inTab(d) && (!n || d.name.toLowerCase().includes(n) || (FORMAT[d.format]?.name || '').toLowerCase().includes(n)))
  return (
    <div className="ml-decks">
      {(kinds?.length > 1 || decks.length > 6) && <div className="pv-bar">
        {kinds?.length > 1 && <span className="seg">{kinds.map(([k, l, f]) => <button key={k} type="button" className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>{l} <b>{decks.filter(f).length}</b></button>)}</span>}
        {decks.length > 6 && <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Procurar deck…')} aria-label={tx('Procurar deck')} />}
      </div>}
      <div className="pv-grid ml-grid">{shown.map(d => { const cols = d.main ? colorsOf(d, data) : []; return (
        <button key={d.id} type="button" className={`pv-tile ${value === d.id ? 'on' : ''}`} onClick={() => onPick(d.id)} title={d.name} aria-pressed={value === d.id}>
          <DeckArt d={d} data={data} />
          <span className="pv-t"><b>{d.name}</b><span className="small muted">{d.tag ? `${d.tag} · ` : ''}{FORMAT[d.format]?.name || d.format || tx('qualquer formato')} {cols.length > 0 && <Mana cost={cols.map(x => `{${x}}`).join('')} />}</span></span>
        </button>) })}
        {!shown.length && <p className="muted small">{n ? tx('Nenhum deck com «{q}».', { q }) : empty || tx('Nenhum deck aqui.')}</p>}
      </div>
    </div>
  )
}
const MINE = [['meu', tx('🧙 Meus'), d => !d.community], ['com', tx('🌐 Comunidade'), d => !!d.community]]

// ---------- criar: mesa a solo e sala da mesa livre ----------
export function NewSolo({ data, deckId, openTable }) {
  const [decks, setDecks] = useState(null), [deck, setDeck] = useState(deckId || ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { j('/api/decks').then(ds => { const ok = ds.filter(d => !d.friend); setDecks(ok); setDeck(v => (ok.some(d => d.id === v) ? v : ok[0]?.id || '')) }).catch(e => setErr(e.message)) }, [])
  const go = async () => { setBusy(true); setErr(''); try { openTable((await post('/api/freetables', { deck })).id) } catch (e) { setErr(e.message); setBusy(false) } }
  const dk = decks?.find(d => d.id === deck)
  return (
    <section className="card on-form solo">
      <div className="on-form-deck"><h4>{tx('O teu deck')}</h4><DeckTiles decks={decks} value={deck} onPick={setDeck} data={data} kinds={MINE} /></div>
      <div className="on-form-go">
        <p className="on-sum">🃏 <b>{tx('Mesa livre a solo')}</b>{dk ? <> · {dk.name}</> : ''}</p>
        {err && <p className="small bad-t">{err}</p>}
        <button className="primary on-big" onClick={go} disabled={!deck || busy}>{busy ? tx('A abrir a mesa…') : `▶ ${tx('Abrir a mesa a solo')}`}</button>
      </div>
    </section>
  )
}

// mesa livre: nome, regras (livre ou estrita), quantos lugares (ou Two-Headed Giant) e o teu deck; o resumo e «Abrir a sala»
const Opt = ({ on, set, b, s }) => <button type="button" role="radio" aria-checked={on} className={`on-opt ${on ? 'on' : ''}`} onClick={set}><b>{b}</b><small>{s}</small></button>
export function NewFreeRoom({ data, deckId, onRoom, all }) {  // all: os decks todos (um convidado no browser: os dele vêm marcados com `friend`)
  const [decks, setDecks] = useState(null), [name, setName] = useState(tx('Mesa livre')), [max, setMax] = useState(2), [strict, setStrict] = useState(false), [giant, setGiant] = useState(false), [deck, setDeck] = useState(deckId || ''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { j('/api/decks').then(ds => { const mine = all ? ds : ds.filter(d => !d.friend); setDecks(mine); setDeck(v => (mine.some(d => d.id === v) ? v : mine[0]?.id || '')) }).catch(e => setErr(e.message)) }, [all])
  const go = async () => { setBusy(true); setErr(''); try { const r = await post('/api/rooms', { type: 'livre', name, max: giant ? 4 : max, strict, giant, ...timeBody(), players: [{ src: 'meus', ref: deck }] }); onRoom(r.id) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  const dk = decks?.find(d => d.id === deck), n = giant ? 4 : max, { afk } = useGameTime()
  return (
    <section className="card on-form">
      <div className="on-form-set">
        <label className="on-field"><span>{tx('Nome da sala')}</span><input value={name} onChange={e => setName(e.target.value)} maxLength={80} /></label>
        <div className="on-field"><span>{tx('Regras')}</span>
          <div className="on-opts" role="radiogroup" aria-label={tx('Regras')}>
            <Opt on={!strict} set={() => setStrict(false)} b={`🃏 ${tx('Livre')}`} s={tx('Sem regras automáticas: cada um mexe nas suas cartas, como numa mesa a sério.')} />
            <Opt on={strict} set={() => setStrict(true)} b={`⚖ ${tx('Estrita')}`} s={tx('O Forge faz cumprir as regras e cada um joga no seu ecrã.')} />
          </div>
          {strict && <p className="small nr-strict">⚖ {tx('Mesa estrita: com todas as regras do Forge (mana, pilha, combate, alvos), cada um no seu ecrã — 1 contra 1, todos contra todos a 3–4 ou Two-Headed Giant. Num deck de Commander o comandante entra no deck. Quem não decidir durante {n} minutos perde o jogo.', { n: afk })}</p>}
          {strict && <GameTime bots={false} online />}
        </div>
        <div className="on-field" role="group" aria-label={tx('Jogadores')}><span>{tx('Jogadores')}</span>
          <div className="seg on-seg">{[2, 3, 4].map(k => <button key={k} type="button" className={n === k ? 'on' : ''} aria-pressed={n === k} disabled={giant} onClick={() => setMax(k)}>{k}</button>)}</div>
          <label className="on-switch"><input type="checkbox" role="switch" checked={giant} onChange={e => setGiant(e.target.checked)} />
            <span><b>2 × 2 {tx('Two-Headed Giant')}</b><small>{tx('Duas equipas de dois: vida 30 e veneno partilhados, cada equipa joga o turno junta')}</small></span></label>
        </div>
      </div>
      <div className="on-form-deck"><h4>{tx('O teu deck')}</h4><DeckTiles decks={decks} value={deck} onPick={setDeck} data={data} kinds={MINE} /></div>
      <div className="on-form-go">
        <p className="on-sum">{strict ? '⚖' : '🃏'} <b>{strict ? tx('Mesa estrita') : tx('Mesa livre')}</b> · {giant ? `2 × 2 ${tx('Two-Headed Giant')}` : tx('{n} jogadores', { n })}{dk ? <> · {dk.name}</> : ''}</p>
        {!strict && <p className="small muted">{tx('Sem bots e sem regras automáticas: o servidor só guarda a mesa e esconde as mãos e as bibliotecas. Num deck de Commander, o comandante fica na zona de comando e a vida começa em 40. Na sala podes emprestar decks a quem não tiver.')}</p>}
        {err && <p className="small bad-t">{err}</p>}
        <button className="primary on-big" onClick={go} disabled={!deck || busy}>{busy ? tx('A abrir…') : `🚪 ${tx('Abrir a sala')}`}</button>
      </div>
    </section>
  )
}

// ---------- quem está sentado (e pronto) ----------
const hue = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
const SRC_L = { lend: tx('emprestado'), meta: tx('do meta') }
export function Seats({ r, guest, act }) {
  const team = k => r.giant && <em className="on-team">{tx('Equipa {n}', { n: k < 2 ? 1 : 2 })}</em>  // 2HG: 1.º+2.º contra 3.º+4.º
  return (
    <div className={`ml-seats on-seats ${r.giant ? 'giant' : ''}`}>{r.players.map((p, k) => { const nm = p.by || tx('Anfitrião'); return (
      <span key={`${p.by}|${p.ref}|${k}`} className={`ml-seat ${p.mine ? 'mine' : ''} ${p.ready ? 'ready' : ''}`}><i style={{ '--h': hue(nm) }}><AvFace av={p.av} name={nm} /></i>
        <span><b>{nm}{p.mine ? ` (${tx('tu')})` : ''}</b><small>{p.name}{SRC_L[p.src] ? ` · ${SRC_L[p.src]}` : ''}</small>{team(k)}</span>
        <em className="ml-rd" title={p.ready ? tx('Pronto') : tx('Ainda não está pronto')}>{p.ready ? `✓ ${tx('Pronto')}` : '…'}</em>
        {(!guest || p.mine) && r.status === 'open' && <button className="link small" onClick={() => act(r.id, 'leave', { ref: p.ref })} title={tx('Sair deste lugar')} aria-label={tx('Sair deste lugar')}>✕</button>}</span>) })}
      {r.status === 'open' && Array.from({ length: Math.max(0, r.max - r.players.length) }).map((_, k) => <span key={`v${k}`} className="ml-seat empty"><i>?</i><span><b>{tx('lugar livre')}</b><small>{k < r.min - r.players.length ? tx('falta para começar') : tx('opcional')}</small>{team(r.players.length + k)}</span></span>)}
    </div>
  )
}

// ---------- quem aloja: emprestar decks a quem não tem ----------
export function LendPanel({ r, data, act }) {
  const [open, setOpen] = useState(false), [decks, setDecks] = useState(null)
  useEffect(() => { if (open && !decks) j('/api/decks').then(ds => setDecks(ds.filter(d => !d.friend))).catch(() => setDecks([])) }, [open, decks])
  const lent = new Set((r.lend || []).map(d => d.id))
  return (
    <div className="ml-lend">
      <span className="small">🤝 {tx('Decks emprestados a quem se sentar:')} {(r.lend || []).length ? (r.lend || []).map(d => <span key={d.id} className="chip">{d.name} <button className="link small" onClick={() => act(r.id, 'lend', { deck: d.id, on: false })} aria-label={tx('Deixar de emprestar')}>✕</button></span>) : <span className="muted">{tx('nenhum')}</span>}</span>
      <button className="link small" onClick={() => setOpen(v => !v)}>{open ? tx('fechar') : `＋ ${tx('Emprestar um deck')}`}</button>
      {open && <DeckTiles decks={decks} value={null} onPick={id => act(r.id, 'lend', { deck: id, on: !lent.has(id) })} data={data} kinds={MINE} />}
    </div>
  )
}

// ---------- com que deck te sentas ----------
// separadores: os teus (se tiveres), os emprestados nesta mesa, um deck do meta (qualquer formato) e colar uma lista ou um
// link (fica guardado como deck teu). Um convidado novo, sem decks, começa nos emprestados ou no meta.
export function JoinPanel({ r, data, decks, guest, busy, onJoin, reload }) {
  const lend = (r.lend || []).map(d => ({ ...d, tag: tx('emprestado') }))
  const tabs = [(decks.length || guest) && 'meus', lend.length && 'lend', 'meta', 'colar', 'varios'].filter(Boolean)
  const [tab, setTab] = useState(decks.length ? tabs[0] : lend.length ? 'lend' : 'meta'), [pick, setPick] = useState(null), [fmt, setFmt] = useState('modern'), [meta, setMeta] = useState(null)
  const [text, setText] = useState(''), [url, setUrl] = useState(''), [name, setName] = useState(''), [err, setErr] = useState(''), [work, setWork] = useState(false)
  useEffect(() => { let on = true; if (tab === 'meta') { setMeta(null); j(`/api/sim/opponents?format=${fmt}`).then(l => { if (on) setMeta(l.map(o => ({ id: o.id, name: o.name, format: fmt, tag: o.share ? `${Math.round(o.share * 100)}%` : tx('meta') }))) }).catch(() => { if (on) setMeta([]) }) } return () => { on = false } }, [tab, fmt])
  const L = { meus: tx('🧙 Os meus'), lend: tx('🤝 Emprestados ({n})', { n: lend.length }), meta: tx('📊 Do meta'), colar: tx('📋 Colar lista ou link'), varios: tx('📚 Trazer vários decks') }
  const save = async () => {  // lista colada (ou lida de um link) -> deck teu, e senta-te com ele
    setWork(true); setErr('')
    try {
      let t = text, info = null
      if (url.trim()) { info = await j(`/api/import?url=${encodeURIComponent(url.trim())}`); t = info.text }
      const p = parseList(t || '', data), n = Object.values(p.main).reduce((a, b) => a + b, 0)
      if (n < 20) throw new Error(tx('A lista tem só {n} cartas reconhecidas. Cola uma lista com «4 Lightning Bolt» por linha (ou um link do Moxfield, Archidekt…).', { n }))
      const d = await post('/api/decks', { name: name.trim() || info?.name || tx('Deck colado'), format: info?.format || 'casual', main: p.main, side: p.side, commanders: p.commanders, ...(info && { source: url.trim() }) })
      await reload?.()
      onJoin({ deck: d.id })
    } catch (e) { setErr(e.message) } finally { setWork(false) }
  }
  const src = tab === 'lend' ? 'lend' : tab === 'meta' ? 'meta' : 'meus', full = r.players.length >= r.max
  return (
    <div className="ml-join">
      <h4 className="ml-h4">{tx('Escolhe o deck com que te sentas')}</h4>
      <span className="seg ml-tabs">{tabs.map(k => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setPick(null) }}>{L[k]}</button>)}</span>
      {tab === 'meus' && (decks.length ? <DeckTiles decks={decks} value={pick} onPick={setPick} data={data} kinds={guest ? null : MINE} />
        : <div className="ml-nodeck"><p>🃏 {tx('Ainda não tens decks neste Grimório. Traz os teus (da tua app, de um ficheiro ou de uma lista) ou senta-te com um emprestado ou do meta.')}</p><BringMine data={data} onDone={reload} /></div>)}
      {tab === 'lend' && <DeckTiles decks={lend} value={pick} onPick={setPick} data={data} />}
      {tab === 'meta' && <>
        <span className="seg small">{META_FMT.map(f => <button key={f} type="button" className={fmt === f ? 'on' : ''} onClick={() => { setFmt(f); setPick(null) }}>{FORMAT[f]?.name || f}</button>)}</span>
        <DeckTiles decks={meta} value={pick} onPick={setPick} data={data} empty={tx('Sem decks do meta neste formato.')} />
      </>}
      {tab === 'varios' && <div className="ml-paste"><p className="small muted">{tx('Traz a tua biblioteca: o link do teu perfil (Archidekt, Moxfield…) ou vários links de decks. Ficam guardados como decks teus e depois escolhes com qual te sentas.')}</p>
        <ProfileImport data={data} say={() => {}} onDone={() => reload?.()} /></div>}
      {tab === 'varios' || (tab === 'meus' && !decks.length) ? null : tab === 'colar' ? <div className="ml-paste">
        <input value={url} onChange={e => setUrl(e.target.value)} placeholder={tx('Link do deck (Moxfield, Archidekt, MTGGoldfish…)')} aria-label={tx('Link do deck')} />
        <textarea rows={6} value={text} onChange={e => setText(e.target.value)} placeholder={tx('…ou cola a lista: «4 Lightning Bolt» por linha')} aria-label={tx('Lista do deck')} disabled={!!url.trim()} />
        <input value={name} onChange={e => setName(e.target.value)} placeholder={tx('Nome do deck (opcional)')} maxLength={80} aria-label={tx('Nome do deck')} />
        {err && <p className="small bad-t">{err}</p>}
        <div className="row-btns"><button className="primary" onClick={save} disabled={work || busy || full || !(text.trim() || url.trim())}>{work ? tx('A ler o deck…') : `🪑 ${tx('Guardar e sentar-me')}`}</button></div>
      </div> : <div className="row-btns">
        <button className="primary" onClick={() => onJoin({ deck: pick, src })} disabled={!pick || busy || full}>{busy ? tx('A sentar…') : full ? tx('A mesa está cheia') : tx('🪑 Sentar-me com este deck')}</button></div>}
    </div>
  )
}

// ---------- torneio de mesa livre / misto: as partidas que esperam por pessoas ----------
// mesa livre (🃏): os dois donos carregam em «Pronto» e a mesa abre; Forge Play (🎮, só no misto): a pessoa joga contra o
// bot do outro deck (na fila do servidor se não houver lugar). Quem aloja marca resultados e, no misto, dá partidas ao bot.
export function FreeMatches({ t, openTable, nameOf, onChange, playMine, thumb, label }) {  // thumb(i): a capa do deck i; label(m): «Ronda 2», «Meias-finais»…
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), seen = useRef({})
  const host = t.you === 'host', P = t.players || []
  const owner = i => P[i]?.by || 'host', who = i => (owner(i) === 'host' ? tx('Anfitrião') : P[i]?.fr || tx('Amigo'))
  const human = i => (t.free || P[i]?.ctl ? owner(i) : null)  // quem joga o deck i (null = o bot)
  const ms = (t.matches || []).filter(m => m.st === 'ready' && m.p.length >= 2 && (m.how ? m.how !== 'forge' : true))
  useEffect(() => {  // a mesa da minha partida abriu e eu estava pronto: vai lá
    for (const m of ms) {
      if (m.table && !seen.current[m.table] && m.p.some(i => owner(i) === t.you) && (m.rdy || []).includes(t.you) && seen.current[m.id] !== undefined) openTable(m.table)
      seen.current[m.id] = m.table || null
      if (m.table) seen.current[m.table] = true
    }
  })
  const act = async (m, a, body = {}) => {
    setBusy(`${m.id}:${a}`); setErr('')
    try { const r = await post(`/api/tournaments/${t.id}/${a}`, { mid: m.id, ...body }); onChange?.(); if ((a === 'open' || a === 'ready') && r.match?.table) openTable(r.match.table) } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  const go = async m => { setBusy(`${m.id}:play`); try { await playMine(m.id) } finally { setBusy('') } }
  if (t.status !== 'running') return null
  const turn = ms.find(m => m.how === 'play' && m.p.some(i => human(i) === t.you) && !m.want)  // «É a tua vez» (Forge Play)
  const nm = o => (o === 'host' ? tx('Anfitrião') : P.find(p => p.by === o)?.fr || tx('Amigo'))
  // as minhas primeiro; depois as que já têm mesa aberta
  const mineOf = m => m.p.some(i => (m.how === 'play' ? human(i) : owner(i)) === t.you)
  const list = [...ms].sort((a, b) => mineOf(b) - mineOf(a) || !!b.table - !!a.table)
  // a minha partida à mesa livre: a mesa já abriu (vai lá) ou falta o meu «Pronto»
  const myT = ms.find(m => m.how !== 'play' && m.table && m.p.some(i => owner(i) === t.you))
  const myR = !myT && ms.find(m => m.how !== 'play' && !m.table && m.p.some(i => owner(i) === t.you) && !(m.rdy || []).includes(t.you))
  return (
    <section className="card ml-fm lv-fm">
      <div className="lv-fm-h"><h3>{t.misto ? `🎮 ${tx('Partidas com pessoas')}` : `🃏 ${tx('Partidas à mesa livre')}`} <span className="lv-count">{ms.length}</span></h3>
        <details className="on-more"><summary>ⓘ {tx('Como funciona')}</summary><p className="small muted">{t.misto ? tx('Pessoa contra bot joga-se no Forge Play (com as regras do Forge); pessoas entre si numa mesa livre: quando os dois carregam em «Pronto», a mesa abre. Bot contra bot joga-se sozinho no Forge.') : tx('Cada partida joga-se numa mesa livre entre os donos dos decks. Quando os dois carregam em «Pronto», a mesa abre. Desistir = perder; o resultado também se pode combinar na mesa ou ser marcado por quem aloja.')}</p></details></div>
      {turn && <div className="lv-cta"><span>🎮 <b>{turn.play ? tx('O teu jogo contra {o} está a decorrer', { o: nameOf(turn.p.find(i => !human(i))) }) : tx('É a tua vez: jogo {g} contra {o}', { g: turn.g.length + 1, o: nameOf(turn.p.find(i => !human(i))) })}</b></span><button className="primary" disabled={!!busy} onClick={() => go(turn)}>{turn.play ? tx('▶ Voltar à mesa') : tx('▶ Jogar no Forge Play')}</button></div>}
      {!turn && myT && <div className="lv-cta"><span>🃏 <b>{tx('A tua mesa está aberta: {a} contra {b}', { a: nameOf(myT.p[0]), b: nameOf(myT.p[1]) })}</b></span><button className="primary" onClick={() => openTable(myT.table)}>🃏 {tx('Ir para a mesa')}</button></div>}
      {!turn && myR && <div className="lv-cta"><span>✋ <b>{tx('A tua partida está à tua espera: {a} contra {b}', { a: nameOf(myR.p[0]), b: nameOf(myR.p[1]) })}</b></span><button className="primary" disabled={!!busy} onClick={() => act(myR, 'ready', { on: true })}>{tx('✋ Estou pronto')}</button></div>}
      {err && <p className="small bad-t">{err}</p>}
      {!ms.length && <p className="muted small">{tx('Nenhuma partida à espera agora.')}</p>}
      <div className="lv-fm-list">{list.map(m => {
        const fp = m.how === 'play', mine = mineOf(m), owners = [...new Set(m.p.map(fp ? human : owner).filter(Boolean))], ready = m.rdy || [], meReady = ready.includes(t.you)
        const waitFor = owners.filter(o => !ready.includes(o))
        const state = m.table ? 'open' : fp ? (m.play ? 'play' : m.want ? 'queue' : 'wait') : waitFor.length ? 'wait' : 'open'
        return (
          <article key={m.id} className={`lv-fm-m ${mine ? 'mine' : ''} st-${state}`}>
            <header className="lv-fm-mh">{t.misto && <span className={`how-chip how-${m.how}`} title={fp ? tx('Pessoa contra bot: joga-se no Forge Play, com as regras do Forge') : tx('Pessoas entre si: joga-se numa mesa livre')}>{fp ? '🎮 Forge Play' : `🃏 ${tx('mesa livre')}`}</span>}
              {label && <span className="muted small">{label(m)}</span>}
              <span className="muted small">{t.bo > 1 ? tx('jogo {g} · melhor de {bo} ({a}–{b})', { g: m.g.length + 1, bo: t.bo, a: m.w?.[0] ?? 0, b: m.w?.[1] ?? 0 }) : tx('jogo único')}</span></header>
            <div className="lv-fm-sides">{m.p.map((i, k) => {
              const o = fp ? human(i) : owner(i), rd = o && (ready.includes(o) || !!m.table)
              return <Fragment key={i}>{k > 0 && <i className="lv-vs lv-fm-vs">vs</i>}<div className={`lv-fm-side ${o === t.you ? 'me' : ''}`}>
                {thumb?.(i)}<span className="lv-fm-who"><b title={nameOf(i)}>{nameOf(i)}</b><small className="muted">{fp && !human(i) ? `🤖 ${tx('bot')}` : <>{t.pav?.[i] && <PAv av={t.pav[i]} name={who(i)} who={owner(i)} size={18} />} {who(i)}</>}</small></span>
                {!fp && o && <em className={`lv-rd ${rd ? 'ok' : ''}`} title={rd ? tx('Pronto') : tx('À espera de {p}', { p: nm(o) })}>{rd ? '✓' : '…'}</em>}</div></Fragment>
            })}</div>
            <p className="small lv-fm-st">{fp ? (m.play ? `▶ ${tx('A jogar no Forge Play: {p}', { p: nm(m.by) })}` : m.want ? `⏳ ${tx('Na fila do Forge: abre quando houver lugar no servidor (cada jogo do Forge Play ocupa ~1 GB).')}` : `… ${tx('À espera de {p}', { p: nm(owners[0]) })}`)
              : m.table ? `🃏 ${tx('A mesa está aberta')}` : waitFor.length ? `… ${tx('À espera de {p}', { p: waitFor.map(nm).join(', ') })}` : ''}</p>
            <div className="row-btns lv-fm-act">
              {fp ? mine && <button className="primary" disabled={!!busy || (!!m.want && !m.play)} onClick={() => go(m)}>{m.play ? tx('▶ Voltar à mesa') : m.want ? `⏳ ${tx('Na fila do Forge…')}` : tx('▶ Jogar no Forge Play')}</button>
                : m.table ? (mine || host) && <button className="primary" onClick={() => openTable(m.table)}>🃏 {tx('Ir para a mesa')}</button>
                  : mine && <button className={meReady ? 'on ml-ready' : 'primary ml-ready'} disabled={!!busy} onClick={() => act(m, 'ready', { on: !meReady })}>{meReady ? tx('✓ Pronto (à espera do outro)') : tx('✋ Estou pronto')}</button>}
              {host && !fp && !m.table && <button className="small" disabled={!!busy} onClick={() => act(m, 'open')}>{tx('Abrir a mesa já')}</button>}
              {host && t.misto && <button className="small" disabled={!!busy} onClick={() => act(m, 'bot')} title={tx('Os jogos que faltam desta partida jogam-nos os bots do Forge (ex.: alguém teve de sair).')}>🤖 {tx('Dar ao bot')}</button>}
            </div>
            {host && <details className="lv-fm-res"><summary className="small">{tx('Marcar o jogo:')}</summary><span className="row-btns">{m.p.map(i => <button key={i} className="small" disabled={!!busy} onClick={() => act(m, 'result', { w: i })}>🏆 {nameOf(i)}</button>)}<button className="small" disabled={!!busy} onClick={() => act(m, 'result', { w: null })}>{tx('empate')}</button></span></details>}
            {!fp && mine && owners.length === 1 && !m.table && <p className="small muted">{tx('Os dois decks são teus: abre a mesa e joga os dois lados (troca de lugar na mesa), ou marca o resultado.')}</p>}
          </article>
        )
      })}</div>
    </section>
  )
}
