// Sinergias gerais do deck (além dos combos fechados do Commander Spellbook): categorias com
// quem «ativa» (enablers) e quem «beneficia» (payoffs), por padrões no texto, tipo e palavras-chave.
// Puro: corre no browser e no node (selfcheck).
import { RB, passes, colorsOf } from './data.js'
import { tx } from './i18n.js'

// Texto em minúsculas sem lembretes entre parênteses (o «(Equip only as a sorcery.)» confunde os padrões).
const txt = c => (c._so ??= c.o.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^.]*doesn't remove[^.]*\./g, ''))
const isT = (c, re) => re.test(c.t.split(' // ')[0])
const kw = (c, k) => c.kw?.includes(k)
const nonland = c => !isT(c, /Land/)
const creature = c => isT(c, /Creature/)
const evasive = c => creature(c) && c.cmc <= 3 && (/can't be blocked|\bshadow\b|\bmenace\b|\bfear\b|\bintimidate\b/.test(txt(c)) || kw(c, 'Flying'))
// «sacrifica X» no imperativo (és tu quem sacrifica), não «each opponent sacrifices»
const sacYou = /(^|[.:,•—]\s*|additional cost[^.]*?)sacrifice (a|an|another|x|any number of|one or more) (creatures?|artifacts?|permanents?|tokens?|nontoken)/m

const pow = c => parseInt(c.pt) || 0
// o efeito é da própria carta ao entrar («When this creature enters», «When Venser enters»): é o que o blink repete
const selfEtb = c => { const n = c.n.split(' // ')[0].split(',')[0].toLowerCase(); return [...txt(c).matchAll(/when(?:ever)? ([^.,]*?) enters/g)].some(m => /^(this|it)\b/.test(m[1]) || m[1].startsWith(n)) }
// traz corpos (ou encantamentos, permanentes) do cemitério para a mesa: Reanimate, The Eldest Reborn, Nethroi, Starfield of Nyx
const REAN = /(return|put)[^.]*\b(creature|permanent|enchantment|planeswalker)s?\b[^.]*\bcards?\b[^.]*from [^.]*graveyards?[^.]*(onto|to) the battlefield/
const reanimates = (c, o) => c.tg.includes('reanimate') || REAN.test(o)
// enche o TEU cemitério: auto-mill, surveil, descarte teu, Entomb (o mill só do adversário não conta)
const fills = (c, o) => /(^|[.:,•—]\s*|\byou (may )?|then |and |each player )mills? |\bsurveil\b|the (top|rest)[^.]*into your graveyard|library[^.]*into your graveyard|(^|[.:,•—]\s*|then |, )discard (a|two|three|x|any number of|your) /m.test(o)
// um corpo que vale a pena reanimar: caro e grande, ou com efeito ao entrar (as criaturas-saga disparam o capítulo I)
export const bigBody = c => creature(c) && c.cmc >= 6 && (pow(c) >= 5 || isT(c, /Saga/) || /when(ever)? [^.]*enters/.test(txt(c)))
// o reanimador r chega ao alvo c? («mana value 3 or less», «target enchantment card»)
const reaches = (r, c) => {
  if (!bigBody(c)) return true  // quem enche o cemitério serve qualquer um
  const s = txt(r).match(REAN)?.[0]
  if (!s) return true
  const mv = s.match(/mana value (\d+) or less/)
  return !(mv && c.cmc > +mv[1]) && (/creature|permanent/.test(s) || (/enchantment/.test(s) && isT(c, /Enchantment/)))
}
// payoff só de Auras (Pearl-Ear, heroic, «enchanted creature»): os outros encantamentos não o alimentam
const auraOnly = c => !/\benchantments?\b|\bconstellation\b/.test(txt(c))
const others = o => o.replace(/(destroy|exile|target|can't be blocked by|choose)[^.]*power \d or greater/g, '')

/**
 * Categorias (no máximo 32: um bit cada). ok(p, e): a carta e serve mesmo a p (tipo, custo); sem ok, serve sempre. en/pay: (c, o) => bool, com o = texto em minúsculas.
 * core: o lado estreito, cuja presença sozinha já indica o tema ('en', 'pay' ou 'both').
 * lands: os terrenos contam (artefactos-terreno, fetches).
 */
export const SYN = [
  { k: 'equip', ic: '⚔', name: tx('Equipamentos'), core: 'both',
    why: tx('Equipamentos baratos transformam criaturas pequenas em ameaças; as que gostam de estar equipadas, reduzem o custo de equipar ou vão buscar equipamentos fazem cada um valer a dobrar.'),
    en: (c, o) => isT(c, /Equipment/) || /search your library for an? (artifact or )?equipment|create[^.]*equipment|attach (target|an|any number of|up to \w+)[^.]*equipment/.test(o),
    pay: (c, o) => /\b(is|are|was) equipped|equipped creatures you control|whenever (an|a|one or more) equipment|equipment you control|equip abilities|equip costs?|for each equipment|equipment attached|whenever[^.]*becomes equipped|equipment (spells|cards) you cast/.test(o) || (!isT(c, /Equipment/) && /\bequip \{0\}/.test(o)) },
  { k: 'art', ic: '⚙', name: tx('Artefactos e tesouros'), core: 'pay', lands: true,
    why: tx('Muitos artefactos (incluindo terrenos-artefacto, tesouros e pistas) ligam metalcraft, affinity e quem conta ou sacrifica artefactos.'),
    en: c => (c.ro & RB.artifactMaker) || isT(c, /Artifact/),
    pay: (c, o) => (c.ro & RB.artifactPayoff) || /for each artifact|sacrifice (an|another|a) artifact|artifact spells? (you cast )?cost|whenever you sacrifice[^.]*artifact|treasures? you control/.test(o) },
  { k: 'tokens', ic: '✦', name: tx('Fichas e go-wide'), core: 'pay',
    why: tx('Quem gera fichas enche a mesa; anthems, convoke e «por cada criatura» convertem a largura em dano ou recursos.'),
    en: c => c.ro & RB.tokenMaker,
    pay: (c, o) => (c.ro & RB.tokenPayoff) || /creatures you control get \+|for each creature you control(?! with)|\bconvoke\b|\bpopulate\b|whenever one or more (other )?(creatures|tokens) you control (enter|attack)/.test(o) },
  { k: 'sac', ic: '☠', name: tx('Sacrifício e mortes'), core: 'both',
    why: tx('Sacrifícios (custos e saídas) e criaturas que deixam algo ao morrer dão vantagem a cada morte; os gatilhos de morte e o morbid pagam por isso.'),
    en: (c, o) => (c.ro & RB.sacOutlet) || sacYou.test(o) || /when (this creature|it|this card|[^.]*?) dies|gains "when this creature dies/.test(o),
    pay: (c, o) => (c.ro & RB.deathPayoff) || /whenever (you|a player) sacrifices?|if a creature died this turn|\bmorbid\b|whenever another creature (you control )?dies/.test(o) },
  { k: 'counters', ic: '⊕', name: tx('Marcadores +1/+1'), core: 'pay',
    why: tx('Quem põe marcadores cresce sozinho; proliferar, duplicar ou «com um marcador» multiplica esse crescimento.'),
    en: c => c.ro & RB.counterPlacer,
    pay: (c, o) => (c.ro & RB.counterPayoff) || /with (a|one or more) \+1\/\+1 counters?|for each \+1\/\+1 counter|whenever (one or more )?\+1\/\+1 counters? (is|are) put|move[^.]*\+1\/\+1 counters?|remove (a|an|x|one|two) \+1\/\+1 counters?/.test(o) },
  { k: 'gy', ic: '⚱', name: tx('Cemitério'), core: 'pay',
    why: tx('Encher o próprio cemitério (mill, descarte, surveil) alimenta recursão, flashback, delve e quem conta cartas no cemitério.'),
    en: (c, o) => (c.ro & RB.selfFill) || /into your graveyard|\bentomb\b/.test(o),
    pay: (c, o) => (c.ro & RB.recursion) || c.tg.includes('reanimate') || /cards? in your graveyard|\bdelve\b|\bthreshold\b|\bdelirium\b|\bdescend|from your graveyard/.test(o) },
  { k: 'reanimate', ic: '⚰', name: tx('Reanimação'), core: 'en',
    why: tx('Encher o teu cemitério (auto-mill, descarte) e trazer de lá para a mesa criaturas grandes que nunca se pagariam a lançar.'),
    en: reanimates, pay: (c, o) => bigBody(c) || fills(c, o), ok: (p, e) => reaches(e, p) },
  { k: 'spells', ic: 'ϟ', name: tx('Feitiços e prowess'), core: 'pay',
    why: tx('Cada instantâneo ou feitiço dispara prowess, magecraft e «sempre que lanças»; cartas baratas encadeiam vários por turno.'),
    en: c => c.ro & RB.spells,
    pay: (c, o) => (c.ro & RB.spellPayoff) || kw(c, 'Prowess') || /whenever you cast[^.]*(instant|sorcery|noncreature)|instant and sorcery spells you cast cost|instants? and sorcer(y|ies) (cards )?in your graveyard/.test(o) },
  { k: 'cast', ic: '✶', name: tx('Sempre que lanças'), core: 'pay',
    why: tx('Gatilhos «sempre que lanças» (criaturas, artefactos, históricos, qualquer feitiço) pagam por jogar muitas cartas baratas e redutores de custo.'),
    en: (c, o) => nonland(c) && (c.cmc <= 2 || /spells? you cast cost \{\d\} less|\bcascade\b/.test(o)),
    pay: (c, o) => /whenever you cast (a|an|your (first|second)|another)[^.]*spell/.test(o) && !/whenever you cast[^.]*(instant|sorcery|noncreature)/.test(o) },
  { k: 'life', ic: '♥', name: tx('Ganho de vida'), core: 'pay',
    why: tx('Lifelink e ganhos pequenos e repetidos disparam quem paga por ganhar vida (fichas, marcadores, dano).'),
    en: c => c.ro & RB.lifeGain,
    pay: (c, o) => (c.ro & RB.lifePayoff) || /gained (\d+ or more )?life this turn|for each 1 life you gained/.test(o) },
  { k: 'land', ic: '⛰', name: tx('Landfall'), core: 'pay', lands: true,
    why: tx('Fetches, terrenos extra e ramp que põe terrenos em jogo disparam landfall duas vezes por turno.'),
    en: (c, o) => (c.ro & RB.extraLands) || /search your library for[^.]*lands?[^.]*(onto|put (it|them|that card) onto) the battlefield|return a land you control to its owner's hand/.test(o) || (isT(c, /Land/) && /sacrifice[^.]*search your library/.test(o)),
    pay: c => c.ro & RB.landfall },
  { k: 'blink', ic: '↺', name: tx('Blink e entradas'), core: 'en',
    why: tx('Exilar e devolver (blink) repete o efeito de entrada das criaturas: cada ETB passa a ser um recurso reutilizável.'),
    en: (c, o) => (c.ro & RB.blink) || /exile (target|another|up to \w+)[^.]*, then return (it|that card|them)|return (target|another) (creature|permanent) you control to its owner's hand/.test(o),
    pay: c => creature(c) && selfEtb(c) },
  { k: 'auras', ic: '✧', name: tx('Auras e encantamentos'), core: 'pay',
    why: tx('Auras e encantamentos alimentam quem gosta de estar encantado, constellation e as «enchantress» que compram por cada um.'),
    en: c => nonland(c) && isT(c, /Enchantment/),
    pay: (c, o) => /\bis enchanted|enchanted creatures you control|auras? you control|aura spells|auras? attached|for each aura|whenever you cast an? (aura|enchantment)|enchantments? you control|\bconstellation\b|whenever an? (aura|enchantment) (you control )?enters|search your library for an aura|\bheroic\b/.test(o),
    ok: (p, e) => isT(e, /\bAura\b/) || !auraOnly(p) },
  { k: 'discard', ic: '✋', name: tx('Descarte e madness'), core: 'pay',
    why: tx('Descartar de propósito (rummage, cycling, custos) dispara madness e quem paga por descartar.'),
    en: (c, o) => kw(c, 'Cycling') || kw(c, 'Connive') || /(^|[.:,•—]\s*|then |, )discard (a|an|two|three|x|one or more|any number of|your hand)/m.test(o),
    pay: (c, o) => kw(c, 'Madness') || /\bmadness\b|whenever you (discard|cycle)|discarded this turn|cycle or discard/.test(o) },
  { k: 'mill', ic: '⌛', name: tx('Mill (adversário)'), core: 'both',
    why: tx('Moer a biblioteca do adversário ganha por si e enche o cemitério dele, que alimenta quem conta cartas nos cemitérios.'),
    en: (c, o) => /(target (player|opponent)|each opponent|that player|target player or planeswalker) mills|reveals cards from the top of their library until[^.]*graveyard|(each|target) opponent exiles cards from the top/.test(o),
    pay: (c, o) => /cards? in (each|an|target|that) (opponent's|player's) graveyard|opponent has (\w+) or more cards in their graveyard|cards in its controller's graveyard|a graveyard has (\w+) or more cards|cards in all graveyards|has no cards in (their|his or her) library/.test(o) },
  { k: 'defender', ic: '🛡', name: tx('Defensores e muralhas'), core: 'pay',
    why: tx('Muralhas com defender aguentam a mesa; quem conta defensores (mana, dano), usa a resistência como dano ou os deixa atacar transforma-as numa ofensiva.'),
    en: c => kw(c, 'Defender') || isT(c, /\bWall\b/),
    pay: (c, o) => /creatures? you control with defender|(card|creature) with defender[^.]*(into|onto|to) your (hand|the battlefield)|defenders? you control|damage equal to (its|their|that creature's) toughness|as though (it|they) didn't have defender|sum of (the )?toughness|(greatest|highest|total) toughness|target wall|walls? you control/.test(o) },
  { k: 'energy', ic: '⚡', name: tx('Energia'), core: 'both',
    why: tx('Quem dá energia ({E}) carrega a bateria; quem a gasta converte-a em dano, crescimento ou cartas.'),
    en: (c, o) => /you get (\{e\})+|get (an amount of|that much) \{e\}/.test(o),
    pay: (c, o) => /pay (\{e\})+|pay (any amount of|an amount of) \{e\}|for each \{e\}/.test(o) },
  { k: 'combat', ic: '🗡', name: tx('Evasão e dano de combate'), core: 'pay',
    why: tx('Criaturas baratas com evasão garantem o dano ao jogador; ninjutsu e gatilhos «quando causa dano de combate» pagam a cada ataque que passa.'),
    en: c => evasive(c),
    pay: (c, o) => kw(c, 'Ninjutsu') || /\bninjutsu\b|whenever [^.]*deals combat damage to (a player|an opponent|one or more players)/.test(o) },
  { k: 'saga', ic: '📜', name: tx('Sagas'), core: 'both',
    why: tx('Cada saga dá três efeitos e vai para o cemitério: quem conta capítulos, mexe nos marcadores de história, paga por sacrificar encantamentos ou os devolve à mesa repete-as.'),
    en: c => isT(c, /\bSaga\b/),
    pay: (c, o) => /\bsagas?\b|lore counter|final chapter|whenever you sacrifice an? (enchantment|permanent)|\bhistoric\b|whenever an enchantment[^.]*put into (a|your) graveyard/.test(o.replace(/this saga/g, '')) || (REAN.test(o) && /\b(enchantment|permanent)\b/.test(o.match(REAN)[0])) },
  { k: 'gate', ic: '⛩', name: 'Gates', core: 'pay', lands: true,
    why: tx('Os Gates são lentos sozinhos; quem os conta, os vai buscar ou os põe desvirados transforma-os em cartas, dano e vitória.'),
    en: c => isT(c, /\bGate\b/), pay: (c, o) => /\bgates?\b/.test(o) },
  { k: 'attack', ic: '⚑', name: tx('Ataque em massa'), core: 'pay',
    why: tx('Criaturas baratas e fichas atacam cedo e em grupo; quem paga por cada ataque ou reforça as atacantes ganha com cada uma.'),
    en: c => (creature(c) && c.cmc <= 2) || c.ro & RB.tokenMaker,
    pay: (c, o) => /whenever you attack|whenever (one or more|a|another) [^.]*creatures? you control attacks?|attacking creatures? (you control )?(get|have|gain)|for each (other )?attacking creature|creatures? attacking causes/.test(o) },
  { k: 'flying', ic: '🪽', name: tx('Voadores'), core: 'pay',
    why: tx('Uma força aérea passa por cima das defesas; quem reforça ou paga por criaturas com voar rende com cada uma.'),
    en: c => creature(c) && kw(c, 'Flying'),
    pay: (c, o) => /creatures? you control with flying|creatures with flying (you control )?(get|have|gain)|(spells|cards?) with flying|flying (creatures|spells) you|whenever[^.]*creatures? with flying[^.]*(attack|deal|enter)/.test(o) },
  { k: 'power', ic: '🦖', name: tx('Criaturas grandes (força 4+)'), core: 'pay',
    why: tx('Quem pede «força 4 ou mais» compra, dá mana ou atropela com cada criatura grande.'),
    en: c => creature(c) && pow(c) >= 4,
    pay: (c, o) => /power [45] or greater|\bferocious\b|\bformidable\b|greatest power among creatures you control|total power of creatures you control/.test(others(o)) },
  { k: 'bite', ic: '🏹', name: tx('Toque mortal e luta'), core: 'en',
    why: tx('Com toque mortal, um ponto de dano chega: lutar, morder ou disparar 1 de dano mata qualquer criatura.'),
    en: (c, o) => (creature(c) && kw(c, 'Deathtouch')) || /(gains?|has|have) [^.]*deathtouch/.test(o),
    pay: (c, o) => /\bfights?\b|deals damage equal to its power to (target|any)|deals 1 damage to (any target|target creature)/.test(o) },
  { k: 'enrage', ic: '💢', name: tx('Enrage (levar dano)'), core: 'pay',
    why: tx('Lutar, dano pequeno a todas e bloqueios disparam quem ganha por levar dano.'),
    en: (c, o) => /\bfights?\b|deals? (1|x) damage to (each|all|target) (other )?creature|damage to target creature you control/.test(o),
    pay: (c, o) => kw(c, 'Enrage') || /whenever [^.]* is dealt damage/.test(o) },
  { k: 'poison', ic: '☣', name: tx('Veneno'), core: 'en',
    why: tx('Dez marcadores de veneno ganham o jogo; proliferar e os reforços chegam lá sem voltar a bater.'),
    en: (c, o) => ['Infect', 'Toxic', 'Poisonous'].some(k => kw(c, k)) || /(gets?|gains?|has|have) [^.]*(poison counter|\binfect\b|\btoxic\b)/.test(o),
    pay: (c, o) => /\bproliferate|\bcorrupted\b|\bpoisoned\b|(for each|three or more) poison counter/.test(o) },
  { k: 'vehicle', ic: '🚚', name: tx('Veículos'), core: 'en',
    why: tx('Veículos são ameaças que fogem às limpezas de mesa; os tripulantes e quem fala de veículos põem-nos a atacar mais cedo.'),
    en: c => isT(c, /\bVehicle\b/), pay: (c, o) => !isT(c, /\bVehicle\b/) && /\bvehicles?\b|\bcrews?\b/.test(o) },
  { k: 'walker', ic: '✴', name: 'Planeswalkers', core: 'en',
    why: tx('Cada planeswalker dá um efeito por turno; quem sobe a lealdade, os protege ou repete as habilidades multiplica-o.'),
    en: c => isT(c, /Planeswalker/), pay: (c, o) => !isT(c, /Planeswalker/) && /planeswalkers? (you control|spells?|cards?)|loyalty (abilit|counter)|\bproliferate/.test(o) },
  { k: 'legend', ic: '♛', name: tx('Lendárias'), core: 'pay',
    why: tx('Quem reforça, reduz ou compra por cartas lendárias (ou históricas) rende com cada uma.'),
    en: c => nonland(c) && isT(c, /Legendary/),
    pay: (c, o) => /legendary (creatures?|permanents?|spells?)( (creatures?|permanents?|spells?))? you (control|cast)|whenever you cast a (legendary|historic)|\bhistoric\b|(a|another) legendary (creature|permanent) (you control )?enters/.test(o) },
  { k: 'xs', ic: '✖', name: tx('Custos com X'), core: 'both',
    why: tx('As cartas com {X} crescem com a mana: quem as conta, as copia ou dobra o X faz de cada uma um fim de jogo.'),
    en: c => /\{X\}/.test(c.mc || ''), pay: (c, o) => /\{x\} in (its|their|that spell's) mana cost|spells? (you cast )?with \{x\}|contains? \{x\}|value of x/.test(o) },
  { k: 'steal', ic: '🎭', name: tx('Cartas dos adversários'), core: 'both',
    why: tx('Roubar e jogar cartas dos outros alimenta quem paga por tudo o que não é teu.'),
    en: (c, o) => c.tg.includes('steal') || /(cast|play)[^.]*(you don't own|an opponent owns)|exiles? the top[^.]*of (each|target|that) (opponent|player)'s library/.test(o),
    pay: (c, o) => /you (control but )?don't own|your opponents own/.test(o) },
  { k: 'draw', ic: '🂠', name: tx('Compra de cartas'), core: 'pay',
    why: tx('Comprar mais do que uma por turno dispara quem paga por cada carta comprada ou pela mão cheia.'),
    en: c => c.ro & RB.draw,
    pay: (c, o) => (c.ro & RB.drawPayoff) || /second card (you draw )?each turn|cards? you've drawn this turn|(for each card|number of cards) in your hand/.test(o) },
]

// Índice estático (uma vez por data): bits de quem ativa / beneficia em cada categoria.
function index(data) {
  if (data._syn) return data._syn
  const N = data.cards.length, en = new Uint32Array(N), pay = new Uint32Array(N)
  data.cards.forEach((c, i) => {
    const o = txt(c), land = !nonland(c)
    SYN.forEach((s, b) => {
      if (land && !s.lands) return
      if (s.en(c, o)) en[i] |= 1 << b
      if (s.pay(c, o)) pay[i] |= 1 << b
    })
  })
  return (data._syn = { en, pay })
}

const subOf = c => c.t.split(' // ').flatMap(f => (f.includes('—') ? f.split('—')[1].trim().split(/\s+/) : []))
const word = s => new RegExp(`(?<!non-)\\b${s.toLowerCase()}s?\\b`)  // «non-Demon» (Power Word Kill) não fala de Demons
const LAND_SUB = /^(Plains|Island|Swamp|Mountain|Forest|Desert|Gate|Cave|Town|Sphere|Locus|Lair|Mine|Tower|Power-Plant|Urza's)$/

// Tribos do deck: tipos de criatura com cópias suficientes. «Wall» fica para os defensores.
function tribes(entries, nl) {
  const n = {}
  for (const [c, q] of entries) if (creature(c) && !kw(c, 'Changeling')) for (const s of subOf(c)) n[s] = (n[s] || 0) + q
  return Object.entries(n).filter(([s, q]) => s !== 'Wall' && q >= Math.max(4, 0.1 * nl)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s)
}
const tribeCat = T => {
  const re = word(T)
  return { k: `tribe:${T}`, ic: '👑', name: tx('Tribal: {t}', { t: T }), core: 'pay', tribe: T,
    why: tx('Lords e cartas que falam de {t} melhoram cada {t} em jogo; quantos mais membros, mais forte cada lord.', { t: T }),
    en: c => (creature(c) && (subOf(c).includes(T) || kw(c, 'Changeling'))) || new RegExp(`create[^.]*\\b${T.toLowerCase()}\\b[^.]*token`).test(txt(c)),
    pay: c => { const o = txt(c).replace(/create[^.]*|becomes? [^.]*/g, '').replace(/this \w+/g, ''); return re.test(o) || /choose a creature type|creatures? (cards? )?of the chosen type|creature type of your choice|share a creature type/.test(o) } }
}

// Controlo: respostas e compra fora das criaturas (contra-feitiços, remoção, Brainstorm). Ninguém dispara ninguém: é um eixo
// do plano pela fatia do deck, de 20% (a interação de qualquer deck, que as lacunas já tratam) a 40% das cópias não-terreno.
// Um tribal de controlo («Slivers Control») quer as duas coisas, não só a tribo.
const CTRL = ['counter', 'removal', 'wipe', 'bounce', 'draw', 'selection']
const isCtrl = c => nonland(c) && !creature(c) && !c.tg.includes('hate') && CTRL.some(t => c.tg.includes(t))
const ctrlCat = { k: 'ctrl', ic: '⛉', name: tx('Controlo'), fn: true, is: isCtrl, from: 0.2, span: 0.2 }
// Burn, pela mesma conta: dano barato à cara e as criaturas com pressa que batem antes dele (de 45% a 80% do deck); nesse deck as cartas de dano são burn e não controlo
const burnCat = { k: 'burn', ic: '🔥', name: tx('Burn (dano direto)'), fn: true, from: 0.45, span: 0.35,
  is: c => nonland(c) && c.cmc <= 2 && (creature(c) ? kw(c, 'Haste') || kw(c, 'Prowess') || /deals? (\d+|x|that much) damage to (each opponent|that player)/.test(txt(c)) : /deals? (\d+|x) damage to (any target|target (player|opponent)|each opponent)/.test(txt(c))) }

// «Sempre que lanças um feitiço de encantamento/criatura/histórico…»: que tipos pede o gatilho (null = qualquer feitiço).
// Uma criatura-artefacto barata não dispara a Sythis nem o Generous Visitor (só encantamentos), mas dispara a Karametra.
const COLOR_W = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }
const WORD_OK = {
  creature: c => isT(c, /Creature/), noncreature: c => !isT(c, /Creature/), artifact: c => isT(c, /Artifact/), enchantment: c => isT(c, /Enchantment/),
  aura: c => isT(c, /\bAura\b/), equipment: c => isT(c, /Equipment/), legendary: c => isT(c, /Legendary/), historic: c => isT(c, /Artifact|Legendary|Saga/),
  planeswalker: c => isT(c, /Planeswalker/), instant: c => isT(c, /Instant/), sorcery: c => isT(c, /Sorcery/), multicolored: c => (c.co || c.ci || '').length > 1,
  colorless: c => !(c.co ?? c.ci), nonartifact: c => !isT(c, /Artifact/), nonenchantment: c => !isT(c, /Enchantment/),
}
const castWants = c => {
  const m = txt(c).match(/whenever you cast (?:a|an|your first|your second|another) ((?:[a-z-]+(?:,? (?:or|and) |, | ))*?)spell( that targets)?/)
  if (!m) return null
  const alts = m[1].trim() ? m[1].trim().split(/,? or |, /).map(a => a.split(/\s+/).filter(Boolean)) : [[]]
  return { alts, targets: !!m[2] }
}
const castOk = (w, c) => !w || ((!w.targets || isT(c, /\bAura\b/) || /target creature/.test(txt(c)))
  && w.alts.some(ws => ws.every(x => (COLOR_W[x] ? (c.co ?? c.ci ?? '').includes(COLOR_W[x]) : WORD_OK[x] ? WORD_OK[x](c) : c.t.toLowerCase().includes(x)))))  // Spirit, Arcane, Dragon…

/**
 * Perfil do deck: os temas (categorias acima e tribos) com quem ativa (en) e quem beneficia (pay), em cópias.
 * strength = (média harmónica das cópias dos dois lados + ¼ das cópias do lado estreito) / (¼ das não-terreno):
 * premeia ter as duas metades equilibradas; um lado sozinho fica fraco.
 * Cada tema traz test(c, side), trig(c): as cartas «pay» do deck que a carta c dispara, e uses(c): as «en» que c aproveita
 * (as que servem mesmo: s.ok e, no «cast», as do tipo pedido).
 * w: o peso de cada carta nas contas = as cópias; o comandante está sempre à mão e diz ao que o deck vem: vale 4 num de 99.
 */
export function deckThemes(data, deck) {
  const { en: EN, pay: PAY } = index(data)
  const q = {}, led = new Set([...(deck.commanders || []), deck.signature])
  for (const [n, k] of [...Object.entries(deck.main || {}), ...(deck.commanders || []).map(n => [n, 1]), ...(deck.signature ? [[deck.signature, 1]] : [])]) q[n] = (q[n] || 0) + k
  const entries = Object.entries(q).map(([n, k]) => [data.byName.get(n), k]).filter(([c]) => c)
  const nl = entries.reduce((s, [c, k]) => s + (nonland(c) ? k : 0), 0) || 1
  const target = Math.max(4, 0.25 * nl), wOf = (c, k) => (led.has(c.n) && nl >= 40 ? k + 3 : k), sumW = l => l.reduce((a, x) => a + x.w, 0)
  const tri = tribes(entries, nl).map(tribeCat)
  const all = [...SYN.map((s, b) => ({ s, test: (c, side) => ((side ? PAY : EN)[c.i] >> b) & 1 })),
    ...tri.map(s => ({ s, test: (c, side) => ((!nonland(c) && !s.lands) ? 0 : side ? s.pay(c) : s.en(c)) }))]
  const cats = [], byQ = (a, b) => b.q - a.q || (a.c.er ?? 1e9) - (b.c.er ?? 1e9)
  for (const { s, test } of all) {
    const en = [], pay = []
    for (const [c, k] of entries) { const y = { c, q: k, w: wOf(c, k) }; if (test(c, 0)) en.push(y); if (test(c, 1)) pay.push(y) }
    const E = sumW(en), P = sumW(pay)
    const narrow = s.core === 'en' ? E : s.core === 'pay' ? P : Math.max(E, P)
    if (!(E && P) && narrow < 0.1 * nl) continue
    if (!P && s.core === 'en' && !E) continue
    // tribo: os lords também são membros (as duas metades são as mesmas cartas); contados uma vez, a tribo não esmaga os outros eixos
    const B = s.tribe ? en.filter(x => pay.some(y => y.c === x.c)).reduce((a, x) => a + x.w, 0) / 2 : 0
    const H = E + P - 2 * B > 0 ? (2 * (E - B) * (P - B)) / (E + P - 2 * B) : 0
    const raw = (H + 0.25 * (narrow - B)) / target, strength = Math.min(1, raw)
    if (strength < 0.2 || en.length + pay.length < 2) continue
    const reasons = []
    if (!P) reasons.push(tx('Falta quem beneficie: as que ativam estão sozinhas.'))
    else if (!E) reasons.push(tx('Falta quem ative: as que beneficiam não têm combustível.'))
    else if (P * 4 < E) reasons.push(tx('Muito combustível para poucas que beneficiam.'))
    else if (E * 4 < P) reasons.push(tx('Muitas que beneficiam para pouco combustível.'))
    const x = { s, test, en: en.sort(byQ), pay: pay.sort(byQ), E: en.reduce((a, y) => a + y.q, 0), P: pay.reduce((a, y) => a + y.q, 0), raw, strength, reasons, sug: [] }
    if (s.k === 'cast') {  // dispara quem pede o tipo dela; aproveita as cartas do deck do tipo que pede
      const wants = new Map(x.pay.map(y => [y.c, castWants(y.c)])), spells = entries.filter(([c]) => nonland(c)).map(([c, k]) => ({ c, q: k, w: wOf(c, k) }))
      x.trig = c => (nonland(c) ? x.pay.filter(y => castOk(wants.get(y.c), c)) : [])
      x.uses = c => { if (!test(c, 1)) return []; const w = castWants(c); return spells.filter(y => castOk(w, y.c)) }
    } else {
      const ok = s.ok
      x.trig = c => (!test(c, 0) ? [] : ok ? x.pay.filter(y => ok(y.c, c)) : x.pay)
      x.uses = c => (!test(c, 1) ? [] : ok ? x.en.filter(y => ok(c, y.c)) : x.en)
    }
    cats.push(x)
  }
  let burn = false
  for (const s of [burnCat, ctrlCat]) {
    const is = s === ctrlCat && burn ? c => isCtrl(c) && !burnCat.is(c) : s.is
    const l = entries.filter(([c]) => is(c)).map(([c, k]) => ({ c, q: k, w: k })).sort(byQ), C = l.reduce((a, x) => a + x.q, 0)
    const raw = Math.min(1, (C / nl - s.from) / s.span)
    if (raw < 0.2) continue
    if (s === burnCat) burn = true
    cats.push({ s, test: (c, side) => !side && is(c), en: l, pay: [], E: C, P: 0, raw, strength: raw, reasons: [], sug: [], trig: () => [], uses: c => (is(c) ? l : []) })
  }
  return { cats: cats.sort((a, b) => b.raw - a.raw), entries }
}

/**
 * O que uma carta dispara (tr) e aproveita (us) em cada tema do deck: [{x, tr, us}]. «Sempre que lanças» vem no fim e só conta
 * os pares que outro tema ainda não contou (um encantamento com a Sythis é UM gatilho, não dois temas).
 */
export function planLinks(cats, c) {
  const out = [], seen = new Set()
  for (const x of [...cats].sort((a, b) => (a.s.k === 'cast') - (b.s.k === 'cast'))) {
    let tr = x.trig(c), us = x.uses(c)
    if (x.s.k === 'cast') { tr = tr.filter(y => !seen.has(y.c)); us = us.filter(y => !seen.has(y.c)) } else for (const y of [...tr, ...us]) seen.add(y.c)
    if (tr.length || us.length) out.push({ x, tr, us })
  }
  return out
}
export const SAT = 6  // cópias do outro lado que já fazem de um tema um motivo inteiro
export const linkV = l => Math.min(1, l.reduce((a, y) => a + y.w, 0) / SAT)

/**
 * Sinergias de um deck: {cats, pairs}.
 * cats: [{s, en:[{c,q}], pay:[{c,q}], E, P, strength 0..1, reasons, sug:[{c, side}]}] por força.
 */
export function deckSynergy(data, deck, ctx, { perCat = 6, co = null } = {}) {
  const T = deckThemes(data, deck), { entries } = T, cats = T.cats.filter(x => !x.s.fn)  // controlo é plano, não sinergia
  const q = Object.fromEntries(entries.map(([c, k]) => [c.n, k]))
  // Sugestões: uma passagem pelas cartas; legais no formato, dentro das cores, fora do deck.
  // Ordem = o que a carta liga no deck todo (cada tema pelo peso que tem), depois os decks reais do comandante (co) e só no
  // fim a popularidade geral; se um lado está em falta, esse primeiro.
  const cols = ctx?.identity ?? colorsOf(deck, data).join('')
  const sctx = { ...ctx, identity: cols }
  const noCmd = !(deck.commanders || []).length // sem comandante, «commander's color identity» não serve
  const cand = cats.map(() => [])
  for (const c of data.cards) {
    if (q[c.n] || c.tg.includes('hate') || (noCmd && /\bcommander\b/.test(c.o))) continue
    let hits = null
    cats.forEach((x, k) => {
      if (!nonland(c) && !x.s.lands) return
      const e = x.test(c, 0), p = x.test(c, 1)
      if (e || p) (hits ||= []).push([k, e, p])
    })
    if (!hits || !passes(c, null, sctx)) continue
    let fit = 0
    for (const { x, tr, us } of planLinks(cats, c)) fit += Math.min(1, x.raw) * (linkV(tr) + linkV(us))
    const real = co?.get(c.i)?.find(e => e.kind === 'commanders')
    fit += 0.4 * Math.max(0, 1 - Math.log(c.er ?? 4e4) / Math.log(4e4)) + (real ? 1.2 * Math.max(0, real.syn) + 0.4 * real.incl : 0)
    for (const [k, e, p] of hits) {
      const x = cats[k], weak = x.P <= x.E ? 1 : 0 // lado em falta: 1 = beneficiam
      const side = p && (weak || !e) ? 'pay' : 'en'
      // desequilibrado (um lado com o dobro do outro): o lado em falta vem primeiro
      const need = (side === 'pay') === !!weak && Math.max(x.E, x.P) >= 2 * Math.min(x.E, x.P)
      cand[k].push({ c, side, key: (need ? 0 : 1e9) - fit })
    }
  }
  cats.forEach((x, k) => {
    const l = cand[k].sort((a, b) => a.key - b.key)
    if (l[0]?.key > 1e8) { // equilibrado: alterna quem ativa e quem beneficia
      const a = l.filter(y => y.side === 'en'), b = l.filter(y => y.side === 'pay')
      l.splice(0, l.length, ...a.flatMap((y, j) => [y, b[j]]).filter(Boolean), ...b.slice(a.length))
    }
    x.sug = l.slice(0, perCat); delete x.test; delete x.trig; delete x.uses
  })
  return { cats, pairs: pairsOf(entries) }
}

/**
 * Pares fortes: cartas que nomeiam outra do deck, ou falam de um subtipo que o deck tem (Equipment, Ninja, Aura…).
 * [{a:[cards], b:[cards], q, why}] — quem fala do mesmo subtipo fica junto; as referências mais povoadas primeiro.
 */
export function pairsOf(entries, max = 10) {
  const subs = new Map()
  for (const [c, k] of entries) if (nonland(c)) for (const s of subOf(c)) if (!LAND_SUB.test(s)) (subs.get(s) || subs.set(s, []).get(s)).push([c, k])
  const out = [], bySub = new Map()
  for (const [a] of entries) {
    if (!nonland(a)) continue
    const o = txt(a), oo = o.replace(/create[^.]*/g, '').replace(/this \w+/g, '')
    for (const [b, k] of entries) {
      const nm = b.n.split(' // ')[0].toLowerCase()
      if (b !== a && nonland(b) && nm.length >= 4 && o.includes(nm)) out.push({ a: [a], b: [b], q: k, why: tx('nomeia {c}', { c: b.n.split(' // ')[0] }) })
    }
    for (const [s] of subs) if (word(s).test(oo)) (bySub.get(s) || bySub.set(s, []).get(s)).push(a)
  }
  for (const [s, as] of bySub) {
    const others = subs.get(s).filter(([b]) => as.length > 1 || b !== as[0])
    if (others.length) out.push({ a: as, b: others.map(([b]) => b), q: others.reduce((t, [, k]) => t + k, 0) * as.length, why: tx('fala de {s}|falam de {s}', { n: as.length, s }) })
  }
  return out.sort((x, y) => y.q - x.q).slice(0, max)
}
