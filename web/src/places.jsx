// O lugar de cada jogador no fim de um jogo: uma pedra com o número romano cai na mesa dele (do último para o 1.º, que
// bate mais forte), com o som da pancada. Réplica dos bots (Board.jsx) e Forge Play.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { play } from './sfx.js'
import { ord, LANG } from './i18n.js'

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI']
const WL = { pt: ['V', 'P'], en: ['W', 'L'], es: ['V', 'D'], de: ['S', 'N'], zh: ['胜', '负'] }[LANG] || ['W', 'L']  // venceu / perdeu
// a dois (ou duas equipas) não há 1.º e 2.º: há quem venceu e quem perdeu
export const duel = places => Math.max(...Object.values(places)) <= 2
export const mark = (n, two) => (two ? WL[n - 1] : ROMAN[n])
// {lado: lugar} de um jogo acabado com vencedor; null = sem lugares a mostrar (empate, interrompido)
export function placesOf({ winner, places, teams }, sides) {
  if (!winner || !sides.includes(winner)) return null
  if (teams) return Object.fromEntries(sides.map(k => [k, teams[k] === teams[winner] ? 1 : 2]))
  if (sides.length > 2 && places?.length !== sides.length) return Object.fromEntries([[winner, 1]])
  const o = sides.length > 2 ? places : [winner, ...sides.filter(k => k !== winner)]
  return Object.fromEntries(o.map((k, j) => [k, j + 1]))
}

const STEP = 520, FALL = 430  // ms entre pedras; tempo da queda até bater
const CRACKS = ['M100 100 L58 62 L49 30', 'M100 100 L150 70 L176 74', 'M100 100 L74 146 L80 180', 'M100 100 L142 138 L150 176']
export function PlaceStones({ places, quiet }) {  // dentro de um elemento posicionado que tem os .bside.p-<lado>
  const ref = useRef(null), [at, setAt] = useState(null), key = JSON.stringify(places)
  useLayoutEffect(() => {
    const host = ref.current?.parentElement
    if (!host) return
    const fit = () => {
      const h = host.getBoundingClientRect(), sc = h.width / (host.offsetWidth || h.width) || 1, out = []
      for (const [k, n] of Object.entries(JSON.parse(key))) {
        const el = host.querySelector(`.bside.p-${k}`), r = el?.getBoundingClientRect()
        // fora do quadro do fim, que fica ao centro: as mesas de cima um pouco acima do meio, as de baixo à direita
        const dn = el?.classList.contains('bottom')
        if (r?.width) out.push({ k, n, x: (r.left + r.width * (dn && r.width > h.width * 0.6 ? 0.8 : 0.5) - h.left) / sc, y: (r.top + r.height * (dn ? 0.55 : 0.36) - h.top) / sc, w: Math.max(58, Math.min(210, Math.min(r.height * 0.62, r.width * 0.42) / sc)) })
      }
      setAt(out.sort((a, b) => b.n - a.n))
    }
    fit()
    const ro = new ResizeObserver(fit); ro.observe(host)
    return () => ro.disconnect()
  }, [key])
  // a pancada de cada pedra: o som e a mesa a tremer (uma vez, ao acabar o jogo)
  useEffect(() => {
    const host = ref.current?.parentElement
    if (!host || quiet) return
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, order = [...new Set(Object.values(JSON.parse(key)))].sort((a, b) => b - a)
    const ts = Object.entries(JSON.parse(key)).map(([k, n]) => setTimeout(() => {
      const el = host.querySelector(`.bside.p-${k}`)
      if (!el?.getBoundingClientRect().width) return
      play('slab', { side: k, amount: n })
      const d = n === 1 ? 9 : 5
      if (!calm) el.animate?.([0, 1, -0.7, 0.45, -0.25, 0].map(q => ({ translate: `${q * d * 0.4}px ${q * d}px` })), { duration: n === 1 ? 420 : 300, easing: 'ease-out' })
    }, order.indexOf(n) * STEP + FALL))
    return () => ts.forEach(clearTimeout)
  }, [key, quiet])
  const order = [...new Set((at || []).map(x => x.n))], two = duel(places)
  return (
    <div className="pstones" ref={ref} role="img" aria-label={(at || []).map(x => ord(x.n)).join(' ')}>
      {at?.map(x => (
        <div key={x.k} className={`pstone ${two ? (x.n === 1 ? 'win' : 'lose') : `n${Math.min(x.n, 4)}`}`} style={{ left: x.x, top: x.y, width: x.w, '--d': quiet ? '0ms' : `${order.indexOf(x.n) * STEP}ms` }}>
          <i className="ps-dust" />
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <defs><filter id="ps-rock" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="4" seed="7" result="n" />
              <feDiffuseLighting in="n" surfaceScale="5" diffuseConstant="1.15" lightingColor="#fff" result="l"><feDistantLight azimuth="235" elevation="52" /></feDiffuseLighting>
              <feComposite in="l" in2="SourceGraphic" operator="in" result="m" /><feBlend in="SourceGraphic" in2="m" mode="multiply" /></filter></defs>
            <path className="ps-side" d="M24 46 L62 22 L142 18 L184 44 L192 152 L162 190 L72 194 L16 164 Z" transform="translate(0 7)" />
            <path className="ps-face" filter="url(#ps-rock)" d="M24 46 L62 22 L142 18 L184 44 L192 152 L162 190 L72 194 L16 164 Z" />
            <path className="ps-rim" d="M34 52 L66 32 L138 28 L175 51 L182 147 L157 180 L76 184 L26 158 Z" />
            {CRACKS.slice(0, (x.n === 1) !== two ? 4 : 2).map(d => <path key={d} className="ps-crack" d={d} />)}
            {two && <path className="ps-sym" d={x.n === 1 ? 'M84 42 H116 V56 A16 16 0 0 1 84 56 Z M84 46 H74 C74 58 80 62 86 62 M116 46 H126 C126 58 120 62 114 62 M100 72 V80 M88 82 H112' : 'M84 46 L116 78 M116 46 L84 78'} />}
            {['ps-lo', 'ps-n'].map(c => <text key={c} x="100" y={two ? 172 : 142} style={two ? { fontSize: 98 } : undefined} textLength={!two && x.n === 3 ? 108 : undefined} lengthAdjust="spacingAndGlyphs" className={c} {...(c === 'ps-lo' && { dx: 2, dy: 3 })}>{mark(x.n, two)}</text>)}
          </svg>
        </div>))}
    </div>
  )
}
