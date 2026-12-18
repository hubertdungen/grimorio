// Mesa livre: 2–4 amigos jogam eles mesmos, sem bots e sem motor de regras (como o untap.in ou o Tabletop Simulator).
// O servidor (freetable.py) guarda a mesa e manda a cada um só o que pode ver; aqui desenha-se a mesa do Forge Play
// (tablekit.js + as peças do Board.jsx) e cada gesto vira um comando pequeno (mover, virar, marcadores, vida, dados…).
// As cartas no campo têm x/y no lado de quem as controla: todos veem a mesma arrumação (o lado dos outros ao contrário).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { img } from './data.js'
import { Perm, Hud, MatPick, Arts, artOf, OrbCtx, FsBtn, GameMenuBtns, DrawerChip, TeamOrb, CombatLinks, DamageFx, effectZone } from './Board.jsx'
import { FCard, DayNight, BigCard } from './ForgePlay.jsx'
import { useDrag, STAGE, useOverlap, useStage, useGameFocus, useFlip, spotOn, usePeek, useTableDice, useZoneFlights, onTop, flipFrom } from './tablekit.js'
import { fpPrefs, setFpPrefs, cardVars, CARD_PX, drawerSeat } from './fpprefs.js'
import Friends from './Friends.jsx'
import { remoteOn } from './remote.js'
import { lookup, isCreature, isLand, flipKind, staticPump, spellFx, powTough, protoPt, CT, CT_ICON, meldIndex } from './game.js'
import { FORMAT } from './formats.js'
import { ask } from './confirm.jsx'
import { usePlaying } from './taverna.js'
import { tx, ord } from './i18n.js'
import { play, playFreeLog } from './sfx.js'
import TableChat from './TableChat.jsx'
import { usePen, PEN_COLS } from './tablepen.js'
import { Hands, throttlePtr, useTick, ptrCol } from './ptrs.jsx'
import { useBackClose } from './backnav.js'
import HandLook from './HandLook.jsx'
import SideboardStep from './SideboardStep.jsx'
import { isTouch } from './touch.js'

async function j(url, body) {
  const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.erro || `HTTP ${r.status}`)
  return d
}

const STEPS = [['untap', tx('Desvirar')], ['upkeep', tx('Manutenção')], ['draw', tx('Comprar')], ['main1', tx('Principal 1')], ['combat', tx('Combate')], ['main2', tx('Principal 2')], ['end', tx('Fim')]]  // = freetable.STEPS
const KEYS = 'abcd'
const FROM = { library: tx('da biblioteca'), hand: tx('da mão'), graveyard: tx('do cemitério'), exile: tx('do exílio'), command: tx('da zona de comando'), battlefield: tx('do campo') }
const TO = { library: tx('para o topo da biblioteca'), bottom: tx('para o fundo da biblioteca'), hand: tx('para a mão'), graveyard: tx('para o cemitério'), exile: tx('para o exílio'), command: tx('para a zona de comando'), battlefield: tx('para o campo') }
const HELP_K = 'grimorio.mesalivre.ajuda'
const short = n => String(n || '').split(' // ')[0]
const DESIG = { monarch: ['♛', tx('Monarca')], initiative: ['⚑', tx('Iniciativa')], blessing: ['🏙', tx('Bênção da cidade')] }
const MORE_CT = ['-1/-1', 'shield', 'stun', 'lore', 'time', 'defense', 'oil', 'charge', 'level', 'finality', 'bounty']  // marcadores do submenu
const P_CT = ['experience', 'rad', 'ticket']  // marcadores de jogador (além do veneno e da energia)
const DUNGEONS = ['Tomb of Annihilation', 'Lost Mine of Phandelver', 'Dungeon of the Mad Mage', 'Undercity', "Baldur's Gate Wilderness"]
// o emblema que uma carta dá («you get an emblem with "…"»): o texto entre aspas e o nome do emblema na Scryfall
const emblemOf = (card, data) => { const c = lookup(data, card); const m = c && /emblem with "([^"]+)"/i.exec(c.o); return m ? { name: `${short(c.n)} Emblem`, text: m[1] } : null }
const lsGet = k => { try { return localStorage.getItem(k) } catch { return null } }
const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }

// uma linha do registo (o servidor manda-a estruturada, sem nomes escondidos)
function line(e, who) {
  const P = who(e.s), c = short(e.name), T = who(e.p)
  switch (e.k) {
    case 'start': return tx('A mesa abriu: cada um tem 7 cartas na mão.')
    case 'draw': return tx('{P} compra {n} carta|{P} compra {n} cartas', { P, n: e.n })
    case 'cast': return e.tgn ? tx('{P} lança {c} → {t}', { P, c, t: short(e.tgn) }) : tx('{P} lança {c}', { P, c })
    case 'resolve': return tx('{c} resolve', { c })
    case 'block': return tx('{P} bloqueia {a} com {c}', { P, c, a: short(e.att) })
    case 'shuffle': return tx('{P} baralha a biblioteca', { P })
    case 'mulligan': return tx('{P} faz mulligan (nova mão de {n})', { P, n: e.n })
    case 'move': {
      const fr = e.fr === 'hand' && e.w != null && e.w !== e.s ? tx('da mão de {T}', { T: who(e.w) }) : FROM[e.fr]  // tirada da mão de outro (olhar para a mão)
      return e.tok ? tx('{P}: a ficha {c} sai do campo', { P, c }) : `${P}: ${c || tx('uma carta')} ${fr} ${TO[e.to === 'library' && e.bottom ? 'bottom' : e.to]}`
    }
    case 'flip': return tx('{P} transforma {c}', { P, c: c || tx('uma carta') })
    case 'face': return e.down ? tx('{P} vira uma carta para baixo', { P }) : tx('{P} vira {c} para cima', { P, c })
    case 'attack': return tx('{P} ataca {T} com {c}', { P, T: e.to ? short(e.to) : T, c: c || tx('uma carta virada para baixo') })
    case 'untapall': return tx('{P} desvira tudo', { P })
    case 'token': return tx('{P} cria a ficha {c}', { P, c })
    case 'life': return tx('{T}: vida {v} ({d})', { T, v: e.v, d: e.d > 0 ? `+${e.d}` : e.d })
    case 'poison': return tx('{T}: veneno {v} ({d})', { T, v: e.v, d: e.d > 0 ? `+${e.d}` : e.d })
    case 'dice': return tx('{P} lança {x}', { P, x: e.types.map((t, i) => `${t === 'moeda' ? tx('moeda') : t}: ${t === 'moeda' ? (e.v[i] === 1 ? tx('Cara') : tx('Coroa')) : e.v[i]}`).join(', ') })
    case 'reveal': return tx('{P} revela {c}', { P, c })
    case 'revealtop': return e.always === false ? tx('{P} deixa de revelar o topo da biblioteca', { P }) : e.always ? tx('{P} joga com o topo da biblioteca à vista ({c})', { P, c }) : tx('{P} revela o topo da biblioteca: {c}', { P, c })
    case 'showlib': return e.on ? tx('{P} mostra a biblioteca aos outros', { P }) : tx('{P} volta a esconder a biblioteca', { P })
    case 'revealhand': return tx('{P} revela a mão: {x}', { P, x: (e.names || []).map(short).join(', ') })
    case 'search': return tx('{P} procura na biblioteca', { P })
    case 'peek': return tx('{P} olha para as {n} cartas do topo da biblioteca', { P, n: e.n })
    case 'lookhand': return tx('{P} olha para a mão de {T} ({n} carta)|{P} olha para a mão de {T} ({n} cartas)', { P, T, n: e.n })
    case 'mill': return tx('{P} moi {n} carta (do topo para o cemitério)|{P} moi {n} cartas (do topo para o cemitério)', { P, n: e.n })
    case 'exiletop': return tx('{P} exila {n} carta do topo da biblioteca|{P} exila {n} cartas do topo da biblioteca', { P, n: e.n })
    case 'pass': return tx('Turno {n}: é a vez de {T}', { n: e.turn, T })
    case 'concede': return tx('{P} desiste', { P })
    case 'chat': return `${P}: ${e.text}`
    case 'close': return tx('{P} terminou a mesa', { P })
    case 'propose': return e.p == null ? tx('{P} propõe: empate', { P }) : tx('{P} propõe: ganhou {T}', { P, T })
    case 'dispute': return tx('{P} não concorda com o resultado', { P })
    case 'result': return e.p == null ? tx('Resultado: empate') : tx('Resultado: ganhou {T} 🏆', { T })
    case 'newturn': return tx('{P} começa o turno: desvira tudo e compra {n}', { P, n: e.n })
    case 'newgame': return tx('{P} recomeça o jogo com o mesmo deck', { P })
    case 'energy': return tx('{T}: energia {v} ({d})', { T, v: e.v, d: e.d > 0 ? `+${e.d}` : e.d })
    case 'cmdmg': return tx('{T}: dano de comandante de {c} {v}/21 ({d})', { T, c, v: e.v, d: e.d > 0 ? `+${e.d}` : e.d })
    case 'mark': return e.on ? tx('{T} fica com: {x}', { T, x: DESIG[e.mk]?.[1] || e.mk }) : tx('{T} deixa de ter: {x}', { T, x: DESIG[e.mk]?.[1] || e.mk })
    case 'day': return e.v === 'day' ? tx('{P}: passa a ser dia', { P }) : e.v === 'night' ? tx('{P}: passa a ser noite', { P }) : tx('{P}: nem dia nem noite', { P })
    case 'phase': return e.out ? tx('{P}: {c} sai de fase', { P, c: c || tx('uma carta') }) : tx('{P}: {c} volta à fase', { P, c: c || tx('uma carta') })
    case 'attach': return tx('{P} prende {c} a {T}', { P, c: c || tx('uma carta'), T: short(e.to) || tx('uma carta virada para baixo') })
    case 'sidestart': return tx('Jogo seguinte da série: cada um escolhe o sideboard (até {n} s).', { n: e.n })
    case 'side': return tx('{P} já escolheu o sideboard', { P })
    case 'sidetime': return tx('Acabou o tempo do sideboard: cada um joga com a lista que tinha.')
    case 'gf': return tx('Adversário imaginário: vida {v} ({d})', { v: e.v, d: e.d > 0 ? `+${e.d}` : e.d })
    case 'goad': return e.on ? tx('{P} incita {c}', { P, c: c || tx('uma carta') }) : tx('{P}: {c} deixa de estar incitada', { P, c: c || tx('uma carta') })
    case 'door': return e.on ? tx('{P} abre a porta {x}', { P, x: short((e.name || '').split(' // ')[e.i] || '') }) : tx('{P} fecha a porta {x}', { P, x: short((e.name || '').split(' // ')[e.i] || '') })
    case 'speed': return tx('{T}: velocidade {v}', { T, v: e.v })
    case 'ring': return tx('O Anel tenta {T} ({v}.ª vez)', { T, v: e.v })
    case 'pctr': return tx('{T}: {v} marcadores {ct}', { T, v: e.v, ct: CT[e.ct] || e.ct })
    case 'emblem': return e.on ? tx('{T} recebe um emblema: {c}', { T, c }) : tx('{T} perde o emblema {c}', { T, c })
    case 'meld': return tx('{P} funde {c} e {a} em {r}', { P, c, a: short(e.with), r: short(e.into) })
    case 'solved': return e.on ? tx('{P}: caso resolvido — {c}', { P, c }) : tx('{P}: {c} deixa de estar resolvido', { P, c })
    case 'dungeon': return e.name ? tx('{T}: masmorra {c}, sala {r}', { T, c, r: e.r }) : tx('{T}: masmorra completada', { T })
    default: return e.k
  }
}

function MatModal({ onClose, onMat }) {
  useBackClose(true, onClose)
  return (
    <div className="fp-modal" onClick={onClose}><div className="fp-ask" onClick={e => e.stopPropagation()}>
      <h3>🎨 {tx('Padrão da mesa')}</h3>
      <p className="muted small">{tx('O teu lado da mesa fica com este padrão e os outros jogadores veem-no. Fica guardado neste aparelho.')}</p>
      <MatPick onMat={onMat} />
      <div className="row-btns"><button className="primary" onClick={onClose}>{tx('Feito')}</button></div>
    </div></div>
  )
}

function Help({ onClose }) {
  useBackClose(true, onClose)  // «voltar» do telemóvel fecha esta janela
  const P = fpPrefs(), K = { t: P.tap.toUpperCase(), f: P.flip.toUpperCase() }, T = isTouch()  // as teclas escolhidas em Definições › Mesa; no toque, sem teclas
  return (
    <div className="fp-modal" onClick={onClose}><div className="fp-ask ml-help" onClick={e => e.stopPropagation()}>
      <h3>🃏 {tx('Mesa livre · sem regras')}</h3>
      <p>{tx('Aqui não há bots nem regras automáticas: cada um mexe nas suas cartas, como numa mesa a sério. O que vale é o que combinarem entre vocês.')}</p>
      <ul>
        <li><b>{tx('Comprar')}</b> — {T ? tx('toca duas vezes na tua biblioteca. Um toque abre o menu dela: comprar 2, ver o topo, baralhar, moer, exilar o topo.') : tx('toca duas vezes na tua biblioteca (ou D). Um toque abre o menu dela: comprar 2, ver o topo, baralhar, moer, exilar o topo.')}</li>
        <li><b>{tx('Jogar')}</b> — {T ? tx('arrasta uma carta da mão para o teu lado da mesa (ou toca-lhe duas vezes).') : tx('arrasta uma carta da mão para o teu lado da mesa (ou duplo clique).')}</li>
        <li><b>{tx('Virar (tap)')}</b> — {T ? tx('toca numa carta tua na mesa.') : tx('clica numa carta tua na mesa (ou {k} com o rato por cima).', { k: K.t })}</li>
        <li><b>{tx('Atacar')}</b> — {tx('arrasta a tua criatura para o lado do adversário: fica virada e a atacar.')}</li>
        <li><b>{tx('Feitiços e alvos')}</b> — {tx('arrasta um instantâneo ou feitiço para uma carta ou para a esfera de um jogador: vai para a pilha com esse alvo. Para responder, arrasta uma carta para cima do feitiço na pilha (Counterspell…). Ao «Resolver», o dano, destruir, exilar, devolver, anular, comprar e a vida fazem-se sozinhos.')}</li>
        <li><b>{tx('Bloquear')}</b> — {tx('arrasta a tua criatura para cima de um atacante. Para atacar um planeswalker ou uma batalha, larga o atacante em cima dela. Uma aura ou equipamento arrastado para fora da carta solta-se.')}</li>
        <li><b>{tx('Cemitério, exílio, mão, biblioteca')}</b> — {T ? tx('arrasta a carta para o monte, ou toca e mantém nela para abrir o menu da carta.') : tx('arrasta a carta para o monte, ou usa o menu da carta (clique direito; no telemóvel, tocar e manter).')}</li>
        <li><b>{tx('Marcadores, virar para baixo, transformar, revelar')}</b> — {tx('no menu da carta.')}</li>
        <li><b>{tx('Auras e equipamentos')}</b> — {tx('larga-os em cima da carta (ou «Prender a…» no menu): ficam presos a ela e saem soltos se ela sair.')}</li>
        <li><b>{tx('Olhar para a mão de outro')}</b> — {tx('Thoughtseize, Duress, Peek…: toca no círculo da vida dele e escolhe «Olhar para a mão». Só tu vês as cartas (os outros sabem que olhaste) e mandas a escolhida para o cemitério, o exílio ou a biblioteca.')}</li>
        <li><b>{tx('Vida, veneno, energia, dano de comandante')}</b> — {tx('toca no círculo da vida de qualquer jogador; aí também o monarca, a iniciativa e a bênção da cidade.')}</li>
        <li><b>{tx('Dados e moeda')}</b> — {tx('no painel, ou agarra um dado na mesa e atira-o: todos veem o mesmo lançamento e o mesmo resultado.')}</li>
        <li><b>{tx('Caneta')}</b> — {T ? tx('✏️: desenha na mesa para mostrar algo; os outros veem o risco ao vivo e ele apaga-se sozinho.') : tx('✏️ ou P: desenha na mesa para mostrar algo; os outros veem o risco ao vivo e ele apaga-se sozinho.')}</li>
        {T ? <li><b>{tx('Tocar e manter')}</b> — {tx('numa carta abre o menu dela (o mesmo que o botão direito), com «Ver em grande»; num botão ou num símbolo, diz o que é. Dois dedos ampliam a carta em grande; desliza para baixo para a fechar.')}</li>
        : <li><b>{tx('Teclas')}</b> — {tx('com o rato por cima de uma carta tua na mesa, {t} vira-a e {f} transforma-a ou vira-a para baixo. D compra{sp}, V vê o topo, S baralha, M moe, X exila o topo, P caneta, Esc fecha.', { t: K.t, f: K.f, sp: P.space ? tx('; Espaço ou Enter passa à fase seguinte e Shift+Espaço passa a vez; + e − põem e tiram marcadores +1/+1') : '' })}</li>}
        <li><b>{tx('Conversa')}</b> — {tx('as jogadas e as mensagens juntas; escreve @ para mostrar uma carta e # para uma regra.')}</li>
      </ul>
      <p className="muted small">{tx('Ninguém vê a tua mão nem a tua biblioteca (o servidor nem lhes manda os nomes). As cartas viradas para baixo só as vês tu.')}</p>
      <div className="row-btns"><button className="primary" onClick={onClose}>{tx('Percebi')}</button></div>
    </div></div>
  )
}

// a mesa e as seguintes da mesma série: a mesa acabada aponta para a do jogo seguinte (next) e passa-se para ela; quando
// o sideboard fecha, a mesa monta-se de novo (as medidas do tabuleiro e os dados contam com ele desde o início)
export default function FreeTable(props) {
  usePlaying()  // a Taverna mostra «a jogar»
  const [id, setId] = useState(props.id), [k, setK] = useState(0)
  return <Table key={`${id}.${k}`} {...props} id={id} onNext={setId} onBegin={() => setK(x => x + 1)} />
}

// o sideboard antes do jogo 2+ de uma série: o servidor só manda a lista dos meus lugares; dos outros, só se estão prontos
function SidePhase({ s, data, send, onClose }) {
  const sd = s.side, mine = Object.keys(sd.mine), [edit, setEdit] = useState(null), [left, setLeft] = useState(sd.to)
  useEffect(() => { const t0 = Date.now(), iv = setInterval(() => setLeft(Math.max(0, Math.round(sd.to - (Date.now() - t0) / 1000))), 1000); return () => clearInterval(iv) }, [s.seq])  // eslint-disable-line react-hooks/exhaustive-deps
  const cur = edit ?? mine.find(i => !sd.ok[i])
  const go = d => { setEdit(null); send({ c: 'side', seat: +cur, deck: { main: d.main, side: d.side } }) }
  const head = <>
    <h3>{tx('Sideboard para o jogo {g}', { g: sd.g || 2 })} <span className="muted small">{s.name}{cur != null && mine.length > 1 && ` · ${s.seats[cur]?.deck}`}</span></h3>
    <p className="row-btns small">{s.seats.map((v, i) => <span key={i} className={`ml-seat ${sd.ok[i] ? 'ready' : ''}`}><b>{v.name}</b> {sd.ok[i] == null ? <span className="muted">{tx('sem sideboard')}</span> : sd.ok[i] ? <span className="ok-t">✓ {tx('pronto')}</span> : <span className="muted">{tx('a escolher o sideboard…')}</span>}</span>)}</p>
    <p className="small muted">{tx('O jogo começa quando estiverem todos prontos, ou daqui a {n} s com a lista que cada um tiver.', { n: left })}</p>
  </>
  const who = i => (i == null ? tx('A mesa') : s.seats[i]?.name || '?'), n = s.seats.length
  return <div className="sbs-phase"><section className="card">
    {cur != null && sd.mine[cur]
      ? <SideboardStep key={cur} data={data} deck={sd.mine[cur].deck} base={sd.mine[cur].base} fmt={FORMAT[s.seats[cur]?.format]} onReady={go} onKeep={go}
        extra={onClose && <button onClick={onClose}>← {tx('sair da mesa')}</button>}>{head}</SideboardStep>
      : <>{head}<p><span className="spin-dot" /> {tx('À espera dos outros jogadores…')}</p>
        <div className="row-btns">{mine.map(i => <button key={i} onClick={() => setEdit(i)}>{tx('Mudar o sideboard')}{mine.length > 1 ? ` · ${s.seats[i]?.deck}` : ''}</button>)}
          {onClose && <button onClick={onClose}>← {tx('sair da mesa')}</button>}</div></>}
  </section>
  {/* a conversa da mesa continua enquanto se escolhe (só as mensagens e o «pronto» de cada um: ainda não há cartas) */}
  <aside className="sbs-chat"><TableChat log={s.log} who={who} keyOf={i => KEYS[(i - s.me + n) % n]} me={s.me} data={data} send={send} fmt={e => line(e, who)} names={[]} /></aside></div>
}

function Table({ id, data, onClose, onNext, onBegin }) {
  const [zLeft, setZLeft] = useState(false)
  const zWait = useRef({})
  const [srch, setSrch] = useState('')
  const [invites, setInvites] = useState(false)
  const [hits, setHits] = useState([])
  const [s, setS] = useState(null), [err, setErr] = useState(''), [zoom, setZoom] = useState(null), [zone, setZone] = useState(null), [menu, setMenu] = useState(null)
  const [help, setHelp] = useState(() => lsGet(HELP_K) !== '1'), [lift, setLift] = useState(null), [ver, setVer] = useState(0)
  const [seatSel, setSeatSel] = useState(null), seatQ = c => (seatSel != null ? `${c}seat=${seatSel}` : '')  // quem tem os dois decks de uma partida escolhe o lugar
  const [off, setOff] = useState(false)  // a ligação à mesa caiu (a espera longa falhou): volta a tentar sozinha
  const [chatOpen, setChatOpen] = useState(false), [seen, setSeen] = useState(0), [cardPop, setCardPop] = useState(null), [tokOpen, setTokOpen] = useState(false)
  const [phone, setPhone] = useState(() => matchMedia('(max-width: 900px)').matches)
  useEffect(() => { const q = matchMedia('(max-width: 900px)'), f = () => setPhone(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }, [])
  const [nDraw, setNDraw] = useState(1), [nPeek, setNPeek] = useState(3), [tok, setTok] = useState('')
  const [libMenu, setLibMenu] = useState(null), libClick = useRef(0), libT = useRef(0)  // a biblioteca: um clique = menu, dois = comprar
  const [pickAt, setPickAt] = useState(null)  // «prender a…»: a carta que espera o clique na carta de destino
  useEffect(() => {  // espera longa: o servidor responde quando alguém mexe (ou ao fim de 25 s)
    let live = true, since = 0
    ;(async () => {
      while (live) {
        try {
          const r = await j(`/api/freetables/${id}?since=${since}${seatQ('&')}`)
          if (!live) return
          since = r.seq; setS(x => (!x || r.seq >= x.seq ? r : x)); setErr(''); setOff(false)
        } catch (e) { if (!live) return; setErr(e.message); setOff(true); if (/não existe/.test(e.message)) return; await new Promise(ok => setTimeout(ok, 2000)) }
      }
    })()
    return () => { live = false }
  }, [id, seatSel]) // eslint-disable-line react-hooks/exhaustive-deps
  // ---------- ao vivo: o que eu agarro (a esfera de quem for, um dado, uma carta) os outros veem a mexer, e vice-versa ----------
  // ~10 vezes por segundo pelo canal «live» (só em memória no servidor); posição em frações da mesa, na vista de quem mexe
  const liveAt = useRef({}), liveOn = useRef(false)
  const live = v => {
    const now = Date.now()
    if (v.k !== 'end' && now - (liveAt.current[v.k] || 0) < 90) return
    if (v.k === 'end' && !liveOn.current) return
    liveAt.current[v.k] = now; liveOn.current = v.k !== 'end'
    j(`/api/freetables/${id}${seatQ('?')}`, { c: 'live', v }).catch(() => {})
  }
  const frac = (x, y) => { const r = fitTable.current?.getBoundingClientRect(); return r?.width ? { x: (x - r.left) / r.width, y: (y - r.top) / r.height } : null }
  const toScreen = g => {  // na minha vista: quem mexe e está do outro lado da mesa vê-a rodada 180°
    const fd = g.fx != null && fitTable.current?.querySelector(`.ml-field[data-seat="${g.seat}"]`)
    if (fd) {  // por cima do lado dele: o mesmo ponto do campo dele, que aqui pode estar em perspetiva — um marcador dentro do
      // campo dá o sítio no ecrã já com a inclinação (pela mesa inteira, a carta andava ~150 px abaixo de onde aterra)
      let q = fd.querySelector(':scope > .ml-probe')
      if (!q) { q = Object.assign(document.createElement('i'), { className: 'ml-probe' }); Object.assign(q.style, { position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }); fd.appendChild(q) }
      const m = fd.classList.contains('mirror')
      Object.assign(q.style, { left: `${(m ? 1 - g.fx : g.fx) * 100}%`, top: `${(m ? 1 - g.fy : g.fy) * 100}%` })
      const b = q.getBoundingClientRect()
      return { x: b.left, y: b.top }
    }
    const r = fitTable.current?.getBoundingClientRect(), top = fitTable.current?.querySelector(`.bside[data-seat="${g.seat}"]`)?.classList.contains('top')
    return r?.width ? { x: r.left + (top ? 1 - g.x : g.x) * r.width, y: r.top + (top ? 1 - g.y : g.y) * r.height } : null
  }
  useEffect(() => {  // a esfera que eu atiro/arrasto (a minha ou a dele)
    let idle = 0
    const f = e => {
      const d = e.detail
      if (!d?.el || d.remote || !d.local || !fitTable.current?.contains(d.el)) return
      const p = frac(d.x, d.y)
      if (p) live({ k: 'orb', id: +d.el.closest('.bside')?.dataset.seat || 0, ...p })
      clearTimeout(idle); idle = setTimeout(() => live({ k: 'end' }), 400)
    }
    addEventListener('grim-orb', f)
    return () => { removeEventListener('grim-orb', f); clearTimeout(idle) }
  }, [id])  // eslint-disable-line react-hooks/exhaustive-deps
  // ---------- cursores: o meu vai aos outros (~8/s, só quando mexe; num campo em frações dele, direito), os deles são
  // «mãozinhas» na cor de cada um, no sítio certo na minha perspetiva (o mesmo toScreen dos fantasmas de arrastar)
  const ptrSend = useMemo(() => throttlePtr(v => j(`/api/freetables/${id}${seatQ('?')}`, { c: 'ptr', v }).catch(() => {})), [id])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fpPrefs().ptrShow) return
    let inside = false
    const mv = e => {
      const tb = fitTable.current, el = e.target
      if (!tb || !(el instanceof Element) || !tb.contains(el)) { if (inside) { inside = false; ptrSend({ off: true }, 0, 0) } return }
      const p = frac(e.clientX, e.clientY)
      if (!p) return
      inside = true
      const f = el.closest('.ml-field')
      const z = el.closest('.fp-hand') ? 'hand' : el.closest('.ml-stack') ? 'stack' : el.closest('.orb') ? 'life' : el.closest('[data-zone]')?.dataset.zone || (f ? 'field' : 'table')
      const v = { ...p, z }
      if (f) { const r = f.getBoundingClientRect(), m = f.classList.contains('mirror'), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height; Object.assign(v, { fs: +f.dataset.seat, fx: m ? 1 - fx : fx, fy: m ? 1 - fy : fy }) }
      ptrSend(v, e.clientX, e.clientY)
    }
    addEventListener('pointermove', mv)
    return () => { removeEventListener('pointermove', mv); ptrSend({ off: true }, 0, 0) }
  }, [id, ptrSend])
  const ptrAt = useRef({}), seePtr = fpPrefs().ptrSee
  useTick(seePtr && Object.keys(s?.ptr || {}).length > 0)
  const ghosts = Object.entries(s?.live || {}).map(([seat, v]) => ({ seat: +seat, ...v }))
  const ghostKey = JSON.stringify(s?.live || {})
  const dropAt = useRef({})  // lugar -> a carta que ele arrasta: {id, x, y (no meu ecrã), key (onde estava), end (quando a largou)}
  const handed = g => { const d = dropAt.current[g.seat]; return !!d && d.id === g.id && (d.gone || cardKey(g.id) !== d.key) }  // a carta dele já aterrou (o «largou» pode chegar depois)
  const cardKey = cid => { const e = byId.get(cid); return e ? `${e.seat}|${e.z}|${e.c.x}|${e.c.y}|${e.c.at}|${e.c.atk}` : '' }
  useEffect(() => {
    const now = Date.now()
    for (const [seat, d] of Object.entries(dropAt.current)) if (!ghosts.some(g => g.seat === +seat && g.k === 'card')) { if (d.gone) delete dropAt.current[seat]; else d.end ??= now }
    for (const g of ghosts) if (g.k === 'card' && !handed(g)) { const p = toScreen(g); if (p) dropAt.current[g.seat] = { id: g.id, ...p, key: cardKey(g.id) } }
    if (Object.values(dropAt.current).some(d => d.end)) { const t = setTimeout(() => redraw(x => x + 1), 950); return () => clearTimeout(t) }  // o fantasma que ficou à espera sai
  }, [ghostKey])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {  // a esfera que o outro está a mexer: segue o que ele manda
    for (const g of ghosts) if (g.k === 'orb') { const p = toScreen(g); p && fitTable.current?.querySelector(`.bside[data-seat="${g.id}"] .orb`)?._remoteTo?.(p.x, p.y) }
  }, [ghostKey])  // eslint-disable-line react-hooks/exhaustive-deps
  const send = c => j(`/api/freetables/${id}${seatQ('?')}`, c).then(r => { setS(x => (!x || r.seq >= x.seq ? r : x)); return r }).catch(e => { setErr(e.message); setTimeout(() => setErr(''), 4000) })
  const me = s?.me ?? 0, seats = s?.seats || [], n = seats.length
  const myTurn = !!s && (s.mine || [me]).includes(s.active)
  const allArts = Object.fromEntries(seats.map((v, i) => [i, v.arts]))  // a arte escolhida em cada deck (a carta em grande)
  const keyOf = i => KEYS[(i - me + n) % n]
  // sons: cada entrada nova do registo (de quem for) soa como na réplica; ao abrir a mesa o histórico não soa
  const heard = useRef(null)
  useEffect(() => {
    const log = s?.log || [], top = log.reduce((m, e) => Math.max(m, e.id || 0), 0)
    if (heard.current == null) { heard.current = top; return }
    for (const e of log) if ((e.id || 0) > heard.current) playFreeLog(e, keyOf(['life', 'poison', 'energy', 'cmdmg'].includes(e.k) ? e.p ?? e.s : e.s), name => isLand(data, { name }))  // p: o lugar afetado (vida…); no ataque é o atacado
    heard.current = Math.max(heard.current, top)
  }, [s?.log])  // eslint-disable-line react-hooks/exhaustive-deps
  const who = i => (i == null ? tx('A mesa') : seats[i]?.name || '?')
  // todas as cartas que vejo, pelo id: onde estão e de quem
  const byId = useMemo(() => {
    const m = new Map()
    seats.forEach((v, i) => ['hand', 'battlefield', 'graveyard', 'exile', 'command', 'top'].forEach(z => (v[z] || []).forEach(c => m.set(c.id, { c, seat: i, z }))))
    return m
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  // declarou um ataque: a criatura investe na direção do alvo (para cima no meu lado, para baixo nos dos outros)
  const atkSig = seats.flatMap(v => v.battlefield.filter(c => c.atk != null).map(c => c.id)).join(','), prevAtk = useRef(null)
  useEffect(() => {
    const now = new Set(atkSig ? atkSig.split(',') : []), pv = prevAtk.current
    prevAtk.current = now
    if (!pv || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    for (const id of now) {
      if (pv.has(id)) continue
      const el = fitTable.current?.querySelector(`.pc[data-z="k:${id}"]`), up = byId.get(+id)?.seat === me
      el?.animate?.([{ translate: '0 0', filter: 'none' }, { translate: `0 ${up ? -26 : 26}px`, filter: 'drop-shadow(0 0 12px #ff2a3a) brightness(1.2)', offset: 0.35 }, { translate: '0 0', filter: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,.9,.3,1.2)' })
    }
  }, [atkSig]) // eslint-disable-line react-hooks/exhaustive-deps
  // a vida mudou: o orbe pisca com o +N/−N
  const lives = seats.map(v => v.life).join('|'), prevLives = useRef(null), [lifeFx, setLifeFx] = useState(null)
  useEffect(() => {
    const now = lives.split('|').map(Number), pv = prevLives.current
    prevLives.current = now
    if (!pv || pv.length !== now.length) return
    const i = now.findIndex((x, k) => x !== pv[k])
    if (i < 0) return
    setLifeFx({ p: keyOf(i), d: now[i] - pv[i] })
    // perdeu vida com criaturas a atacá-lo: cada atacante vai à esfera com o golpe à sua maneira (o mesmo do Forge Play)
    const atk = now[i] < pv[i] ? seats.flatMap(v => v.battlefield.filter(c => c.atk === i && c.atc == null && c.n)) : []
    if (atk.length) setHits(atk.map(c => ({ key: `${s.seq}:${c.id}`, from: String(c.id), fromName: c.n, to: { side: keyOf(i) }, n: atk.length === 1 ? pv[i] - now[i] : Math.max(1, powTough(data, { name: c.n, counters: c.k || {} })?.p || 1), kind: 'cmb' })))
    else if (now[i] < pv[i]) {  // um feitiço que acabou de resolver (Lightning Bolt…): o golpe vem do meio da mesa, à maneira dele
      const r = s.log.slice(-4).reverse().find(x => x.k === 'resolve')
      if (r) setHits([{ key: `${s.seq}:r`, fromName: r.name, to: { side: keyOf(i) }, n: pv[i] - now[i], kind: 'spl' }])
    }
    const t = setTimeout(() => setLifeFx(null), 1200); return () => clearTimeout(t)
  }, [lives]) // eslint-disable-line react-hooks/exhaustive-deps
  // o que mudou nas cartas do campo (marcadores, transformar/virar) e no veneno: os mesmos números a saltar da arena
  const prevC = useRef(null), [pops, setPops] = useState(() => new Map()), [psnFx, setPsnFx] = useState(null)
  useEffect(() => {
    if (!s) return
    const now = new Map(), out = new Map()
    s.seats.forEach(v => v.battlefield.forEach(c => now.set(c.id, c)))
    const pv = prevC.current
    prevC.current = { cards: now, psn: s.seats.map(v => v.poison) }
    if (!pv) return
    for (const [id, c] of now) {
      const o = pv.cards.get(id)
      if (!o) continue
      for (const k of new Set([...Object.keys(c.k || {}), ...Object.keys(o.k || {})])) {
        const d = (c.k?.[k] || 0) - (o.k?.[k] || 0)
        if (d) out.set(String(id), { i: s.seq, kind: d < 0 && (k === 'loyalty' || k === 'defense') ? 'dmg' : 'ctr', n: d, ct: k })
      }
      if (!!c.f !== !!o.f || !!c.d !== !!o.d) out.set(String(id), { i: s.seq, kind: 'flip' })
    }
    const pi = s.seats.findIndex((v, i) => v.poison > (pv.psn[i] ?? v.poison))
    if (pi >= 0) { setPsnFx({ p: keyOf(pi) }); setTimeout(() => setPsnFx(null), 1200) }
    if (out.size) { setPops(out); const t = setTimeout(() => setPops(new Map()), 1200); return () => clearTimeout(t) }
  }, [s?.seq]) // eslint-disable-line react-hooks/exhaustive-deps
  // dados: o servidor sorteia; cada ecrã lança os dados 3D que assentam nesses valores
  // agarrar um dado e largá-lo pede ao servidor um lançamento com esse gesto; todos veem o mesmo, cada um do seu lado
  const throwDice = (types, thr) => j(`/api/freetables/${id}${seatQ('?')}`, { c: 'dice', types, thr }).then(r => setS(x => (!x || r.seq >= x.seq ? r : x)))
  const diceBox = useRef(null), dice = useTableDice(diceBox, { box: [11, 10], rot: (s?.me || 0) ? Math.PI : 0, keep: 30000, onThrow: throwDice,
    onDrag: (x, y) => { const p = x != null && frac(x, y); if (p) live({ k: 'die', ...p }); else live({ k: 'end' }) } }), rollSeen = useRef(null)
  useEffect(() => {
    const r = s?.roll
    if (!s) return
    if (rollSeen.current === null) { rollSeen.current = r?.n || 0; return }  // ao abrir a mesa não se relança o último
    if (r && r.n !== rollSeen.current) { rollSeen.current = r.n; dice.roll(r.types, r.v, { seed: r.seed, thr: r.thr }) }
  }, [s?.roll?.n, !!s]) // eslint-disable-line react-hooks/exhaustive-deps
  const fitBox = useRef(null), fitTable = useRef(null), stageWrap = useRef(null), peek = usePeek(), hoverId = useRef(null), downAt = useRef({ x: 0, y: 0 })
  const { compact, chrome, setChrome } = useGameFocus(fitBox), chatTog = phone || compact  // mesa compacta: a conversa abre-se como gaveta (💬)
  // 3–4 lugares em gavetas (Definições › Mesa): um adversário de cada vez em cima; quem está a jogar ou te ataca, ou quem escolheste (pick) até isso mudar
  const [, reDraw] = useState(0), pick = useRef({}), [ftAll, setFtAll] = useState(null)
  const stage = useStage(fitBox, stageWrap, !!s, phone ? 62 : true, compact)  // telemóvel: a barra das ações fica fixa em baixo
  const penLayer = useRef(null), pen = usePen({ table: fitTable, layer: penLayer, me, flip: me !== 0, send, chunks: s?.pen })
  useOverlap(fitTable)
  // cartas que vêm do cemitério/exílio (reanimar, devolver) ou da mão de outro jogador: voam do monte para o campo
  useZoneFlights(fitTable, `${s?.seq}|${ver}`, () => {
    const m = new Map()
    seats.forEach((v, i) => ['hand', 'graveyard', 'exile', 'battlefield'].forEach(z => (v[z] || []).forEach(c => m.set(c.id, {
      z, fly: z === 'battlefield' || (z === 'hand' && i === me), src: z === 'hand' ? (i === me ? null : `.bside[data-seat="${i}"] .fp-hand`) : z === 'battlefield' ? null : `.bside[data-seat="${i}"] [data-zone="${z}"]`,
      ...(z === 'hand' && i === me && { from: `.bside[data-seat="${i}"] [data-zone="library"]` }) }))))  // comprada (ou do topo espreitado): voa da biblioteca
    return m
  })
  // a carta que o outro arrastou e largou: o fantasma dele fica onde a largou até a jogada chegar (antes sumia e, um
  // instante depois, a carta voava da mão dele, longe dali) e a carta parte desse sítio (corre entre os voos e o useFlip)
  useLayoutEffect(() => {
    for (const [seat, d] of Object.entries(dropAt.current)) {
      if (d.gone) continue
      if (cardKey(d.id) === d.key) { if (d.end && Date.now() - d.end > 900) delete dropAt.current[seat]; continue }  // a jogada ainda não chegou
      // a jogada chegou (às vezes antes do «largou»: são dois pedidos): a carta parte do fantasma e ele sai já
      if (byId.get(d.id)?.z === 'battlefield') flipFrom.set(String(d.id), { left: d.x - 27, top: d.y - 38, width: 54, height: 75 })
      d.gone = true
    }
  }, [s?.seq])  // eslint-disable-line react-hooks/exhaustive-deps
  useFlip(fitTable, `${s?.seq}|${ver}`)
  const [, redraw] = useState(0)
  const P = fpPrefs()
  const myField = () => fitTable.current?.querySelector(`.ml-field[data-seat="${me}"]`)
  const kindOf = c => (!c?.n ? 'front' : isLand(data, { name: c.n }) ? 'lands' : isCreature(data, { name: c.n, token: c.tok }) || c.tok || /\b(Planeswalker|Battle)\b/.test(lookup(data, c.n)?.t || '') ? 'front' : 'others')
  const spot = (c, x, y) => { const f = myField(); if (!f) return { x: 0.5, y: 0.5 }; const r = f.getBoundingClientRect(); return spotOn(f, x ?? r.left + r.width / 2, y ?? r.top + r.height * 0.45, kindOf(c), P.place !== 'free', c?.id) }
  const mv = (cid, to, extra) => send({ c: 'move', id: cid, to, ...extra })
  // a biblioteca: um clique abre o menu (com os atalhos); dois cliques compram (sem abrir o menu)
  const onLib = () => {
    const now = Date.now(), pile = document.querySelector(`.bside[data-seat="${me}"] [data-zone="library"]`)?.getBoundingClientRect()
    if (now - (libClick.current || 0) < 300 && libT.current?.id === 'lib') { clearTimeout(libT.current.t); libClick.current = 0; setLibMenu(null); return send({ c: 'draw', n: 1 }) }
    libClick.current = now; clearTimeout(libT.current?.t)
    libT.current = { id: 'lib', t: setTimeout(() => pile && setLibMenu({ x: Math.max(8, Math.min(innerWidth - 250, pile.left - 90)), y: Math.max(8, pile.top - 250) }), 280) }
  }
  const toField = (cid, extra) => {
    const e = byId.get(cid), w = spot(e?.c), cd = e?.c?.n && !extra?.down && lookup(data, e.c.n), fromField = e?.z === 'battlefield'
    const k = cd && /^\d+$/.test(cd.pt || '') && (/Planeswalker/.test(cd.t) ? 'loyalty' : /\bBattle\b/.test(cd.t) ? 'defense' : null)
    const pv = k === 'defense' && others.find(i => !seats[i].out)  // batalha: protege-a o primeiro adversário (muda-se no menu da carta)
    return mv(cid, 'battlefield', { x: w.x, y: w.y, seat: me, ...extra }).then(r => (k && !fromField && r ? send({ c: 'counter', id: cid, k, d: +cd.pt }).then(r2 => (pv != null && pv !== false ? send({ c: 'protector', id: cid, seat: pv }) : r2)) : r))
  }
  const tap = cid => { play('tick', { amount: 1 }); send({ c: 'tap', id: cid }) }
  const turnOver = cid => { const e = byId.get(cid), cd = e && lookup(data, e.c.n); return send(flipKind(cd) ? { c: 'flip', id: cid } : { c: 'face', id: cid }) }  // F: transformar (duas faces / carta flip) ou virar para baixo
  const attach = (cid, to) => { play('tick', { amount: 1 }); return send({ c: 'attach', id: cid, to }) }

  // ---------- arrastar ----------
  const preview = m => {  // enquanto arrastas por cima do teu lado: a casa onde a carta vai ficar
    const f = myField(), old = f?.querySelector('.fp-slot')
    const on = m && f && m.target?.closest('.ml-field') === f
    if (!on) { old?.remove(); f?.classList.remove('fp-placing'); return }
    const sp = spot(byId.get(m.id)?.c, m.x, m.y), el = old || Object.assign(document.createElement('div'), { className: 'fp-slot' })
    if (!old) f.appendChild(el)
    if (P.place !== 'free') { f.classList.add('fp-placing'); f.style.setProperty('--sx', `${sp.sx}px`); f.style.setProperty('--sy', `${sp.sy}px`) }
    Object.assign(el.style, { left: `${sp.px - sp.w / 2}px`, top: `${sp.py - sp.h / 2}px`, width: `${sp.w}px`, height: `${sp.h}px` })
  }
  const drop = ({ id: cid, from, target, x, y }) => {
    if (!target?.closest('.fp-table')) return false
    const e = byId.get(cid)
    const pile = target.closest('.bside')?.dataset.seat === String(me) && target.closest('[data-zone]')?.dataset.zone
    if (pile) { mv(cid, pile); return 'leave' }  // sai de onde estava: o fantasma espera pela resposta (não volta ao sítio)
    if (target.closest('.fp-hand.mine')) {
      if (from === 'hand') {  // dentro da mão: mudar a ordem (só no teu ecrã)
        const h = target.closest('[data-h]')?.dataset.h, ids = (seats[me]?.hand || []).map(c => String(c.id)).filter(k => k !== String(cid))
        const i = h ? ids.indexOf(h) : -1
        ids.splice(i < 0 ? ids.length : i, 0, String(cid)); setHandOrder(ids); return 'local'
      }
      mv(cid, 'hand'); return 'leave'
    }
    const field = target.closest('.ml-field'), seat = field && +field.dataset.seat
    const host = target.closest('.ml-field .pc[data-z^="k:"]'), hid = host && +host.dataset.z.slice(2)
    // lançar: em cima de um feitiço da pilha = responder-lhe (anular…); um instantâneo/feitiço em cima de uma carta ou de
    // uma esfera = com esse alvo; noutro sítio da mesa = sem alvo. Fica na pilha até quem lança carregar em «Resolver»
    const stk = target.closest('.ml-stk'), orb = target.closest('.bside .orb')
    const sorc = e?.c.n && /\b(Instant|Sorcery)\b/.test(short(lookup(data, e.c.n)?.t || ''))
    if (from !== 'field' && e?.c.n && (stk || sorc)) {
      const tg = stk ? { card: +stk.dataset.sp } : host && hid !== cid ? { card: hid } : orb ? { seat: +orb.closest('.bside').dataset.seat } : null
      play('tick', { amount: 1 }); send({ c: 'cast', id: cid, ...(tg && { tg }) }); return 'leave'
    }
    // combate: a tua criatura largada em cima de um atacante = bloqueia-o; num planeswalker/batalha de outro = ataca-o
    const hc = host && byId.get(hid)
    if (from === 'field' && hc && hc.seat !== me && e?.c.n && isCreature(data, { name: e.c.n })) {
      play('tick', { amount: 1 })
      if (hc.c.atk != null) { send({ c: 'block', id: cid, att: hid }); return false }
      if (/\b(Planeswalker|Battle)\b/.test(lookup(data, hc.c.n)?.t || '')) { send({ c: 'attack', id: cid, seat: hc.seat, card: hid }); return false }
    }
    // um terreno largado em cima de outro terreno teu: fica empilhado nele (um pouco deslocado, por cima)
    if (hc && hc.seat === me && hid !== cid && e?.c.n && isLand(data, { name: e.c.n }) && isLand(data, { name: hc.c.n })) {
      const at = { x: Math.min(0.97, (hc.c.x ?? 0.5) + 0.012), y: Math.min(0.97, (hc.c.y ?? 0.5) + 0.035) }
      play('tick', { amount: 1 }); mv(cid, 'battlefield', { ...at, seat: me }); return from === 'field' ? 'local' : true
    }
    // aura, equipamento, fortificação (não é criatura) largada em cima de uma carta do campo: fica presa a ela
    if (host && hid !== cid && e?.c.n && !isCreature(data, { name: e.c.n }) && !isLand(data, { name: e.c.n })) {
      if (from === 'field') { attach(cid, hid); return true }
      const w = spot(e.c); play('tick', { amount: 1 }); mv(cid, 'battlefield', { x: w.x, y: w.y, seat: me, at: hid }); return true  // num só comando: antes ia para uma casa livre e só depois saltava para a carta
    }
    if (field && seat === me) {
      const w = spot(e?.c, x, y)
      if (from === 'field') {  // no teu lado: muda de sítio já no ecrã (o servidor confirma a seguir)
        setS(v => ({ ...v, seats: v.seats.map((st, i) => (i !== me ? st : { ...st, battlefield: [...st.battlefield.filter(c => c.id !== cid), { ...st.battlefield.find(c => c.id === cid), x: w.x, y: w.y }] })) }))
        setVer(v => v + 1)
        mv(cid, 'battlefield', { x: w.x, y: w.y, seat: me, ...(e?.c.at != null && { free: 1 }) }); return 'local'  // presa a outra e largada fora dela: solta-se
      }
      mv(cid, 'battlefield', { x: w.x, y: w.y, seat: me }); return true
    }
    if (field && from === 'field') { play('tick', { amount: 1 }); send({ c: 'attack', id: cid, seat }); return false }  // no lado de outro: atacar (a carta volta e fica virada)
    return false
  }
  const [big, setBig] = useState(null)  // a carta em grande: «Ver em grande» no menu, ou tocar e manter na mão de outro
  const previewLive = m => {  // a carta que arrasto: os outros veem-na a andar (de face se a podem ver, senão o verso)
    preview(m)
    const p = m && frac(m.x, m.y)
    // por cima do meu lado (que aqui está direito): também em frações do meu campo, para os outros o verem na perspetiva deles
    const f = p && myField()?.getBoundingClientRect(), sd = p && fitTable.current?.querySelector(`.bside[data-seat="${me}"]`)?.getBoundingClientRect()
    const own = f?.width && sd && m.x >= sd.left && m.x <= sd.right && m.y >= sd.top && m.y <= sd.bottom
    if (p) live({ k: 'card', id: m.id, ...p, ...(own && { fx: (m.x - f.left) / f.width, fy: (m.y - f.top) / f.height }) }); else if (!m) live({ k: 'end' })
  }
  const { down, dragged } = useDrag(drop, cid => openMenu(cid, downAt.current.x, downAt.current.y), previewLive, '[data-h], .bside.bottom .pc[data-z^="k:"], .bside.bottom .pc-attc[data-z]', el => { const z = el?.dataset.z, id = z?.startsWith('k:') ? +z.slice(2) : +el?.dataset.zid, e = byId.get(id); if (e && !(e.z === 'hand' && e.c.o !== me)) openMenu(id, downAt.current.x, downAt.current.y); else if (e?.c?.n) setBig(e.c.n) })  // tocar e manter = o botão direito (o menu tem «Ver em grande»)
  const [handOrder, setHandOrder] = useState(null)
  const openMenu = (cid, x, y) => { const e = byId.get(cid); if (!e || (e.z === 'hand' && e.c.o !== me)) return; setMenu({ id: cid, x, y }); setZoom(byId.get(cid)?.c.n || null); peek.hide() }

  // ---------- teclas: T virar, F virar a carta/transformar, +/− marcadores, Espaço/Enter fase seguinte, Esc fecha ----------
  useEffect(() => {
    const k = e => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') { setMenu(null); setZone(null); pen.setOn(false); return }
      if (e.key.toLowerCase() === 'p') { e.preventDefault(); pen.setOn(v => !v); return }
      const P2 = fpPrefs(), hv = hoverId.current, onField = hv != null && byId.get(hv)?.z === 'battlefield'
      const lk = { d: () => send({ c: 'draw', n: 1 }), v: () => send({ c: 'peek', n: nPeek }), s: () => send({ c: 'shuffle' }), m: () => send({ c: 'mill', n: 1 }), x: () => send({ c: 'exiletop', n: 1 }) }[e.key.toLowerCase()]
      if (lk && !e.shiftKey && s?.status === 'playing' && e.key.toLowerCase() !== P2.tap && e.key.toLowerCase() !== P2.flip) { e.preventDefault(); setLibMenu(null); lk(); return }  // biblioteca: D comprar, V ver o topo, S baralhar, M moer, X exilar o topo
      if (e.key.toLowerCase() === P2.tap && onField) { e.preventDefault(); tap(hv); return }
      if (e.key.toLowerCase() === P2.flip && onField) { e.preventDefault(); turnOver(hv); return }
      if ((e.key === '+' || e.key === '=' || e.key === '-') && onField) { e.preventDefault(); send({ c: 'counter', id: hv, k: '+1/+1', d: e.key === '-' ? -1 : 1 }); return }  // marcadores +1/+1 na carta debaixo do rato
      // Espaço/Enter: a fase seguinte (depois do fim passa a vez); Shift: passa já a vez. Só na tua vez
      if ((e.key === ' ' || (e.key === 'Enter' && !/BUTTON|^A$/.test(e.target.tagName))) && P2.space && s?.status === 'playing' && myTurn) {
        e.preventDefault(); send(e.shiftKey && P2.shiftSpace ? { c: 'pass' } : { c: 'step' })
      }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  // o meu tapete (guardado neste aparelho) vai para o meu lugar: os outros veem-no
  const myMat = s?.seats?.[s.me]?.mat ?? null, hasSeat = !!s?.seats?.[s?.me]
  useEffect(() => { if (hasSeat && myMat !== fpPrefs().mat) send({ c: 'mat', v: fpPrefs().mat }) }, [hasSeat, myMat])  // eslint-disable-line react-hooks/exhaustive-deps
  // a minha esfera da vida também (o amigo vê a que escolhi)
  const myOrb = JSON.stringify(s?.seats?.[s.me]?.orb || { t: 'auto', a: 'auto' })
  useEffect(() => { if (hasSeat && myOrb !== JSON.stringify(fpPrefs().orb)) send({ c: 'orb', v: fpPrefs().orb }) }, [hasSeat, myOrb])  // eslint-disable-line react-hooks/exhaustive-deps
  const [matOpen, setMatOpen] = useState(false)
  // série: o jogo seguinte já tem mesa (quem aloja marcou o resultado ou o jogo acabou): passa-se para ela sozinho
  useEffect(() => { if (s?.next) { const t = setTimeout(() => onNext(s.next), 6000); return () => clearTimeout(t) } }, [s?.next])  // eslint-disable-line react-hooks/exhaustive-deps
  const sidePh = s?.status === 'side', wasSide = useRef(false)
  useEffect(() => { if (sidePh) wasSide.current = true; else if (wasSide.current) onBegin() }, [sidePh])  // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <div className="fp-wait">{err ? <p className="bad-t">{err}</p> : <p className="muted"><span className="spin-dot" /> {tx('A abrir a mesa…')}</p>}</div>
  if (sidePh) return <SidePhase s={s} data={data} send={send} onClose={onClose} />
  const mine = seats[me], ended = s.status !== 'playing'
  const others = Array.from({ length: n - 1 }, (_, k) => (me + 1 + k) % n)
  const ftMates = s.teams ? others.filter(i => s.teams[i] === s.teams[me]) : [], ftTops = others.filter(i => !ftMates.includes(i))
  const ftDrawers = others.length > 1 && (ftAll != null ? !ftAll : fpPrefs().multi === 'drawers' || (fpPrefs().multi === 'auto' && compact && (innerWidth < innerHeight || innerHeight < 620)))
  const ours = new Set([me, ...ftMates]), atkMe = others.filter(i => seats[i].battlefield.some(c => c.atk != null && ours.has(c.atk)))
  const caster = ftTops.map(i => [i, Math.max(0, ...seats[i].battlefield.map(c => c.sp || 0))]).filter(x => x[1]).sort((a, b) => b[1] - a[1])[0]?.[0]  // quem tem o feitiço mais recente na pilha
  const fSeat = drawerSeat(pick.current, [...ftTops, ...ftMates], fpPrefs().follow ? caster ?? (ftMates.includes(s.active) ? me : s.active) : null, atkMe)
  const choose = i => { pick.current.k = i; reDraw(x => x + 1) }
  const ftChip = (i, mine) => { const v = seats[i]; return <DrawerChip key={i} name={v.name} life={v.life} poison={v.p} hand={v.hand.length} perms={v.battlefield.length} out={v.out} on={mine ? (i === me ? !ftMates.includes(fSeat) : fSeat === i) : fSeat === i}
    turn={s.active === i} atk={!mine && atkMe.includes(i)} mine={mine} av={v.av} onClick={() => choose(i === me ? ftTops[0] : i)} /> }
  const ftTeamOrb = ftDrawers && ftMates.length > 0 && fpPrefs().teamOrb
  const fx = { hl: new Set(), par: 0, pops: new Map(), life: lifeFx, player: null }
  const hs = { active: keyOf(s.active), exact: true, i: s.seq, sides: [] }
  const zOf = v => ({ life: v.life, library: v.library, hand: v.hand.length, known: [], graveyard: v.graveyard.map(c => c.n), exile: v.exile.map(c => c.n), command: [], cmdDmg: v.cd || {}, poison: v.poison, energy: v.energy || 0, emblems: (v.em || []).map(x => x.n), emText: Object.fromEntries((v.em || []).filter(x => x.t).map(x => [x.n, x.t])), speed: v.speed || 0, pctr: v.pc || {}, ring: v.ring || 0,
    dungeon: v.dg ? { n: v.dg.n, room: `${short(v.dg.n)} · ${tx('sala {n}', { n: v.dg.r })}` } : null, out: false, perms: v.battlefield.filter(c => c.n && !c.ph && !c.sp).map(c => permOf(c)),  // as permanentes: a esfera ganha as cores e o fluido do que está em campo (como no Forge Play)
    monarch: v.mk?.includes('monarch'), initiative: v.mk?.includes('initiative'), blessing: v.mk?.includes('blessing') })
  const handOf = v => (handOrder ? [...v.hand].sort((a, b) => { const i = handOrder.indexOf(String(a.id)), k = handOrder.indexOf(String(b.id)); return (i < 0 ? 1e9 : i) - (k < 0 ? 1e9 : k) }) : v.hand)
  const permOf = c => ({ key: String(c.id), name: c.n || '', hidden: !c.n, blocking: c.blk != null ? String(c.blk) : undefined, tapped: !!c.t, flipped: !!c.f, token: !!c.tok, counters: c.k || {}, attacking: c.atk != null ? keyOf(c.atk) : undefined, atkKey: c.atc != null ? String(c.atc) : undefined, atkName: c.atc != null ? byId.get(c.atc)?.c?.n : undefined, faceDown: !!c.d && !!c.n, phased: !!c.ph,
    goaded: !!c.gd, doors: c.dr && c.n ? c.dr.map(i => c.n.split(' // ')[i]).filter(Boolean) : undefined, proto: !!c.pr, pt: c.pr ? protoPt(lookup(data, c.n)) || undefined : undefined, prot: c.pv != null ? who(c.pv) : undefined,
    ...(c.mr && c.n && { name: c.mr }), solved: !!c.sv, exh: c.xh ? 1 : 0, eot: !!c.eo })  // mr: fundida (meld) — mostra-se a carta resultado
  const onField = new Set(seats.flatMap(v => v.battlefield.map(c => c.id)))
  // a pilha: os feitiços lançados (no campo de quem lança, marcados sp) pela ordem em que entraram; o de cima resolve primeiro
  const stack = seats.flatMap((v, i) => v.battlefield.filter(c => c.sp).map(c => ({ ...c, s: i }))).sort((a, b) => b.sp - a.sp)  // s: quem lançou (o lado onde está)
  const aimed = new Set(stack.map(c => c.tg?.card).filter(x => x != null)), aimedP = new Set(stack.map(c => c.tg?.seat).filter(x => x != null))
  // um feitiço que mói, exila o cemitério ou faz descartar: o brilho vai ao monte (ou à mão) desse jogador, não à esfera
  const aimedZ = new Map(stack.filter(c => c.tg?.seat != null && c.n).map(c => [c.tg.seat, effectZone(lookup(data, c.n)?.o)]).filter(e => e[1]))
  const tgInfo = c => {  // o alvo de um feitiço da pilha, para o spellFx
    if (c.tg?.seat != null) return { seat: c.tg.seat, who: who(c.tg.seat) }
    const t = c.tg?.card != null && byId.get(c.tg.card)
    return t && t.z === 'battlefield' ? { card: { ...permOf(t.c), id: t.c.id, pump: pumpOf.get(t.c.id) }, spell: !!t.c.sp } : null
  }
  const resolveSp = async c => {  // resolve e faz o que o texto diz (dano, destruir, exilar, devolver, anular, comprar, vida)
    const fx = c.n ? spellFx(data, c.n, tgInfo(c)) : null, perm = !!c.n && !/\b(Instant|Sorcery)\b/.test(short(lookup(data, c.n)?.t || ''))
    const w = perm ? spot(c) : null
    await send({ c: 'resolve', id: c.id, ...(perm && { perm: 1, x: w.x, y: w.y }) })
    for (const x of fx?.cmds || []) await send(x.self ? { c: 'life', seat: me, d: x.d } : x)
  }
  const attOf = new Map()  // carta -> as que estão presas a ela
  for (const v of seats) for (const c of v.battlefield) if (c.at != null && onField.has(c.at)) attOf.set(c.at, [...(attOf.get(c.at) || []), permOf(c)])
  // P/R automático: equipamentos/auras presos e anthems de quem a controla (e os «−1/−1» dos outros)
  const fieldOf = seats.map(v => v.battlefield.filter(c => c.n && !c.ph && !c.sp).map(permOf))
  const pumpOf = new Map(seats.flatMap((v, i) => v.battlefield.filter(c => c.n && !c.ph).map(c => [c.id, staticPump(data, permOf(c), attOf.get(c.id) || [], fieldOf[i], fieldOf.filter((_, j) => j !== i).flat())])))
  // a esfera «inteligente» (orbEnv, como no Forge Play): o estado de cada lado — dano levado (base 40 num jogo de Commander),
  // auras a favor e contra (attachedTo), presença, cinto de terrenos, enxame, calor/frio dos feitiços, biblioteca a acabar
  hs.sides = seats.map((_, i) => keyOf(i))
  seats.forEach((v, i) => {
    hs[keyOf(i)] = { ...zOf(v), command: [...v.command, ...v.battlefield].some(c => c.cm) ? [{ name: '' }] : [],
      perms: v.battlefield.filter(c => c.n && !c.ph && !c.sp).map(c => ({ ...permOf(c), attachedTo: c.at != null ? String(c.at) : undefined })) }
  })
  const side = (i, top, compact) => {
    const v = seats[i], k = keyOf(i), isMe = i === me
    const cmd = v.command.length > 0 && <div className="ml-cmd" title={tx('Zona de comando')}>{v.command.map(c => (
      <span key={c.id} className="ml-cz" {...(isMe ? { 'data-h': c.id, 'data-from': 'command' } : { 'data-zid': c.id })}><FCard c={{ id: c.id, name: c.n }} data={data} />{c.cc > 0 && <b className="ml-tax" title={tx('Imposto de comandante: lançado {n}× da zona de comando, custa mais {x}', { n: c.cc, x: 2 * c.cc })}>+{2 * c.cc}</b>}</span>))}</div>
    const hand = isMe
      ? <div className="fp-hand mine">{handOf(v).map(c => <FCard key={c.id} c={{ id: c.id, name: c.n }} h={c.id} data={data} big cls={`${c.r ? 'ml-rev' : ''} ${lift === c.id ? 'lift' : ''}`} />)}</div>
      : <div className="fp-hand opp" title={tx('{n} carta na mão|{n} cartas na mão', { n: v.hand.length })}>{v.hand.map(c => <FCard key={c.id} c={{ id: c.id, name: c.n, hidden: !c.n }} data={data} cls={c.n ? 'ml-rev' : ''} />)}</div>
    const hud = <Hud k={k} z={zOf(v)} av={v.av} name={`${v.name}${v.out ? ' 🏳' : ''}${s.teams && !isMe && s.teams[i] === s.teams[me] ? ` 🤝 ${tx('parceiro')}` : ''}`} fmt={FORMAT[v.format]?.name || null} s={hs} data={data} fx={{ ...fx, player: psnFx?.p === k ? { p: k, psn: true } : null }} fast={false} start={v.life > 20 ? 40 : 20}
      openZone={() => {}} top={top} hand={<>{cmd}{hand}</>} openLib={isMe ? onLib : v.libv ? () => setZone({ seat: i, which: 'libv' }) : null} />
    const field = (
      <div className={`ml-field ${top ? 'mirror' : ''}`} data-seat={i}>
        {v.battlefield.filter(c => !c.sp && !(c.at != null && onField.has(c.at))).map(c => {
          const left = top ? 1 - (c.x ?? 0.5) : c.x ?? 0.5, tp = top ? 1 - (c.y ?? 0.5) : c.y ?? 0.5
          return (
            <div key={c.id} className={`bfree-c ${kindOf(c)} ${pickAt != null && pickAt !== c.id ? 'ml-pick' : ''} ${aimed.has(c.id) ? 'ml-tgt' : ''}`} style={{ left: `clamp(calc(var(--w) * .5), ${left * 100}%, calc(100% - var(--w) * .5))`, top: `clamp(calc(var(--w) * .7), ${tp * 100}%, calc(100% - var(--w) * .7))` }}>
              {c.nt && <span className="ml-note" title={c.nt}>📝 {c.nt}</span>}
              <Perm p={{ ...permOf(c), pump: pumpOf.get(c.id) || undefined }} data={data} hl={0} pop={pops.get(String(c.id)) || null} att={attOf.get(c.id)} n={0} quiet={false} tgt={c.atk != null ? [keyOf(c.atk), short(c.atc != null ? byId.get(c.atc)?.c?.n || who(c.atk) : who(c.atk))] : null} />
            </div>)
        })}
        {v.rtop && <span className="ml-rtop" data-zid={v.rtop.id} title={tx('O topo da biblioteca, à vista de todos')}><FCard c={{ id: v.rtop.id, name: v.rtop.n }} data={data} /><small>▤ {tx('topo')}</small></span>}
        {!v.battlefield.length && isMe && <span className="ml-empty">{tx('o teu lado da mesa: arrasta para aqui as cartas da mão')}</span>}
      </div>
    )
    return (<Arts.Provider key={i} value={{ arts: { [k]: v.arts }, k }}><OrbCtx.Provider value={{ mine: isMe ? k : null, seed: s?.id || '', looks: !isMe && v.orb ? { [k]: v.orb } : null }}>
      <div data-aimz={aimedZ.get(i)} className={`bside ml-side ${aimedP.has(i) ? 'ml-tgt-p' : ''} ${top ? 'top' : 'bottom'} ${s.active === i ? 'act' : ''} ${compact ? 'compact' : ''} ${v.out ? 'out' : ''} p-${k}`} data-seat={i} data-mat={(isMe || !P.mats ? P.mat : v.mat) || undefined}
        onClickCapture={e => { const z = e.target.closest('[data-zone]')?.dataset.zone; if (z === 'graveyard' || z === 'exile' || (z === 'library' && v.libv)) { e.stopPropagation(); setZone({ seat: i, which: z === 'library' ? 'libv' : z }) } }}>
        {top ? <>{hud}{field}</> : <>{field}{hud}</>}
      </div></OrbCtx.Provider></Arts.Provider>
    )
  }

  // ---------- cliques ----------
  const onClick = e => {
    if (dragged.current) return
    const h = e.target.closest('[data-h]')
    if (h) { const cid = +h.dataset.h; setLift(l => (l === cid ? null : cid)); setZoom(byId.get(cid)?.c.n || null); return }
    const pc = e.target.closest('.pc[data-z^="k:"]')
    if (pickAt != null) { const to = pc && +pc.dataset.z.slice(2); if (to != null && to !== pickAt) attach(pickAt, to); setPickAt(null); return }
    if (pc) { const cid = +pc.dataset.z.slice(2); if (pc.closest('.bside')?.dataset.seat === String(me)) tap(cid); else setZoom(byId.get(cid)?.c.n || null); return }
    const orb = e.target.closest('.orb')
    if (orb) { const r = orb.getBoundingClientRect(); setMenu({ life: +orb.closest('.bside').dataset.seat, x: r.right, y: r.top }) }
  }
  const onDouble = e => {  // duplo clique numa carta da mão (ou da zona de comando) = jogá-la no teu lado
    const h = e.target.closest('[data-h]')
    if (!h || dragged.current) return
    setLift(null); play('tick', { amount: 1 }); toField(+h.dataset.h)
  }
  const onCtx = e => {
    const el = e.target.closest('[data-h], .pc-attc[data-z], .pc[data-z^="k:"], [data-zid]')
    if (!el) return
    e.preventDefault()
    openMenu(+(el.dataset.h || el.dataset.zid || el.dataset.z.slice(2)), e.clientX, e.clientY)
  }
  const onOver = e => {
    peek.over(e.target.closest('.fp-table .pc-attc[data-z], .fp-table .pc[data-z^="k:"]'))
    const el = e.target.closest('[data-h], [data-zid], .pc-attc[data-z], .pc[data-z^="k:"]')
    const cid = el ? +(el.dataset.h || el.dataset.zid || el.dataset.z.slice(2)) : null
    hoverId.current = cid
    const c = cid != null && byId.get(cid)?.c
    // a carta em grande só depois de 1 s parado em cima dela; sai assim que o rato sai das cartas
    if (c?.n) {
      if (zWait.current.n === c.n) return
      clearTimeout(zWait.current.t); if (!menu) setZoom(null)
      const r = stageWrap.current?.getBoundingClientRect(), left = !!r && e.clientX > r.left + r.width / 2
      zWait.current = { n: c.n, t: setTimeout(() => { setZLeft(left); setZoom(c.n) }, 1000) }
    } else if (!el && !e.target.closest('.fp-zoom')) { clearTimeout(zWait.current.t); zWait.current = {}; if (!menu) setZoom(null) }
  }
  const tilt = e => {
    const el = e.target.closest('.pc, .fp-card')
    if (!el) return
    const q = el.getBoundingClientRect()
    el.style.setProperty('--tx', ((e.clientX - q.left) / q.width - 0.5).toFixed(3)); el.style.setProperty('--ty', ((e.clientY - q.top) / q.height - 0.5).toFixed(3))
  }

  // ---------- menu da carta (o que é menos comum) ----------
  const menuItems = () => {
    if (menu.more) return [
      [P.persp ? tx('▭ Mesa sem perspetiva') : tx('⏢ Lado dos outros em perspetiva'), () => { setFpPrefs({ persp: !fpPrefs().persp }); redraw(x => x + 1) }],
      ['🂠 ' + tx('Tamanho das cartas: {x} (muda para o seguinte)', { x: P.cardPx ? `${P.cardPx} px` : tx('automático') }), () => { const i = CARD_PX.indexOf(fpPrefs().cardPx); setFpPrefs({ cardPx: CARD_PX[(i + 1) % CARD_PX.length] }); redraw(x => x + 1) }],
      ['🎨 ' + tx('Padrão da mesa'), () => setMatOpen(true)],
      ['❓ ' + tx('Como se joga aqui'), () => setHelp(true)],
      ...(s.host && !remoteOn() ? [['🔗 ' + tx('Convites (links dos amigos)'), () => setInvites(true)]] : []),
      [(s.auto ? '✓ ' : '◻ ') + tx('Começo do turno automático (desvirar e comprar)'), () => send({ c: 'auto', on: !s.auto })],
      [s.day === 'day' ? '☾ ' + tx('Passar a noite') : '☀ ' + tx('Passar a dia'), () => send({ c: 'day' })],
      ...(s.day ? [['◌ ' + tx('Tirar o dia/noite'), () => send({ c: 'day', v: null })]] : []),
      ...(s.solo && !ended ? [['⟲ ' + tx('Novo jogo com o mesmo deck'), async () => { if (await ask('mesalivre-novo', { title: tx('Recomeçar com o mesmo deck?'), body: tx('Todas as cartas voltam à biblioteca, baralhas e compras 7; a vida e o turno recomeçam.'), ok: tx('Recomeçar'), danger: false })) send({ c: 'newgame' }) }]] : []),
      ...(!s.solo && !ended ? [['🏆 ' + tx('Ganhei este jogo'), () => send({ c: 'result', w: me })], ...others.map(i => ['🏆 ' + tx('Ganhou {p}', { p: who(i) }), () => send({ c: 'result', w: i })]), ['🤝 ' + tx('Empate'), () => send({ c: 'result', w: null })]] : []),
      ...(!s.solo && !mine?.out && !ended ? [['🏳 ' + tx('Desistir'), async () => { if (await ask('mesalivre-desistir', { title: tx('Desistir deste jogo?'), ok: tx('Desistir') })) send({ c: 'concede' }) }]] : []),
      ...(s.host && !ended ? [['■ ' + tx('Terminar a mesa'), async () => { if (await ask('mesalivre-terminar', { title: s.solo ? tx('Terminar esta mesa?') : tx('Terminar a mesa para todos?'), body: tx('A mesa fica só para ver; ninguém pode jogar mais nela.'), ok: tx('Terminar') })) send({ c: 'close' }) }]] : []),
      ...(onClose ? [['← ' + tx('Sair da mesa'), onClose]] : []),
    ]
    if (menu.life != null) {
      const i = menu.life, v = seats[i], L = (c, d, x) => () => send({ c, seat: i, d, ...x }), pm = (c, x) => [['−1', L(c, -1, x)], ['+1', L(c, 1, x)]]
      // comandantes dos outros (zona de comando ou campo): o dano de cada um conta à parte
      const cmdrs = [...new Set(seats.flatMap((w, j) => (j === i ? [] : [...w.command, ...w.battlefield].filter(c => c.cm && c.n).map(c => c.n))))]
      return [[tx('Vida de {p}: {v}', { p: who(i), v: v.life }), null, [['−5', L('life', -5)], ['−1', L('life', -1)], ['+1', L('life', 1)], ['+5', L('life', 5)]]],
        [`☠ ${tx('veneno')} ${v.poison}`, null, pm('poison')], [`ϟ ${tx('energia')} ${v.energy || 0}`, null, pm('energy')],
        ...cmdrs.map(n => [`⚔ ${short(n)} ${v.cd?.[n] || 0}/21`, null, pm('cmdmg', { name: n })]),
        ...Object.entries(DESIG).map(([k, [ic, l]]) => [`${ic} ${l}${v.mk?.includes(k) ? ' ✓' : ''}`, () => send({ c: 'mark', seat: i, k })]),
        [`🏁 ${tx('velocidade')} ${v.speed || 0}/4`, null, pm('speed')], [`💍 ${tx('o Anel tentou')} ${v.ring || 0}×`, null, pm('ring')],
        ...[...new Set([...P_CT, ...Object.keys(v.pc || {})])].map(k => [`${CT_ICON[k] || '◆'} ${CT[k] || k} ${v.pc?.[k] || 0}`, null, pm('pctr', { k })]),
        ['◆ ' + tx('Outro marcador de jogador…'), () => { const k = window.prompt(tx('Nome do marcador (ex.: experiência, rad, bilhete):')); if (k?.trim()) send({ c: 'pctr', seat: i, k: k.trim(), d: 1 }) }],
        ['✦ ' + tx('Criar um emblema…'), () => { const x = window.prompt(tx('Nome da carta que dá o emblema, ou o texto do emblema:')); if (!x?.trim()) return; const e = emblemOf(x.trim(), data); send({ c: 'emblem', seat: i, ...(e || { text: x.trim() }) }) }],
        ...(v.em || []).map((x, j) => ['✕ ' + tx('Tirar o emblema {c}', { c: short(x.n) }), () => send({ c: 'emblem', seat: i, del: j })]),
        ...(v.dg ? [[`⚑ ${short(v.dg.n)} · ${tx('sala {n}', { n: v.dg.r })}`, null, [['−', () => send({ c: 'dungeon', seat: i, name: v.dg.n, room: v.dg.r - 1 })], ['＋', () => send({ c: 'dungeon', seat: i, name: v.dg.n, room: v.dg.r + 1 })]]], ['✓ ' + tx('Masmorra completada'), () => send({ c: 'dungeon', seat: i })]]
          : DUNGEONS.map(n => ['⚑ ' + tx('Entrar na masmorra {d}', { d: n }), () => send({ c: 'dungeon', seat: i, name: n, room: 1 })])),
        ...(i !== me && !ended ? [['👁 ' + tx('Olhar para a mão (só tu vês)'), () => send({ c: 'lookhand', seat: i })]] : [])]
    }
    if (menu.ctr != null) {  // submenu dos marcadores: −/+ por tipo
      const cid = menu.ctr, c = byId.get(cid)?.c
      return [[tx('Marcadores'), null], ...[...new Set([...MORE_CT, ...Object.keys(c?.k || {}).filter(k => k !== '+1/+1' && k !== 'loyalty')])].map(k => [`${CT_ICON[k] || ''} ${CT[k] || k} ${c?.k?.[k] || 0}`, null, [['−', () => send({ c: 'counter', id: cid, k, d: -1 })], ['＋', () => send({ c: 'counter', id: cid, k, d: 1 })]]]),
        ['◆ ' + tx('Marcador com outro nome…'), () => { const k = window.prompt(tx('Nome do marcador:')); if (k?.trim()) send({ c: 'counter', id: cid, k: k.trim(), d: 1 }) }]]
    }
    // meld: as duas metades no teu campo -> «Fundir» (fica a principal com a imagem da fundida); ao sair do campo vão as duas
    const meldMenu = c => {
      const bf = seats[me].battlefield, m = !c.mr && bf.some(x => x.id === c.id) && meldIndex(data).of.get(c.n), o = m && bf.find(x => x.n === m.with && x.id !== c.id && !x.sp && !x.mr)
      return o ? [['⚭ ' + tx('Fundir com {c} em {r}', { c: short(m.with), r: short(m.into) }), () => send({ c: 'meld', id: c.id, with: o.id, into: m.into })]] : []
    }
    const e = byId.get(menu.id)
    if (!e) return []
    const { c, z } = e, cid = c.id, cd = lookup(data, c.n), owner = c.o === me
    const ctr = (k, d) => () => send({ c: 'counter', id: cid, k, d })
    const to = [['✋ ' + tx('Para a mão'), () => mv(cid, 'hand')], ['⚰ ' + tx('Para o cemitério'), () => mv(cid, 'graveyard')], ['⌀ ' + tx('Para o exílio'), () => mv(cid, 'exile')],
      ['▤ ' + tx('Topo da biblioteca'), () => mv(cid, 'library')], ['▥ ' + tx('Fundo da biblioteca'), () => mv(cid, 'library', { bottom: true })]].filter((_, k) => !(z === 'hand' && k === 0) && !(z === 'graveyard' && k === 1) && !(z === 'exile' && k === 2))
    const head = [[short(c.mr || c.n) || tx('Carta virada para baixo'), null], ...(isTouch() && c.n ? [['🔍 ' + tx('Ver em grande'), () => setBig(c.mr || c.n)]] : [])]  // no toque não há o painel ao lado
    if (z === 'battlefield') {
      const opp = others.filter(i => !seats[i].out)
      return [...head, [c.t ? tx('↺ Desvirar') : tx('↻ Virar (tap)'), () => tap(cid)],
        ...opp.flatMap(i => [['⚔ ' + tx('Atacar {p}', { p: who(i) }), () => send({ c: 'attack', id: cid, seat: i })],
          ...seats[i].battlefield.filter(x => x.n && /\b(Planeswalker|Battle)\b/.test(lookup(data, x.n)?.t || '')).map(x => ['⚔ ' + tx('Atacar {p}', { p: short(x.n) }), () => send({ c: 'attack', id: cid, seat: i, card: x.id })])]), ...(c.atk != null ? [[tx('Deixar de atacar'), () => send({ c: 'attack', id: cid, seat: null })]] : []), ...(c.blk != null ? [[tx('Deixar de bloquear'), () => send({ c: 'block', id: cid, att: null })]] : []),
        [`+1/+1 ${c.k?.['+1/+1'] || 0}`, null, [['−', ctr('+1/+1', -1)], ['＋', ctr('+1/+1', 1)]]], [`${tx('Lealdade')} ${c.k?.loyalty || 0}`, null, [['−', ctr('loyalty', -1)], ['＋', ctr('loyalty', 1)]]],
        ['◆ ' + tx('Outros marcadores…'), () => setTimeout(() => setMenu({ ctr: cid, x: menu.x, y: menu.y }))],
        ...(flipKind(cd) === 'df' ? [['⟲ ' + tx('Transformar (outra face)'), () => send({ c: 'flip', id: cid })]] : flipKind(cd) === 'flip' ? [['⟲ ' + tx('Virar a carta flip (180°)'), () => send({ c: 'flip', id: cid })]] : []),
        c.at != null ? ['📎 ' + tx('Soltar (deixa de estar presa)'), () => attach(cid, null)] : ['📎 ' + tx('Prender a… (toca na carta)'), () => setPickAt(cid)],
        [c.ph ? '◐ ' + tx('Voltar à fase') : '◐ ' + tx('Sair de fase (phasing)'), () => send({ c: 'phase', id: cid })],
        [c.gd ? '⚑ ' + tx('Deixar de estar incitada') : '⚑ ' + tx('Incitar (goad)'), () => send({ c: 'goad', id: cid })],
        ...(cd && /\bRoom\b/.test(cd.t) ? cd.n.split(' // ').map((f, j) => [`${c.dr?.includes(j) ? '🔒 ' + tx('Fechar a porta') : '🚪 ' + tx('Abrir a porta')}: ${f}`, () => send({ c: 'door', id: cid, i: j })]) : []),
        ...(protoPt(cd) ? [[(c.pr ? '✓ ' : '⚙ ') + tx('Lançada como protótipo ({pt})', { pt: protoPt(cd) }), () => send({ c: 'proto', id: cid })]] : []),
        ...(cd && /\bBattle\b/.test(cd.t.split(' // ')[0]) ? seats.map((_, j) => j).filter(j => !seats[j].out).map(j => [`🛡 ${tx('Protegida por {p}', { p: who(j) })}${c.pv === j ? ' ✓' : ''}`, () => send({ c: 'protector', id: cid, seat: j })]) : []),
        ...(cd && /\bCase\b/.test(cd.t.split(' // ')[0]) ? [[(c.sv ? '✓ ' : '🔎 ') + tx('Caso resolvido'), () => send({ c: 'solved', id: cid })]] : []),
        ...(cd && /\bExhaust\b|\bpower-up\b/i.test(cd.o) ? [[(c.xh ? '✓ ' : '⌁ ') + tx('Habilidade de esgotar (exhaust) já usada'), () => send({ c: 'exhaust', id: cid })]] : []),
        [(c.eo ? '✓ ' : '⌛ ') + tx('Sai no fim do turno (mobilize, unearth, warp…)'), () => send({ c: 'eot', id: cid })],
        ...meldMenu(c),
        ...(c.n ? [['⧉ ' + tx('Criar uma ficha cópia'), () => send({ c: 'token', name: short(c.n), x: Math.min(0.95, (c.x ?? 0.5) + 0.06), y: c.y ?? 0.5 })]] : []),
        ['📝 ' + (c.nt ? tx('Mudar a nota') : tx('Pôr uma nota')), () => { const v = window.prompt(tx('Nota nesta carta (todos a veem; vazia apaga):'), c.nt || ''); if (v != null) send({ c: 'note', id: cid, txt: v }) }],
        ...(owner || c.d ? [[c.d ? tx('🂠 Virar para cima') : tx('🂠 Virar para baixo'), () => send({ c: 'face', id: cid })]] : []),
        ...to, ...(owner && !c.tok ? [['♛ ' + tx('Zona de comando'), () => mv(cid, 'command')]] : [])]
    }
    if (z === 'hand') return [...head, ['▶ ' + tx('Jogar (para o campo)'), () => toField(cid)], ['⚡ ' + tx('Lançar (para a pilha)'), () => send({ c: 'cast', id: cid })], ['🂠 ' + tx('Jogar virada para baixo'), () => toField(cid, { down: true })],
      [c.r ? tx('🙈 Esconder outra vez') : tx('👁 Revelar a todos'), () => send({ c: 'reveal', id: cid })], ...to]
    return [...head, ['▶ ' + tx('Para o campo'), () => toField(cid)], ...(z !== 'battlefield' && c.n ? [['⚡ ' + tx('Lançar (para a pilha)'), () => send({ c: 'cast', id: cid })]] : []), ...to, ...(z !== 'command' && owner ? [['♛ ' + tx('Zona de comando'), () => mv(cid, 'command')]] : []),
      ...(z === 'command' && c.cm ? [[`${tx('Imposto de comandante')} +${2 * (c.cc || 0)}`, null, [['−', () => send({ c: 'tax', id: cid, d: -1 })], ['＋', () => send({ c: 'tax', id: cid, d: 1 })]]]] : [])]
  }
  const rollDice = async types => { const thr = await dice.throwFrom(); send({ c: 'dice', types, ...(thr && { thr }) }) }
  const names = [...new Set([...byId.values()].map(e => e.c.n).filter(Boolean))]
  const unread = s.log.filter(e => e.k === 'chat' && e.s !== me && (e.id || 0) > seen).length
  const T = (ic, label, f, o = {}) => <button type="button" className={`ml-t ${o.cls || ''}`} onClick={f} disabled={o.dis ?? ended} title={o.title || label} aria-pressed={o.on}><i aria-hidden="true">{ic}</i><span>{label}</span>{o.badge ? <b className="ml-badge-n">{o.badge}</b> : null}</button>
  const tools = (
    <div className="ml-tools" role="toolbar" aria-label={tx('Ações da mesa')}>
      <div className="ml-mode-l"><b>🃏 {s.solo ? tx('Mesa livre a solo') : tx('Mesa livre · sem regras')}</b><button className="link small" onClick={() => setHelp(true)} title={tx('Como se joga aqui')}>❓</button></div>
      <div className="ml-tg main">
        {!s.solo && T('▶', s.active === me ? tx('Passar a vez') : tx('Passar a vez de {p}', { p: who(s.active) }), () => send({ c: 'pass' }), { cls: s.active === me ? 'primary' : '' })}
        {T('☀', tx('Novo turno'), () => send({ c: 'newturn' }), { title: tx('Desvira tudo e compra uma carta') })}
        {T('↺', tx('Desvirar'), () => send({ c: 'untapall' }), { title: tx('Desvira todas as tuas cartas') })}
        {mine && <span className="ml-pair ml-life">{[[-1, '−', tx('Perder 1 de vida')], [0], [1, '＋', tx('Ganhar 1 de vida')]].map(([d, ic, l]) => (d ? <button key={d} type="button" className="ml-t" disabled={ended} onClick={() => send({ c: 'life', seat: me, d })} title={l} aria-label={l}><i aria-hidden="true">{ic}</i></button>
          : <b key="v" className="ml-n" title={tx('A tua vida')}>♥ {mine.life}</b>))}</span>}
        <span className="ml-pair">{T('🂠', tx('Comprar'), () => send({ c: 'draw', n: nDraw }))}<select className="ml-n" value={nDraw} onChange={e => setNDraw(+e.target.value)} aria-label={tx('Quantas cartas')}>{[1, 2, 3, 4, 5, 7].map(x => <option key={x} value={x}>{x}</option>)}</select></span>
        <span className="ml-pair">{T('👁', tx('Ver o topo'), () => send({ c: 'peek', n: nPeek }), { title: tx('Só tu vês: depois escolhe o que fica no topo, vai para o fundo, para a mão ou para o cemitério') })}<select className="ml-n" value={nPeek} onChange={e => setNPeek(+e.target.value)} aria-label={tx('Quantas cartas do topo')}>{[...new Set([1, 2, 3, 4, 5, 6, 7, 8, 10, 15, 20, nPeek])].sort((a, b) => a - b).map(x => <option key={x} value={x}>{x}</option>)}</select></span>
      </div>
      <div className="ml-tg">
        {T('🔀', tx('Baralhar'), () => send({ c: 'shuffle' }))}
        {T('♻', tx('Mulligan'), async () => { if (await ask('mesalivre-mulligan', { title: tx('Fazer mulligan?'), body: tx('A tua mão volta para a biblioteca, baralhas e compras 7. Se jogam com o mulligan de Londres, põe depois as cartas a mais no fundo (menu da carta).'), ok: tx('Mulligan'), danger: false })) send({ c: 'mulligan' }) })}
        {!s.solo && T('🖐', mine?.hand.length && mine.hand.every(c => c.r) ? tx('Esconder a mão') : tx('Revelar a mão'), () => send({ c: 'revealhand' }))}
        {T('✦', tx('Ficha'), () => setTokOpen(v => !v), { on: tokOpen })}
      </div>
      {tokOpen && <form className="ml-tok" onSubmit={e => { e.preventDefault(); if (!tok.trim()) return; const w = spot({ n: tok, tok: true }); send({ c: 'token', name: tok.trim(), x: w.x, y: w.y }); setTok(''); setTokOpen(false) }}>
        <input autoFocus value={tok} onChange={e => setTok(e.target.value)} placeholder={tx('Ficha: nome (ex.: Goblin, Treasure)')} maxLength={60} aria-label={tx('Nome da ficha')} />
        <button className="primary" disabled={!tok.trim()}>＋</button></form>}
      <div className="ml-tg dice">
        <span className="ml-dice" title={tx('Lançar na mesa (todos veem o mesmo). Também podes agarrar um dado na mesa e atirá-lo.')}><i aria-hidden="true">🎲</i>
          {[['d6', ['d6']], ['2d6', ['d6', 'd6']], ['d20', ['d20']], [tx('moeda'), ['moeda']]].map(([l, t]) => <button key={l} type="button" className="ml-t" disabled={ended} onClick={() => rollDice(t)}>{l}</button>)}</span>
        {dice.res?.items && s.roll && <button type="button" className="fp-dres" onClick={dice.off} title={tx('Tirar os dados da mesa')}>{who(s.roll.s)}: {dice.res.items.map(x => (x.type === 'moeda' ? (x.v === 1 ? tx('Cara') : tx('Coroa')) : x.v)).join(' + ')}{dice.res.items.length > 1 && dice.res.items.every(x => x.type !== 'moeda') ? ` = ${dice.res.items.reduce((a, x) => a + x.v, 0)}` : ''} ✕</button>}
      </div>
      <div className="ml-tg">
        {T('✏️', tx('Caneta'), () => pen.setOn(v => !v), { on: pen.on, cls: pen.on ? 'on' : '', dis: false, title: (isTouch() ? tx('Desenhar na mesa: os outros veem o risco, que se apaga sozinho') : tx('Desenhar na mesa (P): os outros veem o risco, que se apaga sozinho')) })}
        {pen.on && <span className="ml-cols" role="radiogroup" aria-label={tx('Cor da caneta')}>{PEN_COLS.map(c => <button key={c} role="radio" aria-checked={pen.col === c} className={pen.col === c ? 'on' : ''} style={{ '--c': c }} onClick={() => pen.setCol(c)} aria-label={c} />)}</span>}
        {s.mine?.length > 1 && T('⇄', tx('Trocar de lugar'), () => setSeatSel(s.mine[(s.mine.indexOf(s.me) + 1) % s.mine.length]), { title: tx('Os dois decks são teus: joga agora o outro lado') })}
        {chatTog && T('💬', tx('Conversa'), () => setChatOpen(v => !v), { on: chatOpen, cls: chatOpen ? 'on' : '', dis: false, badge: !chatOpen && unread })}
        {T('⋯', tx('Mais'), e => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ more: true, x: r.left, y: r.top - 8 }) }, { dis: false })}
        {compact && T('❓', tx('Ajuda'), () => setHelp(true), { dis: false, title: tx('Como se joga aqui') })}
        {compact && <GameMenuBtns chrome={chrome} setChrome={setChrome} />}{compact && <FsBtn />}
      </div>
    </div>
  )
  const menuStyle = m => ({ left: Math.max(8, Math.min(innerWidth - 230, m.x)), top: Math.max(8, Math.min(innerHeight - 380, m.y)) })
  // o menu de uma carta do campo tem ~520 px: aberto na metade de baixo passava do fundo do ecrã e os últimos (exílio,
  // biblioteca, zona de comando) não se alcançavam — sobe o que for preciso, pela altura a sério
  const fitMenu = el => { if (el && el.getBoundingClientRect().top + el.offsetHeight > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - 8 - el.offsetHeight)}px` }
  const zc = zoom && lookup(data, zoom)
  const zoneCards = zone ? seats[zone.seat]?.[zone.which] || [] : []
  const top = mine?.top
  const srchList = cs => {  // procurar na biblioteca: por ordem de nome, filtrada pelo nome, tipo ou texto
    const q = srch.trim().toLowerCase(), all = [...cs].sort((a, b) => (a.n || '').localeCompare(b.n || ''))
    return q ? all.filter(c => { const d = lookup(data, c.n); return [c.n, d?.t, d?.o].some(x => x?.toLowerCase().includes(q)) }) : all
  }
  const lg = [...ghosts.filter(g => g.k !== 'orb' && !(g.k === 'card' && handed(g))),  // e as largadas há pouco cuja jogada ainda não chegou
    ...Object.entries(dropAt.current).filter(([seat, d]) => d.end && !d.gone && Date.now() - d.end < 900 && cardKey(d.id) === d.key && !s.live?.[seat]).map(([seat, d]) => ({ seat: +seat, k: 'card', id: d.id, p: d }))]
  return (
    <div className={`fp ml ${dice.res ? 'dice-on' : ''} ${s.solo ? 'solo' : ''} ${pen.on ? 'ml-penon' : ''} ${chatTog && chatOpen ? 'chat-open' : ''} ${compact ? 'compact' : ''} ${ftDrawers ? 'drawers' : ''} ${ftTeamOrb ? 'has-team-orb' : ''}`} ref={fitBox} onMouseLeave={() => { peek.hide(); clearTimeout(zWait.current.t); zWait.current = {}; if (!menu) setZoom(null) }} onMouseOver={onOver}
      onPointerDown={e => { downAt.current = { x: e.clientX, y: e.clientY }; peek.hide() }}
      onPointerDownCapture={e => { if (e.target.closest('.fp-stagebox') && (pen.down(e) || dice.grab(e))) e.stopPropagation() }}
      onClick={e => { const c = e.target.closest('.ml-card'); if (c) setCardPop(c.dataset.zn) }}>
      {ftDrawers && <div className="fp-drawer top" role="group" aria-label={tx('Adversários')}>{ftTops.map(i => ftChip(i))}
        {innerWidth > innerHeight && <button type="button" className="fs-mini fp-dall" onClick={() => setFtAll(true)} title={tx('Ver todos os jogadores ao mesmo tempo')} aria-label={tx('Ver todos os jogadores ao mesmo tempo')}>⊞</button>}</div>}
      <div className="fp-stagebox" ref={stageWrap} style={{ height: compact ? undefined : stage.h }}>
      <FsBtn className="on-table" />
      {others.length > 1 && !ftDrawers && <button type="button" className="fs-mini fp-dback" onClick={() => setFtAll(false)} title={tx('Gavetas: tu e um adversário de cada vez')} aria-label={tx('Gavetas: tu e um adversário de cada vez')}>⊟</button>}
      {/* a carta em grande flutua por cima da mesa, do lado oposto ao rato: no painel tapava os botões (passar a vez, mulligan, dados, caneta) */}
      {zc && <div className={`fp-zoom ml-float ${zLeft ? 'left' : ''}`} aria-hidden="true"><img key={zc.n} className="fp-zin" src={img(zc, 'normal', false, artOf(allArts, null, zc))} alt="" /></div>}
      {seePtr && s.ptr && Object.keys(s.ptr).length > 0 && createPortal(<div className="ptr-layer"><Hands list={Object.entries(s.ptr).map(([seat, g]) => {
        const sig = `${g.x},${g.y},${g.fx},${g.fy},${g.z}`, a = ptrAt.current
        if (a[seat]?.sig !== sig) a[seat] = { sig, t: Date.now() - (g.age || 0) * 1000 }  // quando mexeu pela última vez (relógio daqui)
        const q = g.fs != null ? toScreen({ seat: g.fs, fx: g.fx, fy: g.fy }) : toScreen({ seat: +seat, x: g.x, y: g.y })
        return q && { key: seat, x: q.x, y: q.y, col: ptrCol(+seat), name: short(who(+seat)).slice(0, 16), zone: g.z, age: (Date.now() - a[seat].t) / 1000 }
      }).filter(Boolean)} /></div>, onTop())}
      {lg.length > 0 && createPortal(<div className="live-ghosts" aria-hidden="true">{lg.map(g => {  // o que os outros estão a agarrar agora
        const p = g.p || toScreen(g), n = g.k === 'card' && byId.get(g.id)?.c?.n, c = n && lookup(data, n)
        return p && <div key={`${g.seat}${g.k}`} className={`live-ghost ${g.k}`} style={{ left: p.x, top: p.y }}>
          {g.k === 'die' ? <span className="lg-die">🎲</span> : c ? <img src={img(c, 'small')} alt="" /> : <span className="lg-back" />}<small>{who(g.seat)}</small></div>
      })}</div>, onTop())}
        <div className={`fp-stage ${stage.shape} ${P.persp ? 'persp' : ''} ${P.oppFace === 'far' ? 'opp-far' : ''}`} data-sc={stage.sc} style={{ width: stage.W || STAGE[stage.shape][0], height: stage.H || STAGE[stage.shape][1], transform: `translateX(${stage.left}px) scale(${stage.sc})`, '--tilt': `${P.tilt}deg`, '--tf': P.tilt / 45 }}>
          <div className={`fp-table board table ${P.cardPx ? 'px' : ''} ${seats.some(v => v.battlefield.some(c => c.atk != null)) ? 'combat-on' : ''}`} style={cardVars(P.cardPx) || undefined} ref={fitTable} onClick={onClick} onDoubleClick={onDouble} onContextMenu={onCtx} onMouseMove={tilt} onPointerDown={down}>
            {/* a linha do atacante até ao planeswalker/batalha que ataca */}
            <DamageFx hits={hits} data={data} />
            {stack.length > 0 && <div className="ml-stack" role="list" aria-label={tx('Pilha')}><b className="ml-stack-h">{tx('Pilha')}</b>
              {stack.map((c, k) => { const fx = c.n && spellFx(data, c.n, tgInfo(c)), tn = c.tg?.seat != null ? who(c.tg.seat) : c.tg?.card != null ? short(byId.get(c.tg.card)?.c?.n) || tx('uma carta') : null
                return <div key={c.id} className={`ml-stk ${k === 0 ? 'top' : ''}`} role="listitem" data-sp={c.id} data-zid={c.id}>
                  <FCard c={{ id: c.id, name: c.n }} data={data} />
                  <span className="ml-stk-t"><small>{who(c.s)}{tn ? ` → ${tn}` : ''}</small>{fx?.say && <small className="muted">{fx.say}</small>}
                    {c.s === me ? <span className="row-btns"><button type="button" className="small primary" disabled={k !== 0} onClick={() => resolveSp(c)} title={k !== 0 ? tx('Primeiro resolve o de cima') : fx?.say || tx('Resolver')}>✓ {tx('Resolver')}</button>
                      <button type="button" className="small" onClick={() => mv(c.id, 'hand')} title={tx('Voltar à mão')}>↩</button></span>
                      : k === 0 && <small className="muted">{tx('Para responder, arrasta uma carta para aqui')}</small>}</span>
                </div> })}</div>}
            <CombatLinks s={{ sides: seats.map((_, i) => keyOf(i)), ...Object.fromEntries(seats.map((v, i) => [keyOf(i), { perms: v.battlefield.map(permOf) }])) }} />
            <div className="ml-opps" style={{ '--np': ftDrawers ? 1 : others.length }}>{ftDrawers ? side(fSeat, true, false) : others.map(i => side(i, true, others.length > 1))}</div>
            <div className="fp-mid">
              <span className="ml-badge" title={tx('Sem bots e sem regras automáticas: cada um mexe nas suas cartas.')}>🃏 {tx('Mesa livre · sem regras')}</span>
              <span className="fp-turn">{tx('Turno {n}', { n: s.turn })} · {s.teams ? (s.teams[s.active] === s.teams[me] ? tx('vez da tua equipa') : tx('vez de {p}', { p: seats.map((_, i) => i).filter(i => s.teams[i] === s.teams[s.active]).map(who).join(' + ') }))
                : s.active === me ? tx('a tua vez') : tx('vez de {p}', { p: who(s.active) })}{s.teams && <b className="ml-2hg" title={tx('Two-Headed Giant: vida 30 e veneno partilhados pela equipa')}> · 2HG</b>}</span>
              {!ended && <span className="fp-phases ml-steps" role="group" aria-label={tx('Fases')}>{STEPS.map(([k, l], i) => <button key={k} type="button" className={`${s.step === i ? 'on' : ''} ${s.step === i && k === 'combat' ? 'combat' : ''}`} disabled={!myTurn} onClick={() => send({ c: 'step', to: i })} title={myTurn ? (isTouch() ? tx('Toca para ir para esta fase') : tx('Espaço ou Enter: fase seguinte · Shift+Espaço: passar a vez')) : undefined}>{l}</button>)}</span>}
              {s.day && <DayNight v={s.day} onClick={ended ? null : () => send({ c: 'day' })} />}
              {pickAt != null && <span className="ml-pickmsg">📎 {tx('Toca na carta a que a queres prender')} <button className="ml-mini" onClick={() => setPickAt(null)}>✕</button></span>}
              {s.solo && <span className="ml-gf" title={tx('A vida de um adversário imaginário, para contares o dano que farias')}>🐟 {tx('Adversário')}
                <button className="ml-mini" onClick={() => send({ c: 'gf', d: -5 })}>−5</button><button className="ml-mini" onClick={() => send({ c: 'gf', d: -1 })}>−1</button>
                <b>{s.gf}</b><button className="ml-mini" onClick={() => send({ c: 'gf', d: 1 })}>+1</button></span>}
              {s.log.length > 0 && <span className="ml-last muted small">{line(s.log[s.log.length - 1], who)}</span>}
              {ftTeamOrb && <TeamOrb ks={[keyOf(me), ...ftMates.map(keyOf)]} names={[mine?.name, ...ftMates.map(i => seats[i].name)]} s={hs} data={data} fx={fx} start={30} giant />}
            </div>
            {mine && side(me, false, false)}
          </div>
        </div>
        <canvas className="ml-pen" ref={penLayer} aria-hidden="true" />
        <div className="fp-dice" ref={diceBox} />
      </div>
      {ftDrawers && ftMates.length > 0 && <div className="fp-drawer bottom" role="group" aria-label={tx('A tua equipa')}>{[me, ...ftMates].map(i => ftChip(i, true))}</div>}
      <aside className="fp-side ml-aside">
        {tools}
        {err && <p className="small bad-t ml-err">{err}</p>}
        {compact && chatOpen && <div className="fp-side-bg" onClick={() => setChatOpen(false)} />}
        {(!chatTog || chatOpen) && <TableChat log={s.log} who={who} keyOf={keyOf} me={me} data={data} send={send} fmt={e => line(e, who)} names={names} onSeen={setSeen} />}
      </aside>
      {big && <BigCard name={big} data={data} onClose={() => setBig(null)} />}
      {menu && <div className="ml-menu-back" onClick={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null) }}>
        <div className={`ml-menu ${menu.life != null || menu.ctr != null ? 'rows' : ''}`} style={menuStyle(menu)} ref={fitMenu} onClick={e => e.stopPropagation()} role="menu">
          {menuItems().map(([l, f, bs], k) => (bs ? <div key={k} className="ml-mrow"><span>{l}</span>{bs.map(([bl, bf], j) => <button key={j} onClick={bf} disabled={ended} aria-label={`${l} ${bl}`}>{bl}</button>)}</div>
            : f ? <button key={k} role="menuitem" onClick={() => { setMenu(null); f() }} disabled={ended && !menu.more}>{l}</button> : <b key={k}>{l}</b>))}
        </div></div>}
      {zone && <div className="fp-modal zone" onClick={() => setZone(null)}><div className="fp-ask" onClick={e => e.stopPropagation()}>
        <p><b>{zone.which === 'graveyard' ? tx('Cemitério de {n}', { n: who(zone.seat) }) : zone.which === 'libv' ? tx('Biblioteca de {n}', { n: who(zone.seat) }) : tx('Exílio de {n}', { n: who(zone.seat) })}</b> · {zoneCards.length} <button className="link small" onClick={() => setZone(null)}>{tx('fechar')}</button></p>
        <p className="small muted">{isTouch() ? tx('Toca numa carta para a mudares de sítio; dois toques põem-na na mão.') : tx('Toca numa carta para a mudares de sítio; duplo clique põe-na na mão (com Shift: no campo).')}</p>
        <div className="fp-opts">{zoneCards.map(c => <FCard key={c.id} c={{ id: c.id, name: c.n }} data={data} big onClick={e => {
          const now = Date.now(), x = downAt.current.x, y = downAt.current.y
          if (now - (libClick.current || 0) < 300 && libT.current?.id === c.id) { clearTimeout(libT.current.t); libClick.current = 0; return e?.shiftKey ? toField(c.id) : mv(c.id, 'hand') }
          libClick.current = now; clearTimeout(libT.current?.t); libT.current = { id: c.id, t: setTimeout(() => openMenu(c.id, x, y), 280) }
        }} />)}</div></div></div>}
      {libMenu && <div className="ml-libmenu-bg" onPointerDown={() => setLibMenu(null)} />}
      {libMenu && <div className="ml-libmenu" role="menu" style={{ left: libMenu.x, top: libMenu.y }}>
        <b>▤ {tx('Biblioteca')} · {seats[me]?.library ?? ''}</b>
        <span className="ml-libn">{tx('Quantas')} <button type="button" className="ml-mini" onClick={() => setNPeek(x => Math.max(1, x - 1))} aria-label="−">−</button><b>{nPeek}</b><button type="button" className="ml-mini" onClick={() => setNPeek(x => Math.min(40, x + 1))} aria-label="+">＋</button></span>
        {[['🂠', tx('Comprar 1'), 'D', () => send({ c: 'draw', n: 1 })], ['🂠', tx('Comprar {n}', { n: nPeek }), '', () => send({ c: 'draw', n: nPeek })], ['👁', tx('Ver o topo / vidência / surveil ({n})', { n: nPeek }), 'V', () => send({ c: 'peek', n: nPeek })],
          ['🔍', tx('Procurar na biblioteca'), '', () => send({ c: 'peek', s: 1 })],
          ['🔀', tx('Baralhar'), 'S', () => send({ c: 'shuffle' })], ['⚰', tx('Moer {n} (topo para o cemitério)', { n: nPeek }), 'M', () => send({ c: 'mill', n: nPeek })], ['⌀', tx('Exilar o topo ({n})', { n: nPeek }), 'X', () => send({ c: 'exiletop', n: nPeek })],
          ['📣', tx('Revelar o topo a todos'), '', () => send({ c: 'revealtop' })], [(mine?.rt ? '✓ ' : '◻ ') + tx('Jogar com o topo à vista'), '', '', () => send({ c: 'revealtop', always: 1 })],
          [(mine?.ls ? '✓ ' : '◻ ') + tx('Mostrar a biblioteca aos outros'), '', '', () => send({ c: 'showlib' })]]
          .map(([i, l, k, f]) => <button key={l} type="button" role="menuitem" onClick={() => { setLibMenu(null); f() }}><span>{i} {l}</span>{k && <kbd>{k}</kbd>}</button>)}
        <small className="muted">{isTouch() ? tx('Dois toques na biblioteca compram uma.') : tx('Duplo clique na biblioteca compra uma.')}</small>
      </div>}
      {top && <div className="fp-modal"><div className="fp-ask">
        {mine.srch ? <p><b>🔍 {tx('A tua biblioteca')}</b> <span className="muted small">{tx('só tu vês; ao fechar baralha')}</span> <input className="ml-srch" type="search" autoFocus value={srch} onChange={e => setSrch(e.target.value)} placeholder={tx('Procurar: nome, tipo ou texto (ex.: Forest, Equipment)')} aria-label={tx('Procurar na biblioteca')} /></p>
          : <p><b>👁 {tx('O topo da tua biblioteca')}</b> <span className="muted small">{tx('só tu vês estas cartas (a primeira é a de cima)')}</span></p>}
        <div className="fp-opts ml-top">{(mine.srch ? srchList(top) : top).map((c, k) => (
          <div key={c.id} className="ml-topc"><FCard c={{ id: c.id, name: c.n }} data={data} big /><small className="muted">{ord(k + 1)}</small>
            <span className="row-btns"><button className="small" onClick={() => mv(c.id, 'hand')} title={tx('Para a mão')}>✋</button><button className="small" onClick={() => mv(c.id, 'library', { bottom: true })} title={tx('Para o fundo')}>▥</button>
              <button className="small" onClick={() => mv(c.id, 'graveyard')} title={tx('Para o cemitério')}>⚰</button><button className="small" onClick={() => mv(c.id, 'exile')} title={tx('Para o exílio')}>⌀</button><button className="small" onClick={() => toField(c.id)} title={tx('Para o campo')}>▶</button></span></div>))}</div>
        <div className="row-btns"><button className="primary" onClick={() => { setSrch(''); send({ c: 'peek', n: 0 }) }}>{mine.srch ? tx('Baralhar e fechar') : tx('Feito (as que sobram ficam no topo)')}</button></div></div></div>}
      {mine?.look != null && seats[mine.look] && <HandLook name={who(mine.look)} cards={seats[mine.look].hand.filter(c => c.n)} data={data} mv={mv} onDone={() => send({ c: 'lookhand', seat: null })} onZoom={setZoom} />}
      {help && <Help onClose={() => { setHelp(false); lsSet(HELP_K, '1') }} />}
      {invites && <div className="modal-bg" onClick={() => setInvites(false)}><div className="modal ml-invites" onClick={e => e.stopPropagation()} role="dialog" aria-label={tx('Convites (links dos amigos)')}>
        <button className="link small ml-inv-x" onClick={() => setInvites(false)} aria-label={tx('fechar')}>✕</button><Friends /></div></div>}
      {matOpen && <MatModal onClose={() => setMatOpen(false)} onMat={p => { send({ c: 'mat', v: p.mat }); send({ c: 'orb', v: p.orb }); redraw(x => x + 1) }} />}
      {cardPop && lookup(data, cardPop) && <div className="fp-modal" onClick={() => setCardPop(null)}><img className="ml-pop" src={img(lookup(data, cardPop), 'normal', false, artOf(allArts, null, lookup(data, cardPop)))} alt={cardPop} /></div>}
      {s.result ? <p className="ml-ended win">{s.result.w == null ? tx('🤝 Empate') : tx('🏆 Ganhou {p}', { p: who(s.result.w) })}{onClose && <button className="small" onClick={onClose}>{tx('sair da mesa')}</button>}</p>
        : ended && <p className="ml-ended">{tx('Esta mesa terminou.')}</p>}
      {s.next && <p className="ml-ended res" role="status">{tx('O jogo seguinte da série já tem mesa: vais para lá daqui a pouco.')}<button className="small primary" onClick={() => onNext(s.next)}>▶ {tx('Jogo seguinte (sideboard)')}</button></p>}
      {s.res && !ended && <p className="ml-ended res" role="status">{s.res.w == null ? tx('Proposta: empate') : tx('Proposta: ganhou {p}', { p: who(s.res.w) })}
        <button className="small primary" onClick={() => send({ c: 'agree' })}>{tx('Confirmar')}</button><button className="small" onClick={() => send({ c: 'dispute' })}>{tx('Não concordo')}</button></p>}
      {off && !ended && <p className="ml-ended off" role="status">⟳ {tx('A voltar a ligar à mesa…')}</p>}
    </div>
  )
}
