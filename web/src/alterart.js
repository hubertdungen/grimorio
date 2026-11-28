// Alter art (🎨 Arte › ✨ Criar alter art): o pedido ao modelo de imagem (em inglês, que os modelos entendem melhor) a partir
// do texto da carta, a caixa da ilustração de cada moldura e a composição final (a arte nova entra só na caixa da moldura
// original: o título, o custo, o tipo e o texto ficam intactos, mesmo que o modelo os tenha estragado).
// As funções de canvas (prepareEdit, composite) só correm no browser; o resto é verificado no selfcheck.mjs.

export const CARD_W = 745, CARD_H = 1040  // o png da Scryfall (63×88 mm a 300 dpi)
// caixa da ilustração [x, y, w, h] em frações da carta, medida nos png da Scryfall de cada moldura
export const ART_BOX = { 2015: [0.080, 0.112, 0.840, 0.443], 2003: [0.085, 0.113, 0.830, 0.443], 1997: [0.095, 0.095, 0.810, 0.435], 1993: [0.115, 0.100, 0.770, 0.408] }
const LAYOUTS = new Set(['normal', 'transform', 'modal_dfc', 'adventure', 'meld', 'leveler', 'prototype'])

// pr = a impressão da Scryfall (frame, border_color, full_art, frame_effects, layout) ou null (sem rede: moldura moderna).
// null = sem caixa conhecida (sem margem, arte completa, showcase, planeswalker, saga…): só o modo «arte completa».
export function artBox(c, pr) {
  if (/\b(Planeswalker|Saga|Battle|Class|Case|Plane|Phenomenon|Scheme)\b/.test(c.t || '')) return null
  if (!pr) return (c.t || '').includes(' // ') && !c.df ? null : ART_BOX[2015]
  if (pr.border_color === 'borderless' || pr.full_art || pr.textless || !LAYOUTS.has(pr.layout || 'normal')) return null
  if ((pr.frame_effects || []).some(f => /extendedart|showcase|etched|fullart|textless/.test(f))) return null
  return ART_BOX[pr.frame] || null
}

const COLORS = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' }
const one = s => String(s || '').replace(/\s*\n+\s*/g, ' ').trim()

// O pedido base, editável no diálogo: tudo o que a carta diz, sem o nome do artista (nada de «no estilo de» automático).
// cartas com várias partes (Scryfall layout + card_faces): divididas (Wear // Tear), aftermath, flip (Kamigawa) e aventura
// redesenham-se com as partes todas, cada uma com o seu nome/custo/tipo/texto; as de duas faces (transform, MDFC) só a frente
const MULTI = new Set(['split', 'aftermath', 'flip', 'adventure'])
const FRONT = new Set(['transform', 'modal_dfc', 'reversible_card', 'meld'])
export const layoutOf = pr => (pr?.card_faces?.length > 1 && MULTI.has(pr.layout) ? pr.layout : '')
const facePart = f => [f.mana_cost && `mana cost ${f.mana_cost}`, f.type_line, f.oracle_text && `rules text: ${one(f.oracle_text)}`, (f.power || f.loyalty) && `${f.power ? `power/toughness ${f.power}/${f.toughness}` : `loyalty ${f.loyalty}`}`].filter(Boolean).join('; ')
const faceCols = f => [...new Set((String(f.mana_cost || '').match(/[WUBRG]/g) || []).map(k => COLORS[k]))]

export function basePrompt(c, pr) {
  const lay = layoutOf(pr)
  if (lay) {  // as partes uma a uma; as linhas iguais em todas (o lembrete do Fuse) uma vez só
    const fs = pr.card_faces, lines = fs.map(f => String(f.oracle_text || '').split('\n').map(x => x.trim()).filter(Boolean))
    const shared = lines[0].filter(l => lines.every(ls => ls.includes(l)))
    const parts = fs.map((f, i) => {
      const own = lines[i].filter(l => !shared.includes(l)).join(' '), cols = faceCols(f)
      return `Part ${i + 1} "${f.name}": ${facePart({ ...f, oracle_text: own })}${cols.length ? ` (palette leaning ${cols.join(' and ')})` : ''}.`
    })
    const kind = { split: 'a SPLIT card (two half-cards side by side, read with the card turned sideways: Part 1 on the left, Part 2 on the right)', aftermath: 'an AFTERMATH card (the first spell on the top half, upright; the second spell on the bottom half, turned sideways)', flip: 'a FLIP card (one illustration in the middle; the first side\'s name, mana cost, type and text at the top, upright; the flipped side\'s name, type, text and power/toughness at the bottom, printed upside down)', adventure: 'an ADVENTURE card (the main card\'s frame, with the Adventure spell — its own name, mana cost, type and text — in a small panel on the left half of the text box)' }[lay]
    return [`Original illustration${lay === 'split' || lay === 'aftermath' ? 's' : ''} for a fantasy trading card named "${c.n}". It is ${kind}.`, ...parts,
      shared.length ? `Shared text, written only once: ${shared.join(' ')}` : '', pr?.set_name ? `Set: ${pr.set_name}.` : '',
      `Show what each part is about as a detailed, dramatic painted fantasy scene${lay === 'split' || lay === 'aftermath' ? ' (one illustration per half)' : ''}, with clear lighting.`].filter(Boolean).join('\n')
  }
  if (FRONT.has(pr?.layout) && pr?.card_faces?.length > 1) {  // duas faces: só a da frente
    const f = pr.card_faces[0], cols = faceCols(f).length ? faceCols(f) : [...(c.co || '')].map(k => COLORS[k]).filter(Boolean), flavor = one(f.flavor_text)
    return [`Original illustration for the FRONT face of a double-faced fantasy trading card; this face is named "${f.name}".`, `${facePart(f)}.${flavor ? ` Flavor text: "${flavor}"` : ''}${pr.set_name ? ` Set: ${pr.set_name}.` : ''}`,
      `Show what this face is about as a detailed, dramatic painted fantasy scene with a strong focal point and clear lighting${cols.length ? `, with a palette that leans ${cols.join(' and ')}` : ''}.`].join('\n')
  }
  const faces = pr?.card_faces?.[0]
  const flavor = one(pr?.flavor_text || faces?.flavor_text)
  const cols = [...(c.co || '')].map(k => COLORS[k]).filter(Boolean)
  const bits = [
    c.mc && `Mana cost: ${c.mc}.`, c.t && `Type: ${one(c.t)}.`, c.pt && `${/Creature|Vehicle/.test(c.t) ? 'Power/toughness' : 'Loyalty/defense'}: ${c.pt}.`,
    c.o && `Rules text: ${one(c.o)}`, flavor && `Flavor text: "${flavor}"`, pr?.set_name && `Set: ${pr.set_name}.`,
  ].filter(Boolean)
  return [`Original illustration for a fantasy trading card named "${c.n}".`, bits.join(' '),
    `Show what the card is about (its name, type and text) as a detailed, dramatic painted fantasy scene with a strong focal point and clear lighting${cols.length ? `, with a palette that leans ${cols.join(' and ')}` : ''}.`].join('\n')
}

// Pedido «neutro» para quando o fornecedor recusa por segurança: os filtros de imagem barram personagens e marcas com
// direitos (Marneus Calgar, Warhammer 40k, Astartes…). Sai o nome da carta (fica «the hero»), a linha da edição e as
// palavras de todos os universos (build/franchises.json); o resto do pedido (o que a carta faz, cores, modo) fica.
export function neutralPrompt(text, c, words = []) {
  let t = String(text || '')
  const names = [...new Set([c?.n, c?.n?.split(' // ')[0], c?.n?.split(',')[0]].filter(x => x && x.length >= 3))].sort((a, b) => b.length - a.length)
  for (const n of names) t = t.split(n).join('the hero')
  t = t.replace(/\bSet: [^.\n]*\.?/g, '').replace(/\b40,?000\b|\b40k\b/gi, '')
  for (const w of [...new Set(words)].filter(w => w.length >= 4).sort((a, b) => b.length - a.length))
    t = t.replace(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '')
  return t.replace(/[ \t]{2,}/g, ' ').replace(/ ([,.;:])/g, '$1').trim()
}

// O pedido final: base + toque pessoal + instruções do modo e das imagens anexadas (pela ordem em que vão).
// mode: 'frame' (arte nova na moldura) | 'art' (só a ilustração); masked: o fornecedor recebe máscara (OpenAI, local);
// aspect: 'card' | 'box' (modo arte); refs: quantas referências de estilo; orig: a arte original vai como referência.
// as cartas inteiras saíam com o título e a mana colados à borda de cima (corte na impressão): margem de segurança
const SAFE = 'Leave a safe margin like a real printed card: the title bar, the mana cost, the type line, the text box and every symbol stay well inside the image, at least 5% of the height away from the top and bottom edges (the top edge above all: the title bar must not touch it) and 5% of the width from the sides; nothing important touches or is cut by the edges.'
// nome alternativo (Universes Beyond): a IA esquecia muitas vezes o nome original por baixo, por isso é um requisito explícito
const altLine = (altName, name, keepOrig, multi = false) => {
  if (multi) {
    const nm = altName.trim() ? `inspired by "${altName.trim()}"` : 'that fits its new art (2-4 words)'
    return `Give EACH part of the card its own alternate name like the Universes Beyond cards, a new evocative name ${nm}, in that part's title position${keepOrig ? ", with that part's original name directly beneath it in small, plain, minimalist letters (REQUIRED, spelled exactly)" : ', replacing its original name'}.`
  }
  const nm = altName.trim() ? `"${altName.trim()}"` : 'a new, evocative alternate name you invent that fits the new art (2-4 words)'
  return keepOrig
    ? `Give the card an alternate name like the Universes Beyond / Godzilla Series cards. REQUIRED, two lines of title text: line 1 is ${nm} in the usual title lettering; line 2, directly beneath it, is the original card name "${name}" in small, plain, minimalist letters (about half the size). Both lines must be present and spelled exactly.`
    : `Give the card an alternate name: the title shows only ${nm} in the usual title lettering, replacing the original name.`
}
export function finalPrompt({ base, custom, mode, masked, aspect = 'card', refs = 0, orig = false, frame = '', font = '', altName = '', autoAlt = false, name = '', fromAlter = false, refColors = false, altKeepOrig = true, noCard = false, layout = '' }) {
  if (mode === 'edit') {  // ✏️ corrigir a imagem própria: só a correção pedida, o resto igual
    return [`Edit the attached image (a custom trading card illustration). Make ONLY this change: ${String(custom || '').trim()}.`,
      'Keep everything else exactly as it is: the composition, pose, character, style, colours, lighting, frame, title, all text and symbols. Return the whole image at the same aspect ratio.',
      'The card sits between plain black padding bars at the top and the bottom: keep the card exactly where it is and at the same size (the title bar must stay fully inside it, not cut), and leave the bars plain black.'].join('\n\n')
  }
  const out = [String(base || '').trim()]
  // a direção do utilizador manda: «homem» numa carta de uma personagem feminina saía sempre mulher (a arte original
  // anexada e o nome pesavam mais); quando muda quem aparece, segue-se o utilizador e ignora-se a original nisso
  if (custom?.trim()) out.push(`Personal direction from the user: ${custom.trim()}\nThis direction has priority on the points it covers, over the attached original card art and the card's name: if it changes who or what is depicted (gender, age, species, ethnicity, era, outfit), follow it on that point. Everything it does not change (the scene, the characters, the composition) stays close to the original illustration.`)
  const att = [], multi = !!layout
  const keepLay = multi ? {
    split: 'Draw it LANDSCAPE (3:2, wider than tall), the way a split card is read when turned sideways: two half-cards side by side, Part 1 on the LEFT half and Part 2 on the RIGHT half, each upright with its own illustration, name, mana cost, type line and text box; shared text (such as Fuse) appears once, in a slim strip across the bottom of both halves. Ignore the portrait size mentioned elsewhere.',
    aftermath: 'Keep the AFTERMATH layout of the original: the first spell upright on the top half, the second spell turned sideways on the bottom half, each with its own illustration, name, mana cost, type line and text.',
    flip: 'Keep the FLIP layout of the original: one illustration in the middle; at the top, upright, the first side\'s name, mana cost, type line and text; at the bottom, printed UPSIDE DOWN (rotated 180°), the flipped side\'s name, type line, text and power/toughness.',
    adventure: 'Keep the ADVENTURE layout of the original: the main card\'s title, mana cost, type line, text and power/toughness as usual, and the Adventure spell (its own name, mana cost, type line and text) in a small storybook-style panel on the left half of the text box.',
  }[layout] : ''
  if (mode === 'fullart') {  // ⚡ full-art: a «Carta inteira» já pedida como full-art; a carta original só inspira
    if (!noCard) att.push(fromAlter ? 'an earlier custom version of this card (inspiration for the subject, the character details and the exact wording; do not copy its frame or layout)' : 'the original card (keep its scene, characters and composition recognisable, re-painted as full art, and its exact wording; do not copy its frame or layout)')
    out.push(['Redesign the WHOLE trading card as a FULL-ART (borderless) version, portrait 2:3: a new illustration of the same subject that fills the entire card edge to edge, with no frame and no borders.', keepLay,
      'The title bar, the mana cost, the type line, the rules text box and the power/toughness sit on top of the art as slim, semi-transparent overlays, like official full-art and borderless cards, so the art shows around and behind them.',
      ...(altName.trim() || autoAlt
        ? [altLine(altName, name, altKeepOrig, multi),
          'Keep every other word exactly as on the original card and spell it correctly: the mana cost, the type line, the rules text and the power/toughness, in the usual positions.']
        : ['Keep every word exactly as on the original card and spell it correctly: the title, the mana cost, the type line, the rules text and the power/toughness, in the usual positions.']),
      `Lettering style: ${font.trim() || 'clear, readable fantasy lettering'}.`, SAFE].join(' '))
  } else if (mode === 'card') {  // carta inteira: ilustração, moldura e letra novas; o texto da carta tem de ficar certo
    if (!noCard) att.push(fromAlter ? 'an earlier custom version of this card (reference for the subject, the character details and its exact wording)' : 'the original card (reference for its exact wording and layout, and for the subject: keep the scene, the characters and the composition of its illustration recognisable, re-painted in the new style)')
    out.push(['Redesign the WHOLE trading card: a new original illustration, a new frame and new lettering, portrait 2:3 card proportions.', keepLay,
      ...(altName.trim() || autoAlt
        ? [altLine(altName, name, altKeepOrig, multi),
          'Keep every other word exactly as on the original card and spell it correctly: the mana cost, the type line, the rules text and the power/toughness, in the usual card positions.']
        : ['Keep every word exactly as on the original card and spell it correctly: the title, the mana cost, the type line, the rules text and the power/toughness, in the usual card positions.']),
      `Frame style: ${frame.trim() || 'a fresh, ornate fantasy frame that fits the art'}.`, `Lettering style: ${font.trim() || 'clear, readable fantasy lettering'}.`, 'The whole frame is visible on all four sides.', SAFE].join(' '))
  } else if (mode === 'frame') {
    att.push('the card to edit')
    out.push(masked
      ? 'Paint brand-new original artwork only inside the masked (transparent) area, which is the illustration box of the card. Keep the frame, title, mana symbols, type line, text box and borders exactly as they are.'
      : 'Replace only the illustration inside the art box of the attached card with brand-new original artwork. Keep the frame, title, mana symbols, type line, rules text, borders, layout and aspect ratio exactly the same, and return the whole card.')
  } else {
    if (orig) att.push('the original card art (a reference for the subject only: make a new, original composition, do not copy it)')
    out.push(`Create only the illustration, ${aspect === 'box' ? 'landscape, about 4:3' : 'portrait 2:3, filling the whole image'}: no card frame, no border, no text, no letters, no logos, no watermark, no signature.`)
  }
  // as cores da referência passavam para todas as cartas (uma vermelha deixava tudo avermelhado): por omissão só o estilo
  const refUse = refColors ? 'use it only for style, palette and mood' : "use it only for the art style (rendering, brushwork, lighting technique, level of detail); do NOT take its colours: keep this card's own colour palette"
  for (let k = 0; k < refs; k++) att.push(`a style reference (${refUse}; do not copy its subject, composition or any text)`)
  if (att.length > 1 || (att.length === 1 && mode !== 'frame')) out.push(`Attached images, in order: ${att.map((a, k) => `${k + 1}) ${a}`).join('; ')}.`)
  out.push('It must be an original work.')
  return out.join('\n\n')
}

// preço indicativo: cost = {low, medium, high} em USD por imagem (GET /api/ia/image)
export const costOf = (cost, quality, n) => (cost ? (cost[quality] ?? Object.values(cost)[0] ?? 0) * n : 0)
// 63 mm de largura: pixels → pontos por polegada na impressão (300 dpi = 744 px)
export const dpiOf = w => Math.round(w / (63 / 25.4))

// Onde fica a carta dentro da imagem que o modelo devolve. geo = {W, H, rect} da imagem enviada (null: veio à parte,
// p. ex. do ChatGPT). Mesma proporção: escala direta; proporção diferente: corta ao centro na proporção da carta.
export function mapRect(ow, oh, geo, aspect = CARD_W / CARD_H) {
  if (geo && Math.abs(ow / oh - geo.W / geo.H) < 0.03) {
    const s = ow / geo.W
    return { x: geo.rect.x * s, y: geo.rect.y * s, w: geo.rect.w * s, h: geo.rect.h * s }
  }
  return ow / oh > aspect ? { x: (ow - oh * aspect) / 2, y: 0, w: oh * aspect, h: oh } : { x: 0, y: (oh - ow / aspect) / 2, w: ow, h: ow / aspect }
}

// --- browser ---
const canvas = (w, h) => { const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h); return cv }
export const toDataURL = cv => cv.toDataURL('image/png')

// ✏️ corrigir: a imagem própria (proporção de carta, 63×88) ia tal como era para um pedido 2:3, a IA esticava-a e o corte
// de volta à carta comia o título e a margem de cima. Agora vai já em 2:3, com barras pretas em cima e em baixo, e no
// regresso corta-se exatamente a zona da carta (geo, como na moldura original)
export async function padForEdit(src) {
  const bm = await bitmap(src), s = Math.min(1, 1024 / Math.max(bm.width, bm.height))
  const w = Math.round(bm.width * s), h = Math.round(bm.height * s)
  const W = Math.max(w, Math.round((h * 2) / 3)), H = Math.max(h, Math.round((W * 3) / 2))
  const cv = canvas(W, H), g = cv.getContext('2d'), x = Math.round((W - w) / 2), y = Math.round((H - h) / 2)
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
  g.drawImage(bm, x, y, w, h)
  return { image: toDataURL(cv), geo: { W, H, rect: { x, y, w, h } } }
}
// cartas divididas: pede-se a carta deitada (3:2, texto direito, que os modelos fazem bem) e roda-se 90° para a esquerda
// para ficar em pé como as verdadeiras (a metade da esquerda vai para baixo, a faixa de baixo, o Fuse, para a direita)
export const sideways = layout => layout === 'split'
export function rotCCW(src) {
  const cv = canvas(src.height, src.width), g = cv.getContext('2d')
  g.translate(0, cv.height); g.rotate(-Math.PI / 2); g.drawImage(src, 0, 0)
  return cv
}
export function cropTo(out, geo) {
  const r = mapRect(out.width, out.height, geo), s = Math.max(1, CARD_W / r.w), cv = canvas(r.w * s, r.h * s)
  cv.getContext('2d').drawImage(out, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height)
  return cv
}
export async function bitmap(src) {
  const b = src instanceof Blob ? src : await (await fetch(src)).blob()
  return createImageBitmap(b)
}
// imagem de referência: no máximo 1024 px, em png
export async function refURL(src) {
  const bm = await bitmap(src), s = Math.min(1, 1024 / Math.max(bm.width, bm.height))
  const cv = canvas(bm.width * s, bm.height * s)
  cv.getContext('2d').drawImage(bm, 0, 0, cv.width, cv.height)
  return toDataURL(cv)
}

// A carta num quadro 1024×1536 (o tamanho de retrato dos modelos) e a máscara da caixa da arte no formato de cada um:
// 'openai' = opaca com a caixa transparente; 'a1111' = preta com a caixa branca; 'comfy' = a própria carta com a caixa
// transparente (o LoadImage tira a máscara do alfa).
export function prepareEdit(card, box, kind) {
  const W = 1024, H = 1536, w = W, h = Math.round((W * card.height) / card.width), rect = { x: 0, y: Math.round((H - h) / 2), w, h }
  const [bx, by, bw, bh] = box, hole = [rect.x + bx * w, rect.y + by * h, bw * w, bh * h]
  const img = canvas(W, H), g = img.getContext('2d')
  g.fillStyle = '#202020'; g.fillRect(0, 0, W, H)
  g.drawImage(card, rect.x, rect.y, w, h)
  if (kind === 'comfy') { g.clearRect(...hole); return { image: toDataURL(img), mask: null, geo: { W, H, rect } } }
  const m = canvas(W, H), mg = m.getContext('2d')
  mg.fillStyle = '#000'; mg.fillRect(0, 0, W, H)
  if (kind === 'a1111') { mg.fillStyle = '#fff'; mg.fillRect(...hole) } else mg.clearRect(...hole)
  return { image: toDataURL(img), mask: toDataURL(m), geo: { W, H, rect } }
}

// Imagem final a guardar. mode 'frame' ou 'art' + aspect 'box': a arte do resultado entra na caixa da carta original;
// 'art' + 'card': o resultado cortado à proporção da carta. Devolve um canvas (≥ 745 px de largura, no máximo 2×).
export function composite(card, out, { mode, aspect, box, geo }) {
  if (mode === 'art' && aspect === 'card') {
    const r = mapRect(out.width, out.height, null), s = Math.max(1, CARD_W / r.w)
    const cv = canvas(r.w * s, r.h * s)
    cv.getContext('2d').drawImage(out, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height)
    return cv
  }
  const [bx, by, bw, bh] = box
  let src  // a caixa da arte dentro do resultado
  if (mode === 'frame') { const r = mapRect(out.width, out.height, geo); src = [r.x + bx * r.w, r.y + by * r.h, bw * r.w, bh * r.h] } else {
    const a = (bw * CARD_W) / (bh * CARD_H), r = mapRect(out.width, out.height, null, a); src = [r.x, r.y, r.w, r.h]
  }
  const FW = Math.min(2 * CARD_W, Math.max(CARD_W, src[2] / bw)), FH = (FW * card.height) / card.width
  const cv = canvas(FW, FH), g = cv.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(card, 0, 0, cv.width, cv.height)
  g.drawImage(out, ...src, bx * cv.width, by * cv.height, bw * cv.width, bh * cv.height)
  return cv
}

// WebP abaixo dos 6 MB que o servidor aceita (POST /api/arts); sem WebP (Safari antigo), JPEG
export async function toBlob(cv) {
  const enc = (t, q) => new Promise(res => cv.toBlob(res, t, q))
  for (const q of [0.92, 0.85, 0.75, 0.6]) {
    const b = await enc('image/webp', q)
    if (b?.type !== 'image/webp') break
    if (b.size < 5.8e6) return b
  }
  return enc('image/jpeg', 0.82)
}

// alter arts já guardadas, por carta (neste aparelho): aparecem na escolha da arte e como referência de estilo
const HK = 'grimorio.alters'
export function alterHistory(name) {
  try { const h = JSON.parse(localStorage.getItem(HK) || '{}'); return name ? h[name] || [] : Object.values(h).flat() } catch { return [] }
}
export function rememberAlter(name, url, recipe) {
  try {
    const h = JSON.parse(localStorage.getItem(HK) || '{}')
    h[name] = [url, ...(h[name] || []).filter(u => u !== url)].slice(0, 12)
    localStorage.setItem(HK, JSON.stringify(h))
    if (recipe) { const r = JSON.parse(localStorage.getItem(RK) || '{}'); r[url] = recipe; localStorage.setItem(RK, JSON.stringify(r)) }
  } catch { /* sem armazenamento */ }
}
// a «receita» de uma alter art (o texto de personalizar, a moldura, a letra e o modo com que foi feita), para colar o
// mesmo estilo noutra carta: deste aparelho ou guardada no deck (deck.artRecipe, viaja com o deck)
const RK = 'grimorio.alter.recipes'
export const pickRecipe = ({ custom, frame, font, mode, altName }) => ({ ...(custom?.trim() ? { custom: custom.trim() } : {}), ...(frame?.trim() ? { frame: frame.trim() } : {}), ...(font?.trim() ? { font: font.trim() } : {}), ...(mode ? { mode } : {}), ...(altName?.trim() ? { altName: altName.trim() } : {}) })
export function recipeOf(url, decks = []) {
  for (const d of decks) if (d?.artRecipe?.[url]) return d.artRecipe[url]
  try { return JSON.parse(localStorage.getItem(RK) || '{}')[url] || null } catch { return null }
}

export function selfcheck(assert) {
  const elf = { n: 'Llanowar Elves', mc: '{G}', t: 'Creature — Elf Druid', o: '{T}: Add {G}.', pt: '1/1', co: 'G' }
  const pr = { frame: '2015', border_color: 'black', layout: 'normal', flavor_text: 'As patient and generous as life.', artist: 'Some Painter', set_name: 'Dominaria' }
  const b = basePrompt(elf, pr)
  for (const s of ['"Llanowar Elves"', 'Mana cost: {G}', 'Creature — Elf Druid', 'Power/toughness: 1/1', 'Rules text: {T}: Add {G}.', 'Flavor text: "As patient', 'Set: Dominaria', 'green']) assert.ok(b.includes(s), s)
  assert.ok(!b.includes('Some Painter') && !/in the style of/i.test(b), 'nunca o nome do artista no pedido')
  assert.ok(basePrompt(elf, null).includes('Rules text'), 'sem rede: só os dados locais')
  const f = finalPrompt({ base: b, custom: 'pôr do sol', mode: 'frame', masked: true, refs: 1 })
  assert.ok(f.includes('masked (transparent) area') && f.includes('Personal direction from the user: pôr do sol') && f.includes('2) a style reference'))
  assert.ok(finalPrompt({ base: b, mode: 'frame', masked: false }).includes('return the whole card'))
  const a = finalPrompt({ base: b, mode: 'art', orig: true, refs: 2, aspect: 'box' })
  assert.ok(a.includes('1) the original card art') && a.includes('3) a style reference') && a.includes('no text') && a.includes('landscape'))
  assert.ok(!finalPrompt({ base: b, mode: 'art' }).includes('Attached images'), 'sem anexos, não fala deles')
  assert.ok(!/in the style of/i.test(a + f))
  // caixas da arte
  assert.deepEqual(artBox(elf, pr), ART_BOX[2015])
  assert.deepEqual(artBox(elf, { ...pr, frame: '1993' }), ART_BOX[1993])
  assert.equal(artBox(elf, { ...pr, border_color: 'borderless' }), null)
  assert.equal(artBox(elf, { ...pr, frame_effects: ['showcase'] }), null)
  assert.equal(artBox(elf, { ...pr, frame_effects: ['legendary'] }), ART_BOX[2015])
  assert.equal(artBox(elf, { ...pr, frame: 'future' }), null)
  assert.equal(artBox({ ...elf, t: 'Legendary Planeswalker — Jace' }, pr), null)
  assert.equal(artBox({ ...elf, t: 'Instant // Instant' }, null), null)
  assert.deepEqual(artBox(elf, null), ART_BOX[2015])
  for (const [x, y, w, h] of Object.values(ART_BOX)) assert.ok(x > 0 && y > 0 && x + w < 1 && y + h < 0.6 && w > 0.7 && h > 0.35)
  // a carta no quadro 1024×1536 e de volta
  const geo = { W: 1024, H: 1536, rect: { x: 0, y: 53, w: 1024, h: 1430 } }
  assert.deepEqual(mapRect(1024, 1536, geo), geo.rect)
  assert.deepEqual(mapRect(512, 768, geo), { x: 0, y: 26.5, w: 512, h: 715 })
  const cut = mapRect(1000, 1000, geo)  // o modelo devolveu um quadrado: corta ao centro na proporção da carta
  assert.ok(Math.abs(cut.w / cut.h - CARD_W / CARD_H) < 1e-9 && cut.h === 1000 && Math.abs(cut.x - (1000 - cut.w) / 2) < 1e-9)
  assert.equal(dpiOf(744), 300)
  assert.equal(costOf({ low: 0.016, medium: 0.063 }, 'medium', 4), 0.252)
  assert.equal(costOf({ medium: 0.039 }, 'high', 2), 0.078)
}
