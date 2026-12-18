// Vista «Pilhas» do deck: cada grupo é uma coluna de cartas sobrepostas; de cada uma vê-se a faixa (arte, nome, custo).
// Clicar/tocar na faixa abre a ficha (act.open) sem editar; − / + na ponta da faixa mudam a quantidade.
import { img, pidOf } from './data.js'
import { Mana, CatHead } from './ui.jsx'
import { pressPeek } from './deckview.js'
import { tx } from './i18n.js'
import './stacks.css'

export function StackCol({ label, cards, zone, deck, act, fold, fk, bad, sel, toggle, extra, moves = [] }) {
  const shut = fold.shut(fk)
  return (
    <section className="st-col cat">
      <CatHead label={label} cards={cards} shut={shut} onToggle={() => fold.toggle(fk)}>{extra}</CatHead>
      {!shut && <ul className="st-pile">{[...cards].sort((a, b) => a[0].cmc - b[0].cmc || a[0].n.localeCompare(b[0].n)).map(([c, q]) => {
        const pid = pidOf(deck, c.n), bd = bad?.has(c.n)
        return (
          <li key={c.i} className={`st-card${sel?.has(c.n) ? ' picked' : ''}`} data-card={c.n} {...(bd ? { 'data-bad': '', title: bad.get(c.n) } : {})}>
            <button className="st-strip" onClick={() => (sel ? toggle(c.n) : act.open(c))} title={c.n} {...(sel ? {} : pressPeek(c, pid))}
              style={{ backgroundImage: `url("${img(c, 'art_crop', false, pid)}")` }}>
              <span className="st-name">{q > 1 && <b>{q}×</b>} {c.n}</span><Mana cost={c.mc} />
            </button>
            <span className="st-qty">
              <button onClick={() => act.remove(c, zone, 1)} aria-label={tx('Menos uma')}>−</button>
              <button onClick={() => act.add(c, zone, 1)} aria-label={tx('Mais uma')}>+</button>
              {moves.length > 0 && <select className="st-mv" value="" aria-label={tx('Mover {card}', { card: c.n })} onChange={e => e.target.value && act.move(c, zone, e.target.value)}><option value="">⋯</option>{moves.map(([z, l]) => <option key={z} value={z}>{l}</option>)}</select>}
            </span>
          </li>
        )
      })}</ul>}
    </section>
  )
}
