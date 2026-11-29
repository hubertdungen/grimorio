// Proxies: levar o deck com as artes escolhidas para uma gráfica ou para a impressora.
//  1. lista com as edições («4 Island (FRA) 386», cópias divididas numa linha por arte) — Moxfield, MPCFill, mtgprint…;
//  2. ZIP com as imagens (PNG da Scryfall e as imagens próprias), um ficheiro por grupo ou por cópia;
//  3. folha para imprimir: 63×88 mm, 9 por página A4/Letter, com linhas de corte (imprimir ou guardar em PDF).
// Vários decks de uma vez (Biblioteca › selecionar, ou «＋ Juntar outros decks»): folhas seguidas ou uma por deck,
// nomes dos decks na folha e cartas partilhadas entre decks (printpdf.packDecks).
import { useEffect, useMemo, useRef, useState } from 'react'
import { ask } from './confirm.jsx'
import { showCardPeek, hideCardPeek } from './deckview.js'
import { createPortal } from 'react-dom'
import { img, sf, recommend, fmtBit, fetchPrints, TYPES, TYPE_LABEL } from './data.js'
import { subsOf } from './formats.js'
import { alterHistory } from './alterart.js'
import { FORMAT } from './formats.js'
import { exportList, proxyGroups, listLine } from './deck.js'
import { PAPERS, UNITS, PRINT0, layout, guides, gapRects, pageOps, pdf, packDecks, sheetLabels, tagRoom } from './printpdf.js'
const GRID = [24, 34]  // amostra de cada carta (rgb) para o contraste das guias
import { tx } from './i18n.js'
import { useBackClose } from './backnav.js'

const own = s => s && (s.startsWith('arts/') || s.startsWith('https:'))
// g.back1: a face de trás de uma carta de duas faces como carta própria (sem frente e verso), logo a seguir à frente
const urlOf = (g, size, back = false) => (back ? (g.c.df && !own(g.src) ? img(g.c, size, true, g.src) : null) : img(g.c, size, !!g.back1, g.src))

// cada arte numa imagem com o bleed à volta (300 ppp): preto, uma cor, ou a margem da carta esticada para fora
// (a cor de fundo é a mediana da margem, para os cantos redondos e as pontas das tiras)
const DPI = 300  // resolução por omissão das cartas no PDF (o.dpi: 300/450/600)
const loadImg = (url, ms = 45000) => new Promise((res, rej) => {
  const i = new Image(), t = setTimeout(() => { i.src = ''; rej(new Error('timeout')) }, ms)
  i.crossOrigin = 'anonymous'; i.onload = () => { clearTimeout(t); res(i) }; i.onerror = e => { clearTimeout(t); rej(e) }; i.src = url
})
const dims = im => [im.naturalWidth || im.width, im.naturalHeight || im.height]  // <img> ou canvas (ampliado)
function edgeColor(im) {
  const [iw, ih] = dims(im), cv = document.createElement('canvas')
  cv.width = iw; cv.height = ih
  const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0)
  const px = [], dx = Math.round(iw * 0.012), dy = Math.round(ih * 0.012)
  for (let t = 0.12; t <= 0.88; t += 0.04) for (const [a, b] of [[t * iw, dy], [t * iw, ih - 1 - dy], [dx, t * ih], [iw - 1 - dx, t * ih]]) px.push(x.getImageData(Math.round(a), Math.round(b), 1, 1).data)
  const med = k => px.map(p => p[k]).sort((a, b) => a - b)[px.length >> 1]
  return `rgb(${med(0)},${med(1)},${med(2)})`
}
// o.upAI: a imagem com menos píxeis do que a carta pede na resolução escolhida amplia-se primeiro com o Real-ESRGAN no
// browser (upscale.js, ×2 ou ×4); senão o canvas estica-a com suavização. onUp(): avisa que esta foi ampliada
async function renderCard(url, o, L, onUp) {
  let im = await loadImg(url)
  const k = (o.dpi || DPI) / 25.4, b = Math.round(L.b * k), w = Math.round(L.cw * k), h = Math.round(L.ch * k)
  if (o.upAI && im.naturalWidth < w * 0.9) {
    const { upscale } = await import('./upscale.js')
    im = await upscale(await createImageBitmap(im), w / im.naturalWidth > 2 ? 4 : 2)
    onUp?.()
  }
  const cv = document.createElement('canvas'); cv.width = w + 2 * b; cv.height = h + 2 * b
  const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'
  x.fillStyle = o.bleedFill === 'black' ? '#000' : o.bleedFill === 'color' ? o.bleedColor : edgeColor(im)
  x.fillRect(0, 0, cv.width, cv.height)
  if ((o.bleedFill === 'mirror' || o.bleedFill === 'mirrorSharp') && b) {
    // o espelho inteiro (as 8 peças) primeiro numa imagem nítida; desfocar cada peça à parte esbatia as bordas para
    // transparente (sombras nas junções e uma linha escura por fora). O desfoque é da imagem toda: reduzir e voltar a
    // ampliar com suavização, sem bordas esbatidas. A carta nítida vai por cima (abaixo)
    const [iw, ih] = dims(im), bx = Math.max(1, Math.round(b * iw / w)), by = Math.max(1, Math.round(b * ih / h))
    const m = document.createElement('canvas'); m.width = cv.width; m.height = cv.height
    const mx = m.getContext('2d'); mx.fillStyle = x.fillStyle; mx.fillRect(0, 0, m.width, m.height)
    const side = (sx, sy, sw, sh, dx, dy, dw, dh, fx, fy) => { mx.save(); mx.translate(dx + (fx < 0 ? dw : 0), dy + (fy < 0 ? dh : 0)); mx.scale(fx, fy); mx.drawImage(im, sx, sy, sw, sh, 0, 0, dw, dh); mx.restore() }
    side(0, 0, iw, by, b, 0, w, b, 1, -1); side(0, ih - by, iw, by, b, b + h, w, b, 1, -1)
    side(0, 0, bx, ih, 0, b, b, h, -1, 1); side(iw - bx, 0, bx, ih, b + w, b, b, h, -1, 1)
    side(0, 0, bx, by, 0, 0, b, b, -1, -1); side(iw - bx, 0, bx, by, b + w, 0, b, b, -1, -1)
    side(0, ih - by, bx, by, 0, b + h, b, b, -1, -1); side(iw - bx, ih - by, bx, by, b + w, b + h, b, b, -1, -1)
    mx.drawImage(im, b, b, w, h)  // a carta também, para o desfoque junto da borda vir dela (e não do fundo)
    if (o.bleedFill === 'mirror') {  // o bleed é cortado: desfocado o bastante para não se ler texto refletido
      const f = Math.max(2, Math.round(b / 5)), t = document.createElement('canvas')
      t.width = Math.max(1, Math.round(m.width / f)); t.height = Math.max(1, Math.round(m.height / f))
      const tx2 = t.getContext('2d'); tx2.imageSmoothingQuality = 'high'; tx2.drawImage(m, 0, 0, t.width, t.height)
      x.drawImage(t, 0, 0, cv.width, cv.height)
    } else x.drawImage(m, 0, 0)
  }
  if (o.bleedFill === 'replicate' && b) {
    const [iw, ih] = dims(im), sx = Math.round(iw * 0.012), sy = Math.round(ih * 0.012)
    x.drawImage(im, 0, sy, iw, 1, b, 0, w, b); x.drawImage(im, 0, ih - 1 - sy, iw, 1, b, b + h, w, b)
    x.drawImage(im, sx, 0, 1, ih, 0, b, b, h); x.drawImage(im, iw - 1 - sx, 0, 1, ih, b + w, b, b, h)
  }
  if (!o.fillCorners) { x.fillStyle = '#fff'; x.fillRect(b, b, w, h) }  // cantos redondos ficam brancos
  x.drawImage(im, b, b, w, h)
  if (o.watermark && o.watermarkText) {
    x.save(); x.translate(b + w / 2, b + h / 2); x.rotate(-Math.PI / 6); x.globalAlpha = 0.28
    x.font = `900 ${Math.round(h * 0.11)}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'
    x.lineWidth = h * 0.006; x.strokeStyle = '#000'; x.fillStyle = '#fff'; x.strokeText(o.watermarkText, 0, 0); x.fillText(o.watermarkText, 0, 0); x.restore()
  }
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92))
  let grid = null
  if ((o.guideContrast || 'off') !== 'off') {  // a carta em ponto pequeno: a cor por baixo de cada pedaço de guia
    const sc = document.createElement('canvas'); sc.width = GRID[0]; sc.height = GRID[1]
    const sx = sc.getContext('2d', { willReadFrequently: true }); sx.drawImage(cv, 0, 0, GRID[0], GRID[1])
    try { grid = sx.getImageData(0, 0, GRID[0], GRID[1]).data } catch { grid = null }
  }
  return { w: cv.width, h: cv.height, bytes: new Uint8Array(await blob.arrayBuffer()), grid }
}
// as imagens já preparadas para o PDF (por imagem + opções que mudam o desenho): parar, um erro ou fechar a janela não
// perde o trabalho; «Continuar» só faz as que faltam. Vive enquanto o separador estiver aberto.
// ponytail: em memória (~300 KB por carta); IndexedDB se for preciso sobreviver a um reload
const PDF_CACHE = new Map()
const pdfSig = (o, L) => JSON.stringify([o.dpi, L.b, L.cw, L.ch, o.bleedFill, o.bleedColor, o.fillCorners, o.watermark && o.watermarkText, o.upAI, o.guideContrast])
const CARD_BACK = sf('https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg')
const fetchable = u => (u?.startsWith('https:') && !/^https:\/\/(cards|backs)\.scryfall\.io\//.test(u) ? `/api/arts/proxy?url=${encodeURIComponent(u)}` : u)
const loadPrint = () => { try { return { ...PRINT0, ...JSON.parse(localStorage.getItem('grimorio.print') || '{}') } } catch { return PRINT0 } }

// número numa unidade (cm, mm, polegadas); guarda sempre em mm
function Num({ v, unit, set, label, min = 0 }) {
  const k = UNITS[unit]
  return <label className="pnum"><span>{label}</span><input type="number" min={min} step={unit === 'mm' ? 0.1 : 0.01} value={+(v / k).toFixed(unit === 'mm' ? 1 : 3)} onChange={e => { const n = parseFloat(e.target.value); if (!Number.isNaN(n)) set(n * k) }} /><small>{unit}</small></label>
}

// pré-visualização da 1.ª folha: cartas (com o bleed que cabe), margens e guias
function Preview({ L, o, slots, labels }) {
  const g = guides(L, o.guides, o.individual !== false, o.markLen ?? 3)
  return (
    <svg className="pprev" viewBox={`0 0 ${L.W} ${L.H}`} role="img" aria-label={tx('Pré-visualização da folha')}>
      <rect width={L.W} height={L.H} fill="#fff" />
      {L.cells.map((k, i) => { const s = slots[i]; const [l, t, r, b] = k.clip; return (
        <g key={i}>
          <rect x={l} y={t} width={r - l} height={b - t} fill={o.bleedFill === 'black' ? '#000' : o.bleedFill === 'color' ? o.bleedColor : '#3a3a3a'} />
          {s ? <image href={s.thumb} x={k.x} y={k.y} width={L.cw} height={L.ch} preserveAspectRatio="none" /> : <rect x={k.x} y={k.y} width={L.cw} height={L.ch} fill="#ddd" />}
        </g>) })}
      {gapRects(L, o).map(([x, y, w, h], i) => <rect key={`g${i}`} x={x} y={y} width={w} height={h} fill={o.gapColor || '#000'} />)}
      {g.map(([a, b, c, d], i) => <line key={i} x1={a} y1={b} x2={c} y2={d} stroke={o.guideColor} strokeWidth={Math.max(o.guideWidth, L.W / 600)} />)}
      {labels.map((t, i) => <text key={`t${i}`} x={t.x} y={t.y} fontSize={t.s} fill="#737373" fontFamily="Helvetica, Arial, sans-serif">{t.t}</text>)}
    </svg>
  )
}

// 🔍 a folha em grande, desenhada como no PDF (imagens reais com o bleed, espaço pintado e guias), com zoom; as imagens
// ficam em PDF_CACHE (o PDF aproveita-as). Com a IA a ampliar, a vista usa a imagem sem IA, se a ampliada ainda não existir
const PX = 6  // píxeis por mm (A3 deitado: 2520 px)
function BigSheet({ L, o, slots, title, onClose }) {
  const cv = useRef(null), [zoom, setZoom] = useState(1), [left, setLeft] = useState(slots.filter(Boolean).length)
  useEffect(() => {
    let ok = true
    ;(async () => {
      const c = cv.current, x = c.getContext('2d'); c.width = Math.round(L.W * PX); c.height = Math.round(L.H * PX)
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height)
      const sig = pdfSig(o, L), o0 = { ...o, upAI: false }, sig0 = pdfSig(o0, L)
      for (let i = 0; i < L.cells.length && ok; i++) {
        const sl = slots[i], k = L.cells[i]
        if (!sl) continue
        let im = PDF_CACHE.get(`${sig}|${sl.front}`) || PDF_CACHE.get(`${sig0}|${sl.front}`)
        if (!im) { try { im = await renderCard(fetchable(sl.front), o0, L, () => {}); PDF_CACHE.set(`${sig0}|${sl.front}`, im) } catch { im = null } }
        if (!ok) return
        setLeft(n => n - 1)
        if (!im) continue
        const bm = await createImageBitmap(new Blob([im.bytes], { type: 'image/jpeg' })), [l, t, r, b] = k.clip
        x.save(); x.beginPath(); x.rect(l * PX, t * PX, (r - l) * PX, (b - t) * PX); x.clip()
        x.drawImage(bm, (k.x - L.b) * PX, (k.y - L.b) * PX, (L.cw + 2 * L.b) * PX, (L.ch + 2 * L.b) * PX); x.restore()
      }
      if (!ok) return
      x.fillStyle = o.gapColor || '#000'
      for (const [gx, gy, w, h] of gapRects(L, o)) x.fillRect(gx * PX, gy * PX, w * PX, h * PX)
      x.strokeStyle = o.guideColor; x.lineWidth = Math.max(1, (o.guideWidth || 0.2) * PX)
      for (const [a, b, c2, d] of guides(L, o.guides, o.individual !== false, o.markLen ?? 3)) { x.beginPath(); x.moveTo(a * PX, b * PX); x.lineTo(c2 * PX, d * PX); x.stroke() }
    })()
    return () => { ok = false }
  }, [L, o, slots])
  useEffect(() => { const k = e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [onClose])
  return createPortal(
    <div className="modal-bg px-big-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal px-big" role="dialog" aria-label={tx('Folha em grande')}>
        <header className="cl-top"><h3>🔍 {title}</h3>
          <span className="row-btns">{left > 0 && <small className="muted">{tx('A desenhar… faltam {n}', { n: left })}</small>}
            <button className="small" onClick={() => setZoom(z => Math.max(1, z / 1.5))} aria-label="−">−</button><b className="small">{Math.round(zoom * 100)}%</b>
            <button className="small" onClick={() => setZoom(z => Math.min(8, z * 1.5))} aria-label="+">+</button>
            <button className="small" onClick={() => setZoom(1)}>{tx('Ajustar')}</button>
            <button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button></span></header>
        <div className="px-big-view"><canvas ref={cv} style={{ width: `${zoom * 100}%` }} onClick={() => setZoom(z => (z >= 3 ? 1 : z * 2))} /></div>
      </div>
    </div>, document.body)
}

// 🧮 Custo estimado da impressão: preço por imagem (à mão), verso opcional, recorte por carta e preço por folha opcionais;
// os valores ficam neste browser
const COST0 = { img: '', back: true, cut: '', sheet: '', cur: '€' }
const numOf = v => { const x = parseFloat(String(v).replace(',', '.')); return Number.isFinite(x) && x >= 0 ? x : 0 }
function CostCalc({ n, sheets, duplex }) {
  const [c, setC] = useState(() => { try { return { ...COST0, ...JSON.parse(localStorage.getItem('grimorio.pxcost') || '{}') } } catch { return COST0 } })
  const up = p => setC(x => { const y = { ...x, ...p }; try { localStorage.setItem('grimorio.pxcost', JSON.stringify(y)) } catch { /* sem armazenamento */ } return y })
  const imgs = n * (duplex && c.back ? 2 : 1)
  const money = v => `${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.cur}`
  const parts = [[imgs, numOf(c.img), tx('imagens')], [n, numOf(c.cut), tx('recortes')], [sheets, numOf(c.sheet), tx('folhas')]].filter(([k, v]) => k && v)
  const total = parts.reduce((a, [k, v]) => a + k * v, 0)
  const field = (k, label, ph) => <label><span>{label}</span><input inputMode="decimal" value={c[k]} placeholder={ph} onChange={e => up({ [k]: e.target.value })} /></label>
  return (
    <details className="pcalc">
      <summary>🧮 {tx('Calcular o custo')}{total > 0 && <b> · {money(total)}</b>}</summary>
      <div className="pcalc-f">
        {field('img', tx('Preço por imagem'), '0,25')}
        {field('cut', tx('Recorte por carta (opcional)'), '0,05')}
        {field('sheet', tx('Preço por folha (opcional)'), '0')}
        <label><span>{tx('Moeda')}</span><input value={c.cur} maxLength={4} onChange={e => up({ cur: e.target.value })} /></label>
      </div>
      {duplex && <label className="chk small"><input type="checkbox" checked={c.back} onChange={e => up({ back: e.target.checked })} /> {tx('O verso conta como outra imagem')}</label>}
      {parts.length ? <p className="small">{parts.map(([k, v, l]) => `${k} ${l} × ${money(v)}`).join(' + ')} = <b>{money(total)}</b>{n ? <span className="muted"> · {tx('{v} por carta', { v: money(total / n) })}</span> : null}</p>
        : <p className="muted small">{tx('Mete o preço por imagem da gráfica (e, se cobrar, o recorte e a folha) para ver o total de {n} cartas em {s} folhas.', { n, s: sheets })}</p>}
    </details>
  )
}

// ✎ Escolher as cartas de um deck: só as das zonas marcadas, já com as cópias do deck; − / + por carta, todas, nenhuma
const ZL = () => ({ main: tx('Mainboard'), side: 'Sideboard', maybe: 'Maybeboard', alt: tx('Arte extra'), orig: tx('Arte original'), shared: tx('Alter de outro deck'), tok: tx('Token'), sug: tx('Sugestão') })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// 🎨 as outras impressões de um token (o mesmo token na Scryfall: oracle id), para escolher a arte dos proxies
function TokArt({ id0, cur, onPick, onClose }) {
  const [l, setL] = useState(null)
  useEffect(() => {
    let ok = true
    ;(async () => {
      try {
        const H = { headers: { Accept: 'application/json' } }, c = await (await fetch(`https://api.scryfall.com/cards/${id0}`, H)).json(), out = []
        let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`oracleid:${c.oracle_id} include:extras`)}&unique=prints&order=released&dir=desc`
        for (let p = 0; url && p < 3; p++) { const j = await (await fetch(url, H)).json(); out.push(...(j.data || [])); url = j.has_more ? j.next_page : null }
        if (ok) setL(out.filter(x => x.image_uris?.small))
      } catch { if (ok) setL([]) }
    })()
    return () => { ok = false }
  }, [id0])
  return createPortal(
    <div className="modal-bg px-pick-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal px-tokart" role="dialog" aria-label={tx('Arte do token')}>
        <header className="cl-top"><h3>🎨 {tx('Arte do token')}</h3><button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button></header>
        {!l ? <p className="muted small">{tx('A procurar as impressões na Scryfall…')}</p> : !l.length ? <p className="muted small">{tx('Não encontrei outras impressões deste token.')}</p>
          : <div className="alter-thumbs alter-scroll">{l.map(p => <button key={p.id} className={`alter-thumb ${p.id === cur ? 'on' : ''}`} onClick={() => { onPick(p.id === id0 ? null : p.id); onClose() }} title={`${p.set_name} · ${p.artist || ''}`}><img src={sf(p.image_uris.small)} alt="" loading="lazy" /><small>{p.set.toUpperCase()}</small></button>)}</div>}
      </div>
    </div>, document.body)
}

function CardPick({ sec, setQty, setTok, setNoShare, onClose: close0 }) {
  const onClose = () => { hideCardPeek(); close0() }
  const [q, setQ] = useState(''), PV = 'grimorio.px.pickview'
  const [grid, setGrid0] = useState(() => { try { return localStorage.getItem(PV) === 'grelha' } catch { return false } })
  const setGrid = v => { setGrid0(v); hideCardPeek(); try { localStorage.setItem(PV, v ? 'grelha' : 'lista') } catch { /* sem armazenamento */ } }
  const qty = sec.r.qty || {}, cur = g => (g.qk in qty ? qty[g.qk] : g.q0)
  const set = (g, v) => { const n = { ...qty }; v = Math.max(0, Math.min(99, v)); if (v === g.q0) delete n[g.qk]; else n[g.qk] = v; setQty(n) }
  // tipos (criaturas, feitiços, terrenos…; tokens à parte): vários de uma vez, nenhum = todos; «Todas»/«Nenhuma» só nas que se veem
  const [types, setTypes] = useState([])
  const tyOf = g => (g.zone === 'tok' ? ['Token'] : TYPES.filter(t => new RegExp(`\\b${t}\\b`).test(g.c.t || '')))
  const tyN = useMemo(() => { const m = {}; sec.base.forEach(g => tyOf(g).forEach(t => { m[t] = (m[t] || 0) + 1 })); return m }, [sec.base])
  const qq = q.trim().toLowerCase(), rows = sec.base.filter(g => (!qq || g.c.n.toLowerCase().includes(qq)) && (!types.length || tyOf(g).some(t => types.includes(t))))
  const all0 = () => { const n = { ...qty }; rows.forEach(g => delete n[g.qk]); setQty(n) }
  const none = () => setQty({ ...qty, ...Object.fromEntries(rows.map(g => [g.qk, 0])) })
  const only = () => { const vis = new Set(rows.map(g => g.qk)); setQty(Object.fromEntries(sec.base.filter(g => !vis.has(g.qk)).map(g => [g.qk, 0]))) }  // só as que se veem, como no deck
  const total = sec.base.reduce((a, g) => a + cur(g), 0), zl = ZL(), [tokFor, setTokFor] = useState(null)
  const noSh = sec.r.noShareCards || []
  const shBtn = g => g.zone === 'shared' && <button className="small" onClick={() => setNoShare([...new Set([...noSh, g.c.n])])} title={tx('Esta carta fica só com a arte deste deck (sem as alters dos outros decks)')}>✕ {tx('partilha')}</button>
  const tokBtn = g => g.zone === 'tok' && <button className="small px-tokbtn" onClick={() => setTokFor(g)} title={tx('Escolher outra arte para este token')}>🎨</button>
  return createPortal(
    <div className="modal-bg px-pick-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal px-pick ${grid ? 'px-grid' : ''}`} role="dialog" aria-label={tx('Cartas a imprimir')}>
        <header className="cl-top"><h3>✎ {tx('Cartas a imprimir')} <small className="muted">{sec.d.name}</small></h3><button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button></header>
        <div className="px-pick-bar">
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tx('Procurar carta…')} aria-label={tx('Procurar carta…')} />
          <button className="small" onClick={all0}>{tx('Todas (como no deck)')}</button><button className="small" onClick={none}>{tx('Nenhuma')}</button>{(qq || types.length > 0) && <button className="small" onClick={only} title={tx('Imprime só as cartas que se veem (pesquisa e tipos), com as cópias do deck; as outras ficam a 0')}>{tx('Só estas')}</button>}
          <span className="seg px-pick-view" role="group">
            <button className={grid ? '' : 'on'} onClick={() => setGrid(false)} aria-pressed={!grid}>☰ {tx('Lista')}</button>
            <button className={grid ? 'on' : ''} onClick={() => setGrid(true)} aria-pressed={grid}>▦ {tx('Grelha')}</button>
          </span>
          <b className="small">{tx('{n} cartas', { n: total })}</b>
        </div>
        {noSh.length > 0 && <p className="small muted">{tx('Sem as alters dos outros decks:')} {noSh.join(' · ')} <button className="link small" onClick={() => setNoShare([])}>{tx('repor')}</button></p>}
        <div className="px-pick-types" role="group" aria-label={tx('Tipos')}>{[...TYPES, 'Token'].filter(t => tyN[t]).map(t => (
          <button key={t} className={`small ${types.includes(t) ? 'on' : ''}`} aria-pressed={types.includes(t)} onClick={() => setTypes(x => (x.includes(t) ? x.filter(y => y !== t) : [...x, t]))}>{t === 'Token' ? tx('Tokens') : TYPE_LABEL[t]} <small className="muted">{tyN[t]}</small></button>))}
          {types.length > 0 && <button className="link small" onClick={() => setTypes([])}>{tx('todos os tipos')}</button>}
        </div>
        {grid ? <ul className="px-pick-grid">{rows.map(g => { const v = cur(g); return (
          <li key={g.qk} className={v === 0 ? 'off' : v !== g.q0 ? 'chg' : ''} title={`${g.c.n} · ${zl[g.zone]}${v !== g.q0 ? ` · ${tx('no deck: {n}', { n: g.q0 })}` : ''}`}>
            <span className="px-pick-img"><img src={urlOf(g, 'normal')} alt={g.c.n} loading="lazy" />{g.zone !== 'main' && <small className="px-pick-zone">{zl[g.zone]}</small>}<b className="px-pick-badge">{v}×</b></span>
            <span className="px-pick-q">{tokBtn(g)}{shBtn(g)}<button className="small" onClick={() => set(g, v - 1)} disabled={!v} aria-label="−">−</button><b>{v}</b><button className="small" onClick={() => set(g, v + 1)} aria-label="+">+</button></span>
          </li>) })}</ul>
        : <ul className="px-pick-list">{rows.map(g => { const v = cur(g); return (
          <li key={g.qk} className={v === 0 ? 'off' : v !== g.q0 ? 'chg' : ''}>
            <span className="px-pick-n" onMouseEnter={e => showCardPeek(e, g.c, UUID.test(g.src || '') ? g.src : g.fb)} onMouseLeave={hideCardPeek}>{g.c.n}<small className="muted"> · {zl[g.zone]}{v !== g.q0 ? ` · ${tx('no deck: {n}', { n: g.q0 })}` : ''}</small></span>
            <span className="px-pick-q">{tokBtn(g)}{shBtn(g)}<button className="small" onClick={() => set(g, v - 1)} disabled={!v} aria-label="−">−</button><b>{v}</b><button className="small" onClick={() => set(g, v + 1)} aria-label="+">+</button></span>
          </li>) })}</ul>}
        {tokFor && <TokArt id0={tokFor.tok0} cur={tokFor.c.id} onPick={id => { const m = { ...(sec.r.tokArt || {}) }; if (id) m[tokFor.tok0] = id; else delete m[tokFor.tok0]; setTok(m) }} onClose={() => setTokFor(null)} />}
        <div className="row-btns cl-foot"><button className="primary small" onClick={onClose}>{tx('Feito')}</button></div>
      </div>
    </div>, document.body)
}

// 👑 Artes extra do comandante e dos sub-comandantes: as impressões da carta (Scryfall), a imagem própria e as alter arts
// deste aparelho; cada uma marcada sai como mais uma cópia nos proxies (a arte do deck já vai)
function CmdAlts({ data, d, alts, setAlts }) {
  const names = [...new Set([...(d.commanders || []), ...subsOf(d)])].filter(n => data.byName.get(n))
  const [open, setOpen] = useState(null), [prints, setPrints] = useState({})
  useEffect(() => {
    if (!open || prints[open]) return
    fetchPrints(open).then(l => setPrints(m => ({ ...m, [open]: l }))).catch(() => setPrints(m => ({ ...m, [open]: [] })))
  }, [open, prints])
  if (!names.length) return null
  const cur = n => d.art?.[n] || d.prints?.[n]?.id || null
  const opts = n => {
    const c = data.byName.get(n), mine = [...new Set([d.art?.[n], ...alterHistory(n)].filter(Boolean))]
    return [...mine.map(u => ({ src: u, label: tx('Imagem própria') })), ...(prints[n] || []).map(p => ({ src: p.id, label: `${String(p.set || '').toUpperCase()} ${p.cn || ''}` }))]
      .filter(x => x.src !== cur(n)).map(x => ({ ...x, url: img(c, 'small', false, x.src) }))
  }
  const toggle = (n, src) => setAlts({ ...alts, [n]: (alts[n] || []).includes(src) ? alts[n].filter(x => x !== src) : [...(alts[n] || []), src] })
  return (
    <div className="px-alts">
      <span className="small muted">👑 {tx('Artes extra do comandante')}:</span>
      {names.map(n => <button key={n} className={`small ${open === n ? 'on' : ''}`} onClick={() => setOpen(open === n ? null : n)}>{n.split(' // ')[0].split(',')[0]}{alts[n]?.length ? ` +${alts[n].length}` : ''}</button>)}
      {open && <div className="px-alt-grid">
        {!prints[open] && <span className="muted small">{tx('A carregar…')}</span>}
        {opts(open).map(x => (
          <button key={x.src} className={`px-alt ${(alts[open] || []).includes(x.src) ? 'on' : ''}`} onClick={() => toggle(open, x.src)} title={x.label}>
            <img src={x.url} alt="" loading="lazy" /><small>{x.label}</small>
          </button>))}
        {prints[open] && !opts(open).length && <span className="muted small">{tx('Não há outras artes desta carta.')}</span>}
      </div>}
    </div>
  )
}

// quantos tokens uma carta cria de cada vez («create two …», X conta como 3)
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, x: 3 }
const madeBy = c => { const m = /\bcreates? (a|an|one|two|three|four|five|six|x|\d+)\b/i.exec(c?.o || ''); return m ? NUMW[m[1].toLowerCase()] || +m[1] || 1 : 1 }


// vários decks: cada um com as suas opções; o aberto usa o contexto do App, os outros o mesmo cálculo sem os testes
const OPT0 = { on: true, main: true, side: true, maybe: false, orig: false, shareAlts: true, giveAlts: true, tok: false, sug: false, sugN: 10, alts: {}, qty: {} }  // qty: {zona|carta|arte: cópias} escolhidas à mão  // o que entra de cada deck; alts: {carta: [artes extra]}
const keyOf = d => d.id || 'cur'
const ctxOf = (data, d) => {
  const fmt = FORMAT[d.format] || FORMAT.casual, cmd = (d.commanders || []).map(n => data.byName.get(n)).filter(Boolean)
  return d.casual ? { bit: -1, identity: null, allowUn: true } : { bit: fmtBit(data, fmt), identity: fmt.cmd && cmd.length ? cmd.map(c => c.ci).join('') : null, allowUn: fmt.key === 'casual' }
}
function suggest(data, deck, ctx, n) {
  const have = [...deck.commanders || [], ...Object.keys(deck.main || {})].map(n => data.byName.get(n)?.i).filter(i => i != null)
  const cols = new Set(have.flatMap(i => (data.cards[i].mt === 'Land' ? [] : [...data.cards[i].ci])))  // as cores do deck, sem os terrenos
  return recommend(data, { seeds: have.filter(i => data.cards[i].mt !== 'Land'), have, ctx, filters: { noLands: true }, limit: n * 3 }).map(r => r.c)
    .filter(c => !deck.main?.[c.n] && !deck.side?.[c.n] && [...c.ci].every(k => cols.has(k))).slice(0, n)
}
const fileBase = ds => { const j = ds.map(d => d.name).join(' + '); return (ds.length > 1 && j.length > 60 ? `${ds.length} decks` : j).replace(/[^\w\- +]+/g, '').trim() || 'deck' }

// «＋ Juntar outros decks»: os decks guardados, com filtros (de quem, formato), pesquisa (nome ou comandante) e ordem
const kindOf = d => (d.friend ? 'amigos' : d.community ? 'comunidade' : 'meus')
function JoinPicker({ have, onAdd, onClose }) {
  const [list, setList] = useState(null), [q, setQ] = useState(''), [pick, setPick] = useState([]), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [who, setWho] = useState('meus'), [fmt, setFmt] = useState(''), [ord, setOrd] = useState('recentes')
  useEffect(() => { fetch('/api/decks').then(r => (r.ok ? r.json() : Promise.reject(new Error()))).then(setList).catch(() => setErr(tx('Não consegui ler os teus decks.'))) }, [])
  const base = (list || []).filter(d => !have.includes(d.id) && !d.deleted)
  const fmts = [...new Set(base.filter(d => who === 'todos' || kindOf(d) === who).map(d => d.format))].sort((x, y) => (FORMAT[x]?.name || x).localeCompare(FORMAT[y]?.name || y))
  const qq = q.trim().toLowerCase()
  const shown = base.filter(d => (who === 'todos' || kindOf(d) === who) && (!fmt || d.format === fmt) &&
    (!qq || d.name.toLowerCase().includes(qq) || (d.commanders || []).some(c => c.toLowerCase().includes(qq))))
    .sort((x, y) => (ord === 'nome' ? x.name.localeCompare(y.name) : (y.updated || 0) - (x.updated || 0)))
  const count = k => base.filter(d => k === 'todos' || kindOf(d) === k).length
  const add = async () => {
    setBusy(true)
    try { onAdd(await Promise.all(pick.map(id => fetch(`/api/decks/${id}`).then(r => (r.ok ? r.json() : Promise.reject(new Error())))))) } catch { setErr(tx('Não consegui ler os teus decks.')) } finally { setBusy(false) }
  }
  const allOn = shown.length > 0 && shown.every(d => pick.includes(d.id))
  return (
    <div className="px-join">
      <div className="px-jf">
        <input type="search" placeholder={tx('Procurar deck ou comandante…')} value={q} onChange={e => setQ(e.target.value)} aria-label={tx('Procurar deck ou comandante…')} />
        <select value={fmt} onChange={e => setFmt(e.target.value)} aria-label={tx('Formato')}><option value="">{tx('Todos os formatos')}</option>{fmts.map(f => <option key={f} value={f}>{FORMAT[f]?.name || f}</option>)}</select>
        <select value={ord} onChange={e => setOrd(e.target.value)} aria-label={tx('Ordenar')}><option value="recentes">{tx('Mais recentes')}</option><option value="nome">{tx('Nome')}</option></select>
      </div>
      <div className="px-jw">
        <div className="seg">{[['meus', tx('Meus')], ['amigos', tx('Amigos')], ['comunidade', tx('Comunidade')], ['todos', tx('Todos')]].map(([k, l]) => (
          <button key={k} className={who === k ? 'on' : ''} onClick={() => { setWho(k); setFmt('') }}>{l} <small>{count(k)}</small></button>))}</div>
        {shown.length > 0 && <button className="link small" onClick={() => setPick(p => (allOn ? p.filter(id => !shown.some(d => d.id === id)) : [...new Set([...p, ...shown.map(d => d.id)])]))}>{allOn ? tx('desmarcar estes') : tx('marcar todos ({n})', { n: shown.length })}</button>}
        {pick.length > 0 && <button className="link small" onClick={() => setPick([])}>{tx('limpar ({n})', { n: pick.length })}</button>}
      </div>
      {!list && !err && <p className="muted small">{tx('A carregar…')}</p>}
      {list && !shown.length && <p className="muted small">{tx('Nenhum deck com estes filtros.')}</p>}
      <ul>{shown.map(d => <li key={d.id}><label className="chk small"><input type="checkbox" checked={pick.includes(d.id)} onChange={() => setPick(p => (p.includes(d.id) ? p.filter(x => x !== d.id) : [...p, d.id]))} />
        <span className="px-jn"><b>{d.name}</b><small className="muted">{FORMAT[d.format]?.name || d.format} · {tx('{n} cartas', { n: d.count })}{d.commanders?.length ? ` · ${d.commanders.join(' + ')}` : ''}{d.friend ? ` · 🤝 ${d.friendName || ''}` : ''}</small></span></label></li>)}</ul>
      {err && <p className="small bad-t">{err}</p>}
      <div className="row-btns"><button className="primary" disabled={!pick.length || busy} onClick={add}>{tx('Juntar {n} deck|Juntar {n} decks', { n: pick.length })}</button><button onClick={onClose}>{tx('Cancelar')}</button></div>
    </div>
  )
}

// deck = o deck aberto (com ctx); decks = outros decks inteiros (da Biblioteca ou de «Juntar outros decks")
// a janela sobrevive a um reload (atualização, F5): aberta e com que decks fica nesta sessão do separador; as opções
// de cada deck (zonas, artes extra, cópias à mão) ficam neste browser, por deck
// a janela aberta (sessionStorage: reabre depois de um reload) e os decks juntados (localStorage: ficam mesmo depois de
// fechar; um conjunto para o Início e a Biblioteca, outro por cada deck aberto no construtor). ↺ Recomeçar limpa tudo.
const PXK = 'grimorio.px.open', PXO = 'grimorio.px.opts', PXS = 'grimorio.px.sets'
export const pxSaved = () => { try { return JSON.parse(sessionStorage.getItem(PXK) || 'null') } catch { return null } }
const pxOpts = () => { try { return JSON.parse(localStorage.getItem(PXO) || '{}') } catch { return {} } }
const pxSets = () => { try { return JSON.parse(localStorage.getItem(PXS) || '{}') } catch { return {} } }
const savePxSet = (k, ids) => { try { const m = pxSets(); if (ids.length) m[k] = ids; else delete m[k]; localStorage.setItem(PXS, JSON.stringify(m)) } catch { /* sem armazenamento */ } }

export default function ProxyDialog({ data, deck, decks, ctx, onClose: close0, where = 'deck' }) {
  const onClose = () => { try { sessionStorage.removeItem(PXK) } catch { /* sem armazenamento */ } close0() }
  useBackClose(true, onClose)  // «voltar» do telemóvel fecha esta janela
  const sk = where === 'deck' ? `deck:${deck?.id || 'cur'}` : 'livre'
  const [extra, setExtra] = useState(() => decks || []), [joining, setJoining] = useState(false)
  // (pxSaved().ids: a lista que a versão anterior guardava só no separador; aproveita-se uma vez)
  const [saved0] = useState(() => [...new Set([...(pxSets()[sk] || []), ...(pxSaved()?.where === where ? pxSaved().ids || [] : [])])].filter(id => id !== deck?.id && !(decks || []).some(d => d.id === id)))
  const [restoring, setRestoring] = useState(saved0.length > 0)
  const all = useMemo(() => (deck ? [deck, ...extra.filter(d => !deck.id || d.id !== deck.id)] : extra), [deck, extra])
  const multi = all.length > 1
  const [opts, setOpts] = useState(pxOpts), [perCopy, setPerCopy] = useState(false), [picking, setPicking] = useState(null)
  useEffect(() => { try { localStorage.setItem(PXO, JSON.stringify(opts)) } catch { /* sem armazenamento */ } }, [opts])
  useEffect(() => { try { sessionStorage.setItem(PXK, JSON.stringify({ where })) } catch { /* sem armazenamento */ } }, [where])
  useEffect(() => { if (!restoring) savePxSet(sk, extra.map(d => d.id).filter(id => id && id !== deck?.id)) }, [sk, extra, restoring, deck?.id])
  useEffect(() => {  // os decks que se tinham juntado da última vez (ou antes de um reload) voltam, à frente dos novos
    if (!saved0.length) return
    Promise.all(saved0.map(id => fetch(`/api/decks/${id}`).then(r => (r.ok ? r.json() : null)).catch(() => null)))
      .then(ds => { setExtra(x => [...ds.filter(d => d && !x.some(y => y.id === d.id)), ...x]); setRestoring(false) })
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const reset = async () => {
    if (!await ask('proxies', { title: tx('Recomeçar os proxies do zero?'), body: tx('Tira os decks juntados e volta a pôr as zonas, as artes extra, as cartas e as cópias de cada deck como vêm. As definições da folha de impressão ficam.'), ok: tx('Recomeçar') })) return
    setOpts(m => { const n = { ...m }; all.forEach(d => delete n[keyOf(d)]); return n })
    setExtra([]); setPicking(null); setJoining(false)
  }
  const drop = d => setExtra(x => x.filter(y => y !== d))
  const optOf = k => ({ ...OPT0, ...opts[k] }), setOpt = (k, p) => setOpts(m => ({ ...m, [k]: { ...OPT0, ...m[k], ...p } }))
  // «Em todos os decks»: o mesmo tick em todos (meio-tick quando só alguns o têm); as exceções mudam-se deck a deck
  const setAll = (f, v) => { setOpts(m => { const n = { ...m }; all.forEach(d => { const k = keyOf(d); n[k] = { ...OPT0, ...m[k], [f]: v } }); return n }); if (f === 'tok') setTokErr('') }
  const allChk = (f, label) => {
    const n = all.filter(d => optOf(keyOf(d))[f]).length
    return <label className="chk small"><input type="checkbox" checked={n === all.length} ref={el => { if (el) el.indeterminate = n > 0 && n < all.length }} onChange={e => setAll(f, e.target.checked)} /> {label}</label>
  }
  // extras: os tokens que as cartas de cada deck criam (Scryfall, pelo servidor) e as sugestões do Grimório para testar
  const [toks, setToks] = useState({}), [tokErr, setTokErr] = useState('')  // toks[k]: null = a procurar
  useEffect(() => {
    for (const d of all) {
      const k = keyOf(d), r = { ...OPT0, ...opts[k] }
      if (!r.tok || k in toks) continue
      setToks(t => ({ ...t, [k]: null }))
      const names = [...new Set([...(r.main ? [...d.commanders || [], ...Object.keys(d.main || {})] : []), ...Object.keys(r.side ? d.side || {} : {}), ...Object.keys(r.maybe ? d.maybe || {} : {})])]
      const prints = Object.fromEntries(names.map(n => [n, d.prints?.[n]?.id]).filter(([, id]) => id))  // a edição escolhida (tema): tokens dessa coleção
      fetch('/api/tokens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names, prints }) })
        .then(async res => { const j = await res.json(); if (!res.ok) throw new Error(j.erro); return j })
        .then(l => setToks(t => ({ ...t, [k]: l.map(x => ({ ...x, q: Math.max(1, Math.min(12, x.from.reduce((a, n) => a + madeBy(data.byName.get(n)) * ((d.main?.[n] || 0) + (d.side?.[n] || 0) || 1), 0))) })) })))
        .catch(e => { setTokErr(e.message); setOpts(m => ({ ...m, [k]: { ...OPT0, ...m[k], tok: false } })); setToks(t => { const n = { ...t }; delete n[k]; return n }) })
    }
  }, [all, opts, toks, data])
  const sugCache = useRef(new Map())  // recomendar é pesado: só se refaz quando o deck ou o número mudam
  const sugs = useMemo(() => Object.fromEntries(all.map(d => {
    const k = keyOf(d), r = { ...OPT0, ...opts[k] }, c = d === deck ? ctx : ctxOf(data, d)
    if (!r.sug || !c) return [k, []]
    const hit = sugCache.current.get(k), cc = d === deck ? ctx : null
    if (hit?.d === d && hit.n === r.sugN && hit.c === cc) return [k, hit.out]
    const out = suggest(data, d, c, r.sugN)
    sugCache.current.set(k, { d, n: r.sugN, c: cc, out })
    return [k, out]
  })), [all, opts, data, deck, ctx])
  const [o, setO] = useState(loadPrint), [pdfBusy, setPdfBusy] = useState('')
  const up = p => setO(x => { const n = { ...x, ...p }; try { localStorage.setItem('grimorio.print', JSON.stringify(n)) } catch { /* sem armazenamento */ } return n })
  // alter arts da mesma carta noutros decks (o.altShare 'add' | 'replace'): carta -> as imagens próprias dos decks incluídos
  const altMap = useMemo(() => {
    const m = new Map()
    if (!multi || !o.altShare || o.altShare === 'off') return m
    for (const d of all) {
      const rd = { ...OPT0, ...opts[keyOf(d)] }
      if (!rd.on || rd.giveAlts === false) continue  // «não dá as suas alters aos outros decks»
      for (const [n, u] of Object.entries(d.art || {})) {
        if (!own(u) || !(d.main?.[n] || d.side?.[n] || d.maybe?.[n] || d.commanders?.includes(n))) continue
        m.set(n, [...new Set([...(m.get(n) || []), u])])
      }
    }
    return m
  }, [all, opts, multi, o.altShare])
  const secs = useMemo(() => all.filter(d => ({ ...OPT0, ...opts[keyOf(d)] }).on).map(d => {
    const k = keyOf(d), r = { ...OPT0, ...opts[k] }, tk = r.tok && toks[k] ? toks[k].filter(t => t.q > 0) : [], sg = sugs[k] || []
    // zona a zona (a mesma carta pode estar no mainboard e no sideboard): a chave de cada linha para as quantidades à mão
    const zone = (z, o) => proxyGroups(d, data, { main: false, side: false, maybe: false, ...o }).map(g => ({ ...g, zone: z, key: `${g.c.n}|${g.src || ''}`, fb: d.prints?.[g.c.n]?.id }))
    const zs = [...(r.main ? zone('main', { main: true }) : []), ...(r.side ? zone('side', { side: true }) : []), ...(r.maybe ? zone('maybe', { maybe: true }) : [])]
    // partilha: cada deck com a carta leva também as alters dos outros decks ('add'), ou só as alters no lugar da sua arte
    // ('replace'); exceções: o deck (r.shareAlts) e cartas (r.noShareCards); os básicos ficam de fora
    if (altMap.size && r.shareAlts !== false) {
      const no = new Set(r.noShareCards || [])
      zs.splice(0, zs.length, ...zs.flatMap(g => {
        const alts = altMap.get(g.c.n) || []
        if (no.has(g.c.n) || /\bBasic\b/.test(g.c.t || '') || !alts.length) return [g]
        const others = alts.filter(u => u !== g.src), mk = u => ({ ...g, src: u, zone: 'shared', key: `${g.c.n}|${u}|${g.zone}|shared` })
        if (!others.length) return [g]
        return o.altShare === 'replace' && !own(g.src) ? others.map(mk) : [g, ...others.map(mk)]
      }))
    }
    // r.orig: +1 cópia com a arte original (a edição escolhida, ou a normal) de cada carta com imagem própria / alter art
    const origs = r.orig ? [...new Map(zs.filter(g => own(g.src)).map(g => [g.c.n, { c: g.c, q: 1, src: g.fb || null, fb: g.fb, zone: 'orig', key: `${g.c.n}|orig` }])).values()] : []
    const base = [
      ...zs, ...origs,
      // artes extra do comandante e dos sub-comandantes: uma cópia de cada, além da do deck
      ...(r.main ? Object.entries(r.alts || {}).flatMap(([n, l]) => { const c = data.byName.get(n); return c ? l.map(src => ({ c, q: 1, src, zone: 'alt', key: `${n}|${src}|alt`, alt: true })) : [] }) : []),
      ...tk.map(t => ({ c: { n: t.name, id: r.tokArt?.[t.id] || t.id, df: false }, tok0: t.id, q: t.q, src: null, zone: 'tok', token: true, key: `tok|${t.id}` })),
      ...sg.map(c => ({ c, q: 1, src: null, zone: 'sug', sug: true, key: `${c.n}|` }))].map(g => ({ ...g, qk: `${g.zone}|${g.key}`, q0: g.q }))
    const qty = r.qty || {}
    return { d, k, r, tk, sg, base, picked: Object.keys(qty).length > 0, groups: base.map(g => (g.qk in qty ? { ...g, q: qty[g.qk] } : g)).filter(g => g.q > 0) }
  }), [all, opts, toks, sugs, data, altMap, o.altShare])
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [warn, setWarn] = useState(''), [copied, setCopied] = useState(false)
  const L = useMemo(() => layout(o), [o])
  const share = multi && o.share, newSheet = multi && o.newSheet
  const dfcNext = !o.duplex && o.dfcNext !== false
  const secsP = useMemo(() => (dfcNext ? secs.map(s => ({ ...s, groups: s.groups.flatMap(g => (g.c.df && !g.token && !own(g.src) ? [g, { ...g, back1: true, key: `${g.key}|verso`, qk: `${g.qk}|verso` }] : [g])) })) : secs), [secs, dfcNext])
  const pack = useMemo(() => packDecks(secsP, L.per, { share, newSheet }), [secsP, L.per, share, newSheet])
  const slots = useMemo(() => {
    const ex = new Map(pack.items.map(it => [it, { ...it, thumb: urlOf(it.g, 'small'), front: urlOf(it.g, 'png'), back: urlOf(it.g, 'png', true) || CARD_BACK }]))
    return pack.slots.map(s => s && ex.get(s))
  }, [pack])
  const names = secs.map(s => s.d.name)
  const list = useMemo(() => {
    const extras = (tk, sg) => [...(tk.length ? [`\n// ${tx('Tokens')}`, ...tk.map(t => `${t.q} ${t.name}`)] : []), ...(sg.length ? [`\n// ${tx('Sugestões do Grimório')}`, ...sg.map(c => `1 ${c.n}`)] : [])]
    const full = s => [...(s.r.main || s.r.side ? [exportList({ ...s.d, ...(s.r.main ? {} : { main: {}, commanders: [], signature: null }), side: s.r.side ? s.d.side || {} : {} }, { maybe: false })] : []),
      ...(s.r.maybe && Object.keys(s.d.maybe || {}).length ? [`\n// Maybeboard`, ...Object.entries(s.d.maybe).map(([n, q]) => listLine(n, q, s.d.prints?.[n]))] : []), ...extras(s.tk, s.sg)]
    const pickedList = s => [...s.groups.filter(g => !g.token && !g.sug).map(g => listLine(g.c.n, g.q, g.pr)), ...extras(s.groups.filter(g => g.token).map(g => ({ q: g.q, name: g.c.n })), s.groups.filter(g => g.sug).map(g => g.c))]
    const full0 = full
    const fullP = s => (s.picked ? pickedList(s) : full0(s))
    if (!multi) return secs[0] ? fullP(secs[0]).join('\n') : ''
    const shared = i => {  // só as cópias que os decks de cima ainda não têm
      const mine = pack.items.filter(it => it.deck === i), by = f => mine.filter(it => f(it.g))
      const out = [...by(g => !g.token && !g.sug).map(it => listLine(it.g.c.n, it.q, it.g.pr)), ...extras(by(g => g.token).map(it => ({ q: it.q, name: it.g.c.n })), by(g => g.sug).map(it => it.g.c))]
      return out.length ? out : [`// ${tx('(já está tudo nos decks de cima)')}`]
    }
    return [...(share ? [`// ${tx('Cartas partilhadas: cada deck só traz as cópias que os de cima ainda não têm')}`] : []),
      ...secs.map((s, i) => [`// ${s.d.name}`, ...(share ? shared(i) : fullP(s))].join('\n'))].join('\n\n')
  }, [secs, multi, share, pack])
  const total = slots.filter(Boolean).length, owned = pack.items.filter(it => own(it.g.src)).reduce((a, it) => a + it.q, 0)
  const sum = secs.reduce((a, s) => a + s.groups.reduce((b, g) => b + g.q, 0), 0)
  useEffect(() => { const k = e => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const sheets = L.per ? Math.ceil(slots.length / L.per) : 0
  const [pgS, setPg] = useState(0), pg = Math.min(pgS, Math.max(0, sheets - 1))
  // nomes dos decks na folha: no cimo os que lá estão; por baixo de cada carta, se couber, o(s) deck(s) dela
  const labelsOf = p => (multi && o.deckNames && pack.sheets[p] ? sheetLabels(L, `${pack.sheets[p].map(i => names[i]).join(' · ')} — ${p + 1}/${sheets}`,
    o.deckTags ? slots.slice(p * L.per, (p + 1) * L.per).map(s => s && s.decks.map(i => names[i]).join(' + ')) : null) : [])
  const base = fileBase(secs.map(s => s.d))
  const stopPdf = useRef(false), [big, setBig] = useState(false)
  const pageSlots = useMemo(() => slots.slice(pg * L.per, (pg + 1) * L.per), [slots, pg, L.per])  // estável: a vista grande não recomeça a cada render
  const pdfUrls = useMemo(() => [...new Set(slots.filter(Boolean).flatMap(x => (o.duplex ? [x.front, x.back] : [x.front])))], [slots, o.duplex])
  const pdfReady = useMemo(() => { const sig = pdfSig(o, L); return pdfUrls.filter(u => PDF_CACHE.has(`${sig}|${u}`)).length }, [pdfUrls, o, L, pdfBusy, warn, big])  // eslint-disable-line react-hooks/exhaustive-deps
  const makePdf = async () => {
    setErr(''); setWarn('')
    const real = slots.filter(Boolean), urls = [...new Set(real.flatMap(x => (o.duplex ? [x.front, x.back] : [x.front])))], idx = new Map(), images = []
    let missed = 0, ups = 0
    stopPdf.current = false
    const up1 = () => { ups++ }
    const t0 = Date.now(), fails = []
    // 1 tentativa + 2 novas (1,5 s e 4 s depois): uma imagem que não vem já não pendura o PDF
    const sig = pdfSig(o, L)
    for (const k of PDF_CACHE.keys()) if (!k.startsWith(sig)) PDF_CACHE.delete(k)  // outras opções: essas já não servem
    const tryRender = async u => { for (let k = 0; ; k++) { try { return await renderCard(fetchable(u), o, L, up1) } catch (e) { if (k >= 2 || stopPdf.current) throw e; await new Promise(r => setTimeout(r, k ? 4000 : 1500)) } } }
    const one = async u => {
      const ck = `${sig}|${u}`
      if (PDF_CACHE.has(ck)) return PDF_CACHE.get(ck)
      try { const im = await tryRender(u); PDF_CACHE.set(ck, im); return im } catch {
        const sl = real.find(x => x.front === u), fb = sl && img(sl.g.c, 'png', false, sl.g.fb)  // imagem própria que não vem: a arte normal
        if (fb && fb !== u) { try { const im = await tryRender(fb); missed++; PDF_CACHE.set(ck, im); return im } catch { /* abaixo */ } }
        fails.push(sl?.g.c.n || u); return null
      }
    }
    try {
      // em paralelo (4; com a IA a ampliar, 1: pesa no CPU/GPU) e pela ordem; o progresso diz quanto falta
      const conc = o.upAI ? 1 : 4, res = new Array(urls.length)
      let next = 0, done = 0
      const worker = async () => {
        while (next < urls.length && !stopPdf.current) {
          const i = next++
          res[i] = await one(urls[i]); done++
          const left = done ? Math.round(((Date.now() - t0) / done) * (urls.length - done) / 60000) : 0
          setPdfBusy(tx('A preparar as imagens… {a}/{b}', { a: done, b: urls.length }) + (done > 3 && left > 0 ? ` · ${tx('faltam ~{m} min', { m: left })}` : ''))
        }
      }
      await Promise.all(Array.from({ length: Math.min(conc, urls.length) }, worker))
      if (stopPdf.current) { setWarn(tx('PDF interrompido.')); return }
      if (fails.length) throw new Error(tx('Não consegui carregar {n} imagem: {l}|Não consegui carregar {n} imagens: {l}', { n: fails.length, l: fails.slice(0, 5).join(', ') + (fails.length > 5 ? '…' : '') }))
      urls.forEach((u, i) => { idx.set(u, images.length); images.push(res[i]) })
      setPdfBusy(tx('A montar o PDF…'))
      // o fundo por baixo de um ponto da folha: espaço pintado, a carta (amostra da imagem com o bleed) ou o papel
      const gr = gapRects(L, o), gcol = [1, 3, 5].map(k => parseInt((o.gapColor || '#000000').slice(k, k + 2), 16) / 255)
      const bgAt = (p, x, y) => {
        if (gr.some(([gx, gy, w, h]) => x >= gx && x <= gx + w && y >= gy && y <= gy + h)) return gcol
        for (let i = 0; i < L.cells.length; i++) {
          const k = L.cells[i], [l, t, r, b] = k.clip
          if (x < l || x > r || y < t || y > b) continue
          const sl = slots[p * L.per + i], im = sl && images[idx.get(sl.front)]
          if (!im?.grid) return [0.25, 0.25, 0.25]
          const u = Math.min(GRID[0] - 1, Math.max(0, Math.floor((x - (k.x - L.b)) / (L.cw + 2 * L.b) * GRID[0])))
          const v = Math.min(GRID[1] - 1, Math.max(0, Math.floor((y - (k.y - L.b)) / (L.ch + 2 * L.b) * GRID[1])))
          const q = (v * GRID[0] + u) * 4
          return [im.grid[q] / 255, im.grid[q + 1] / 255, im.grid[q + 2] / 255]
        }
        return [1, 1, 1]
      }
      const bytes = pdf(L.W, L.H, pageOps(L, o, slots, (x, side) => idx.get(side === 'back' ? x.back : x.front), labelsOf, bgAt), images)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); a.download = `${base} - proxies.pdf`; a.click()
      if (ups) setWarn(tx('{n} imagem com pouca resolução foi ampliada com IA.|{n} imagens com pouca resolução foram ampliadas com IA.', { n: ups }) + (missed ? ' ' : ''))
      if (missed) setWarn(w => w + tx('{n} imagem própria não veio e ficou a arte normal.|{n} imagens próprias não vieram e ficou a arte normal.', { n: missed }))
    } catch (e) {
      setErr(e.message)
      fetch('/api/clienterr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true, body: JSON.stringify({ msg: `PDF dos proxies: ${e.message}`, stack: String(e.stack || '').slice(0, 2000), url: location.href }) }).catch(() => {})
    } finally { setPdfBusy('') }
  }
  const zip = async () => {
    // partilhadas: tudo numa pasta, cada arte uma vez; senão uma pasta por deck (com um deck só, como sempre)
    const merged = new Map()
    for (const it of pack.items) { const x = share && merged.get(it.g.key); if (x) x.q += it.q; else merged.set(share ? it.g.key : merged.size, { ...it }) }
    const items = [...merged.values()].map(it => ({ name: it.g.back1 ? `${it.g.c.n} (verso)` : it.g.c.n, q: it.q, url: urlOf(it.g, 'png'), back: urlOf(it.g, 'png', true), ...(own(it.g.src) && { fallback: img(it.g.c, 'png', false, it.g.fb) }), ...(multi && !share && { folder: names[it.deck] }) }))
    setErr(''); setBusy(tx('A juntar {n} imagens…', { n: items.length }))
    try {
      setWarn('')
      const r = await fetch('/api/proxies.zip', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, list, perCopy, name: base }) })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || tx('Não consegui juntar as imagens.'))
      const missed = +(r.headers.get('X-Missed') || 0)
      if (missed) setWarn(tx('{n} imagem própria não veio (o site recusa descargas que não sejam do browser) e ficou a arte normal; a lista está no faltam.txt. Para as incluir, guarda-as no computador e junta-as em «Imagem própria › Uma pasta de imagens › Pasta do computador». A folha para imprimir já as mostra.|{n} imagens próprias não vieram (o site recusa descargas que não sejam do browser) e ficou a arte normal; a lista está no faltam.txt. Para as incluir, guarda-as no computador e junta-as em «Imagem própria › Uma pasta de imagens › Pasta do computador». A folha para imprimir já as mostra.', { n: missed }))
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob()); a.download = `${base} - proxies.zip`; a.click()
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  const tokList = k => {
    const t0 = toks[k]
    if (!optOf(k).tok) return null
    if (!t0) return <p className="muted small">{tx('A procurar os tokens na Scryfall…')}</p>
    return t0.length ? <ul className="px-toks">{t0.map((t, j) => (
      <li key={t.id}><input type="number" min="0" max="40" value={t.q} onChange={e => setToks(m => ({ ...m, [k]: m[k].map((x, i) => (i === j ? { ...x, q: Math.max(0, Math.min(40, +e.target.value || 0)) } : x)) }))} aria-label={tx('Quantos de {t}', { t: t.name })} />
        <b>{t.name}</b> <small className="muted">{t.type.replace(/^Token /, '')} · {tx('de {c}', { c: t.from.join(', ') })}</small></li>))}</ul>
      : <p className="muted small">{tx('Nenhuma carta do deck cria tokens.')}</p>
  }
  const sugNames = k => (optOf(k).sug && sugs[k]?.length > 0 ? <p className="muted small">{sugs[k].map(c => c.n).join(' · ')}</p> : null)
  const sugN = (k, r) => <input className="px-n" type="number" min="1" max="40" value={r.sugN} onChange={e => setOpt(k, { sugN: Math.max(1, Math.min(40, +e.target.value || 1)) })} aria-label={tx('Quantas sugestões')} />
  const k0 = all[0] && keyOf(all[0]), r0 = optOf(k0)
  if (restoring && !all.length) return createPortal(
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal proxies" role="dialog" aria-label={tx('Proxies')}>
        <button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button>
        <h3>🖨 {tx('Proxies')}</h3><p className="muted small">{tx('A carregar…')}</p>
      </div>
    </div>, document.body)
  // sem deck nenhum (o quadrado «Proxies» do início): começa por escolher os decks
  if (!all.length) return createPortal(
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal proxies" role="dialog" aria-label={tx('Proxies')}>
        <button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button>
        <h3>🖨 {tx('Proxies')}</h3>
        <p className="muted small">{tx('Escolhe um ou mais decks: lista para sites de proxies, ZIP com as imagens ou folhas para imprimir, com os tokens e as sugestões de cada deck.')}</p>
        <JoinPicker have={[]} onAdd={ds => setExtra(ds)} onClose={onClose} />
      </div>
    </div>, document.body)
  return createPortal(
    <div className="modal-bg" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal proxies" role="dialog" aria-label={tx('Proxies')}>
        <button className="close" onClick={onClose} aria-label={tx('Fechar')}>×</button>
        <h3>🖨 {multi ? tx('Proxies de {n} decks', { n: all.length }) : tx('Proxies de «{name}»', { name: all[0]?.name })}</h3>
        <p className="muted small">{multi ? tx('{n} cartas de {d} decks', { n: total, d: secs.length }) : tx('{n} cartas com as artes que escolheste', { n: total })}{share && sum > total ? ` · ${tx('{n} a menos por partilhar', { n: sum - total })}` : ''}{owned ? ` · ${tx('{n} com imagem própria', { n: owned })}` : ''}</p>
        {!multi ? <>
          <label className="chk small"><input type="checkbox" checked={r0.main} onChange={e => setOpt(k0, { main: e.target.checked })} /> {tx('Incluir o mainboard (comandante e principal)')}</label>
          <label className="chk small"><input type="checkbox" checked={r0.side} onChange={e => setOpt(k0, { side: e.target.checked })} /> {tx('Incluir o sideboard')}</label>
          {Object.keys(all[0]?.maybe || {}).length > 0 && <label className="chk small"><input type="checkbox" checked={r0.maybe} onChange={e => setOpt(k0, { maybe: e.target.checked })} /> {tx('Incluir o maybeboard ({n})', { n: Object.values(all[0].maybe).reduce((a, b) => a + b, 0) })}</label>}
          <label className="chk small"><input type="checkbox" checked={r0.tok} onChange={e => { setOpt(k0, { tok: e.target.checked }); setTokErr('') }} /> {tx('Incluir os tokens que o deck cria')}</label>
          {tokList(k0)}
          {tokErr && <p className="small bad-t">{tokErr}</p>}
          {secs[0] && <div className="row-btns"><button className="small" onClick={() => setPicking(k0)}>✎ {tx('Escolher as cartas')}{secs[0].picked ? ` · ${tx('à mão')}` : ''}</button></div>}
          {r0.main && <CmdAlts data={data} d={all[0]} alts={r0.alts || {}} setAlts={a => setOpt(k0, { alts: a })} />}
          {Object.keys(all[0]?.art || {}).length > 0 && <label className="chk small"><input type="checkbox" checked={r0.orig} onChange={e => setOpt(k0, { orig: e.target.checked })} /> {tx('Incluir mais uma cópia com a arte original de cada carta com imagem própria (alter art)')}</label>}
          {(ctx || !deck) && <label className="chk small"><input type="checkbox" checked={r0.sug} onChange={e => setOpt(k0, { sug: e.target.checked })} /> {tx('Incluir sugestões do Grimório para testar')} {r0.sug && sugN(k0, r0)}</label>}
          {sugNames(k0)}
        </> : <>
          <div className="px-dall" role="group" aria-label={tx('Em todos os decks')}>
            <b className="small">{tx('Em todos os decks:')}</b>
            {allChk('on', tx('Incluído'))}{allChk('main', tx('Mainboard'))}{allChk('side', tx('Sideboard'))}
            {all.some(d => Object.keys(d.maybe || {}).length) && allChk('maybe', 'Maybeboard')}
            {allChk('orig', tx('+1 com a arte original'))}{multi && o.altShare && o.altShare !== 'off' && <>{allChk('shareAlts', tx('Aceita alters de outros decks'))}{allChk('giveAlts', tx('Dá as suas alters aos outros decks'))}</>}{allChk('tok', tx('Tokens'))}{allChk('sug', tx('Sugestões'))}
          </div>
          <ul className="px-decks">{all.map(d => {
            const k = keyOf(d), r = optOf(k), s = secs.find(x => x.k === k)
            return (
              <li key={k} className={r.on ? '' : 'off'}>
                <div className="px-drow">
                  <label className="chk"><input type="checkbox" checked={r.on} onChange={e => setOpt(k, { on: e.target.checked })} /> <b>{d.name}</b></label>
                  {s && <small className="muted">{tx('{n} carta|{n} cartas', { n: s.groups.reduce((a, g) => a + g.q, 0) })}</small>}
                  {d !== deck && <button className="link small px-drop" onClick={() => drop(d)} title={tx('Tirar este deck dos proxies')} aria-label={tx('Tirar este deck dos proxies')}>✕</button>}
                </div>
                {r.on && <div className="px-dopts">
                  <label className="chk small"><input type="checkbox" checked={r.main} onChange={e => setOpt(k, { main: e.target.checked })} /> {tx('Mainboard')}</label>
                  <label className="chk small"><input type="checkbox" checked={r.side} onChange={e => setOpt(k, { side: e.target.checked })} /> {tx('Sideboard')}</label>
                  {Object.keys(d.maybe || {}).length > 0 && <label className="chk small"><input type="checkbox" checked={r.maybe} onChange={e => setOpt(k, { maybe: e.target.checked })} /> Maybeboard</label>}
                  <label className="chk small"><input type="checkbox" checked={r.tok} onChange={e => { setOpt(k, { tok: e.target.checked }); setTokErr('') }} /> {tx('Tokens')}</label>
                  {Object.keys(d.art || {}).length > 0 && <label className="chk small" title={tx('Por cada carta com imagem própria (alter art), mais uma cópia com a arte original da edição')}><input type="checkbox" checked={r.orig} onChange={e => setOpt(k, { orig: e.target.checked })} /> {tx('+1 com a arte original')}</label>}
                  {o.altShare && o.altShare !== 'off' && <>
                    <label className="chk small" title={tx('Desligado, este deck não recebe as alters dos outros (mas as dele continuam a ir para os outros decks)')}><input type="checkbox" checked={r.shareAlts !== false} onChange={e => setOpt(k, { shareAlts: e.target.checked })} /> {tx('Aceita alters de outros decks')}</label>
                    {Object.keys(d.art || {}).length > 0 && <label className="chk small" title={tx('Desligado, as alters deste deck não passam para os outros decks')}><input type="checkbox" checked={r.giveAlts !== false} onChange={e => setOpt(k, { giveAlts: e.target.checked })} /> {tx('Dá as suas alters aos outros decks')}</label>}</>}
                  <label className="chk small"><input type="checkbox" checked={r.sug} onChange={e => setOpt(k, { sug: e.target.checked })} /> {tx('Sugestões')} {r.sug && sugN(k, r)}</label>
                  {s && <button className={`small px-pickbtn ${s.picked ? 'on' : ''}`} onClick={() => setPicking(k)} title={tx('Escolher as cartas e as cópias a imprimir')}>✎ {tx('Cartas')}{s.picked ? ' ✓' : ''}</button>}
                </div>}
                {r.on && r.main && <CmdAlts data={data} d={d} alts={r.alts || {}} setAlts={a => setOpt(k, { alts: a })} />}
                {r.on && tokList(k)}
                {r.on && sugNames(k)}
              </li>)
          })}</ul>
          {tokErr && <p className="small bad-t">{tokErr}</p>}
        </>}
        <div className="row-btns"><button className="link small" onClick={() => setJoining(j => !j)}>＋ {tx('Juntar outros decks')}</button><button className="link small" onClick={reset} title={tx('Tira os decks juntados e as escolhas de cartas e cópias')}>↺ {tx('Recomeçar do zero')}</button></div>
        {joining && <JoinPicker have={all.map(d => d.id).filter(Boolean)} onAdd={ds => { setExtra(x => [...x, ...ds]); setJoining(false) }} onClose={() => setJoining(false)} />}

        {multi && <section className="px-opt px-multi">
          <h4>{tx('Vários decks')}</h4>
          <label><span>{tx('Alter arts da mesma carta noutros decks')}</span><select value={o.altShare || 'off'} onChange={e => up({ altShare: e.target.value })}>
            <option value="off">{tx('Não')}</option><option value="add">{tx('Juntar: cada deck leva também uma cópia de cada alter dos outros')}</option><option value="replace">{tx('Substituir: a arte do deck (mesmo a original) dá lugar às alters')}</option></select></label>
          {[[false, tx('Otimizar folhas'), tx('Os decks seguem uns atrás dos outros, sem folhas meio vazias.')], [true, tx('Cada deck começa numa folha nova'), tx('Mais fácil de separar depois do corte, mas a última folha de cada deck pode ficar meio vazia.')]].map(([v, l, d]) => (
            <label key={l} className="chk small"><input type="radio" name="px-sheets" checked={!!o.newSheet === v} onChange={() => up({ newSheet: v })} /> <span><b>{l}</b> <span className="muted">· {d}</span></span></label>))}
          <label className="chk small"><input type="checkbox" checked={o.deckNames} onChange={e => up({ deckNames: e.target.checked })} /> {tx('Nome do deck na folha (na margem de cima)')}</label>
          {o.deckNames && <label className="chk small"><input type="checkbox" checked={o.deckTags} onChange={e => up({ deckTags: e.target.checked })} /> {tx('E uma etiqueta pequena debaixo de cada carta, fora do corte')}</label>}
          {o.deckNames && o.deckTags && tagRoom(L) < 1.4 && <p className="muted small">{tx('As etiquetas precisam de espaço entre as cartas (pelo menos 1,4 mm, como na pré-definição de gráfica); assim fica só o nome no cimo.')}</p>}
          <label className="chk small"><input type="checkbox" checked={o.share} onChange={e => up({ share: e.target.checked })} /> {tx('Partilhar cartas entre decks')}</label>
          <p className="muted small">{tx('Cada arte sai só as vezes que o deck que mais a usa precisa, em vez da soma — para quem nunca tem os decks montados ao mesmo tempo.')}</p>
        </section>}

        <section className="px-opt">
          <h4>{tx('Lista para sites de proxies')}</h4>
          <p className="muted small">{tx('Com a edição de cada carta (e uma linha por arte nas cópias divididas). Serve para o Moxfield, Archidekt, MPCFill, mtgprint e afins. As imagens próprias não passam por uma lista: usa o ZIP ou a folha.')}</p>
          <textarea readOnly value={list} rows={6} />
          <div className="row-btns">
            <button onClick={async () => { try { await navigator.clipboard.writeText(list); setCopied(true) } catch { setErr(tx('O browser não deixou copiar; usa «Descarregar».')) } }}>{copied ? tx('✓ Copiada') : tx('Copiar lista')}</button>
            <button onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([list], { type: 'text/plain' })); a.download = `${base}.txt`; a.click() }}>{tx('Descarregar')}</button>
          </div>
        </section>

        <section className="px-opt">
          <h4>{tx('Imagens (ZIP)')}</h4>
          <p className="muted small">{tx('Cada arte numa imagem de alta qualidade (PNG da Scryfall ou a tua), com o verso das cartas de duas faces e a lista dentro. Para enviar a uma gráfica (MakePlayingCards, loja local…).')}{multi ? ` ${share ? tx('Com as cartas partilhadas fica tudo numa pasta.') : tx('Uma pasta por deck.')}` : ''}</p>
          <label className="chk small"><input type="checkbox" checked={perCopy} onChange={e => setPerCopy(e.target.checked)} /> {tx('Um ficheiro por cópia (em vez de «Island (x4)»)')}</label>
          <div className="row-btns"><button className="primary" disabled={!!busy || !pack.items.length} onClick={zip}>⬇ {busy || tx('Descarregar ZIP')}</button></div>
        </section>

        <section className="px-opt px-print">
          <h4>{tx('Folha para imprimir (PDF)')}</h4>
          <p className="muted small">{tx('Tamanho real, pronta para a impressora ou para uma gráfica: papel, margens, espaço entre cartas, bleed e guias de corte. Imprime a 100%.')}</p>
          <div className="row-btns"><button className="link small" onClick={() => up({ gap: [2.8, 2.8], bleed: 10, guides: 'lines', individual: true, guideColor: '#808080', bleedFill: 'replicate', customMargins: true, margins: [10, 10, 10, 10] })}>⚙ {tx('Pré-definição de gráfica: 0,28 cm entre cartas, bleed 1 cm, corte individual')}</button></div>
          <div className="pgrid">
            <div className="pset">
              <label><span>{tx('Unidade')}</span><select value={o.unit} onChange={e => up({ unit: e.target.value })}><option value="cm">{tx('Centímetros')}</option><option value="mm">{tx('Milímetros')}</option><option value="in">{tx('Polegadas')}</option></select></label>
              <label><span>{tx('Papel')}</span><select value={o.paper} onChange={e => up({ paper: e.target.value })}>{Object.entries(PAPERS).map(([k, [w, h]]) => <option key={k} value={k}>{k} · {+(w / UNITS[o.unit]).toFixed(2)}×{+(h / UNITS[o.unit]).toFixed(2)} {o.unit}</option>)}<option value="custom">{tx('À medida')}</option></select></label>
              {o.paper === 'custom' && <div className="pair"><Num label={tx('Largura')} v={o.custom[0]} unit={o.unit} set={v => up({ custom: [v, o.custom[1]] })} /><Num label={tx('Altura')} v={o.custom[1]} unit={o.unit} set={v => up({ custom: [o.custom[0], v] })} /></div>}
              <label><span>{tx('Orientação')}</span><select value={o.landscape ? 'h' : 'v'} onChange={e => up({ landscape: e.target.value === 'h' })}><option value="v">{tx('Vertical')}</option><option value="h">{tx('Horizontal')}</option></select></label>
              <label><span>{tx('Guias de corte')}</span><select value={o.guides} onChange={e => up({ guides: e.target.value })}><option value="none">{tx('Nenhuma')}</option><option value="lines">{tx('Linhas a toda a folha')}</option><option value="margins">{tx('Só nas margens da folha')}</option><option value="corners">{tx('Marcas nos cantos')}</option><option value="crosses">{tx('Cruzes nos cantos + margens (gráfica)')}</option><option value="crossesShort">{tx('Cruzes nos cantos + traços curtos nas margens (não chegam à borda)')}</option></select></label>
              {(o.guides === 'corners' || o.guides === 'crosses' || o.guides === 'crossesShort') && <Num label={tx('Tamanho das marcas')} v={o.markLen ?? 3} unit="mm" set={v => up({ markLen: Math.max(0.5, v) })} />}
              {o.guides !== 'none' && <label><span>{tx('Cor das linhas de corte')}</span><input type="color" value={o.guideColor} onChange={e => up({ guideColor: e.target.value })} /></label>}
              {o.guides !== 'none' && <Num label={tx('Espessura das linhas')} v={o.guideWidth} unit="mm" set={v => up({ guideWidth: Math.max(0.05, v) })} />}
              {o.guides !== 'none' && <label><span>{tx('Contraste das linhas')}</span><select value={o.guideContrast || 'off'} onChange={e => up({ guideContrast: e.target.value })}
                title={tx('A cor de cada pedaço da linha muda conforme o que está por baixo: o cinzento escolhido fica mais claro sobre o escuro e mais escuro sobre o claro; só onde o cinzento não chega muda de cor.')}>
                <option value="off">{tx('Desligado (sempre a cor escolhida)')}</option><option value="some">{tx('Algum (cinzentos)')}</option><option value="strong">{tx('Bastante (do preto ao branco)')}</option></select></label>}
              {(o.guides === 'lines' || o.guides === 'margins' || o.guides === 'crosses' || o.guides === 'crossesShort') && <label className="chk small"><input type="checkbox" checked={o.individual !== false} onChange={e => up({ individual: e.target.checked })} /> {tx('Corte individual para cada carta (linhas nos dois lados de cada espaço)')}</label>}
              <Num label={tx('Bleed')} v={o.bleed} unit={o.unit} set={v => up({ bleed: v })} />
              {o.bleed > 0 && <label><span>{tx('Bleed com')}</span><select value={o.bleedFill} onChange={e => up({ bleedFill: e.target.value })}><option value="mirror">{tx('A margem da carta em espelho (sem riscas)')}</option><option value="mirrorSharp">{tx('A margem da carta em espelho, nítida (sem desfoque)')}</option><option value="replicate">{tx('A margem da carta esticada (inteligente)')}</option><option value="black">{tx('Preto')}</option><option value="color">{tx('Uma cor à escolha')}</option></select></label>}
              {o.bleed > 0 && o.bleedFill === 'color' && <label><span>{tx('Cor do bleed')}</span><input type="color" value={o.bleedColor} onChange={e => up({ bleedColor: e.target.value })} /></label>}
              <label className="chk small"><input type="checkbox" checked={o.fillCorners} onChange={e => up({ fillCorners: e.target.checked })} /> {tx('Preencher os cantos redondos')}</label>
              {(o.gap[0] > 0 || o.gap[1] > 0) && <label><span>{tx('Pintar entre cartas')}</span><select value={o.gapFill || 'off'} onChange={e => up({ gapFill: e.target.value })} title={tx('Onde se cruzam os cantos de 4 cartas o bleed esticado de cada uma não combina; uma cor lisa deixa o corte limpo.')}>
                <option value="off">{tx('Nada')}</option><option value="cross">{tx('Só os cruzamentos (cantos de 4 cartas)')}</option><option value="gaps">{tx('Todo o espaço entre cartas')}</option></select></label>}
              {(o.gap[0] > 0 || o.gap[1] > 0) && (o.gapFill || 'off') !== 'off' && <label><span>{o.gapFill === 'cross' ? tx('Cor dos cruzamentos') : tx('Cor entre cartas')}</span><input type="color" value={o.gapColor || '#000000'} onChange={e => up({ gapColor: e.target.value })} /></label>}
              <label><span>{tx('Resolução')}</span><select value={o.dpi || DPI} onChange={e => up({ dpi: +e.target.value })}>
                {[300, 450, 600].map(d => <option key={d} value={d}>{tx('{d} dpi', { d })}{d === 300 ? ` · ${tx('normal')}` : d === 600 ? ` · ${tx('máxima (PDF ~4× maior)')}` : ''}</option>)}</select></label>
              <label className="chk small"><input type="checkbox" checked={!!o.upAI} onChange={e => up({ upAI: e.target.checked })} /> {tx('Ampliar com IA as imagens com pouca resolução (Real-ESRGAN no browser; mais lento)')}</label>
              <label className="chk small"><input type="checkbox" checked={o.watermark} onChange={e => up({ watermark: e.target.checked })} /> {tx('Marca de água')}</label>
              {o.watermark && <label><span>{tx('Texto')}</span><input value={o.watermarkText} maxLength={24} onChange={e => up({ watermarkText: e.target.value })} /></label>}
              <label className="chk small"><input type="checkbox" checked={o.duplex} onChange={e => up({ duplex: e.target.checked })} /> {tx('Frente e verso (o verso das cartas de duas faces ou as costas do Magic)')}</label>
              {!o.duplex && <label className="chk small"><input type="checkbox" checked={o.dfcNext !== false} onChange={e => up({ dfcNext: e.target.checked })} /> {tx('Cartas de duas faces: o verso como carta própria, logo a seguir à frente')}</label>}
              {o.duplex && <label><span>{tx('A folha vira pela')}</span><select value={o.flip} onChange={e => up({ flip: e.target.value })}><option value="side">{tx('margem lateral')}</option><option value="top">{tx('margem de cima')}</option></select></label>}
              <details className="padv">
                <summary>{tx('Opções avançadas')}</summary>
                <label className="chk small"><input type="checkbox" checked={o.customMargins} onChange={e => up({ customMargins: e.target.checked })} /> {tx('Margens da folha à medida')}</label>
                {o.customMargins && <div className="quad">{[tx('Cima'), tx('Direita'), tx('Baixo'), tx('Esquerda')].map((l, k) => <Num key={k} label={l} v={o.margins[k]} unit={o.unit} set={v => up({ margins: o.margins.map((m, j) => (j === k ? v : m)) })} />)}</div>}
                <label className="chk small"><input type="checkbox" checked={o.center} onChange={e => up({ center: e.target.checked })} /> {tx('Centrar as cartas na folha')}</label>
                <div className="pair"><Num label={tx('Carta: largura')} v={o.card[0]} unit={o.unit} set={v => up({ card: [v, o.card[1]] })} /><Num label={tx('altura')} v={o.card[1]} unit={o.unit} set={v => up({ card: [o.card[0], v] })} /></div>
                <div className="pair"><Num label={tx('Espaço entre cartas: ↔')} v={o.gap[0]} unit={o.unit} set={v => up({ gap: [v, o.gap[1]] })} /><Num label="↕" v={o.gap[1]} unit={o.unit} set={v => up({ gap: [o.gap[0], v] })} /></div>
                <button className="link small" onClick={() => up(PRINT0)}>{tx('Repor tudo')}</button>
              </details>
            </div>
            <div className="pview">
              <button type="button" className="px-prevbtn" onClick={() => setBig(true)} title={tx('Ver esta folha em grande, como vai sair')}><Preview {...{ L, o, slots: slots.slice(pg * L.per, (pg + 1) * L.per), labels: labelsOf(pg) }} /><span className="px-prevzoom">🔍 {tx('Ver em grande')}</span></button>
              {big && <BigSheet L={L} o={o} slots={pageSlots} title={tx('Folha {p} de {n}', { p: pg + 1, n: sheets })} onClose={() => setBig(false)} />}
              {sheets > 1 && <div className="ppager"><button className="link" disabled={!pg} onClick={() => setPg(pg - 1)} aria-label={tx('Folha anterior')}>‹</button> <span className="small">{tx('Folha {a} de {b}', { a: pg + 1, b: sheets })}</span> <button className="link" disabled={pg >= sheets - 1} onClick={() => setPg(pg + 1)} aria-label={tx('Folha seguinte')}>›</button></div>}
              <p className="small">{L.per ? tx('{n} por folha ({c}×{r}) · {s} folha|{n} por folha ({c}×{r}) · {s} folhas', { n: L.per, c: L.cols, r: L.rows, s: sheets }) : <span className="bad-t">{tx('A carta não cabe na folha com estas margens.')}</span>}{o.duplex && L.per ? ` · ${tx('frente e verso')}` : ''}</p>
              {L.warn.includes('bleed') && <p className="muted small">{tx('Entre cartas o bleed fica com metade do espaço ({v}), para não tapar a vizinha; por fora fica o bleed inteiro.', { v: `${+(Math.min(o.bleed, Math.min(o.gap[0], o.gap[1]) / 2) / UNITS[o.unit]).toFixed(3)} ${o.unit}` })}</p>}
              <span className="row-btns"><button className="primary" disabled={!!pdfBusy || !L.per || !slots.length} onClick={makePdf}>⬇ {pdfBusy || (pdfReady > 0 && pdfReady < pdfUrls.length ? tx('Continuar o PDF ({a} de {b} já prontas)', { a: pdfReady, b: pdfUrls.length }) : tx('Gerar PDF'))}</button>
                {pdfBusy && <button onClick={() => { stopPdf.current = true }}>⏹ {tx('Parar')}</button>}
                {!pdfBusy && pdfReady > 0 && <button onClick={() => { PDF_CACHE.clear(); setWarn(tx('As imagens preparadas foram apagadas: o próximo PDF começa do zero.')) }} title={tx('Apaga as imagens já preparadas e começa o PDF do zero')}>↺ {tx('Recomeçar')}</button>}</span>
              {pdfBusy && o.upAI && <p className="muted small">{tx('Corre no teu browser: com «Ampliar com IA» e mais de 300 dpi quase todas as cartas passam pela IA, uma a uma (lento). Para ir depressa, 300 dpi ou sem IA.')}</p>}
              <CostCalc n={total} sheets={sheets} duplex={o.duplex} />
            </div>
          </div>
        </section>
        {picking && secs.find(x => x.k === picking) && <CardPick sec={secs.find(x => x.k === picking)} setQty={q => setOpt(picking, { qty: q })} setTok={m => setOpt(picking, { tokArt: m })} setNoShare={l => setOpt(picking, { noShareCards: l })} onClose={() => setPicking(null)} />}
        {warn && <p className="small warn-t">{warn}</p>}
        {err && <p className="small bad-t">{err}</p>}
      </div>
    </div>, document.body)
}
