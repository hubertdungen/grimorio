import ForgeBrand from './ForgeBrand.jsx'
import Home from './Home.jsx'
import { Icon } from './icons.jsx'
import KwPeek from './KwPeek.jsx'
import Mesa from './Mesa.jsx'
import ProxyDialog, { pxSaved } from './Proxies.jsx'
import UpscaleJobs from './UpJobs.jsx'
import CardScan from './CardScan.jsx'
import Rules from './Rules.jsx'
import { ask, confirmOn, casualAsk } from './confirm.jsx'
import DeckPicker from './DeckPicker.jsx'
import { Suspense, lazy, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { shownPrints, loadData, fmtBit, TYPES, TYPE_LABEL, img, pidOf, importExtras, BASICS, basicList, deckTribe, deckIdentity, fetchThemePrints } from './data.js'
import { artThemes, themePlan, applyTheme } from './themeart.js'
import ThemeArtDialog, { ThemeArtBtn } from './ThemeArt.jsx'
import { TokensBtn } from './DeckTokens.jsx'
import { FORMATS, FORMAT, validate, maxCopies, canBeCommander, fixFormat, swapCommander, subsOf, pairOk } from './formats.js'
import { emptyDeck, count, parseList, exportList, sourceOf, exportFor } from './deck.js'
import { createPortal } from 'react-dom'
import { VOC } from './vocab.js'
import { Logo, Mana, CatHead, FoldAll } from './ui.jsx'
import { GROUP_MODES, useGroupMode, groupCards } from './deckgroup.js'
import { SearchView, SuggestView, MapView, CombosView, AnalysisView, CardModal, AutoBuildDialog, AIDialog, DeckGrid, ArtPicker, BasicBar, useDeckSel, SelBar, deckFit, BadCards, badProps } from './Views.jsx'
import { landProd } from './AnalysisDash.jsx'
import { addNotes, analyse as epicAnalyse, suggest as epicSuggest } from './epic.js'
const EpicDialog = lazy(() => import('./Epic.jsx'))  // ✨ Epificar nomes
import { pushView, setOnView, useBackClose } from './backnav.js'
import { showCardPeek, hideCardPeek, flipCardPeek, peekOpen, pressPeek, useFolded, delayedPeek } from './deckview.js'
import DraftView from './Draft.jsx'
import NewDeckWizard from './Wizard.jsx'
import LabView from './Lab.jsx'
import { useRun } from './labrun.js'
import LiveJob from './LiveJob.jsx'
import LimitedView from './Limited.jsx'
import { lockFsOrientation } from './wakelock.js'
import PlayView from './Play.jsx'
import TournamentView from './Tournament.jsx'
import OnlineView from './Online.jsx'
import RatingsView from './Ratings.jsx'
import { loadGames } from './tests.js'
import { gameEvidence, applySwap } from './swap.js'
import Library from './Library.jsx'
import { similarity } from './DeckCompare.jsx'
import './index.css'
import { tx, LOCALE, LANG } from './i18n.js'
import Settings from './Settings.jsx'
import { ApkBanner, DesktopUpdBanner } from './apkupdate.jsx'
import { WhoPlays, ProfileChip } from './Profiles.jsx'
import { FriendRoomModal, RemoteRoom, BringMine, VOLTA } from './FriendRoom.jsx'
import TavernaView, { RemoteTaverna } from './Taverna.jsx'
import { useTavernaPulse } from './taverna.js'
import { isTouch } from './touch.js'
import { isCompact } from './tablekit.js'
import { useForge, NeedsForge } from './forge.jsx'
import { StorageWizard } from './Storage.jsx'

const TABS = [['pesquisa', tx('Pesquisa')], ['sugestoes', tx('Sugestões')], ['universo', tx('Universo')], ['combos', tx('Combos')], ['analise', tx('Análise')], ['teste', tx('Teste')], ['draft', tx('Draft')]]
const FROM_TAV = window.location.hash === '#taverna'  // veio pelo link da Taverna (taverna.link_page): vai direto à Taverna
const FROM_ROOM = window.location.hash === '#online' || FROM_TAV  // veio pelo link de uma sala (guests.room_link): vai direto ao Online
// #levar[=<link>]: «Sala de um amigo» (o botão do Online e da página inicial, ou grimorio://join pelo launcher/APK)
const levarOf = () => (window.location.hash.startsWith('#levar') ? decodeURIComponent(window.location.hash.slice(7)) : null)
const GUEST_MODES = ['taverna', 'online', 'torneio', 'ratings']  // o que um convidado vê no Coliseu
const SECTIONS = [['construir', tx('Construir')], ['biblioteca', tx('Biblioteca')], ['coliseu', tx('Coliseu')], ['regras', tx('Regras')]]
// os modos do Coliseu e o ícone de cada um (icons.jsx)
const COL_MODES = [['bots', 'bots', tx('Bots a testar')], ['jogar', 'forge', tx('Jogar contra o Forge')], ['torneio', 'torneio', tx('Torneio')], ['draft', 'draft', tx('Draft')], ['taverna', 'taverna', tx('Taverna')], ['online', 'online', tx('Online')], ['ratings', 'ratings', tx('Ratings')]]
const ZONE_L = { main: tx('deck'), side: tx('sideboard'), maybe: tx('maybeboard') }
// Desfazer: só o conteúdo do deck (nome, notas, formato, preferências e sementes ficam de fora)
const CONTENT = ['main', 'side', 'maybe', 'commanders', 'subs', 'signature', 'prints', 'split', 'cover', 'coverImg']
const snapOf = d => Object.fromEntries(CONTENT.map(k => [k, d[k]]))
const norm = v => JSON.stringify(v && typeof v === 'object' && !Object.keys(v).length ? null : v ?? null)
// o que mudou: as cartas com outra quantidade («main:Bolt») e os outros campos; '' = nada
function changed(a, b) {
  const out = []
  for (const k of CONTENT) {
    if (a[k] === b[k]) continue
    if (k === 'main' || k === 'side' || k === 'maybe') {
      const x = a[k] || {}, y = b[k] || {}
      for (const n of new Set([...Object.keys(x), ...Object.keys(y)])) if (x[n] !== y[n]) out.push(`${k}:${n}`)
    } else if (norm(a[k]) !== norm(b[k])) out.push(k)
  }
  return out.join('|')
}
const UndoBtns = ({ act, hist }) => (
  <span className="undo-btns">
    <button onClick={act.undo} disabled={!hist[0]} title={isTouch() ? undefined : tx('Desfazer (Ctrl+Z)')}>↶ {tx('Desfazer')}</button>
    <button onClick={act.redo} disabled={!hist[1]} title={isTouch() ? undefined : tx('Refazer (Ctrl+Shift+Z)')}>↷ {tx('Refazer')}</button>
  </span>
)
// fundo do topo do deck: a ilustração do comandante (ou da capa), desvanecida da direita para baixo-esquerda (index.css
// .deck-tab.hero). Por omissão a arte escolhida (a imagem própria/alter art, ampliada na caixa da ilustração para a
// moldura quase não se ver); src 'edicao': o art_crop da edição (só a ilustração, sem moldura)
const heroProps = (data, deck, src) => {
  const c = data && deck ? data.byName.get(deck.commanders?.[0] || deck.cover || '') : null
  if (!c) return { className: 'view deck-tab' }
  const own = src !== 'edicao' && deck.art?.[c.n], u = own ? (own.startsWith('arts/') ? `/${own}` : own) : img(c, 'art_crop', false, deck.prints?.[c.n]?.id || null)
  return { className: `view deck-tab hero${own ? ' own' : ''}`, style: { '--hero': `url("${u}")` } }
}
const GROUP_L = { Outras: tx('Outras'), Desconhecidas: tx('Desconhecidas') }
const store = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch { /* sem storage */ } } }

async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || `HTTP ${r.status}`)
  return r.json()
}

// «⇄ mover para»: menu próprio (o select nativo ficava ilegível); fecha ao escolher ou ao tocar fora
function MoveMenu({ label, to, onMove }) {
  const ref = useRef(null)
  useEffect(() => {
    const f = e => { if (ref.current?.open && !ref.current.contains(e.target)) ref.current.open = false }
    document.addEventListener('pointerdown', f); return () => document.removeEventListener('pointerdown', f)
  }, [])
  return (
    <details className="mvmenu" ref={ref}>
      <summary className="mv" aria-label={label} title={tx('Mover para…')}>⇄</summary>
      <div className="mvmenu-list" role="menu">{to.map(z => <button key={z} role="menuitem" onClick={() => { ref.current.open = false; onMove(z) }}>→ {ZONE_L[z]}</button>)}</div>
    </details>
  )
}

// básicos: cada cópia nova fica com uma das artes favoritas (Definições › Terrenos básicos) ao acaso, se o deck não
// escolheu a sua; ao tirar, a divisão por artes encolhe para o total
function withBasicArt(d, n, q) {
  if (!q || !BASICS.includes(n) || d.prints?.[n] || d.art?.[n]) return d
  const favs = basicList(n), l = (d.split?.[n] || []).map(x => ({ ...x }))
  if (!favs.length && !l.length) return d  // com uma só favorita também fica no deck (antes só se via neste browser: no telemóvel ou no jogo era outra)
  for (let k = 0; k < q && favs.length; k++) {
    const id = favs[Math.floor(Math.random() * favs.length)].id, e = l.find(x => x.id === id)
    if (e) e.q++; else l.push({ id, q: 1 })
  }
  let over = l.reduce((a, x) => a + x.q, 0) - ((d.main[n] || 0) + (d.side[n] || 0))
  for (let k = l.length - 1; k >= 0 && over > 0; k--) { const t = Math.min(l[k].q, over); l[k].q -= t; over -= t }
  const split = { ...(d.split || {}) }, left = l.filter(x => x.q > 0)
  if (left.length) split[n] = left; else delete split[n]
  return { ...d, split }
}

// o que está a decorrer agora (testes do Laboratório, torneios, Arena): uma barra fina por baixo do cabeçalho, só
// quando há alguma coisa, e cada ficha leva ao visualizador em direto
// o selo da Taverna: mensagens por ler (@ se te mencionaram) ou, sem nada por ler, um ponto verde com amigos ligados
function TvBadge({ b }) {
  if (b.unread > 0) return <b className={`tv-nbadge ${b.at ? 'at' : ''}`} aria-label={tx('{n} mensagens por ler na Taverna', { n: b.unread })}>{b.at ? '@' : ''}{b.unread > 99 ? '99+' : b.unread}</b>
  return b.online > 0 ? <i className="tv-nonline" aria-label={tx('{n} amigos ligados na Taverna', { n: b.online })} title={tx('{n} amigos ligados na Taverna', { n: b.online })} /> : null
}

function LiveBar({ guest, go, data }) {
  const [lab] = useRun('busy'), [labDeck] = useRun('deckName'), [labJob] = useRun('job')
  const [tour, setTour] = useState([]), [arena, setArena] = useState(null), [jobs, setJobs] = useState([]), [watchJob, setWatchJob] = useState(null)
  useEffect(() => {
    let off = false
    const tick = () => {
      if (document.hidden) return  // separador escondido: nada de perguntar ao servidor (volta ao ficar à vista)
      fetch('/api/tournaments?status=running').then(r => (r.ok ? r.json() : [])).then(l => { if (!off) setTour((Array.isArray(l) ? l : []).filter(t => t.status === 'running')) }).catch(() => {})
      if (!guest) fetch('/api/arena').then(r => (r.ok ? r.json() : null)).then(a => { if (!off) setArena(a?.on && a.cur?.a ? a.cur : null) }).catch(() => {})
      if (!guest) fetch('/api/sim/active').then(r => (r.ok ? r.json() : [])).then(l => { if (!off) setJobs(Array.isArray(l) ? l : []) }).catch(() => {})  // testes noutro separador/dispositivo
    }
    tick(); const t = setInterval(tick, 15000)
    document.addEventListener('visibilitychange', tick)
    return () => { off = true; clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [guest])
  const [full, setFull] = useState(false)  // em ecrã inteiro (Coliseu, jogo) a barra sai do caminho
  useEffect(() => {
    const f = () => setFull(!!(document.fullscreenElement || document.webkitFullscreenElement))
    document.addEventListener('fullscreenchange', f); document.addEventListener('webkitfullscreenchange', f)
    return () => { document.removeEventListener('fullscreenchange', f); document.removeEventListener('webkitfullscreenchange', f) }
  }, [])
  const others = jobs.filter(x => x.id !== labJob)  // os deste separador já aparecem como «Laboratório»
  if (full || (!lab && !tour.length && !arena && !others.length)) return null
  return (<>
    <div className="live-bar-pad" aria-hidden="true" />
    <div className="live-bar" role="status">
      <span className="live-dot" aria-hidden="true" />
      {lab && <button onClick={() => go('bots')} title={tx('Ver os testes ao vivo')}>🧪 {tx('Laboratório')} · {labDeck ? `${labDeck} · ` : ''}{lab}</button>}
      {!lab && others.map(x => <button key={x.id} onClick={() => setWatchJob(x)} title={tx('Ver ao vivo (teste lançado noutro separador ou dispositivo)')}>🧪 {tx('Laboratório')} · {x.names?.a} {tx('contra')} {x.names?.b}{x.status === 'queued' ? ` · ${tx('na fila ({p})', { p: x.position || 1 })}` : ''}</button>)}
      {tour.map(t => <button key={t.id} onClick={() => { try { localStorage.setItem('grimorio.torneio', t.id); localStorage.setItem('grimorio.torneio.vista', 'ver') } catch { /* sem armazenamento */ } go('torneio'); dispatchEvent(new CustomEvent('grimorio:tour', { detail: t.id })) }} title={tx('Ver o torneio')}>{/^🏆/.test(t.name || '') ? '' : '🏆 '}{t.name}</button>)}
      {arena && <button onClick={() => go('ratings')} title={tx('Ver a Arena ao vivo')}>⚔ {tx('Arena')} · {arena.a} {tx('contra')} {arena.b} · {arena.wa}–{arena.wb}</button>}
    </div>
    {watchJob && data && <LiveJob data={data} job={watchJob} onClose={() => setWatchJob(null)} />}
  </>)
}

// as cores do deck, em pequeno: o nome da combinação (Azorius, Esper, Abzan…, «5 cores»), a identidade e duas barras —
// os símbolos de mana nos custos (devoção) e as cores que os terrenos fazem (pela identidade do terreno)
const CHUE = { W: '#efe6c4', U: '#3d7fd9', B: '#8a7f96', R: '#e0553a', G: '#3f9d58' }
function ColorStrip({ data, deck, className = '' }) {
  const { ci, name, dev, land } = useMemo(() => {
    const dev = { W: 0, U: 0, B: 0, R: 0, G: 0 }
    for (const [n, q] of [...deck.commanders.map(n => [n, 1]), ...Object.entries(deck.main || {})]) {
      const c = data.byName.get(n)
      if (!c || c.mt === 'Land') continue
      for (const m of (c.mc || '').matchAll(/\{([^}]+)\}/g)) { const ks = m[1].split('/').filter(k => dev[k] != null); for (const k of ks) dev[k] += q / ks.length }
    }
    return { ...deckIdentity(data, deck), dev, land: landProd(data, deck) }
  }, [data, deck])
  if (!ci && !Object.values(land).some(Boolean)) return null
  const bar = (v, label) => {
    const tot = Object.values(v).reduce((a, b) => a + b, 0)
    if (!tot) return null
    const parts = [...'WUBRG'].filter(k => v[k] > 0)
    return <span className="cs-bar" title={`${label}: ${parts.map(k => `${k} ${Math.round(100 * v[k] / tot)}%`).join(' · ')}`}><small className="muted">{label}</small>
      <span className="cs-seg">{parts.map(k => <i key={k} style={{ flexGrow: v[k], background: CHUE[k] }} />)}</span></span>
  }
  return <div className={`color-strip ${className}`}>
    <span className="cs-id"><Mana cost={ci ? [...ci].map(k => `{${k}}`).join('') : '{C}'} /> <b>{name}</b></span>
    {bar(dev, tx('custos'))}{bar(land, tx('terrenos'))}
  </div>
}

// deck de Commander sem comandante: os que cobrem as cores das cartas e mais se parecem com elas (embeddings, como no
// assistente), os populares um pouco à frente; as lendárias que já estão no deck primeiro (♛ tira-as das 99)
function CmdSuggest({ data, deck, fmt, ctx, act }) {
  const [n, setN] = useState(6)
  const [tribe, list] = useMemo(() => {
    const eff = Object.keys(deck.main || {}).map(k => data.byName.get(k)).filter(c => c && !/\bBasic\b/.test(c.t))
    if (!eff.length || !data.emb) return [null, []]
    const fit = deckFit(data, deck), t = deckTribe(eff), out = []
    for (const c of data.cards) {
      if (!canBeCommander(c, fmt) || (ctx.bit >= 0 && !(c.lg & (1 << ctx.bit)))) continue
      // cartas que este comandante deixa de fora (cores que não tem): as que cobrem tudo à frente, mas um da tribo que
      // obriga a tirar poucas também aparece, com o aviso
      const off = eff.filter(x => [...(x.ci || '')].some(k => !(c.ci || '').includes(k))).length
      const tribal = t && (c.t.includes(t) || new RegExp(`\\b${t}s?\\b`).test(c.o || ''))  // da tribo do deck: pode deixar mais cartas de fora
      if (off > Math.max(8, eff.length * (tribal ? 0.45 : 0.15))) continue
      out.push({ c, off, s: fit(c) - 0.03 * off })
    }
    return [t, out.sort((a, b) => b.s - a.s).slice(0, 30)]
  }, [data, deck, fmt, ctx.bit])
  if (!list.length) return null
  return <div className="cmd-sug">
    {tribe && <p className="muted small">{tx('Tribo do deck: {t}', { t: tribe })}</p>}
    {list.slice(0, n).map(({ c, off }) => (
      <div key={c.i} className="cmd-sug-r" onClick={() => act.open(c)} {...delayedPeek(c)}>
        <img src={img(c, 'art_crop')} alt="" loading="lazy" /><div><b>{c.n}</b><span><Mana cost={c.mc} />{deck.main[c.n] ? <small className="muted"> · {tx('já no deck')}</small> : null}{off ? <small className="bad-t"> · {tx('deixa de fora {n} carta|deixa de fora {n} cartas', { n: off })}</small> : null}</span></div>
        <button className="act" onClick={e => { e.stopPropagation(); act.setCommander(c) }} title={tx('Comandante')}>♛</button>
      </div>))}
    {list.length > n && <button className="link small" onClick={() => setN(k => k + 6)}>{tx('Mostrar mais')}</button>}
  </div>
}

export default function App() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [decks, setDecks] = useState([])
  const [deck, setDeckRaw] = useState(emptyDeck())
  const [tab, setTab] = useState(() => store.get('grimorio.tab') || 'pesquisa')
  const [open, setOpen] = useState(null)
  const [focus, setFocus] = useState(null)
  const [toast, setToast] = useState(null)
  const [saveState, setSaveState] = useState('')
  const [sugTag, setSugTag] = useState('')
  const [showImport, setShowImport] = useState(false)
  const [showAuto, setShowAuto] = useState(false)
  const [themeDlg, setThemeDlg] = useState(false)
  const [showAI, setShowAI] = useState(false)
  const [aiSeed, setAiSeed] = useState(null)  // Comparar → assistente de IA já com o outro deck
  const [showEpic, setShowEpic] = useState(false)
  const [showWizard, setShowWizard] = useState(false)
  // página inicial só na 1.ª abertura da sessão do browser: um F5 volta ao sítio onde se estava
  const [home, setHome] = useState(() => { try { return !FROM_ROOM && !window.location.hash.startsWith('#importar=') && !sessionStorage.getItem('grimorio.dentro') } catch { return true } })
  useEffect(() => { if (FROM_ROOM) window.history.replaceState(null, '', window.location.pathname) }, [])
  useEffect(() => { if (!home) try { sessionStorage.setItem('grimorio.dentro', '1') } catch { /* sem armazenamento */ } }, [home])
  // contador de vida e dados (ecrã próprio, aberto do início); o F5 volta a ele
  const [tool, setToolS] = useState(() => { try { return sessionStorage.getItem('grimorio.mesa') || null } catch { return null } })
  const [homePx, setHomePx] = useState(() => pxSaved()?.where === 'home')  // o quadrado «Proxies» do início (reabre depois de um reload)
  const setTool = t => { setToolS(t); try { if (t) sessionStorage.setItem('grimorio.mesa', t); else sessionStorage.removeItem('grimorio.mesa') } catch { /* sem armazenamento */ } }
  const [showRefresh, setShowRefresh] = useState(false)
  // sentado numa mesa livre (o separador guarda-a na sessão): ao recarregar volta direto à mesa, também para convidados
  const AT_TABLE = (() => { try { return !!sessionStorage.getItem('grimorio.mesalivre') } catch { return false } })()
  const [section, setSectionRaw] = useState(() => (FROM_ROOM || AT_TABLE ? 'coliseu' : store.get('grimorio.section') || 'construir'))
  const setSection = x => { setSectionRaw(x); store.set('grimorio.section', x) }
  const coliseuRef = useRef(null)
  const [colMode, setColModeS] = useState(() => (FROM_TAV ? 'taverna' : FROM_ROOM || AT_TABLE ? 'online' : store.get('grimorio.colMode') || 'bots'))  // bots a testar | jogar contra o Forge | torneio | ratings
  const setColMode = m => { setColModeS(m); store.set('grimorio.colMode', m) }
  const [fromState, setFromState] = useState(null)
  const playFrom = st => { setFromState(st); setColMode('jogar'); setSection('coliseu') }
  // ecrã inteiro: API normal ou a do Safari (iPad); no Android prende a rotação enquanto durar (Definições › Ecrã:
  // telemóvel ao alto e tablet deitado por omissão)
  const fullscreen = () => {
    const el = coliseuRef.current, d = document
    if (!el) return
    if (d.fullscreenElement || d.webkitFullscreenElement) return (d.exitFullscreen || d.webkitExitFullscreen).call(d)
    Promise.resolve((el.requestFullscreen || el.webkitRequestFullscreen)?.call(el))
      .then(() => { el.scrollTop = 0; return lockFsOrientation() }).catch(() => {})
  }
  useEffect(() => {  // Shift+F: ecrã inteiro (o F sozinho vira a carta debaixo do rato)
    const k = e => { if (e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'F' || e.key === 'f') && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && coliseuRef.current) { e.preventDefault(); fullscreen() } }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  })
  // da Biblioteca/Teste para outra área
  const goTab = t => { if (t === 'teste' || t === 'coliseu') return setSection('coliseu'); setSection('construir'); setTab(t) }
  const [artCard, setArtCard] = useState(null)
  const [scan, setScan] = useState(false)  // ler carta pela câmara (CardScan)
  // favorito do TappedOut: abre o Grimório com #importar=<links>
  const [importLinks] = useState(() => {
    const h = window.location.hash
    if (!h.startsWith('#importar=')) return ''
    history.replaceState(null, '', window.location.pathname)
    return decodeURIComponent(h.slice(10))
  })
  useEffect(() => { if (importLinks) setSection('biblioteca') }, [importLinks]) // eslint-disable-line react-hooks/exhaustive-deps
  // um deck clicado noutro sítio (pódio dos torneios, hall da fama) abre-se na Biblioteca, com o cartão em destaque
  const [libFocus, setLibFocus] = useState(null)
  useEffect(() => {  // outro ecrã pede um modo do Coliseu (ex.: Jogar contra o Forge › Torneio)
    const h = e => { setColMode(e.detail); setSection('coliseu') }
    window.addEventListener('grimorio:col', h); return () => window.removeEventListener('grimorio:col', h)
  }, [])
  useEffect(() => {  // o Guia do Grimório (📖 Regras) leva a uma área: { sec, tab, tool, home, scan }
    const h = ({ detail: d = {} }) => { if (d.tool) return setTool(d.tool); setHome(!!d.home); if (d.sec) setSection(d.sec); if (d.tab) setTab(d.tab); if (d.scan) setScan(true) }
    window.addEventListener('grimorio:go', h); return () => window.removeEventListener('grimorio:go', h)
  }, [])
  useEffect(() => {
    const h = e => { setHome(false); setSection('biblioteca'); setLibFocus({ id: e.detail, n: Date.now() }) }
    window.addEventListener('grimorio:deck', h)
    return () => window.removeEventListener('grimorio:deck', h)
  }, [])
  const [deckView, setDeckViewRaw] = useState(() => store.get('grimorio.deckView') || 'grelha')
  const setDeckView = v => { setDeckViewRaw(v); store.set('grimorio.deckView', v) }
  const [heroSrc, setHeroSrcRaw] = useState(() => store.get('grimorio.hero') || 'escolhida')  // fundo do topo: arte escolhida ou da edição
  const setHeroSrc = v => { setHeroSrcRaw(v); store.set('grimorio.hero', v) }
  const dirty = useRef(false)
  const draft = useRef(0)  // muda sempre que outro deck entra (abrir, novo, assistente): a gravação em curso não toca no que veio depois
  // perfis (edições sem login) e Definições (#definicoes: o ⚙ do cabeçalho, a página inicial e o Laboratório abrem-nas)
  const [prof, setProf] = useState(null)
  const [who, setWho] = useState('')  // '' | 'switch' | 'new': «Quem vai jogar?» por cima da app
  const guest = prof?.mode === 'guest'  // entrou por um convite (guests.py): só os decks dele, torneios e ratings
  const cm = guest && !GUEST_MODES.includes(colMode) ? 'online' : colMode  // o separador do Coliseu que se vê
  const forge = useForge()  // false na app Android a correr só no telemóvel: o que precisa do Forge diz para onde ir
  const tvb = useTavernaPulse(!!prof && (prof.mode !== 'profiles' || !!prof.current))  // a Taverna: batimento (quem está ligado) e o selo das mensagens por ler
  useEffect(() => {
    fetch('/api/profiles').then(r => r.json()).then(setProf).catch(() => {})
    const lost = () => setProf(p => (p?.mode === 'profiles' ? { ...p, current: null } : p))  // um pedido respondeu 401 «profile»
    const av = () => fetch('/api/profiles').then(r => r.json()).then(setProf).catch(() => {})  // mudou a imagem de perfil (avatar.jsx)
    window.addEventListener('grimorio:profile', lost)
    window.addEventListener('grimorio:avatar', av)
    return () => { window.removeEventListener('grimorio:profile', lost); window.removeEventListener('grimorio:avatar', av) }
  }, [])
  const [settings, setSettings] = useState(() => window.location.hash === '#definicoes')
  useEffect(() => {
    const h = () => setSettings(window.location.hash === '#definicoes')
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const closeSettings = () => { history.replaceState(null, '', window.location.pathname); setSettings(false) }
  const [levar, setLevar] = useState(levarOf), [remoteRoom, setRemoteRoom] = useState(null), [bring, setBring] = useState(false)
  useEffect(() => {
    const h = () => { const v = levarOf(); if (v != null) setLevar(v) }
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const closeLevar = () => { setLevar(null); if (window.location.hash.startsWith('#levar')) history.replaceState(null, '', window.location.pathname) }

  // undo = o aviso leva «Desfazer» (mudanças ao deck)
  // onde ficam os dados (Storage.jsx): o assistente abre uma vez numa instalação nova, com #ligar=<link> (grimorio://ligar pelo
  // launcher/APK) e #sem-servidor quando a janela devia abrir o servidor e ele não respondeu
  const [stoWiz, setStoWiz] = useState(null), [noServer, setNoServer] = useState(() => window.location.hash === '#sem-servidor')
  const profOk = !!prof && !guest && prof.mode !== 'login' && (prof.mode !== 'profiles' || !!prof.current)
  useEffect(() => {
    if (!profOk) return
    const h = window.location.hash, link = h.startsWith('#ligar=') ? decodeURIComponent(h.slice(7)) : ''
    if (link || h === '#sem-servidor') history.replaceState(null, '', window.location.pathname)
    fetch('/api/storage').then(r => (r.ok ? r.json() : null)).then(st => {
      if (st && st.can?.server && (link || (!st.chosen && st.fresh))) setStoWiz({ st, link })
    }).catch(() => {})
  }, [profOk])
  const say = useCallback((msg, undo = false) => { setToast({ msg, undo }); clearTimeout(say.t); say.t = setTimeout(() => setToast(null), undo ? 4500 : 2600) }, [])
  // subcomandantes (deck.subs) só enquanto estão no deck: sair do deck por qualquer caminho tira a marca
  const setDeck = useCallback(fn => { dirty.current = true; setDeckRaw(d0 => { const d = typeof fn === 'function' ? fn(d0) : fn; return d.subs?.some(n => !d.main?.[n]) ? { ...d, subs: subsOf(d) } : d }) }, [])

  // Histórico do deck: cada mudança de conteúdo guarda o estado anterior (até 50); cliques seguidos na mesma carta
  // (< 600 ms) contam como um passo; abrir outro deck limpa (um deck novo com cartas, do assistente, desfaz para vazio).
  const hist = useRef({ past: [], future: [], prev: null, key: '', t: 0, nav: false })
  const [histN, setHistN] = useState([0, 0])
  useEffect(() => {
    const h = hist.current, prev = h.prev
    h.prev = deck
    if (h.nav || !prev) { h.nav = false; return }
    const key = changed(prev, deck)
    if (prev.id !== deck.id && (prev.id || key)) {
      h.past = !deck.id && changed(emptyDeck(), deck) ? [snapOf(emptyDeck())] : []
      h.future = []; h.key = ''
    } else {
      if (!key) return
      const now = Date.now()
      if (key !== h.key || now - h.t > 600) h.past = [...h.past, snapOf(prev)].slice(-50)
      h.key = key; h.t = now; h.future = []
    }
    setHistN([h.past.length, h.future.length])
  }, [deck])
  const travel = useCallback(back => {
    const h = hist.current, from = back ? h.past : h.future, to = back ? h.future : h.past
    if (!from.length || !h.prev) return
    const snap = from.pop()
    to.push(snapOf(h.prev))
    h.nav = true; h.key = ''; dirty.current = true
    setDeckRaw(d => ({ ...d, ...snap }))
    setHistN([h.past.length, h.future.length])
    say(back ? tx('Desfeito') : tx('Refeito'))
  }, [say])
  const undo = useCallback(() => travel(true), [travel])
  const redo = useCallback(() => travel(false), [travel])
  useEffect(() => { // Ctrl/Cmd+Z e Ctrl/Cmd+Shift+Z na construção, fora das caixas de texto
    if (section !== 'construir') return
    const k = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'z' || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault(); travel(!e.shiftKey)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [section, travel])

  useEffect(() => { loadData().then(setData).catch(e => setErr(e.message)) }, [])
  useEffect(() => {
    api('/api/decks').then(list => {
      setDecks(list)
      const last = store.get('grimorio.deck')
      if (last && list.some(d => d.id === last)) api(`/api/decks/${last}`).then(d => { draft.current++; setDeckRaw({ ...emptyDeck(), ...d }) })
    }).catch(() => {})
  }, [])
  useEffect(() => { store.set('grimorio.tab', tab) }, [tab])

  // Ratings presos à lista: deck.rated = a lista com que ganhou os ratings (do servidor). Aos 7% de mudança avisa; aos 10%
  // os ratings recomeçam do zero ao gravar, por isso a gravação espera pela escolha: desfazer ou continuar.
  const chg = useMemo(() => (deck.rated?.list ? 1 - similarity(data, deck.rated.list, deck) : 0), [data, deck])
  const [okReset, setOkReset] = useState(false)
  const block = chg >= 0.1 && !okReset
  const warned = useRef(false)
  useEffect(() => { setOkReset(false); warned.current = false }, [deck.id])
  useEffect(() => {
    if (chg < 0.05) warned.current = false
    else if (chg >= 0.07 && chg < 0.1 && !warned.current) {
      warned.current = true
      say(tx('Atenção: a lista já mudou {p} desde que ganhou os ratings. A 10% os ratings recomeçam do zero.', { p: `${Math.round(chg * 100)}%` }), true)
    }
  }, [chg, say])

  // Gravação automática (cria o deck no servidor à primeira alteração). Uma de cada vez: a que chegar com outra em curso
  // espera por ela (senão um deck ainda sem id criava-se duas vezes) e volta a correr no fim, já com o id
  const saving = useRef(false), saveWait = useRef(false)
  const [saveAgain, setSaveAgain] = useState(0)
  useEffect(() => {
    if (!dirty.current) return
    if (block) return setSaveState(tx('à espera da tua escolha'))
    setSaveState(tx('a guardar…'))
    const t = setTimeout(async () => {
      if (saving.current) { saveWait.current = true; return }
      saving.current = true
      const sent = deck, g = draft.current
      try {
        const body = JSON.stringify({ ...deck, count: count(deck.main) + deck.commanders.length })
        const saved = deck.id ? await api(`/api/decks/${deck.id}`, { method: 'PUT', body }) : await api('/api/decks', { method: 'POST', body })
        api('/api/decks').then(setDecks).catch(() => {})
        if (draft.current !== g) return  // entretanto abriu-se outro deck: o id e o estado eram deste
        if (deckRef.current === sent) dirty.current = false  // o que mudou durante o pedido fica por gravar
        if (!sent.id) setDeckRaw(d => ({ ...d, id: saved.id }))
        if (saved.rated_reset) { setDeckRaw(d => ({ ...d, rated: undefined })); setOkReset(false); say(tx('Os ratings deste deck recomeçaram do zero: a lista mudou mais de 10%.')) }
        store.set('grimorio.deck', saved.id)
        if (!dirty.current) setSaveState(tx('guardado'))
      } catch (e) { if (draft.current === g) setSaveState(tx('erro ao guardar: {e}', { e: e.message })) } finally {
        saving.current = false
        if (saveWait.current) { saveWait.current = false; setSaveAgain(n => n + 1) }
      }
    }, 700)
    return () => clearTimeout(t)
  }, [deck, block, saveAgain]) // eslint-disable-line react-hooks/exhaustive-deps

  // Jogos do deck (Laboratório e torneios): entram nas sugestões e nos cortes; o Lab pede para recarregar ao guardar.
  const [tests, setTests] = useState(null)
  const [testsN, setTestsN] = useState(0)
  useEffect(() => {
    let off = false
    if (data && deck.id) loadGames(deck.id).then(g => { if (!off) setTests({ id: deck.id, t: gameEvidence(data, g) }) }).catch(() => {})
    return () => { off = true }
  }, [data, deck.id, testsN])
  const deckTests = tests?.id === deck.id ? tests.t : null

  const fmt = FORMAT[deck.format] || FORMAT.casual
  const ctx = useMemo(() => {
    if (!data) return null
    const cmd = deck.commanders.map(n => data.byName.get(n)).filter(Boolean)
    if (deck.casual) return { bit: -1, identity: null, allowUn: true, tests: deckTests }  // deck casual: qualquer carta
    return { bit: fmtBit(data, fmt), identity: fmt.cmd && cmd.length ? cmd.map(c => c.ci).join('') : null, allowUn: fmt.key === 'casual', tests: deckTests }
  }, [data, fmt, deck.commanders, deck.casual, deckTests])

  const add = useCallback((c, zone = 'main', q = 1) => {
    const lim = maxCopies(c, fmt, fmtBit(data, fmt))
    setDeck(d => {
      const have = (d.main[c.n] || 0) + (d.side[c.n] || 0) + (d.commanders.includes(c.n) ? 1 : 0)
      if (q > 0 && zone !== 'maybe' && have + q > lim) { say(tx('{card}: limite de {lim} em {fmt}.', { card: c.n, lim, fmt: fmt.name })); return d }
      const z = { ...(d[zone] || {}) }
      z[c.n] = (z[c.n] || 0) + q
      if (z[c.n] <= 0) delete z[c.n]
      return withBasicArt({ ...d, [zone]: z }, c.n, zone === 'maybe' ? 0 : q)
    })
    say(q > 0 ? `${c.n} → ${ZONE_L[zone]}` : `${c.n} −${-q} (${ZONE_L[zone]})`, true)
  }, [data, fmt, setDeck, say])
  // mover todas as cópias entre deck, sideboard e maybeboard (a legalidade só olha para o deck e o sideboard)
  const move = useCallback((c, from, to) => setDeck(d => {
    const a = { ...(d[from] || {}) }, b = { ...(d[to] || {}) }, q = a[c.n] || 0
    if (!q) return d
    delete a[c.n]; b[c.n] = (b[c.n] || 0) + q
    return { ...d, [from]: a, [to]: b }
  }), [setDeck])

  const setCommander = useCallback(c => {
    if (!canBeCommander(c, fmt)) say(tx('Atenção: {card} não costuma poder ser comandante em {fmt}.', { card: c.n, fmt: fmt.name }))
    setDeck(d => {
      if (d.commanders.includes(c.n)) return { ...d, commanders: d.commanders.filter(n => n !== c.n) }
      const main = { ...d.main }; delete main[c.n]
      // um segundo comandante só se fizer par com o que lá está (Partner, Partner with, Background, Friends forever,
      // Doctor's companion); senão passa a ser o único (antes juntava dois que não fazem par: deck ilegal)
      const cur = d.commanders.length === 1 ? data?.byName.get(d.commanders[0]) : null
      return { ...d, main, commanders: cur && pairOk(cur, c) ? [...d.commanders, c.n] : [c.n] }
    })
  }, [fmt, setDeck, say, data])

  const now = useRef({}); now.current = { deck, fmt }
  // ♛ subcomandante: no deck como carta normal (conta para as 99), marcada para trocar depressa; vem do maybeboard se lá estiver
  // tirar do comando sem perder a carta: para subcomandante (no deck, marcada), só no deck, maybeboard, ou fora do deck
  const demote = useCallback((c, to) => {
    setDeck(d => {
      const commanders = d.commanders.filter(n => n !== c.n)
      if (to === 'maybe') return { ...d, commanders, maybe: { ...(d.maybe || {}), [c.n]: 1 } }
      if (to === 'out') return { ...d, commanders }
      return { ...d, commanders, main: { ...d.main, [c.n]: d.main[c.n] || 1 }, subs: to === 'sub' ? [...new Set([...(d.subs || []), c.n])] : (d.subs || []).filter(n => n !== c.n) }
    })
  }, [setDeck])
  const toggleSub = useCallback(c => {
    const on = (now.current.deck.subs || []).includes(c.n)
    setDeck(d => {
      const subs = d.subs || []
      if (subs.includes(c.n)) return { ...d, subs: subs.filter(n => n !== c.n) }
      if (d.commanders.includes(c.n)) return d
      const maybe = { ...(d.maybe || {}) }; delete maybe[c.n]
      return { ...d, main: { ...d.main, [c.n]: d.main[c.n] || 1 }, maybe, subs: [...subs, c.n] }
    })
    say(on ? tx('{c} deixa de ser subcomandante (fica no deck).', { c: c.n }) : tx('{c} → deck, como subcomandante ♕', { c: c.n }), true)
  }, [setDeck, say])
  // ⇄ Trocar para comandante (formats.js swapCommander): o comandante que sai fica como subcomandante (ou no maybeboard)
  const promote = useCallback((c, out) => {
    const d0 = now.current.deck, r = swapCommander(d0, data, c.n, out)
    if (r.deck === d0) return
    if (!canBeCommander(c, now.current.fmt, r.deck.commanders.length > 1 ? data.byName.get(r.deck.commanders[0]) : null)) say(tx('Atenção: {card} não costuma poder ser comandante em {fmt}.', { card: c.n, fmt: now.current.fmt.name }))
    setDeck(r.deck)
    const gone = d0.commanders.filter(n => !r.deck.commanders.includes(n)), subs = gone.filter(n => !r.toMaybe.includes(n))
    say([tx('♛ {c} é agora o comandante.', { c: c.n }),
      subs.length ? tx('{c} fica no deck como subcomandante.', { c: subs.join(' + ') }) : '',
      r.toMaybe.length ? tx('{c} não cabe na nova identidade de cor: foi para o maybeboard.', { c: r.toMaybe.join(' + ') }) : '',
      r.off.length ? tx('{n} carta fica fora da nova identidade (ver os problemas). Desfazer com ↶.|{n} cartas ficam fora da nova identidade (ver os problemas). Desfazer com ↶.', { n: r.off.length }) : ''].filter(Boolean).join(' '))
  }, [data, setDeck, say])
  const toggleSeed = useCallback(c => setDeck(d => ({ ...d, seeds: d.seeds.includes(c.n) ? d.seeds.filter(n => n !== c.n) : [...d.seeds, c.n] })), [setDeck])
  const toggleSeedTerm = useCallback(t => setDeck(d => { const l = d.seedTerms || [], has = l.some(x => x.k === t.k && x.v === t.v); return { ...d, seedTerms: has ? l.filter(x => !(x.k === t.k && x.v === t.v)) : [...l, { k: t.k, v: t.v }] } }), [setDeck])
  const setPrefs = useCallback(p => setDeck(d => ({ ...d, prefs: { ...(d.prefs || {}), ...p } })), [setDeck])
  const setSignature = useCallback(c => setDeck(d => ({ ...d, signature: d.signature === c.n ? null : c.n })), [setDeck])
  // Estilo alternativo: print = {id, set, cn, ...} ou null para voltar à predefinida.
  const setPrint = useCallback((c, print) => setDeck(d => {
    const prints = { ...(d.prints || {}) }, art = { ...(d.art || {}) }
    if (print) prints[c.n] = print; else delete prints[c.n]
    delete art[c.n]  // escolher outra arte larga a do site
    return { ...d, prints, art }
  }), [setDeck])

  // imagem própria de uma carta (link ou carregada): fica em deck.art e ganha à edição escolhida; url vazio tira-a
  // cópias divididas por várias artes (ex.: 4 Islands de uma edição, 4 de outra): [{id, q}]; lista vazia volta a uma só arte
  const setTokenArt = useCallback((k, v) => setDeck(d => { const tokenArt = { ...(d.tokenArt || {}) }; if (v) tokenArt[k] = v; else delete tokenArt[k]; return { ...d, tokenArt } }), [setDeck])
  const setSplit = useCallback((n, list) => setDeck(d => { const split = { ...(d.split || {}) }; if (list?.length) split[n] = list; else delete split[n]; return { ...d, split } }), [setDeck])
  const setArt = useCallback((n, url, recipe) => setDeck(d => { const art = { ...(d.art || {}) }; if (url) art[n] = url; else delete art[n]; return { ...d, art, ...(url && recipe && Object.keys(recipe).length ? { artRecipe: { ...(d.artRecipe || {}), [url]: recipe } } : {}) } }), [setDeck])
  // tirar cópias à mão (− e ×): pergunta antes de tirar a última (em formatos de uma cópia só se assim estiver nas Definições)
  const remove = useCallback(async (c, zone, q) => {
    const { deck: d, fmt: f } = now.current, left = (d[zone]?.[c.n] || 0) - q
    if (zone !== 'maybe' && left <= 0 && (f.copies !== 1 || confirmOn('ultimaSingleton'))
      && !(await ask('ultima', { title: tx('Tirar «{c}» do deck?', { c: c.n }), body: tx('Era a última cópia. Podes desfazer com ↶.'), ok: tx('Tirar') }))) return
    add(c, zone, -q)
  }, [add])
  // 🎨 Artes do tema (themeart.js): pede à Scryfall as impressões do universo e aplica-as ao deck como está quando chegam
  // (auto = depois do «Completar deck»: calado quando não há nada a mudar)
  const themeArts = useCallback(async (th, { replace = false, auto = false } = {}) => {
    const d0 = now.current.deck, { items, skip } = themePlan(data, d0, th, { replace })
    if (!items.length) { if (!auto) say(skip.chosen ? tx('{n} carta com impressão em {t} tem arte escolhida à mão: marca «Substituir também as escolhidas».|{n} cartas com impressão em {t} têm arte escolhida à mão: marca «Substituir também as escolhidas».', { n: skip.chosen, t: th.name }) : tx('Nenhuma carta do deck muda para {t}.', { t: th.name })); return }
    const need = items.filter(x => !x.print)
    let found = new Map()
    if (need.length) {
      if (navigator.onLine === false) { say(tx('Sem ligação à internet: as artes de {t} ficam para quando houver rede (🎨 Artes do tema).', { t: th.name })); return }
      if (!auto) say(tx('🎨 A procurar as artes de {t}…', { t: th.name }))
      try { found = await fetchThemePrints(need) } catch { say(tx('A Scryfall não respondeu: as artes ficam como estavam. Tenta mais tarde em «🎨 Artes do tema».')); return }
    }
    const d1 = now.current.deck
    if (d0.id && d1.id !== d0.id) return  // abriu-se outro deck entretanto (um deck novo pode ganhar id ao gravar)
    const r = applyTheme(d1, th, items, found, { replace })
    if (!r.n) { if (!auto) say(tx('A Scryfall não tem impressões de {t} para estas cartas.', { t: th.name })); return }
    setDeck(r.deck)
    say(tx('🎨 Artes de {t} em {n} carta|🎨 Artes de {t} em {n} cartas', { t: th.name, n: r.n }), true)
  }, [data, setDeck, say])
  const autoThemeArts = useCallback(() => setTimeout(() => {
    const d = now.current.deck, th = d.prefs?.temaArtes === false || !data ? null : artThemes(data, d)[0]
    if (th) themeArts(th, { auto: true })
  }, 80), [data, themeArts])
  const act = useMemo(() => ({ add, remove, move, setCommander, demote, toggleSub, promote, toggleSeed, toggleSeedTerm, setSignature, setPrint, setArt, setTokenArt, setSplit, setPrefs, open: setOpen, say, pickArt: (c, alter = false) => { setArtCard(c ? { c, alter } : null); setOpen(null) }, scan: () => setScan(true),
    themeArtsOpen: () => setThemeDlg(true), autoThemeArts,
    showOnMap: c => { setFocus(c.i); setTab('universo'); setOpen(null) },
    suggestFor: t => { setSugTag(t); setTab('sugestoes') }, refreshTests: () => setTestsN(n => n + 1),
    goDeck: id => goDeck(id), decksChanged: () => api('/api/decks').then(setDecks).catch(() => {}),
    clearGroups: () => { setDeck(d => ({ ...d, groups: [] })); say(tx('Secções removidas: o deck volta a aparecer por tipo.')) },
    swap: (c, o) => { setDeck(d => applySwap(d, c.n, o.out, o.q)); say(tx('Trocado {a} por {b}', { a: `${o.q}× ${o.out}`, b: c.n }), true) },
    // a arte de uma carta num deck que pode já não ser o aberto (ampliação em segundo plano): o aberto muda já; outro grava-se
    setArtIn: async (id, n, url) => {
      if (!id || deckRef.current.id === id) { setArt(n, url); say(tx('Arte ampliada: {c}', { c: n })); return }
      const d = await api(`/api/decks/${id}`)
      await api(`/api/decks/${id}`, { method: 'PUT', body: JSON.stringify({ ...d, art: { ...(d.art || {}), [n]: url } }) })
      say(tx('Arte ampliada: {c} (no deck «{d}»)', { c: n, d: d.name }))
    },
    ai: seed => { setAiSeed(seed || null); setShowAI(true) }, undo, redo }),
  [add, remove, move, setCommander, demote, toggleSub, promote, toggleSeed, toggleSeedTerm, setSignature, setPrint, setArt, setSplit, setPrefs, say, setDeck, undo, redo, autoThemeArts])

  const newDeck = () => { dirty.current = false; draft.current++; setDeckRaw(emptyDeck(deck.format)); store.set('grimorio.deck', ''); setSaveState('') }
  const deckRef = useRef(deck); deckRef.current = deck
  // deck novo sem nome com «Nome épico automático»: quando o «Completar deck» fecha (ou logo, se não houve), dá-lhe o 1.º
  // nome épico do gerador (epic.js, sem IA) e tira a marca
  const autoWas = useRef(false)
  useEffect(() => { if (showAuto) autoWas.current = true }, [showAuto])
  useEffect(() => {
    if (!deck.epify || showAuto || !data || (deck.epify === 'after' && !autoWas.current)) return
    autoWas.current = false
    try {
      const nm = epicSuggest(epicAnalyse(data, deck), { lang: LANG, keep: true, taken: decks.filter(x => x.id !== deck.id).map(x => x.name), n: 1 })[0]
      setDeck(d => { const n = { ...d }; delete n.epify; if (nm) n.name = nm; return n })
      if (nm) say(tx('Nome épico: {name}', { name: nm }))
    } catch { setDeck(d => { const n = { ...d }; delete n.epify; return n }) }
  }, [deck.epify, showAuto, data, deck.main]) // eslint-disable-line react-hooks/exhaustive-deps
  // saltar para outro deck (ficha da carta › «Abrir esse deck»): o que estiver por gravar no atual grava-se primeiro
  const goDeck = async id => {
    const d = deckRef.current
    if (dirty.current && d.id) {
      try { await api(`/api/decks/${d.id}`, { method: 'PUT', body: JSON.stringify({ ...d, count: count(d.main) + d.commanders.length }) }); dirty.current = false } catch (e) { say(tx('erro ao guardar: {e}', { e: e.message })); return }
    }
    setOpen(null); setHome(false); setSection('construir'); setTab('deck')
    await openDeck(id)
  }
  const openDeck = async id => {
    if (!id) return setShowWizard(true)
    const d = await api(`/api/decks/${id}`)
    dirty.current = false; draft.current++
    setDeckRaw({ ...emptyDeck(), ...d }); store.set('grimorio.deck', id); setSaveState('')
  }
  // «Voltar» (backnav.js): cada mudança de área, separador, modo do Coliseu ou deck é um passo; o deck que acabou de ganhar
  // id (1.ª gravação) ou o 1.º que carrega substituem o passo em vez de acrescentar
  const view = JSON.stringify({ home, section, tab, colMode, deck: deck.id || null, tool })  // tool: as ferramentas da mesa (vida, dados, fichas) também são um passo
  const prevView = useRef(null)
  useEffect(() => {
    const p = prevView.current && JSON.parse(prevView.current), v = JSON.parse(view)
    prevView.current = view
    pushView(view, !p || (!p.deck && JSON.stringify({ ...p, deck: v.deck }) === view))
  }, [view])
  useEffect(() => setOnView(s => {
    const v = JSON.parse(s)
    setHome(v.home); setSection(v.section); setTab(v.tab); setColMode(v.colMode); setTool(v.tool || null)
    if (v.deck && v.deck !== deck.id && !dirty.current) openDeck(v.deck).catch(() => {})  // com alterações por gravar fica o atual
  }))
  const delDeck = async () => {
    if (!deck.id || !(await ask('apagar', { title: tx('Eliminar «{name}»?', { name: deck.name }), body: tx('Fica 30 dias no lixo da Biblioteca.'), ok: tx('Eliminar') }))) return
    await api(`/api/decks/${deck.id}`, { method: 'DELETE' })
    setDecks(ds => ds.filter(x => x.id !== deck.id))
    newDeck()
  }

  if (prof?.mode === 'profiles' && (!prof.current || who)) return <WhoPlays list={prof.list} startNew={who === 'new'} onClose={prof.current ? () => setWho('') : null} />
  if (stoWiz) return <StorageWizard st={stoWiz.st} initialLink={stoWiz.link} onClose={() => setStoWiz(null)} />
  if (settings && !guest) return <Settings prof={prof} data={data} onClose={closeSettings} onSwitch={() => setWho('switch')} onNew={() => setWho('new')} />
  if (err) return <div className="boot"><Logo size={64} /><p>{tx('Não consegui carregar os dados: {err}', { err })}</p><p className="muted">{tx('Os dados são gerados por')} <code>build/build.sh</code>.</p></div>
  if (!data) return <div className="boot"><Logo size={64} /><div className="spinner" /><p>{tx('A abrir o grimório…')} <span className="muted">{tx('(34 mil cartas, ~10 MB)')}</span></p></div>

  // deck casual: as regras do formato não o impedem de nada; os erros passam a informação
  const issues = validate(deck, fmt, data).map(i => (deck.casual && i.nivel === 'erro' ? { ...i, nivel: 'info', msg: tx('{msg} (deck casual: permitido)', { msg: i.msg }) } : i))
  const badMap = new Map(issues.filter(i => i.nivel === 'erro' && i.card).map(i => [i.card, i.msg]))
  const errors = issues.filter(i => i.nivel === 'erro').length
  const total = count(deck.main) + deck.commanders.length + (deck.signature ? 1 : 0)

  if (remoteRoom) return remoteRoom.kind === 'taverna' ? <RemoteTaverna data={data} room={remoteRoom} onClose={() => setRemoteRoom(null)} /> : <RemoteRoom data={data} room={remoteRoom} onClose={() => setRemoteRoom(null)} />
  const levarEl = levar != null && !guest && <FriendRoomModal data={data} link={levar} onClose={closeLevar} onRemote={r => { closeLevar(); setRemoteRoom(r) }} />
  if (tool) return <Mesa tool={tool} setTool={setTool} deck={deck} decks={decks} onHome={() => { setTool(null); setHome(true) }} onApp={() => { setTool(null); setHome(false) }} />
  if (home) return <>{levarEl}{homePx && <ProxyDialog data={data} decks={[]} where="home" onClose={() => setHomePx(false)} />}<Home friend={!guest} deck={deck} decks={decks} onTool={setTool} onProxies={data ? () => setHomePx(true) : null} onNew={() => { setHome(false); setSection('construir'); setShowWizard(true) }} onScan={() => { setHome(false); setSection('construir'); setScan(true) }}
    onGo={(sec, mode) => { setHome(false); setSection(sec); if (mode) setColMode(mode) }} /></>
  return (
    <div className={`app tab-${tab} sec-${section}`}>
      <header className="top">
        <button className="brand" onClick={() => setHome(true)} title={tx('Página inicial')}><Logo /><div><b>Grimório</b><small>{tx('construtor de decks de Magic')}</small></div></button>
        <nav className="sections" aria-label={tx('Áreas')}>{SECTIONS.map(([k, l]) => (
          <button key={k} className={section === k ? 'on' : ''} onClick={() => setSection(k)}><Icon n={k} /><span>{l}</span>{k === 'coliseu' && <TvBadge b={tvb} />}</button>
        ))}</nav>
        {section !== 'biblioteca' && <div className="deck-pick">
          <DeckPicker decks={decks} deck={deck} data={data} onOpen={openDeck} onClose={newDeck} />
          <button className="new-btn" onClick={() => setShowWizard(true)} title={tx('Novo deck')}>✦ <span>{tx('Novo deck')}</span></button>
          <span className="save">{saveState}</span>
        </div>}
        <ProfileChip prof={prof} onSwitch={() => setWho('switch')} onNew={() => setWho('new')} />
        {!guest && <a className="gear" href="#definicoes" title={tx('Definições')} aria-label={tx('Definições')}><Icon n="gear" /></a>}
        {section === 'construir' && <nav className="tabs">
          <button className={`tab-deck ${tab === 'deck' ? 'on' : ''}`} onClick={() => setTab('deck')}>{tx('Deck')} <b>{total}</b></button>
          {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
        </nav>}
      </header>
      {guest && <p className="guest-bar">🤝 {tx('Estás aqui como convidado ({n}): os teus decks ficam guardados neste Grimório e vês os torneios em que entras.', { n: prof.current?.name })} <button className="link small" onClick={() => setBring(true)}>📥 {tx('Trazer os meus decks')}</button>{VOLTA && <a className="link small fr-volta" href={VOLTA}>← {tx('O meu Grimório')}</a>}<button className="link small" onClick={() => fetch('/api/guest/leave', { method: 'POST' }).then(() => window.location.reload())}>{tx('sair do convite')}</button></p>}
      {guest && bring && <div className="modal-bg" onClick={() => setBring(false)}><div className="modal fr-modal" onClick={e => e.stopPropagation()}><h3>📥 {tx('Trazer os meus decks')}</h3><BringMine data={data} onDone={() => api('/api/decks').then(setDecks).catch(() => {})} /><div className="row-btns"><button onClick={() => setBring(false)}>{tx('Fechar')}</button></div></div></div>}
      {levarEl}

      {section === 'regras' && <div className="area"><Rules data={data} /></div>}
      {section === 'biblioteca' && <div className="area"><Library data={data} openDeck={id => openDeck(id).then(() => goTab('deck'))} goTab={goTab} say={say} importLinks={importLinks} focus={libFocus} cur={deck.id ? deck : null} patchCur={setDeck} /></div>}
      {section === 'coliseu' && (
        <div className="area coliseu" ref={coliseuRef}>
          {!isCompact() && <p className="rodar-hint">↻ {tx('Roda o tablet para paisagem para veres melhor o tabuleiro.')}</p>}  {/* com a mesa compacta o tablet ao alto já fica bem */}
          <div className="col-bar">
            <b className="col-title"><Icon n="coliseu" /> {tx('Coliseu')}</b><span className="muted small">{deck.name} · {fmt.name}</span>
            <span className="seg">{COL_MODES.filter(([k]) => !guest || GUEST_MODES.includes(k)).map(([k, ic, l]) => <button key={k} className={cm === k ? 'on' : ''} onClick={() => setColMode(k)}><Icon n={ic} />{l}{k === 'taverna' && <TvBadge b={tvb} />}</button>)}</span>
            <button className="fs-btn" onClick={fullscreen} title={isTouch() ? tx('Ecrã inteiro') : tx('Ecrã inteiro — Shift+F (sair: este botão, Shift+F ou Esc)')}>⛶<span> {tx('Ecrã inteiro')}</span></button>
            {deck.id && <button className="link small" onClick={() => goTab('deck')} title={tx('Sai do Coliseu e abre o deck no Construir')}>← {tx('voltar ao deck')}</button>}
          </div>
          <div hidden={guest || colMode !== 'bots'}>{!guest && <>{!forge && <NeedsForge compact />}<LabView {...{ data, deck, fmt, act, ctx, playFrom }} /></>}</div>
          {colMode === 'jogar' && !guest && (forge ? <PlayView data={data} deck={deck} fmt={fmt} fromState={fromState} /> : <NeedsForge />)}
          {cm === 'torneio' && <TournamentView data={data} fmt={fmt} deckId={deck.id} guest={guest} />}
          {cm === 'draft' && !guest && !forge && <NeedsForge />}
          {cm === 'draft' && !guest && forge && <LimitedView data={data} openDeck={id => openDeck(id).then(() => { goTab('deck'); api('/api/decks').then(setDecks).catch(() => {}) })} goTournament={() => setColMode('torneio')} />}
          {cm === 'taverna' && <TavernaView data={data} guest={guest} deckId={deck.id} onRemote={guest ? null : r => setRemoteRoom(r)} />}
          {cm === 'online' && <OnlineView data={data} fmt={fmt} deckId={deck.id} guest={guest} />}
          {cm === 'ratings' && <>{!forge && <NeedsForge compact />}<RatingsView data={data} fmt={fmt} /></>}
        </div>
      )}

      {section === 'construir' && <BadCards.Provider value={badMap}><div className="body">
        <aside className="deck-panel">
          <DeckPanel {...{ data, deck, setDeck, fmt, ctx, act, issues, errors, total, delDeck, setShowImport, setShowAuto, setShowAI, setShowRefresh, setShowEpic, hist: histN }} />
        </aside>
        <main className="work">
          {tab === 'pesquisa' && <SearchView {...{ data, deck, fmt, ctx, act }} />}
          {tab === 'sugestoes' && <SuggestView {...{ data, deck, fmt, ctx, act, setDeck, sugTag, setSugTag }} />}
          {tab === 'universo' && <MapView {...{ data, deck, fmt, ctx, act, focus, setFocus }} />}
          {tab === 'combos' && <CombosView {...{ data, deck, ctx, act }} />}
          {tab === 'teste' && <><div className="to-coliseu"><span className="muted small">{tx('Para ver os jogos em grande:')}</span> <button onClick={() => setSection('coliseu')}>⛶ {tx('Abrir no Coliseu')}</button></div>{!forge && <NeedsForge compact />}<LabView {...{ data, deck, fmt, act, ctx, playFrom }} /></>}
          {tab === 'draft' && <DraftView {...{ data, setDeck, act }} />}
          {tab === 'analise' && <AnalysisView {...{ data, deck, fmt, ctx, act, issues }} />}
          {tab === 'deck' && (
            <div {...heroProps(data, deck, heroSrc)}>
              <div className="deck-top">
              <label className="dt-name"><span aria-hidden="true">✎</span><input className="deck-name" value={deck.name} onChange={e => setDeck(d => ({ ...d, name: e.target.value }))} aria-label={tx('Nome do deck')} placeholder={tx('Nome do deck')} enterKeyHint="done" onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }} /></label>
              <button className="ep-btn" onClick={() => setShowEpic(true)} title={tx('Epificar nomes: sugestões de nomes épicos para este deck')} aria-label={tx('Epificar nomes')}>✨</button>
              {(deck.commanders?.[0] || deck.cover) && deck.art?.[deck.commanders?.[0] || deck.cover] && <button className="hero-src small" onClick={() => setHeroSrc(heroSrc === 'edicao' ? 'escolhida' : 'edicao')} title={heroSrc === 'edicao' ? tx('Fundo: a arte da edição. Clica para usar a arte escolhida (a tua imagem)') : tx('Fundo: a arte escolhida (a tua imagem). Clica para usar a arte da edição, sem moldura')} aria-label={tx('Arte do fundo')}>🖼</button>}
              <div className="seg viewby"><button className={deckView === 'grelha' ? 'on' : ''} onClick={() => setDeckView('grelha')}><i>▦</i><span>{tx('Grelha')}</span></button><button className={deckView === 'pilhas' ? 'on' : ''} onClick={() => setDeckView('pilhas')}><i>▤</i><span>{tx('Pilhas')}</span></button><button className={deckView === 'lista' ? 'on' : ''} onClick={() => setDeckView('lista')}><i>☰</i><span>{tx('Lista')}</span></button></div>
              </div>
              <ColorStrip data={data} deck={deck} className="cs-top" />
              {deckView !== 'lista' && <div className="grid-autos">{(!fmt.size[1] || total < fmt.size[1]) && <button className="auto-btn" onClick={() => setShowAuto(true)}>✦ {tx('Completar deck automaticamente')}</button>}<button className="ai-btn" onClick={() => setShowAI(true)}>✦ {tx('Assistente IA')} <span className="muted small">({tx('extra')})</span></button></div>}  {/* no telemóvel o painel do deck (onde estes vivem) está escondido */}
              {deckView !== 'lista' ? <><DeckGrid stacks={deckView === 'pilhas'} {...{ data, deck, fmt, act, ctx }} lead={<UndoBtns act={act} hist={histN} />} /><DeckActions bar {...{ data, deck, ctx, act, delDeck, setShowImport, setShowRefresh }} /></> : <div className="deck-mobile"><DeckPanel {...{ data, deck, setDeck, fmt, ctx, act, issues, errors, total, delDeck, setShowImport, setShowAuto, setShowAI, setShowRefresh, setShowEpic, hist: histN }} /></div>}
            </div>
          )}
        </main>
      </div></BadCards.Provider>}

      <footer className="foot">
        <div><ForgeBrand /></div>
        {tx('Dados:')} <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a> {tx('e')} <a href="https://commanderspellbook.com" target="_blank" rel="noreferrer">Commander Spellbook</a> · {tx('atualizados {date} · {cards} cartas, {combos} combos.', { date: data.meta.built.slice(0, 10), cards: data.meta.cards.toLocaleString(LOCALE), combos: data.meta.combos.toLocaleString(LOCALE) })}{' '}

        {tx('Conteúdo de fã não oficial, permitido pela Fan Content Policy. Não aprovado nem apoiado pela Wizards. Partes dos materiais usados são propriedade da Wizards of the Coast. ©Wizards of the Coast LLC.')}
      </footer>

      {open && <CardModal key={open.i} c={open} {...{ data, deck, fmt, ctx, act }} onClose={() => setOpen(null)} />}
      {showWizard && <NewDeckWizard data={data} fmtInit={deck.format} onCancel={() => setShowWizard(false)}
        onImport={format => { setShowWizard(false); dirty.current = false; draft.current++; setDeckRaw(emptyDeck(format)); setSaveState(''); setShowImport(true) }}
        onCreate={(d, auto, goTab = 'deck') => {
        setShowWizard(false); dirty.current = true; draft.current++; setDeckRaw(d); setSaveState('')
        setDeckView('grelha'); setTab(goTab)
        if (auto) setTimeout(() => setShowAuto(true), 50)
      }} />}
      {themeDlg && data && <ThemeArtDialog data={data} deck={deck} onClose={() => setThemeDlg(false)} onApply={(th, replace) => { setThemeDlg(false); themeArts(th, { replace }) }} />}
      {artCard && <ArtPicker c={artCard.c || artCard} initAlter={artCard.alter || false} deck={deck} data={data} act={act} onClose={() => setArtCard(null)} />}
      {scan && data && <CardScan data={data} onPick={c => act.add(c)} onClose={() => setScan(false)} />}
      {showEpic && <Suspense fallback={null}><EpicDialog data={data} decks={[deck]} taken={decks.filter(d => d.id !== deck.id).map(d => d.name)} onClose={() => setShowEpic(false)}
        onApply={async list => { for (const ch of list) setDeck(d => ({ ...d, ...(ch.name ? { name: ch.name } : {}), ...(ch.notes ? { notes: addNotes(d.notes, ch.notes) } : {}) })); say(list.some(c => c.name) ? tx('Nome mudado: {name}', { name: list.find(c => c.name).name }) : tx('Descrição guardada nas notas.')) }} /></Suspense>}
      {showAI && <AIDialog {...{ data, deck, fmt, ctx, act, setDeck, issues, seed: aiSeed, onClose: () => { setShowAI(false); setAiSeed(null) } }} />}
      {showAuto && <AutoBuildDialog {...{ data, deck, fmt, ctx, setDeck, say, act, onClose: () => setShowAuto(false) }} />}
      {showRefresh && <RefreshDialog {...{ data, deck, setDeck, say, onClose: () => setShowRefresh(false) }} />}
      {showImport && <ImportDialog {...{ data, deck, setDeck, say, onClose: () => setShowImport(false), onImported: () => setTab('analise') }} />}
      {block && (
        <div className="modal-bg">
          <div className="modal confirm" role="alertdialog" aria-label={tx('Os ratings deste deck vão recomeçar')}>
            <h3>{tx('Os ratings deste deck vão recomeçar')}</h3>
            <p className="muted">{tx('A lista mudou {p} desde que ganhou os ratings (o máximo é 10%). Se gravares assim, as estrelas amarelas, azuis e vermelhas e o rating casual recomeçam do zero; os jogos antigos ficam na história. Os troféus seguem a regra deles.', { p: `${Math.round(chg * 100)}%` })}</p>
            <div className="row-btns"><button className="primary" onClick={undo} autoFocus>↶ {tx('Desfazer a última alteração')}</button><button className="danger" onClick={() => setOkReset(true)}>{tx('Continuar e recomeçar os ratings')}</button></div>
          </div>
        </div>
      )}
      <UpscaleJobs />
      {toast && <div className="toast">{toast.msg}{toast.undo && histN[0] > 0 && <button className="link toast-undo" onClick={undo}>↶ {tx('Desfazer')}</button>}</div>}
      {data && <KwPeek data={data} />}
      <LiveBar guest={guest} data={data} go={m => { setColMode(m); setSection('coliseu') }} />
      {!guest && <ApkBanner />}
      {!guest && <DesktopUpdBanner />}
      {noServer && <p className="sto-noserver" role="alert">🖧 {tx('O teu servidor não respondeu: abriu-se o Grimório deste computador, com os dados daqui. Juntam-se quando a ligação voltar.')} <button className="link plain" onClick={() => setNoServer(false)} aria-label={tx('Fechar')}>✕</button></p>}
    </div>
  )
}

// ⇩ junto ao comandante: tirá-lo do comando sem o perder (lista nativa: funciona igual no telemóvel)
export function DemoteSel({ c, act }) {
  return <select className="demote" value="" onClick={e => e.stopPropagation()} onChange={e => { if (e.target.value) act.demote(c, e.target.value) }} title={tx('Tirar do comando')} aria-label={tx('Tirar do comando')}>
    <option value="">⇩</option><option value="sub">♕ {tx('Passar a subcomandante')}</option><option value="main">＋ {tx('Só no deck')}</option>
    <option value="maybe">→ Maybeboard</option><option value="out">✕ {tx('Tirar do deck')}</option>
  </select>
}

// «Copiar lista»: o formato de cada site (o TappedOut lia a secção «Commander» como companion)
function CopyList({ deck, data, act, onClose }) {
  // as cartas sem edição escolhida levam a da imagem que se vê no deck (pergunta-se ao Scryfall o set e o nº)
  const [shown, setShown] = useState(null), [shownErr, setShownErr] = useState('')
  useEffect(() => { let on = true; shownPrints(data, deck).then(x => on && setShown(x)).catch(e => on && setShownErr(e.message)); return () => { on = false } }, [data, deck])
  const deckX = shown ? { ...deck, prints: { ...shown, ...(deck.prints || {}) } } : deck
  const [site, setSite] = useState(() => { try { return localStorage.getItem('grimorio.copySite') || 'grimorio' } catch { return 'grimorio' } })
  useEffect(() => { try { localStorage.setItem('grimorio.copySite', site) } catch { /* sem armazenamento */ } }, [site])
  // o TappedOut só conhece as edições físicas normais: as que estão no vocabulário de edições (sem promos nem digitais, como
  // ME1, P23, VMA) e sem a antologia Duel Decks (DVD, EVG, GVL, JVC); as outras vão sem edição
  const setOk = VOC.on ? k => VOC.sets.has(k) && !['dvd', 'evg', 'gvl', 'jvc'].includes(k) : undefined
  const blocks = exportFor(deckX, site, { setOk })
  const cp = async t => { try { await navigator.clipboard.writeText(t); act.say(tx('Lista copiada.')) } catch { act.say(tx('O browser não deixou copiar; seleciona o texto e copia à mão.')) } }
  const hint = { grimorio: tx('Moxfield, Grimório e afins: secções Commander / Deck / Sideboard / Maybeboard, com a edição de cada carta.'),
    tappedout: tx('TappedOut: cola cada bloco na caixa com o mesmo nome (Mainboard, Sideboard, Maybeboard); o comandante vai marcado *CMDR*.'),
    archidekt: tx('Archidekt: uma caixa só; a zona de cada carta vai entre [ ] (Commander, Sideboard, Maybeboard).'),
    nomes: tx('Só os nomes, com as secções: MTG Arena, MTGO, Cockatrice e quase todos os sites.') }
  const SITES = [['grimorio', 'Moxfield / Grimório', tx('secções e edição de cada carta')], ['tappedout', 'TappedOut', tx('um bloco por caixa, *CMDR*')],
    ['archidekt', 'Archidekt', tx('uma caixa, zona entre [ ]')], ['nomes', tx('Só nomes'), tx('Arena, MTGO, Cockatrice…')]]
  const nCards = Object.values(deck.main).reduce((a, q) => a + q, 0) + (deck.commanders?.length || 0)
  const all = blocks.map(b => (b.label && blocks.length > 1 ? `${b.label}\n${b.text}` : b.text)).join('\n\n')
  const save = () => {
    const u = URL.createObjectURL(new Blob([all], { type: 'text/plain;charset=utf-8' })), a = document.createElement('a')
    a.href = u; a.download = `${(deck.name || 'deck').replace(/[\\/:*?"<>|]+/g, ' ').trim()} (${site}).txt`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 2000)
  }
  return createPortal(<div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className="modal copy-list" role="dialog" aria-label={tx('Copiar lista')}>
      <header className="cl-top"><h3>⧉ {tx('Copiar lista')} <small className="muted">{deck.name}</small></h3><button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button></header>
      <div className="cl-sites" role="tablist">{SITES.map(([k, l, d]) => (
        <button key={k} role="tab" aria-selected={site === k} className={site === k ? 'on' : ''} onClick={() => setSite(k)}><b>{l}</b><small>{d}</small></button>
      ))}</div>
      <p className="muted small cl-hint">{hint[site]}</p>
      <p className="small cl-sum">{tx('{n} cartas', { n: nCards })}{!shown && !shownErr ? ` · ${tx('a juntar as edições das artes que se veem no deck…')}` : ''}
        {shownErr && <span className="bad-t"> · {tx('Sem ligação ao Scryfall: as cartas sem edição escolhida vão só com o nome.')}</span>}</p>
      {blocks.map(b => <section key={b.label || 'x'} className="cl-block">
        <div className="cl-h"><b>{b.label || tx('Lista')} <small className="muted">{tx('{n} linhas', { n: b.text.split('\n').filter(x => x.trim()).length })}</small></b>
          <button className="primary small" onClick={() => cp(b.text)}>⧉ {b.label ? tx('Copiar {z}', { z: b.label }) : tx('Copiar')}</button></div>
        <textarea readOnly value={b.text} rows={Math.min(10, b.text.split('\n').length)} onFocus={e => e.target.select()} spellCheck={false} />
      </section>)}
      <div className="row-btns cl-foot"><button className="small" onClick={save}>⬇ {tx('Descarregar .txt')}</button>{blocks.length > 1 && <button className="small" onClick={() => cp(all)}>⧉ {tx('Copiar tudo')}</button>}<button className="small" onClick={onClose}>{tx('Fechar')}</button></div>
    </div></div>, document.body)
}

// As ações do deck (importar, atualizar, copiar, descarregar, proxies, tokens, eliminar): no painel do computador e, em
// ecrãs de toque ou estreitos (painel escondido), numa barra por baixo da grelha (.deck-bar). ds: só no painel, que tem o lote de alter arts
function DeckActions({ data, deck, ctx, act, ds, delDeck, setShowImport, setShowRefresh, bar = false }) {
  const [proxies, setProxies] = useState(() => !bar && pxSaved()?.where === 'deck')  // reabre depois de um reload (só uma das duas)
  const [copyOpen, setCopyOpen] = useState(false)
  const copy = () => setCopyOpen(true)  // escolher o site: cada um lê a lista à sua maneira
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([exportList(deck)], { type: 'text/plain' }))
    a.download = `${deck.name.replace(/[^\w\- ]+/g, '')}.txt`
    a.click()
  }
  return (
    <div className={bar ? 'deck-actions deck-bar' : 'deck-actions'} role={bar ? 'toolbar' : undefined} aria-label={bar ? tx('Ações do deck') : undefined}>
        <button onClick={() => setShowImport(true)}>{tx('Importar')}</button>
        {deck.id && <button onClick={() => setShowRefresh(true)} title={sourceOf(deck) ? tx('Voltar a ler {url}', { url: sourceOf(deck) }) : tx('Ler artes, capa e lista do site de onde veio o deck')}>⟳ {tx('Atualizar do site')}</button>}
        <button onClick={copy}>{tx('Copiar lista')}</button>
        {copyOpen && <CopyList deck={deck} data={data} act={act} onClose={() => setCopyOpen(false)} />}
        <button onClick={download}>{tx('Descarregar')}</button>
        <button onClick={() => setProxies(true)} title={tx('Lista com edições, ZIP com as imagens ou folha para imprimir')}>🖨 {tx('Proxies')}</button>
        {proxies && <ProxyDialog data={data} deck={deck} ctx={ctx} where="deck" onClose={() => setProxies(false)} />}
        {ds && Object.keys(deck.main).length > 0 && <button onClick={() => ds.open(null)} title={tx('Alter arts para o deck todo, com filtros (só criaturas, sem terrenos…)')}>✨ {tx('Alter arts do deck')}</button>}
        {ds && Object.keys(deck.main).length > 0 && <ThemeArtBtn {...{ data, deck, act }} />}
        {(deck.commanders?.length > 0 || Object.keys(deck.main).length > 0) && <TokensBtn {...{ deck, act }} />}
        {deck.id && <button className="danger" onClick={delDeck}>{tx('Eliminar')}</button>}
      </div>
  )
}

function DeckPanel({ data, deck, setDeck, fmt, ctx, act, issues, errors, total, delDeck, setShowImport, setShowAuto, setShowAI, setShowRefresh, setShowEpic, hist }) {
  const bad = useContext(BadCards)
  const [viewBy, setViewBy] = useState(deck.groups?.length ? 'grupos' : 'tipo')
  const ds = useDeckSel()
  const fold = useFolded()
  const bySec = viewBy === 'grupos' && deck.groups?.length
  const [gm, setGm] = useGroupMode()
  const secOf = new Map()
  if (bySec) for (const g of deck.groups) for (const n of g.cartas) if (!secOf.has(n)) secOf.set(n, g.nome)
  const groups = {}, lab = {}
  if (bySec) for (const [n, q] of Object.entries(deck.main)) (groups[secOf.get(n) || 'Outras'] ||= []).push([n, q, data.byName.get(n)])
  else {
    const all = Object.entries(deck.main).map(([n, q]) => [data.byName.get(n), q]).filter(([c]) => c)
    for (const g of groupCards(all, gm)) { groups[g.key] = g.items.map(([c, q]) => [c.n, q, c]); lab[g.key] = g.label }
    for (const [n, q] of Object.entries(deck.main)) if (!data.byName.get(n)) (groups.Desconhecidas ||= []).push([n, q, undefined])
  }
  const order = bySec ? [...deck.groups.map(g => g.nome), 'Outras'].filter((t, k, a) => groups[t] && a.indexOf(t) === k) : Object.keys(groups)
  const fk = t => (bySec ? `ia:${t}` : t)  // chave da categoria fechada (as secções da IA à parte dos tipos)
  const [min, max] = fmt.size
  const zones = ['main', ...(fmt.side ? ['side'] : []), 'maybe']
  // chamada como função e não como componente: um componente definido aqui dentro seria outro a cada render e o
  // React remontava todas as linhas (perdia-se o scroll da lista ao abrir uma carta)
  const subs = subsOf(deck)
  // ⇄ nos subcomandantes e nos comandantes possíveis do maybeboard: passa a comandante (o atual fica como subcomandante)
  const swapBtn = (c, zone) => fmt.cmd && c && (zone === 'main' ? subs.includes(c.n) : zone === 'maybe' && canBeCommander(c, fmt)) &&
    <button className="sub-swap" onClick={() => act.promote(c)} title={tx('Trocar para comandante: o atual fica no deck como subcomandante')} aria-label={tx('Trocar {c} para comandante', { c: c.n })}>⇄♛</button>
  const row = ({ n, q, c, zone }) => (
    <li key={`${zone}:${n}`} className={`row${zone === 'main' && subs.includes(n) ? ' is-sub' : ''}${ds.sel?.has(n) ? ' picked' : ''}`} data-card={n} {...(zone === 'main' ? badProps(bad, n) : {})}>
      {ds.sel && c && zone !== 'maybe' && <input type="checkbox" className="row-chk" checked={ds.sel.has(n)} onChange={() => ds.toggle(n)} aria-label={n} />}
      <span className="qty">
        <button onClick={() => c && act.remove(c, zone, 1)} aria-label={tx('Menos')}>−</button>
        <b>{q}</b>
        <button onClick={() => c && act.add(c, zone, 1)} aria-label={tx('Mais')}>+</button>
      </span>
      {c && <img className="row-art" src={img(c, 'art_crop', false, pidOf(deck, n))} alt="" loading="lazy" onClick={() => (ds.sel ? zone !== 'maybe' && ds.toggle(n) : act.open(c))} {...pressPeek(c, pidOf(deck, n))} />}
      <span className="row-main">
      {zone === 'main' && subs.includes(n) && <span className="sub-badge" title={tx('Subcomandante: carta normal do deck que pode trocar com o comandante')}>♕</span>}
      <button className="row-name" onClick={() => c && (ds.sel ? zone !== 'maybe' && ds.toggle(n) : act.open(c))} {...(c ? pressPeek(c, pidOf(deck, n)) : {})} onMouseEnter={e => c && showCardPeek(e, c, pidOf(deck, n))} onMouseLeave={e => { if (!e.relatedTarget?.closest?.('.peek-flip')) hideCardPeek() }}>{n}</button>
      {c?.df ? <button className="peek-flip" title={tx('Ver a outra face (ou tecla F com o rato na carta)')} aria-label={tx('Outra face de {c}', { c: n })} onMouseEnter={e => { if (!peekOpen()) showCardPeek(e, c, pidOf(deck, n)) }} onClick={e => { if (!peekOpen()) showCardPeek(e, c, pidOf(deck, n)); flipCardPeek() }} onMouseLeave={e => { if (!e.relatedTarget?.closest?.('.row-name')) hideCardPeek() }}>⟲</button> : null}
      {c && <Mana cost={c.mc} />}
      {swapBtn(c, zone)}
      </span>
      {c && <MoveMenu label={tx('Mover {card}', { card: n })} to={zones.filter(z => z !== zone)} onMove={z => act.move(c, zone, z)} />}
    </li>
  )
  return (
    <div className="deck">
      <div className="dp-name"><input className="deck-name" value={deck.name} onChange={e => setDeck(d => ({ ...d, name: e.target.value }))} aria-label={tx('Nome do deck')} />
        <button className="ep-btn" onClick={() => setShowEpic(true)} title={tx('Epificar nomes: sugestões de nomes épicos para este deck')} aria-label={tx('Epificar nomes')}>✨</button></div>
      <label className="fmt">
        <span>{tx('Formato')}</span>
        <select value={deck.format} onChange={async e => { const f = e.target.value; if (Object.keys(deck.main).length && !(await ask('formato', { title: tx('Mudar o formato para {f}?', { f: FORMAT[f]?.name || f }), body: tx('As cartas ficam; a validação, as metas e as sugestões passam a ser as do novo formato.'), ok: tx('Mudar'), danger: false }))) return; setDeck(d => ({ ...d, format: f })) }}>
          {['Multijogador', 'Construído', 'Arena', 'Outros'].map(g => (
            <optgroup key={g} label={tx(g)}>{FORMATS.filter(f => f.group === g).map(f => <option key={f.key} value={f.key}>{f.name}</option>)}</optgroup>
          ))}
        </select>
      </label>
      <label className="chk" title={tx('Pode ter cartas proibidas, banidas ou de fora do formato. Só joga em modo casual (Laboratório, torneios e Arena casuais) e só tem rating casual.')}><input type="checkbox" checked={!!deck.casual} onChange={async e => { const on = e.target.checked; if (await casualAsk(on)) setDeck(d => ({ ...d, casual: on || undefined })) }} /> {tx('Deck casual (pode violar as regras do formato)')}</label>
      {fmt.cmd === 'commander' && (
        <label className="fmt">
          <span>{tx('Bracket alvo')}</span>
          <select value={deck.bracket || ''} onChange={e => setDeck(d => ({ ...d, bracket: e.target.value ? +e.target.value : null }))}>
            <option value="">{tx('— sem alvo —')}</option>
            <option value="1">1 · {tx('Exibição')}</option><option value="2">2 · {tx('Base (pré-construídos)')}</option>
            <option value="3">3 · {tx('Melhorado (até 3 Game Changers)')}</option><option value="4">4 · {tx('Otimizado')}</option><option value="5">5 · cEDH</option>
          </select>
        </label>
      )}
      <ColorStrip data={data} deck={deck} />
      <div className={`count ${errors ? 'bad' : 'ok'}`}>
        <b>{total}</b><span>/ {max ? max : `${min}+`}</span>
        <span className="pill">{errors ? tx('{n} problema|{n} problemas', { n: errors }) : tx('válido')}</span>
      </div>
      <UndoBtns act={act} hist={hist} />
      {(!fmt.size[1] || total < fmt.size[1]) && (
        <button className="auto-btn" onClick={() => setShowAuto(true)}>✦ {tx('Completar deck automaticamente')}</button>
      )}
      <button className="ai-btn" onClick={() => setShowAI(true)}>✦ {tx('Assistente IA')} <span className="muted small">({tx('extra')})</span></button>
      <label className="grp-by"><span>{tx('Agrupar')}</span><select value={gm} onChange={e => { setGm(e.target.value); setViewBy('tipo') }} aria-label={tx('Agrupar por')}>{GROUP_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {deck.groups?.length > 0 && (
        <div className="seg viewby"><button className={viewBy === 'tipo' ? 'on' : ''} onClick={() => setViewBy('tipo')}><span>{tx('Por tipo')}</span></button><button className={viewBy === 'grupos' ? 'on' : ''} onClick={() => setViewBy('grupos')}><span>{tx('Por secções (IA)')}</span></button><button className="link small viewby-x" onClick={() => { setViewBy('tipo'); act.clearGroups() }} title={tx('Apagar as secções da IA deste deck')}>✕ {tx('remover secções')}</button></div>
      )}
      {issues.length > 0 && (
        <ul className="issues">{issues.slice(0, 6).map((i, k) => <li key={k} className={i.nivel}>{i.msg}</li>)}{issues.length > 6 && <li className="muted">{tx('+{n} — ver Análise', { n: issues.length - 6 })}</li>}</ul>
      )}

      {fmt.cmd && (
        <section>
          <h4>{fmt.cmd === 'oathbreaker' ? 'Oathbreaker' : tx('Comandante')}</h4>
          {deck.commanders.length ? deck.commanders.map(n => {
            const c = data.byName.get(n)
            return c && (
              <div key={n} className={`cmd${ds.sel?.has(n) ? ' picked' : ''}`} onClick={() => (ds.sel ? ds.toggle(n) : act.open(c))}>
                <img src={img(c, 'art_crop', false, pidOf(deck, n))} alt="" /><div><b>{n}</b><Mana cost={c.mc} /></div>
                <DemoteSel c={c} act={act} />
                <button onClick={e => { e.stopPropagation(); act.setCommander(c) }} aria-label={tx('Retirar')}>×</button>
              </div>
            )
          }) : <><p className="muted small">{tx('Na pesquisa, usa ♛ numa carta lendária, ou escolhe uma sugestão:')}</p><CmdSuggest data={data} deck={deck} fmt={fmt} ctx={ctx} act={act} /></>}
          {subs.length > 0 && <p className="small subs-line"><span className="muted">{tx('Subcomandantes')}:</span> {subs.map(n => { const c = data.byName.get(n); return c && <button key={n} className="chip" onClick={() => act.promote(c)} title={tx('Trocar para comandante: o atual fica no deck como subcomandante')}>⇄ {n.split(',')[0]}</button> })}</p>}
          {fmt.cmd === 'oathbreaker' && (
            <p className="small">{tx('Assinatura:')} {deck.signature ? <button className="link" onClick={() => act.open(data.byName.get(deck.signature))}>{deck.signature}</button> : <span className="muted">{tx('usa ✦ num instantâneo ou feitiço')}</span>}</p>
          )}
        </section>
      )}

      {order.length > 0 && <div className="cat-tools"><SelBar s={ds} {...{ deck, data, act }} /><FoldAll keys={[...order.map(fk), ...(count(deck.side) ? ['side'] : []), ...(count(deck.maybe || {}) ? ['maybe'] : [])]} f={fold} /></div>}
      {order.map(t => (
        <section key={t} className="cat">
          <CatHead label={GROUP_L[t] || lab[t] || t} cards={groups[t].map(([, q, c]) => [c, q])} shut={fold.shut(fk(t))} onToggle={() => fold.toggle(fk(t))} />
          {!fold.shut(fk(t)) && <>
            {t === 'Land' && <BasicBar {...{ data, deck, ctx, act }} />}
            <ul>{groups[t].sort((a, b) => (a[2]?.cmc ?? 0) - (b[2]?.cmc ?? 0) || a[0].localeCompare(b[0])).map(([n, q, c]) => row({ n, q, c, zone: 'main' }))}</ul>
          </>}
        </section>
      ))}
      {order.length > 0 && !groups.Land && <section><h4>{tx('Terrenos básicos')}</h4><BasicBar {...{ data, deck, ctx, act }} /></section>}
      {!order.length && <p className="muted small empty-hint">{tx('Deck vazio. Usa o')} <b>✦ {tx('Novo deck')}</b> {tx('(escolhe 3 a 10 cartas e o Grimório completa o resto), procura cartas, ou escolhe sementes em')} <b>{tx('Sugestões')}</b>.</p>}

      {count(deck.side) > 0 && (
        <section className="cat">
          <CatHead label="Sideboard" cards={Object.entries(deck.side).map(([n, q]) => [data.byName.get(n), q])} shut={fold.shut('side')} onToggle={() => fold.toggle('side')} />
          {!fold.shut('side') && <ul>{Object.entries(deck.side).map(([n, q]) => row({ n, q, c: data.byName.get(n), zone: 'side' }))}</ul>}
        </section>
      )}
      {count(deck.maybe || {}) > 0 && (
        <section className="cat maybe">
          <CatHead label="Maybeboard" cards={Object.entries(deck.maybe).map(([n, q]) => [data.byName.get(n), q])} shut={fold.shut('maybe')} onToggle={() => fold.toggle('maybe')}><small className="cat-note">{tx('fora do deck')}</small></CatHead>
          {!fold.shut('maybe') && <ul>{Object.entries(deck.maybe).map(([n, q]) => row({ n, q, c: data.byName.get(n), zone: 'maybe' }))}</ul>}
        </section>
      )}

      <DeckActions {...{ data, deck, ctx, act, ds, delDeck, setShowImport, setShowRefresh }} />
      <textarea className="notes" placeholder={tx('Notas do deck…')} value={deck.notes} onChange={e => setDeck(d => ({ ...d, notes: e.target.value }))} />
    </div>
  )
}

// ⟳ Atualizar do site: volta a ler o deck pelo link de origem; traz as artes próprias (TappedOut), as edições
// e a capa; a lista (deck, sideboard, maybeboard) só se for pedido.
function RefreshDialog({ data, deck, setDeck, say, onClose }) {
  useBackClose(true, onClose)  // «voltar» do telemóvel fecha esta janela
  const [url, setUrl] = useState(sourceOf(deck))
  const [got, setGot] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [list, setList] = useState(false)
  const read = async () => {
    setBusy(true); setErr(''); setGot(null)
    try {
      const r = await fetch(`/api/import?url=${encodeURIComponent(url.trim())}`), j = await r.json()
      if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`)
      const p = parseList(j.text, data)
      setGot({ j, p, ...(await importExtras(data, p, j)) })
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }
  useEffect(() => { if (url) read() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const diff = got && (() => {  // diferenças da lista: cartas que entram / saem do deck principal
    const a = { ...deck.main }, b = { ...got.p.main }
    for (const n of deck.commanders) a[n] = (a[n] || 0) + 1
    for (const n of got.p.commanders) b[n] = (b[n] || 0) + 1
    let plus = 0, minus = 0
    for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = (b[n] || 0) - (a[n] || 0); if (x > 0) plus += x; else minus -= x }
    return { plus, minus, side: count(got.p.side) - count(deck.side), maybe: count(got.p.maybe) }
  })()
  const apply = () => {
    const { j, p, art, prints } = got
    setDeck(d => ({ ...d, art, prints: { ...(d.prints || {}), ...prints }, source: url.trim(),
      ...(list ? { commanders: p.commanders.length ? p.commanders : d.commanders, main: p.main, side: p.side, maybe: p.maybe, groups: [] } : {}) }))
    say(tx('Atualizado do site: {arts} artes próprias, {prints} edições', { arts: Object.keys(art).length, prints: Object.keys(prints).length }) + (j.cover ? tx(', capa') : '') + (list ? tx(' e a lista') : '') + '.')
    onClose()
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal import refresh" onClick={e => e.stopPropagation()}>
        <h3>⟳ {tx('Atualizar do site')}</h3>
        <div className="url-row">
          <input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && url.trim() && read()} placeholder={tx('Link do deck no TappedOut, Moxfield, Archidekt…')} />
          <button onClick={read} disabled={!url.trim() || busy}>{busy ? tx('A ler…') : tx('Ler')}</button>
        </div>
        {!sourceOf(deck) && <p className="muted small">{tx('Este deck não guardou de onde veio: cola o link uma vez e fica guardado.')}</p>}
        {err && <p className="small bad-t">{err}</p>}
        {got && <>
          <ul className="small rf-sum">
            <li><b>{Object.keys(got.art).length}</b> {tx('artes próprias do site')}{Object.keys(got.art).length ? ` ${tx('(as imagens que o dono escolheu, incluindo alteradas)')}` : ''}</li>
            <li><b>{Object.keys(got.prints).length}</b> {tx('edições indicadas na lista')}</li>
            <li>{tx('Capa:')} {got.j.cover ? tx('sim, a do site') : tx('o site não tem; fica a atual')}</li>
          </ul>
          {Object.keys(got.art).length > 0 && <div className="rf-arts">{Object.entries(got.art).slice(0, 12).map(([n, u]) => <img key={n} src={u} alt={n} title={n} loading="lazy" />)}</div>}
          <label className="chk"><input type="checkbox" checked={list} onChange={e => setList(e.target.checked)} /> {tx('Substituir também a lista pela do site')} {diff && <span className="muted">({diff.plus || diff.minus ? tx('+{plus} −{minus} no deck', diff) : tx('deck igual')}{diff.side ? `, sideboard ${diff.side > 0 ? '+' : ''}${diff.side}` : ''}{diff.maybe ? tx(', {maybe} no maybeboard', diff) : ''})</span>}</label>
          <div className="row-btns"><button className="primary" onClick={apply}>{tx('Atualizar')}</button><button onClick={onClose}>{tx('Cancelar')}</button></div>
        </>}
      </div>
    </div>
  )
}

function ImportDialog({ data, deck, setDeck, say, onClose, onImported }) {
  useBackClose(true, onClose)  // «voltar» do telemóvel fecha esta janela
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [info, setInfo] = useState(null)
  const [fetching, setFetching] = useState(false)
  const [urlErr, setUrlErr] = useState('')
  const fromUrl = async () => {
    setFetching(true); setUrlErr('')
    try {
      const r = await fetch(`/api/import?url=${encodeURIComponent(url.trim())}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`)
      setText(j.text); setInfo(j)
    } catch (e) { setUrlErr(e.message) }
    setFetching(false)
  }
  const [mode, setMode] = useState('replace')
  const [community, setCommunity] = useState(false)  // deck de outra pessoa (comunidade), não meu
  const [busy, setBusy] = useState(false)
  const go = async () => {
    const p = parseList(text, data)
    setBusy(true)
    const { prints, art } = await importExtras(data, p, info)  // edições (Scryfall) e arte própria do site
    setBusy(false)
    const src = info ? { source: url.trim() } : {}
    // formato: o do site se a lista for legal nele; senão detectado pelas cartas (link, ou lista colada num deck vazio)
    const fx = (info || !count(deck.main)) && mode === 'replace' ? fixFormat(data, p, info?.format) : null
    setDeck(d => {
      // substituir: as cartas que já estavam no deck e continuam na lista ficam com a edição, a arte própria (alter arts),
      // a divisão por artes e a receita que tinham — escolhas do utilizador valem mais do que as da lista/site
      const inList = new Set([...Object.keys(p.main), ...Object.keys(p.side), ...Object.keys(p.maybe), ...p.commanders])
      const keep = o => Object.fromEntries(Object.entries(o || {}).filter(([n]) => inList.has(n)))
      const keptArt = keep(d.art), artUrls = new Set(Object.values(keptArt))
      if (mode === 'replace') return { ...d, community: community || undefined, ...(info ? { name: info.name || d.name } : {}), ...(fx ? { format: fx.format } : {}), commanders: p.commanders.length ? p.commanders : d.commanders, main: p.main, side: p.side, maybe: p.maybe,
        prints: { ...prints, ...keep(d.prints) }, art: { ...art, ...keptArt }, split: keep(d.split), artRecipe: Object.fromEntries(Object.entries(d.artRecipe || {}).filter(([u]) => artUrls.has(u))), ...src, groups: [] }
      const z = k => { const o = { ...(d[k] || {}) }; for (const [n, q] of Object.entries(p[k])) o[n] = (o[n] || 0) + q; return o }
      return { ...d, main: z('main'), side: z('side'), maybe: z('maybe'), prints: { ...(d.prints || {}), ...prints }, art: { ...(d.art || {}), ...art }, commanders: [...new Set([...d.commanders, ...p.commanders])] }
    })
    say(tx('Importadas {n} cartas', { n: count(p.main) + count(p.side) + p.commanders.length }) + (count(p.maybe) ? tx(' (+{n} no maybeboard)', { n: count(p.maybe) }) : '') + (Object.keys(art).length ? tx(' · {n} artes do site', { n: Object.keys(art).length }) : '')
      + (fx ? (fx.detected ? tx(' · formato detetado: {fmt}', { fmt: FORMAT[fx.format].name }) : tx(' · formato do site: {fmt}', { fmt: FORMAT[fx.format].name })) : '')
      + (p.unknown.length ? tx('; {n} desconhecidas: {list}', { n: p.unknown.length, list: p.unknown.slice(0, 4).join(', ') }) : '') + '.', true)
    onClose()
    onImported?.()
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal import" onClick={e => e.stopPropagation()}>
        <h3>{tx('Importar deck')}</h3>
        <div className="url-row">
          <input value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && url.trim() && fromUrl()} placeholder={tx('Link do deck: Moxfield, Archidekt, TappedOut, MTGGoldfish, Deckstats, MTGTop8, Scryfall…')} />
          <button onClick={fromUrl} disabled={!url.trim() || fetching}>{fetching ? tx('A buscar…') : tx('Ir buscar')}</button>
        </div>
        {urlErr && <p className="small bad-t">{urlErr}</p>}
        {info && <p className="small ok-t">{tx('«{name}» de {src}', { name: info.name, src: info.source })}{info.format ? ` · ${FORMAT[info.format]?.name || info.format}` : ''}: {tx('revê a lista e importa. Depois disso abre-se o diagnóstico com as melhorias.')}</p>}
        <p className="muted small">{tx('Cola uma lista do Arena, Moxfield, Archidekt ou MTGO («4 Lightning Bolt», «1x Sol Ring (CMR) 263 *F*», secções Commander/Deck/Sideboard). A edição indicada fica como estilo da carta.')}</p>
        <textarea autoFocus value={text} onChange={e => setText(e.target.value)} placeholder={'Commander\n1 Atraxa, Praetors\' Voice\n\nDeck\n1 Sol Ring\n...'} />
        <div className="row-btns">
          {mode === 'replace' && <label className="chk small" title={tx('Decks da comunidade: guardados na tua Biblioteca, mas são de outras pessoas; nos torneios e na Arena escolhes se entram')}><input type="checkbox" checked={community} onChange={e => setCommunity(e.target.checked)} /> {tx('🌐 É um deck da comunidade (não é meu)')}</label>}
          <select value={mode} onChange={e => setMode(e.target.value)}><option value="replace">{tx('Substituir o deck {name}', { name: deck.name })}</option><option value="merge">{tx('Juntar ao deck')}</option></select>
          <button className="primary" onClick={go} disabled={!text.trim() || busy}>{busy ? tx('A obter edições…') : tx('Importar')}</button>
          <button onClick={onClose}>{tx('Cancelar')}</button>
        </div>
      </div>
    </div>
  )
}
