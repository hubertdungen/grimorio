// 🃏 Tokens do deck: as fichas que as cartas do deck (comandante incluído) criam, com pré-visualização e uma arte guardada
// por ficha e por deck (deck.tokenArt). Só muda a imagem: as regras e o texto da ficha ficam como estão.
import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { img } from './data.js'
import { deckTokens, tokenKey, tokenPrints, onTokens, tokensVer } from './tokens.js'
import { useBackClose } from './backnav.js'
import { tx } from './i18n.js'

const short = n => String(n || '').split(' // ')[0]
const artOf = (deck, c) => deck.tokenArt?.[tokenKey(c)] || null  // id de uma impressão da ficha ou imagem própria (https / arts/)
const srcOf = (c, pid, size = 'normal') => img(c, size, false, pid || null)

function Row({ c, from, deck, act, cmd }) {
  const saved = artOf(deck, c), [open, setOpen] = useState(false), [pick, setPick] = useState(null), [link, setLink] = useState(''), [err, setErr] = useState('')
  const shown = pick ?? saved, dirty = pick != null && pick !== saved
  const up = async f => {
    setErr('')
    try { const r = await fetch('/api/arts', { method: 'POST', headers: { 'Content-Type': f.type }, body: f }), j = await r.json(); if (!r.ok) throw new Error(j.erro); setPick(j.url) } catch (e) { setErr(e.message) }
  }
  const save = v => { act.setTokenArt(tokenKey(c), v); setPick(null); setOpen(false) }
  return (
    <li className="dtk-row">
      <img className="dtk-img" src={srcOf(c, shown)} alt={short(c.n)} loading="lazy" />
      <div className="dtk-info">
        <b>{short(c.n)}</b> <small className="muted">{[c.pt, c.t.replace(/^Token /, '').split(' — ')[0]].filter(Boolean).join(' · ')}</small>
        <small className="muted dtk-from">{tx('de {c}', { c: from.map(n => (cmd.includes(n) ? `♛ ${short(n)}` : short(n))).join(', ') })}</small>
        {saved && !dirty && <small className="dtk-own">✓ {tx('arte guardada neste deck')}</small>}
        <span className="row-btns">
          <button className="small" onClick={() => { setOpen(o => !o); setPick(null) }} aria-expanded={open}>🎨 {tx('Arte')}</button>
          {saved && <button className="small" onClick={() => save(null)}>{tx('Repor a predefinida')}</button>}
        </span>
        {open && <div className="dtk-edit">
          <div className="dtk-prints">{tokenPrints(c).map(p => <button key={p.id} type="button" className={`alter-thumb${(pick ?? saved ?? c.id) === p.id ? ' on' : ''}`} onClick={() => setPick(p.id)} aria-label={tx('Impressão {id}', { id: p.id.slice(0, 4) })}><img src={srcOf(p, null, 'small')} alt="" loading="lazy" /></button>)}</div>
          <label className="small">{tx('Imagem própria (link)')} <input type="url" value={link} onChange={e => setLink(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && /^https:\/\//.test(link.trim())) setPick(link.trim()) }} placeholder="https://…" /></label>
          <span className="row-btns">
            {/^https:\/\//.test(link.trim()) && <button className="small" onClick={() => setPick(link.trim())}>{tx('Pré-visualizar link')}</button>}
            <label className="btn small">{tx('Carregar imagem')} <input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) up(f); e.target.value = '' }} /></label>
            <button className="primary small" disabled={!dirty} onClick={() => save(pick)}>{tx('Guardar neste deck')}</button>
          </span>
          {err && <small className="bad-t">{err}</small>}
        </div>}
      </div>
    </li>
  )
}

function DeckTokens({ deck, act, onClose }) {
  useBackClose(true, onClose)
  useSyncExternalStore(onTokens, tokensVer)  // o índice de fichas chega depois do primeiro desenho
  const cmd = deck.commanders || []
  const list = deckTokens([...cmd, ...Object.keys(deck.main || {}), ...Object.keys(deck.side || {})])
  return createPortal(
    <div className="modal-bg" onClick={onClose}>
      <div className="modal dtk" role="dialog" aria-label={tx('Tokens do deck')} onClick={e => e.stopPropagation()}>
        <header className="dtk-h"><h3>🃏 {tx('Tokens do deck')} <span className="muted small">{list.length}</span></h3><button className="small" onClick={onClose} aria-label={tx('Fechar')}>✕</button></header>
        <p className="muted small">{tx('As fichas que as cartas do deck criam (o comandante incluído). A arte escolhida fica guardada neste deck; as regras da ficha não mudam.')}</p>
        {!tokensVer() ? <p className="muted">{tx('A carregar…')}</p> : list.length ? <ul className="dtk-list">{list.map(({ c, from }) => <Row key={c.id} {...{ c, from, deck, act, cmd }} />)}</ul> : <p className="muted">{tx('Nenhuma carta do deck cria tokens.')}</p>}
      </div>
    </div>,
    document.body
  )
}

export function TokensBtn({ deck, act, className = '' }) {
  const [open, setOpen] = useState(false)
  return <>
    <button className={className} onClick={() => setOpen(true)} title={tx('As fichas que as cartas do deck criam, com pré-visualização e arte própria por ficha')}>🃏 {tx('Tokens')}</button>
    {open && <DeckTokens deck={deck} act={act} onClose={() => setOpen(false)} />}
  </>
}
