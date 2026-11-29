// ✨ Alter arts em lote: as definições uma vez (quem gera, modo, toque pessoal, referências de estilo), o custo antes de
// começar, a fila com pausa/retoma/cancelar e nova tentativa, e os resultados por carta (Usar / Outra vez / Saltar).
// No ChatGPT (sem API): um ZIP com uma pasta por carta (prompt.txt + imagens) e «colar resultados», ou carta a carta.
// A fila e os resultados ficam no IndexedDB deste aparelho: recarregar a página não perde imagens já pagas.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { tx, num } from './i18n.js'
import { img, TYPES, TYPE_LABEL } from './data.js'
import { useBackClose } from './backnav.js'
import { ask } from './confirm.jsx'
import { artBox, basePrompt, finalPrompt, layoutOf, sideways, costOf, bitmap, rememberAlter, pickRecipe, alterHistory } from './alterart.js'
import { batchCards, batchCost, newJob, reduce, nextStarts, nextWake, finished, revive, matchFiles, fileName, jobGet, jobPut, jobDel } from './alterbatch.js'
import { genCard, finishOut, masks, post, fetchable, copyText, useEnlarge, PROV, Dpi, RefSource, ZoomImg } from './AlterArt.jsx'
import { makeZip } from './zip.js'
import { startUpscale } from './upjobs.js'
import { upscale } from './upscale.js'
import { toBlob, padForEdit } from './alterart.js'

// ⤢ ampliar no fim as já usadas: em segundo plano (o aviso do canto), uma de cada vez (o Real-ESRGAN pesa), e cada
// versão ampliada substitui a arte dessa carta no deck, mesmo com a janela fechada
let upChain = Promise.resolve()

const lsGet = k => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }
// o texto extra por tipo de carta (ex.: todos os feitiços com outra moldura): os tipos da linha de tipo da carta
const typesOf = c => TYPES.filter(t => new RegExp(`\\b${t}\\b`).test(c?.t || ''))
const ST = () => ({ wait: tx('na fila'), run: tx('a gerar…'), ok: tx('pronta'), err: tx('erro'), skip: tx('saltada'), used: tx('✓ usada') })

// impressões da Scryfall (moldura e texto de ambiente) de várias cartas num pedido; sem rede: {} (moldura moderna)
async function fetchPrints(cards, deck) {
  const out = {}
  for (let i = 0; i < cards.length; i += 75) {
    const part = cards.slice(i, i + 75)
    try {
      const r = await fetch('https://api.scryfall.com/cards/collection', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ identifiers: part.map(c => ({ id: deck.prints?.[c.n]?.id || c.id })) }) })
      const j = r.ok ? await r.json() : {}
      for (const p of j.data || []) { const c = part.find(x => x.id === p.id || deck.prints?.[x.n]?.id === p.id || x.n === p.name); if (c) out[c.n] = p }
    } catch { /* sem rede: só os dados locais */ }
  }
  return out
}

// já tem alter art: uma imagem própria no deck ou alter arts geradas neste aparelho (o histórico do alterart.js)
const hasAlter = (deck, n) => !!deck.art?.[n] || alterHistory(n).length > 0

export default function AlterBatch({ names: picked, deck, data, act, onClose }) {
  useBackClose(true, onClose)
  const key = `deck:${deck.id || deck.name}`
  const [cfg, setCfg] = useState(null), [job, setJob] = useState(null), [resumed, setResumed] = useState(false)
  const [filt, setFilt] = useState({ nobasics: true }), [loose, setLoose] = useState([]), [msg, setMsg] = useState('')
  const [saving, setSaving] = useState(() => new Set()), [tick, setTick] = useState(0)
  const [enlarge, enlView] = useEnlarge()
  const dispatch = a => setJob(j => reduce(j, a))
  // o diálogo pode fechar-se a meio: o que ainda chega (já pago) vai direto para o lote guardado
  // ponytail: se o lote for reaberto antes de a imagem chegar, a nova janela não a vê (fica a carta de novo na fila)
  const alive = useRef(true)
  const apply = a => (alive.current ? dispatch(a) : jobGet(key).then(j => j && jobPut(key, reduce(j, a))))
  const jobRef = useRef(job); jobRef.current = job
  const urls = useRef(new WeakMap()).current
  const urlOf = b => { let u = urls.get(b); if (!u) { u = URL.createObjectURL(b); urls.set(b, u) } return u }
  // as que já têm alter art ficam escondidas (não se paga outra vez sem querer); «Mostrar e incluir» volta a pô-las no lote
  const [showHad, setShowHad] = useState(false)
  const base = useMemo(() => (picked ? picked.map(n => data.byName.get(n)).filter(Boolean) : batchCards(deck, data, filt)), [picked, deck, data, filt])
  const had = useMemo(() => new Set(base.filter(c => hasAlter(deck, c.n)).map(c => c.n)), [base, deck])
  const cands = useMemo(() => (showHad ? base : base.filter(c => !had.has(c.n))), [base, had, showHad])
  const prs = useRef(null)
  const prints = () => (prs.current ??= fetchPrints(jobRef.current.items.map(x => data.byName.get(x.n)).filter(Boolean), deck))

  useEffect(() => {  // um lote guardado deste deck volta como estava (em pausa); senão, um lote novo por começar
    fetch('/api/ia/image').then(r => r.json()).then(setCfg).catch(() => setCfg({ providers: [], local: {} }))
    jobGet(key).then(j => {
      const keep = j?.items?.length && !(finished(j) && !j.items.some(x => x.status === 'ok' && x.results.length))  // acabado e sem nada por escolher: começa outro
      if (keep) { setResumed(true); setJob(revive(j)) } else setJob(newJob([], { prov: lsGet('grimorio.alter.prov') || 'chatgpt', mode: 'frame', custom: '', refs: [], styleFirst: false, n: +lsGet('grimorio.alter.n') || 1, conc: 1, quality: 'medium', up2: false, orig: false }))
    })
  }, [key])
  const started = !!job?.started
  useEffect(() => {  // por começar: a lista segue a seleção e os filtros (fica o texto de cada carta)
    if (!job || started) return
    setJob(j => ({ ...j, items: cands.map(c => j.items.find(x => x.n === c.n) || newJob([c.n]).items[0]) }))
  }, [cands, started, !job]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { alive.current = false; if (jobRef.current?.started) jobPut(key, jobRef.current) }, [key])
  useEffect(() => {  // gravar (um pouco depois de cada mudança)
    if (!started) return
    const t = setTimeout(() => jobPut(key, job), 400)
    return () => clearTimeout(t)
  }, [job, started, key])

  const S = job?.settings || {}, P = cfg?.providers?.find(p => p.id === S.prov)
  const gpt = S.prov === 'chatgpt', ready = gpt || !!P?.hasKey
  const setS = v => { dispatch({ t: 'settings', v }); if (v.prov) lsSet('grimorio.alter.prov', v.prov) }
  const model = lsGet(`grimorio.alter.model.${S.prov}`)
  const per = costOf(P?.cost, S.quality, 1), live = job?.items.filter(x => !['skip', 'used'].includes(x.status)) || []
  const total = batchCost(per, (started ? job.items.filter(x => ['wait', 'run'].includes(x.status)) : live).length, S.n || 1)

  // o pedido de uma carta (o mesmo do diálogo de uma carta, com as definições do lote)
  const plan = (c, pr, it, j = jobRef.current) => {
    const s = j.settings, pid = deck.prints?.[c.n]?.id || null, box = artBox(c, pr)
    // ✏️ corrigir a atual: vai a arte própria da carta (com barras, padForEdit) e só a correção pedida
    const own = it.edit ? deck.art?.[c.n] : null
    if (own) return { c, pid, box, mode: 'edit', aspect: 'card', own, refs: [], prompt: finalPrompt({ base: '', custom: it.custom.trim() || s.custom, mode: 'edit' }), card: () => bitmap(img(c, 'png', false, pid)) }
    // carta inteira e ⚡ full-art: a carta original vai como referência (ocupa um dos 4 lugares das imagens)
    const mode = s.mode === 'frame' ? (box ? 'frame' : 'art') : s.mode, orig = mode === 'art' && s.orig && !it.noOrig, whole = mode === 'card' || mode === 'fullart'
    const noCard = whole && !!it.noOrig  // «sem a original» nesta carta: só o texto dela, sem a imagem
    // «alternar»: cada carta leva uma das referências, à vez (mais variedade); senão vão todas
    const idx = Math.max(0, j.items.findIndex(x => x.n === it.n)), mine = s.refRotate && s.refs.length > 1 ? [s.refs[idx % s.refs.length]] : s.refs
    const refs = [...(s.styleFirst && j.styleRef && !gpt ? [j.styleRef] : []), ...mine.map(r => r.src)].slice(0, orig || whole ? 3 : 4)
    const alt = whole && it.alt, an = alt ? (it.altName || '').trim() : ''
    const byT = typesOf(c).map(t => s.byType?.[t]?.trim()).filter(Boolean)  // junta-se ao texto comum (ou ao da carta)
    const prompt = finalPrompt({ base: basePrompt(c, pr), custom: [it.custom.trim() || s.custom, ...byT].filter(Boolean).join('. '), mode, masked: mode === 'frame' && masks(s.prov), aspect: 'card', refs: refs.length, orig, name: c.n, altName: an, autoAlt: alt && !an, refColors: !!s.refColors, altKeepOrig: s.altOrig !== false, frame: mode === 'card' ? s.frame || '' : '', font: whole ? s.font || '' : '', noCard, layout: layoutOf(pr) })
    let cardP = null
    return { c, pid, box, mode, aspect: 'card', orig, noCard, rot: whole && sideways(layoutOf(pr)), refs, prompt, card: () => (cardP ??= bitmap(img(c, 'png', false, pid))) }
  }
  const runOne = async k => {
    const j = jobRef.current, it = j.items[k], c = data.byName.get(it.n)
    try {
      const pl = plan(c, (await prints())[c.n], it, j)
      const r = await genCard({ ...pl, prov: j.settings.prov, localKind: cfg?.local?.kind, n: j.settings.n, quality: j.settings.quality, model, deckId: deck.id })
      apply({ t: 'ok', k, results: r.images, cost: r.cost })
    } catch (e) { apply({ t: 'fail', k, err: e.message, now: Date.now() }) }
  }
  useEffect(() => {  // a fila anda: arranca o que pode; se só há quem espere pelo limite de pedidos, volta a olhar depois
    if (!job || gpt) return
    const now = Date.now(), ks = nextStarts(job, now)
    for (const k of ks) { dispatch({ t: 'run', k }); runOne(k) }
    const w = !ks.length && nextWake(job, now)
    if (w) { const t = setTimeout(() => setTick(x => x + 1), w - now + 50); return () => clearTimeout(t) }
  }, [job, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  const begin = () => setJob(j => reduce({ ...j, started: true }, { t: 'start' }))
  const chain = useRef(Promise.resolve())
  const use = (k, r) => {  // guarda como imagem própria da carta (um de cada vez: as ampliações correm em fila no worker)
    if (saving.has(k)) return
    setSaving(x => new Set(x).add(k))
    chain.current = chain.current.then(async () => {
      const n = jobRef.current.items[k].n, prev = deck.art?.[n] ?? null
      try {
        const s0 = jobRef.current.settings, upNow = s0.up === 'aceitar' || (!s0.up && s0.up2)
        const blob = upNow ? (await enlarge(r.blob, 2)).blob : r.blob
        const url = await post(blob)
        const st = jobRef.current.settings, it = jobRef.current.items[k], rc = pickRecipe({ custom: it.custom?.trim() || st.custom, mode: st.mode, altName: it.alt ? it.altName || '' : '', frame: st.mode === 'card' ? st.frame || '' : '', font: st.mode === 'card' || st.mode === 'fullart' ? st.font || '' : '' })
        act.setArt(n, url, rc); rememberAlter(n, url, rc); dispatch({ t: 'use', k, url, prev }); if (upNow) dispatch({ t: 'upped', k, url })
      } catch (e) { dispatch({ t: 'note', k, err: e.message }) } finally { setSaving(x => { const y = new Set(x); y.delete(k); return y }) }
    })
  }
  const [upAll, setUpAll] = useState(false), [tyTab, setTyTab] = useState(''), [showCur, setShowCur] = useState(false)  // showCur: ver as artes que já têm
  const upUsed = () => {
    setUpAll(true)
    jobRef.current.items.forEach((x, k) => {
      if (x.status !== 'used' || !x.used || x.upped) return
      const src = x.used, n = x.n, deckId = deck.id
      startUpscale({
        key: `lote:${deckId || 'novo'}:${n}`, label: n, scale: 2,
        work: prog => (upChain = upChain.catch(() => {}).then(async () => {
          try { return await post(await toBlob(await upscale(await (await fetch(fetchable(src))).blob(), 2, prog))) } catch (e) { throw new Error(e.message === 'grande' ? tx('A imagem ficaria grande demais; experimenta ×2.') : tx('Não consegui ampliar: {e}', { e: e.message })) }
        })),
        onDone: async url => { rememberAlter(n, url, null); apply({ t: 'upped', k, url }); await act.setArtIn(deckId, n, url) },
      })
    })
  }
  const unuse = k => {  // ↩ a carta volta à arte que tinha antes do lote e os resultados voltam a estar à escolha
    const it = jobRef.current.items[k]
    act.setArt(it.n, it.prev || null); dispatch({ t: 'unuse', k })
  }
  const useFirsts = () => job.items.forEach((x, k) => { if (x.status === 'ok' && x.results.length && !saving.has(k)) use(k, x.results[0]) })
  const fresh = async () => {
    if (job.items.some(x => x.status === 'ok' && x.results.length) && !(await ask('alterLote', { title: tx('Começar outro lote?'), body: tx('As imagens deste lote que não usaste perdem-se.'), ok: tx('Começar outro') }))) return
    await jobDel(key); prs.current = null; setResumed(false)
    setJob(j => newJob(cands.map(c => c.n), { ...j.settings }))
  }
  const close = () => { if (job && started && job.items.every(x => ['used', 'skip'].includes(x.status))) jobDel(key); onClose() }

  // --- ChatGPT: copiar o pedido, ZIP com tudo, trazer as imagens de volta ---
  const gptItems = job?.items.map((x, k) => ({ x, k })).filter(({ x }) => !['skip', 'used'].includes(x.status)) || []
  const cur = gptItems.find(({ x }) => !x.results.length)
  const promptOf = async it => { const c = data.byName.get(it.n); return plan(c, (await prints())[c.n], it).prompt }
  const copy = async it => setMsg((await copyText(await promptOf(it))) ? tx('Pedido de {c} copiado.', { c: it.n }) : tx('Não consegui copiar: seleciona o pedido em baixo e copia à mão.'))
  const refFiles = async (it, pr) => {  // as imagens que acompanham o pedido de uma carta: [[nome, blob]]
    const c = data.byName.get(it.n), pl = plan(c, pr, it), list = []
    if (pl.mode === 'edit') list.push(['imagem-a-corrigir', (await padForEdit(fetchable(pl.own))).image])
    if (pl.mode === 'frame' || (['card', 'fullart'].includes(pl.mode) && !pl.noCard)) list.push(['carta', img(c, 'png', false, pl.pid)])
    if (pl.orig) list.push(['arte-original', img(c, 'art_crop', false, pl.pid)])
    pl.refs.forEach((u, k) => list.push([`estilo-${k + 1}`, fetchable(u)]))
    const out = []
    for (const [name, u] of list) { try { const b = await (await fetch(u)).blob(); out.push([`${name}.${(b.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, b]) } catch { /* fica sem essa imagem */ } }
    return out
  }
  const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }
  const zip = async () => {
    setMsg(tx('A preparar o ZIP…'))
    const pr = await prints(), files = [{ name: 'LEIA-ME.txt', text: tx('Uma pasta por carta: cola o prompt.txt no ChatGPT e junta as imagens dessa pasta. Faz as cartas todas na mesma conversa para o estilo ficar igual. Guarda cada imagem com o nome da pasta (ex.: «01 Llanowar Elves.png») e, no Grimório, usa «Trazer as imagens»: cada uma vai para a sua carta pelo nome.') }]
    for (const { x, k } of gptItems) {
      const dir = fileName(x.n, k)
      files.push({ name: `${dir}/prompt.txt`, text: plan(data.byName.get(x.n), pr[x.n], x).prompt })
      for (const [name, b] of await refFiles(x, pr[x.n])) files.push({ name: `${dir}/${name}`, data: new Uint8Array(await b.arrayBuffer()) })
    }
    save(new Blob([makeZip(files)], { type: 'application/zip' }), `${deck.name.replace(/[^\w\- ]+/g, '') || 'deck'} - alter arts.zip`)
    setMsg(tx('ZIP descarregado: {n} cartas.', { n: gptItems.length }))
  }
  const downloadRefs = async it => { const pr = (await prints())[it.n]; for (const [name, b] of await refFiles(it, pr)) save(b, `${fileName(it.n, job.items.indexOf(it))}-${name}`) }
  const attach = async (k, f) => {  // uma imagem trazida → resultado da carta k (já composta na moldura)
    const it = jobRef.current.items[k], c = data.byName.get(it.n)
    try {
      const pl = plan(c, (await prints())[c.n], it)
      dispatch({ t: 'ok', k, results: [await finishOut(await bitmap(f), pl.mode === 'edit' ? (await padForEdit(fetchable(pl.own))).geo : null, pl)], cost: 0 })
    } catch (e) { dispatch({ t: 'note', k, err: e.message }) }
  }
  const bring = files => {  // pelo nome do ficheiro; o que não bate vai para a carta atual (se for uma só) ou fica para escolher
    const fs = [...files].filter(f => /^image\//.test(f.type))
    if (!fs.length) return
    const open = jobRef.current.items.map((x, k) => ({ x, k })).filter(({ x }) => !['skip', 'used'].includes(x.status))
    const m = matchFiles(open.map(o => o.x.n), fs)
    for (const h of m.hits) attach(open.find(o => o.x.n === h.n).k, h.file)
    let rest = m.rest
    if (rest.length === 1 && cur && !m.hits.some(h => h.n === cur.x.n)) { attach(cur.k, rest[0]); rest = [] }
    if (rest.length) setLoose(l => [...l, ...rest])
    setMsg(fs.length > rest.length ? tx('{n} imagem ligada à sua carta|{n} imagens ligadas às suas cartas', { n: fs.length - rest.length }) : '')
  }
  useEffect(() => {
    if (!gpt || !started) return
    const onPaste = e => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); bring(fs) } }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  useEffect(() => {  // ⤢ «só no fim»: quando o lote acaba e já não há nada por escolher, amplia as usadas, sozinho
    if (!job?.started || job.settings.up !== 'fim' || upAll || saving.size) return
    const it = job.items
    if (it.every(x => ['used', 'skip', 'err'].includes(x.status)) && it.some(x => x.status === 'used' && !x.upped)) upUsed()
  }, [job, upAll, saving])  // eslint-disable-line react-hooks/exhaustive-deps
  if (!job) return null
  const n = job.items.filter(x => x.status !== 'skip').length, cnt = s => job.items.filter(x => x.status === s).length  // as saltadas não contam
  const done = n - cnt('wait') - cnt('run'), errs = cnt('err'), pending = job.items.filter(x => x.status === 'ok' && x.results.length).length
  const addRef = r => { if (!S.refs.some(x => x.src === r.src)) setS({ refs: [...S.refs, r].slice(0, 3) }) }
  return createPortal(
    <div className="modal-bg" onClick={close}>
      <div className="modal alter abatch" role="dialog" aria-label={tx('Alter arts em lote')} onClick={e => e.stopPropagation()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (gpt && started) bring(e.dataTransfer.files) }}>
        <button className="close" onClick={close} aria-label={tx('Fechar')}>×</button>
        <h3>✨ {tx('Alter arts de {n} carta|Alter arts de {n} cartas', { n })}</h3>
        {resumed && <p className="small ok-t">{tx('Lote retomado: os resultados ficaram guardados neste aparelho.')}{job.paused && ` ${tx('Está em pausa: carrega em «Retomar» para continuar.')}`} <button className="link small" onClick={fresh}>{tx('começar outro lote')}</button></p>}
        {had.size > 0 && <label className="chk small ab-had"><input type="checkbox" checked={showCur} onChange={e => setShowCur(e.target.checked)} /> 🖼 {tx('Ver as artes que já têm (ao lado da original)')}</label>}
        {!started && had.size > 0 && <p className="small ab-had">🎨 {showHad
          ? <>{tx('{n} carta que já tem alter art está no lote.|{n} cartas que já têm alter art estão no lote.', { n: had.size })} <button className="link small" onClick={() => setShowHad(false)}>{tx('Esconder')}</button></>
          : <>{tx('{n} carta já tem alter art e ficou escondida.|{n} cartas já têm alter art e ficaram escondidas.', { n: had.size })} <button className="link small" onClick={() => setShowHad(true)}>{tx('Mostrar e incluir')}</button></>}</p>}
        <details className="ab-set" open={!started}>
          <summary className="small">{tx('Definições (para todas as cartas)')}</summary>
          {!picked && !started && <fieldset className="alter-opts"><legend className="small">{tx('Que cartas')}</legend>
            {(() => {  // só estes tipos (vários de uma vez; nenhum = todos), com quantas cartas o deck tem de cada
              const all = batchCards(deck, data, { nonlands: filt.nonlands, nobasics: filt.nobasics }), sel = filt.types || []
              const nOf = t => all.filter(c => typesOf(c).includes(t)).length
              return <div className="ab-types" role="group" aria-label={tx('Tipos')}>{TYPES.filter(nOf).map(t => (
                <button key={t} className={`small ${sel.includes(t) ? 'on' : ''}`} aria-pressed={sel.includes(t)} onClick={() => setFilt({ ...filt, creatures: false, types: sel.includes(t) ? sel.filter(x => x !== t) : [...sel, t] })}>{TYPE_LABEL[t]} <small className="muted">{nOf(t)}</small></button>))}
                {sel.length > 0 && <button className="link small" onClick={() => setFilt({ ...filt, types: [] })}>{tx('todos os tipos')}</button>}</div>
            })()}
            {[['nonlands', tx('sem terrenos')], ['nobasics', tx('sem terrenos básicos')]].map(([k, l]) => (
              <label key={k} className="chk"><input type="checkbox" checked={!!filt[k]} onChange={e => setFilt({ ...filt, [k]: e.target.checked })} /> {l}</label>))}
          </fieldset>}
          <fieldset className="alter-opts"><legend className="small">{tx('Quem gera')}</legend>
            {['chatgpt', ...(cfg?.providers || []).map(p => p.id)].map(id => (
              <label key={id} className="chk"><input type="radio" checked={S.prov === id} disabled={started && job.running && !finished(job)} onChange={() => setS({ prov: id })} /> {PROV()[id]}
                {id !== 'chatgpt' && !cfg.providers.find(p => p.id === id).hasKey && <small className="muted"> — {id === 'local' ? tx('falta o endereço em Definições › IA') : tx('falta a chave em Definições › IA')}</small>}</label>))}
          </fieldset>
          <fieldset className="alter-opts"><legend className="small">{tx('Modo')}</legend>
            <label className="chk"><input type="radio" checked={S.mode === 'frame'} onChange={() => setS({ mode: 'frame' })} /> {tx('Nova arte na moldura original')}</label>
            <label className="chk"><input type="radio" checked={S.mode === 'art'} onChange={() => setS({ mode: 'art' })} /> {tx('Arte completa (só a ilustração)')}</label>
            <label className="chk"><input type="radio" checked={S.mode === 'card'} onChange={() => setS({ mode: 'card' })} /> {tx('Carta inteira (moldura e letra novas)')}</label>
            <label className="chk" title={tx('A carta inteira refeita como full-art: a arte de ponta a ponta e o texto por cima; a carta original só serve de inspiração')}><input type="radio" checked={S.mode === 'fullart'} onChange={() => setS({ mode: 'fullart' })} /> ⚡ {tx('Full-art (a carta inteira refeita como full-art, a original só inspira)')}</label>
            {S.mode === 'art' && <label className="chk"><input type="checkbox" checked={!!S.orig} onChange={e => setS({ orig: e.target.checked })} /> {tx('Enviar a arte original como referência')}</label>}
            {(S.mode === 'card' || S.mode === 'fullart') && <div className="alter-card-st">
              {S.mode === 'card' && <label><span className="small">{tx('Estilo da moldura')}</span><input value={S.frame || ''} onChange={e => setS({ frame: e.target.value })} placeholder={tx('ex.: art nouveau dourada, gótica com ossos, minimalista…')} /></label>}
              <label><span className="small">{tx('Estilo da letra')}</span><input value={S.font || ''} onChange={e => setS({ font: e.target.value })} placeholder={tx('ex.: caligrafia medieval, letras gravadas em pedra…')} /></label>
            </div>}
            {(S.mode === 'card' || S.mode === 'fullart') && (() => {
              const open = job.items.filter(x => !['used', 'skip'].includes(x.status)), on = open.filter(x => x.alt).length
              return <><label className="chk ab-full" title={tx('Como as cartas Universes Beyond: um nome novo em cima e o original por baixo. Em cada carta podes ligar ou desligar e escrever o nome; vazio, a IA inventa.')}>
                <input type="checkbox" checked={open.length > 0 && on === open.length} ref={el => { if (el) el.indeterminate = on > 0 && on < open.length }} onChange={e => dispatch({ t: 'altAll', on: e.target.checked })} /> ✦ {tx('Nome alternativo em todas (a IA inventa, ou escreves em cada carta)')}</label>
                {on > 0 && <label className="chk small ab-full"><input type="checkbox" checked={S.altOrig !== false} onChange={e => setS({ altOrig: e.target.checked })} /> {tx('Nome original por baixo, pequeno')}</label>}</>
            })()}
            {S.mode === 'frame' && <small className="muted">{tx('As cartas sem caixa da arte conhecida (sem margem, showcase, planeswalker…) ficam em arte completa.')}</small>}
          </fieldset>
          <label className="small">{tx('Personalizar (para todas; cada carta pode ter o seu texto)')}
            <input value={S.custom} onChange={e => setS({ custom: e.target.value })} placeholder={tx('ex.: aguarela, noite de lua cheia, tudo em tons de verde…')} /></label>
          {(() => {  // ✎ por tipo de carta: um texto extra para todas as cartas de um tipo (só os tipos que o lote tem)
            const have = TYPES.filter(t => job.items.some(x => typesOf(data.byName.get(x.n)).includes(t))), cur = have.includes(tyTab) ? tyTab : have[0]
            const filled = have.filter(t => S.byType?.[t]?.trim()).length
            return have.length > 0 && <details className="ab-bytype" open={filled > 0}>
              <summary className="small">✎ {tx('Por tipo de carta')}{filled ? ` (${filled})` : ''} <small className="muted">{tx('um texto extra para todas as cartas de um tipo, ex.: os feitiços com outra moldura')}</small></summary>
              <div className="seg">{have.map(t => <button key={t} className={cur === t ? 'on' : ''} onClick={() => setTyTab(t)}>{TYPE_LABEL[t]}{S.byType?.[t]?.trim() ? ' •' : ''}</button>)}</div>
              <input value={S.byType?.[cur] || ''} disabled={started && job.running && !finished(job)} onChange={e => setS({ byType: { ...(S.byType || {}), [cur]: e.target.value } })} placeholder={tx('ex.: moldura com runas roxas e pergaminho; para os {t}', { t: TYPE_LABEL[cur].toLowerCase() })} />
            </details>
          })()}
          <div className="alter-refs">
            <span className="small">{tx('Referências de estilo (até 3)')}</span>
            <div className="alter-thumbs">{S.refs.map(r => <button key={r.src} className="alter-thumb on" onClick={() => setS({ refs: S.refs.filter(x => x !== r) })} title={tx('Tirar')}><img src={fetchable(r.src)} alt="" /><small>{r.label} ×</small></button>)}</div>
            {S.refs.length > 0 && <label className="chk small" title={tx('Desligado, a IA usa as referências só para o estilo e pinta cada carta com as cores dela (uma referência vermelha deixava tudo avermelhado)')}><input type="checkbox" checked={!!S.refColors} onChange={e => setS({ refColors: e.target.checked })} /> {tx('Copiar também as cores das referências')}</label>}
            {S.refs.length > 1 && <label className="chk small"><input type="checkbox" checked={!!S.refRotate} onChange={e => setS({ refRotate: e.target.checked })} /> {tx('Alternar as referências entre cartas (cada carta usa uma, à vez: mais variedade)')}</label>}
            {S.refs.length < 3 && <RefSource data={data} deck={deck} onAdd={addRef} />}
            {!gpt && <label className="chk small"><input type="checkbox" checked={!!S.styleFirst} disabled={started && !!job.styleRef} onChange={e => setS({ styleFirst: e.target.checked })} /> {tx('Usar a 1.ª gerada como referência de estilo para as seguintes (mais consistentes)')}</label>}
          </div>
          {!gpt && <div className="row-btns">
            <label className="small">{tx('Variações por carta')} <select value={S.n} onChange={e => { setS({ n: +e.target.value }); lsSet('grimorio.alter.n', e.target.value) }}>{[1, 2, 3, 4].map(k => <option key={k}>{k}</option>)}</select></label>
            {S.prov === 'openai' && <label className="small">{tx('Qualidade')} <select value={S.quality} onChange={e => setS({ quality: e.target.value })}>
              <option value="low">{tx('rascunho')}</option><option value="medium">{tx('normal')}</option><option value="high">{tx('alta')}</option></select></label>}
            <label className="small">{tx('Ao mesmo tempo')} <select value={S.conc} onChange={e => setS({ conc: +e.target.value })}>{[1, 2].map(k => <option key={k}>{k}</option>)}</select></label>
            <label className="small">{tx('Modelo')} <input key={S.prov} className="alter-model" list="alter-models" defaultValue={model} placeholder={P?.model || tx('o primeiro que houver')} onChange={e => lsSet(`grimorio.alter.model.${S.prov}`, e.target.value)} />{P?.models?.length > 0 && <datalist id="alter-models">{P.models.map(m => <option key={m} value={m} />)}</datalist>}</label>
          </div>}
          <label className="small">⤢ {tx('Ampliar ×2 (Real-ESRGAN no teu browser)')} <select value={S.up || (S.up2 ? 'aceitar' : '')} onChange={e => setS({ up: e.target.value, up2: false })}>
            <option value="">{tx('não')}</option><option value="aceitar">{tx('ao aceitar cada carta')}</option><option value="fim">{tx('só no fim, todas de uma vez (em segundo plano)')}</option></select></label>
        </details>

        <div className="ab-go">
          {!(started && finished(job)) && <p className="small"><b>{gpt ? tx('Sem custo extra: usa o teu plano do ChatGPT.') : per ? tx('≈ US$ {t} no total: {c} cartas × {v} × US$ {u} (preço indicativo)', { t: num(total, 2), c: (started ? cnt('wait') + cnt('run') : live.length), v: S.n, u: num(per, 3) }) : tx('Grátis.')}</b>
            {started && job.spent > 0 && <span className="muted"> · {tx('gasto até agora ≈ US$ {s}', { s: num(job.spent, 3) })}</span>}</p>}
          {!started ? <button className="primary" disabled={!n || !ready} onClick={begin}>✨ {gpt ? tx('Preparar {n} pedidos', { n }) : tx('Começar ({n} cartas)', { n })}</button>
            : !gpt && <div className="row-btns">
              {job.running && !finished(job) && (job.paused ? <button className="primary" onClick={() => dispatch({ t: 'start' })}>▶ {tx('Retomar')}</button> : <button onClick={() => dispatch({ t: 'pause' })}>⏸ {tx('Pausar')}</button>)}
              {!job.running && !finished(job) && <button className="primary" onClick={() => dispatch({ t: 'start' })}>▶ {tx('Retomar')}</button>}
              {!finished(job) && <button onClick={() => dispatch({ t: 'cancel' })}>✕ {tx('Cancelar o resto')}</button>}
              {errs > 0 && <button onClick={() => dispatch({ t: 'retryErr' })}>↻ {tx('Repetir as que falharam ({n})', { n: errs })}</button>}
            </div>}
          {started && <><progress max={n} value={done} /><small className="muted">{tx('{d} de {n}', { d: done, n })}{cnt('run') ? ` · ${tx('a gerar {n}', { n: cnt('run') })}` : ''}{job.paused ? ` · ${tx('em pausa')}` : ''}</small></>}
          {started && pending > 0 && <button className="primary small" disabled={pending <= saving.size} onClick={useFirsts}>✓ {tx('Usar todas as primeiras ({n})', { n: pending })}</button>}
          {saving.size > 0 && <small className="muted"><span className="spin-dot" /> {tx('A guardar {n}…', { n: saving.size })}</small>}
          {enlView}
        </div>

        {gpt && started && <div className="alter-gpt ab-gpt">
          <p className="small">{tx('Duas maneiras: tudo de uma vez (ZIP com uma pasta por carta) ou carta a carta.')} <a className="btn" href="https://chatgpt.com/" target="_blank" rel="noreferrer">{tx('Abrir o ChatGPT ↗')}</a></p>
          <div className="row-btns"><button onClick={zip}>⬇ {tx('ZIP com os pedidos e as imagens')}</button>
            <label className="dbox-up">⬆ {tx('Trazer as imagens')}<input type="file" accept="image/*" multiple onChange={e => { bring(e.target.files || []); e.target.value = '' }} /></label></div>
          {cur ? <div className="ab-step">
            <b>{tx('Carta a carta: {c}', { c: cur.x.n })}</b> <small className="muted">({tx('{d} de {n}', { d: gptItems.indexOf(cur) + 1, n: gptItems.length })})</small>
            <div className="row-btns"><button className="primary small" onClick={() => copy(cur.x)}>📋 {tx('Copiar o pedido')}</button><button className="small" onClick={() => downloadRefs(cur.x)}>⬇ {tx('Imagens de referência')}</button>
              <button className="small" onClick={() => dispatch({ t: 'skip', k: cur.k })}>{tx('Saltar →')}</button></div>
            <small className="muted">{tx('Depois cola a imagem do ChatGPT aqui (Ctrl+V), arrasta-a ou usa «Trazer as imagens»: passa à carta seguinte sozinho.')}</small>
          </div> : <p className="small ok-t">{tx('Todas as cartas têm imagem. Escolhe em baixo.')}</p>}
          {loose.length > 0 && <div className="ab-loose"><span className="small">{tx('Estas não batem com nenhum nome: escolhe a carta.')}</span>
            {loose.map((f, i) => <span key={i} className="ab-lf"><img src={urlOf(f)} alt="" /><select value="" onChange={e => { attach(+e.target.value, f); setLoose(l => l.filter(x => x !== f)) }}>
              <option value="">{f.name}</option>{gptItems.map(({ x, k }) => <option key={k} value={k}>{x.n}</option>)}</select></span>)}</div>}
        </div>}
        {msg && <p className="small muted" role="status">{msg}</p>}

        {started && finished(job) && !gpt && <p className="ab-sum">{tx('Fim do lote: {u} usadas, {p} por escolher, {s} saltadas, {e} com erro · custo real estimado ≈ US$ {c}', { u: cnt('used'), p: pending, s: cnt('skip'), e: errs, c: num(job.spent, 3) })}</p>}
        {started && job.items.some(x => x.status === 'used' && !x.upped) && <div className="row-btns"><button className="small" disabled={upAll} onClick={upUsed} title={tx('Em segundo plano, uma de cada vez; cada versão ampliada substitui a arte dessa carta no deck, mesmo que feches a janela')}>⤢ {upAll ? tx('A ampliar as usadas (vê o canto)…') : tx('Ampliar ×2 todas as usadas ({n})', { n: job.items.filter(x => x.status === 'used' && !x.upped).length })}</button></div>}
        {gpt && started && !cur && pending === 0 && <p className="ab-sum">{tx('Fim do lote: {u} usadas, {s} saltadas.', { u: cnt('used'), s: cnt('skip') })}</p>}

        <ul className="ab-list">{job.items.map((x, k) => {
          const c = data.byName.get(x.n)
          return c && (
            <li key={x.n} className={`ab-it st-${x.status}`}>
              <div className="ab-thumbs">
                <ZoomImg className="ab-orig" src={img(c, 'normal', false, deck.prints?.[c.n]?.id || null)} alt={x.n} loading="lazy" />
                {showCur && had.has(x.n) && (deck.art?.[x.n] || alterHistory(x.n)[0]) && <><ZoomImg className="ab-orig ab-cur" src={fetchable(deck.art?.[x.n] || alterHistory(x.n)[0])} alt="" loading="lazy" /><small className="muted">{deck.art?.[x.n] ? tx('a atual') : tx('a última feita')}</small></>}
              </div>
              <div className="ab-body">
                <div className="ab-head"><b>{x.n}</b> {had.has(x.n) && <span className="ab-hadtag" title={tx('Já tem alter art ou imagem própria')}>🎨 {tx('já tem')}</span>} <span className={`ab-st ${x.status}`}>{x.status === 'run' ? <><span className="spin-dot" /> {ST().run}</> : ST()[x.status]}</span>
                  {x.status === 'wait' && x.after > Date.now() && <small className="muted"> {tx('nova tentativa daqui a pouco')}</small>}
                  <span className="ab-acts">
                    {!['used', 'skip'].includes(x.status) && deck.art?.[x.n] && <label className="chk small" title={tx('Em vez de gerar de novo, envia a arte atual desta carta e só a correção que escreveres no texto dela (ou no comum)')}><input type="checkbox" checked={!!x.edit} disabled={x.status === 'run'} onChange={e => dispatch({ t: 'edit', k, on: e.target.checked })} /> ✏️ {tx('corrigir a atual')}</label>}
                    {!['used', 'skip'].includes(x.status) && !x.edit && (S.mode === 'card' || S.mode === 'fullart' || (S.mode === 'art' && S.orig)) && <label className="chk small" title={tx('Gera esta carta sem anexar a imagem original: menos influência dela (útil quando o teu texto muda a personagem). O texto da carta continua no pedido.')}><input type="checkbox" checked={!!x.noOrig} disabled={x.status === 'run'} onChange={e => dispatch({ t: 'noOrig', k, on: e.target.checked })} /> {tx('sem a original')}</label>}
                    {started && gpt && !['used', 'skip'].includes(x.status) && <><button className="small" onClick={() => copy(x)}>📋 {tx('Pedido')}</button>
                      <label className="dbox-up small">⬆ {tx('Imagem')}<input type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; if (f) attach(k, f); e.target.value = '' }} /></label></>}
                    {started && x.status === 'used' && <button className="small" onClick={() => unuse(k)} title={tx('Volta a pôr a arte que a carta tinha antes e mostra outra vez os resultados para escolheres')}>↩ {tx('Desfazer')}</button>}
                    {started && !gpt && ['ok', 'err', 'skip', 'used'].includes(x.status) && <button className="small" onClick={() => dispatch({ t: 'again', k })}>↻ {tx('Outra vez')}</button>}
                    {(started ? ['wait', 'ok', 'err'] : ['wait']).includes(x.status) && <button className="link small" onClick={() => dispatch({ t: 'skip', k })} title={started ? undefined : tx('Fica fora deste lote (não se gera nem se paga)')}>{tx('Saltar')}</button>}
                    {!started && x.status === 'skip' && <button className="link small" onClick={() => dispatch({ t: 'unskip', k })}>{tx('voltar ao lote')}</button>}
                    {started && x.status === 'skip' && gpt && <button className="link small" onClick={() => dispatch({ t: 'again', k })}>{tx('voltar à fila')}</button>}
                  </span></div>
                {x.err && <small className="bad-t">{x.err}</small>}
                {!['used', 'skip'].includes(x.status) && (S.mode === 'card' || S.mode === 'fullart') && <div className="ab-alt">
                  <label className="chk small"><input type="checkbox" checked={!!x.alt} disabled={x.status === 'run'} onChange={e => dispatch({ t: 'alt', k, on: e.target.checked })} /> ✦ {tx('nome alternativo')}</label>
                  {x.alt && <input value={x.altName || ''} disabled={x.status === 'run'} onChange={e => dispatch({ t: 'alt', k, on: true, name: e.target.value })} placeholder={tx('a IA inventa (ou escreve um)')} />}
                </div>}
                {x.edit && !x.custom.trim() && !S.custom.trim() && !['used', 'skip'].includes(x.status) && <small className="bad-t">{tx('Escreve a correção a fazer na arte atual (ex.: dá-lhe uma capa vermelha).')}</small>}
                {!['used', 'skip'].includes(x.status) && <input className="ab-custom" value={x.custom} disabled={x.status === 'run'} onChange={e => dispatch({ t: 'custom', k, v: e.target.value })} placeholder={tx('texto só desta carta (substitui o comum)')} />}
                {x.results.length > 0 && x.status !== 'used' && <div className="ab-res">{x.results.map((r, i) => (
                  <figure key={i}><ZoomImg src={urlOf(r.blob)} /><figcaption><Dpi w={r.w} h={r.h} />
                    <button className="primary small" disabled={x.status === 'skip' || saving.has(k)} onClick={() => use(k, r)}>{tx('Usar')}</button></figcaption></figure>))}</div>}
                {x.status === 'used' && x.used && <ZoomImg className="ab-used" src={x.used} />}
              </div>
            </li>)
        })}</ul>
      </div>
    </div>, document.body)
}
