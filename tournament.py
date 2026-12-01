"""Grimório — torneios: vários decks jogam entre si no Forge (sim.py), com chave, emparelhamentos e registo.

Tipos (TYPES): eliminação simples (isentos quando não são potência de 2, 3.º lugar opcional), dupla eliminação
(chave dos vencedores + chave dos vencidos + grande final, com 2.ª final se o campeão dos vencidos ganhar a 1.ª),
suíço (N rondas, emparelhar pelos pontos sem repetir adversários, isento ao último sem isenção; desempate OMW% e GW%),
liga (todos contra todos, método do círculo) e mesas (3–4 jogadores todos contra todos por mesa; pontos pelo lugar:
1.º 3, depois mesa-1-lugar… o último 0; as mesas refazem-se a cada ronda pelos pontos), gauntlet (um deck — o meu, ou o 1.º
da lista — contra cada um dos outros, pela ordem; só é campeão com ≥ 75% de vitórias), rei da colina (quem ganha fica,
quem perde vai para o fim da fila; N partidas; manda a série mais longa), grupos + eliminação (grupos de 4 ou 3 em liga,
os 2 primeiros de cada grupo passam a uma chave com 3.º lugar, 1.ºs contra 2.ºs de outros grupos) e equipas (2 ou 3 decks
por equipa pela ordem da lista; liga entre equipas, o tabuleiro k joga contra o tabuleiro k e a equipa ganha pela maioria;
com `table` e equipas de 2, cada partida de equipas é uma só mesa 2 contra 2: «equipas», cada um com a sua vida, ou «2hg»,
Two-Headed Giant — os modos do sim.py com o mesmo nome).
Equipas sorteadas podem sair equilibradas (balance_teams: formatos espalhados, depois o Elo) e, com formatos misturados,
os tabuleiros emparelham decks do mesmo formato quando dá.

Cada partida joga-se jogo a jogo: um trabalho do sim por jogo, na fila de sempre (um de cada vez, a RAM não dá para
mais). O estado vive na SQLite (tabela tournaments, JSON) e os jogos com o registo inteiro em tournament_games
(comprimidos com zlib). Uma thread (`runner`) faz avançar os torneios «a decorrer» mesmo com o browser fechado; depois
de reiniciar o servidor o trabalho perdido da partida em curso volta à fila sozinho (sim.status devolve None).

Empates: na eliminação o jogo repete-se (até MAX_EXTRA jogos a mais); se continuar empatado ganha quem tem mais
vitórias e, sem isso, o melhor seed. No suíço e na liga um empate conta 1 ponto. Jogos partidos (o Forge rebentou)
e trabalhos falhados repetem-se até MAX_ERRORS vezes; depois a partida fecha como empate (ou pelo seed na eliminação).
Bo3 com sideboard inteligente entre jogos (porta de web/src/sideboard.js: o que o adversário lançou nos jogos exatos
desta partida + a lista dele, cartas presas na mão; aprende com as trocas que já perderam contra o mesmo adversário em
torneios e no Laboratório). Só decks com sideboard e de formatos que o permitem; as trocas ficam no jogo (g[k].sb).
Modo casual: decks de formatos diferentes; `format` passa a ser o das regras base (tipo de jogo e vida de todos) e cada
deck com comandante joga com ele (sim.submit casual=True). Decks marcados casuais só entram em torneios casuais.
Cada partida a dois que acaba entra nos ratings (ratings.record_round, chave deck:<id> ou meta:<id>; os casuais no
rating casual, casual=True, e também os torneios sem decks meta: só azul e vermelho); as mesas não entram (o Elo é a dois e o lugar numa mesa de 4 não é uma vitória sobre cada um).
«O meu deck» (st.me): um dos participantes é «eu»; me_state diz onde está, se caiu e o lugar final. No fim fica o pódio
(st.podium: lugares 1–3 de ranking(), com empates no 3.º sem jogo de 3.º lugar) para o registo e o hall da fama.
"""
import contextlib, itertools, json, math, os, random, re, sqlite3, sys, threading, time, uuid, zlib
from collections import Counter
import avatars
import freetable
import limited
import playnet
import sim
try:
    import ratings  # Elo dos decks (outro módulo; enquanto não existir, os torneios não mexem nos ratings)
except ImportError:
    ratings = None

START_WAIT = 10  # segundos entre criar o torneio e o 1.º jogo (tempo para apostar)
TYPES = {"elim": (4, 16), "dupla": (4, 16), "suico": (4, 32), "liga": (4, 16), "mesas": (4, 16),
         "gauntlet": (3, 32), "rei": (4, 40), "grupos": (6, 16), "equipas": (6, 24),
         "jogo": (2, 4)}  # jogo avulso (fora de torneio): 2 decks = uma partida, 3–4 = uma mesa; sem troféus nem pódio
GAUNTLET_WIN = 0.75  # no gauntlet o desafiante só é campeão se ganhar pelo menos 75% das partidas
BO_OK = (1, 2, 3, 5)  # melhor de N; ganha quem passa de metade (Bo2: 2-0 ganha, 1-1 é empate)
BO2_OK = ("suico", "liga", "grupos", "rei", "equipas", "gauntlet")  # só onde o empate faz parte do formato
MAX_EXTRA = 2   # jogos a mais numa partida de eliminação para desfazer empates
MAX_ERRORS = 3  # jogos partidos / trabalhos falhados por partida antes de a fechar
LOCK = threading.RLock()
DATA = DB = None
BUSY = lambda: False  # noqa: E731 — o server.py diz se há um jogo teu contra o Forge (não chega a RAM para os dois)


# ---------- chaves e emparelhamentos (puro) ----------

def M(mid, b, r, p=None, src=None):
    """Partida: p = participantes (índices; -1 = ainda por saber, None = isento), src = [[partida, "w"|"l"], …]."""
    return {"id": mid, "b": b, "r": r, "p": p or [-1, -1], "src": src, "w": [0, 0], "g": [], "st": "wait",
            "win": None, "lose": None}


def seeds(P):
    o = [1]
    while len(o) < P:  # 1-8, 4-5, 2-7, 3-6: os melhores só se encontram no fim
        o = [x for s in o for x in (s, 2 * len(o) + 1 - s)]
    return o


def bracket(n, third=False, double=False):
    P = 1 << (n - 1).bit_length()
    k = P.bit_length() - 1
    o = seeds(P)
    ms = [M(f"W1-{i + 1}", "W", 1, [o[2 * i] - 1 if o[2 * i] <= n else None, o[2 * i + 1] - 1 if o[2 * i + 1] <= n else None])
          for i in range(P // 2)]
    for r in range(2, k + 1):
        ms += [M(f"W{r}-{i + 1}", "W", r, src=[[f"W{r - 1}-{2 * i + 1}", "w"], [f"W{r - 1}-{2 * i + 2}", "w"]]) for i in range(P >> r)]
    if third and not double:
        ms.append(M("3", "3", k, src=[[f"W{k - 1}-1", "l"], [f"W{k - 1}-2", "l"]]))
    if double:
        ms += [M(f"L1-{i + 1}", "L", 1, src=[[f"W1-{2 * i + 1}", "l"], [f"W1-{2 * i + 2}", "l"]]) for i in range(P // 4)]
        for j in range(1, k):
            c = P >> (j + 1)  # vencedores da ronda anterior dos vencidos contra os que caem da ronda j+1, da outra metade
            ms += [M(f"L{2 * j}-{i + 1}", "L", 2 * j, src=[[f"L{2 * j - 1}-{i + 1}", "w"],  # da chave (sem repetir já)
                                                           [f"W{j + 1}-{(c - 1 - i if j % 2 else i) + 1}", "l"]]) for i in range(c)]
            if j < k - 1:
                ms += [M(f"L{2 * j + 1}-{i + 1}", "L", 2 * j + 1, src=[[f"L{2 * j}-{2 * i + 1}", "w"], [f"L{2 * j}-{2 * i + 2}", "w"]])
                       for i in range(c // 2)]
        ms.append(M("GF", "F", 1, src=[[f"W{k}-1", "w"], [f"L{2 * k - 2}-1", "w"]]))
        ms.append({**M("GF2", "F", 2, src=[["GF", "w"], ["GF", "l"]]), "reset": 1})
    # ordem de jogo: cada ronda dos vencidos logo a seguir à dos vencedores de que depende; 3.º lugar antes da final
    key = lambda m: {"W": 1 if m["r"] == 1 else 2 * m["r"] - 0.5, "L": m["r"] + 2, "3": 2 * k - 0.75, "F": 100 + m["r"]}[m["b"]]
    return sorted(ms, key=key), ("GF2" if double else f"W{k}-1")


def league(n):
    ids, ms = list(range(n)) + ([None] if n % 2 else []), []
    N = len(ids)
    for r in range(N - 1):  # método do círculo: o primeiro fica, os outros rodam
        ms += [M(f"R{r + 1}-{i + 1}", "R", r + 1, [ids[i], ids[N - 1 - i]]) for i in range(N // 2)
               if ids[i] is not None and ids[N - 1 - i] is not None]
        ids = [ids[0], ids[-1]] + ids[1:-1]
    return ms


def pair(order, met):
    """Emparelha pela ordem (pontos) sem repetir adversários; None se não houver maneira."""
    if not order:
        return []
    a = order[0]
    for b in order[1:]:
        if b not in met[a]:
            rest = pair([x for x in order[1:] if x != b], met)
            if rest is not None:
                return [(a, b)] + rest
    return None


def next_round(st):
    r = 1 + max((m["r"] for m in st["matches"]), default=0)
    tab = standings(st)
    order = [t["i"] for t in tab]
    if st["type"] == "mesas":  # mesas de 4 (ou 3, ou 2 no limite), os de pontos parecidos juntos
        n, k = len(order), 0
        p = -(-n // 4)
        for i in range(p):
            s = n // p + (i < n % p)
            st["matches"].append({**M(f"R{r}-{i + 1}", "P", r, order[k:k + s]), "w": None})
            k += s
        return
    met = {t["i"]: set(t["opp"]) for t in tab}
    ms = []
    if len(order) % 2:  # isento: o mais abaixo que ainda não foi
        had = {m["win"] for m in st["matches"] if m.get("bye")}
        b = next((x for x in reversed(order) if x not in had), order[-1])
        order.remove(b)
        ms.append(M(f"R{r}-{len(order) // 2 + 1}", "R", r, [b, None]))
    pairs = pair(order, met) or list(zip(order[::2], order[1::2]))  # ponytail: backtracking simples; n ≤ 32 chega
    st["matches"] += [M(f"R{r}-{i + 1}", "R", r, [a, b]) for i, (a, b) in enumerate(pairs)] + ms


def build(t, n, bo=1, third=False, rounds=None, ch=0, team=2, table=False, fmts=None):
    """table: equipas de 2 numa só mesa (partida «T» com p = [a1, a2, b1, b2]); fmts: formato de cada deck — os
    tabuleiros de cada partida de equipas juntam decks do mesmo formato quando dá."""
    st = {"type": t, "bo": bo, "third": bool(third), "rounds": rounds, "matches": [], "champion": None}
    if t in ("elim", "dupla"):
        st["matches"], st["final"] = bracket(n, third, t == "dupla")
    elif t == "liga":
        st["matches"] = league(n)
    elif t == "gauntlet":  # o desafiante contra cada um, pela ordem da lista (os melhores seeds primeiro)
        st["ch"] = ch
        st["matches"] = [M(f"G{k + 1}", "R", k + 1, [ch, x]) for k, x in enumerate(x for x in range(n) if x != ch)]
    elif t == "grupos":  # potes pela ordem: os g primeiros seeds são cabeças de grupo, os g seguintes vão um para cada…
        g = -(-n // 4)
        st["groups"] = [list(range(k, n, g)) for k in range(g)]
        for k, gp in enumerate(st["groups"]):
            st["matches"] += [{**m, "id": "ABCD"[k] + m["id"][1:], "p": [gp[x] for x in m["p"]], "grp": k} for m in league(len(gp))]
    elif t == "equipas":  # equipa e = decks e·team … e·team+team−1; liga entre equipas, cada tabuleiro é uma partida
        st["team"] = team
        for m in league(n // team):
            a, b = m["p"]
            if table:
                st["matches"].append({**M(m["id"], "T", m["r"], [2 * a, 2 * a + 1, 2 * b, 2 * b + 1]), "tm": m["id"]})
                continue
            bb = [b * team + k for k in range(team)]  # a ordem dos tabuleiros da equipa b (a 1.ª que der mais formatos iguais)
            if fmts:
                bb = max(itertools.permutations(bb), key=lambda q: sum(fmts[a * team + k] == fmts[x] for k, x in enumerate(q)))
            st["matches"] += [{**M(f"{m['id']}.{k + 1}", "R", m["r"], [a * team + k, bb[k]]), "tm": m["id"]} for k in range(team)]
    st["n"] = n
    resolve(st)
    return st


def resolve(st):
    """Preenche os lugares que já se sabem, despacha isentos, cria a ronda seguinte e vê se há campeão."""
    while True:
        ms, changed = {m["id"]: m for m in st["matches"]}, False
        for m in st["matches"]:
            if m["st"] != "wait":
                continue
            for k, (sid, wl) in enumerate(m["src"] or ()):
                if ms[sid]["st"] == "done" and m["p"][k] == -1:
                    m["p"][k] = ms[sid]["win" if wl == "w" else "lose"]
            if -1 in m["p"]:
                continue
            changed, real = True, [x for x in m["p"] if x is not None]
            if m.get("reset") and ms["GF"]["win"] == ms["GF"]["p"][0]:  # o invicto ganhou a final: não há 2.ª
                m.update(st="done", skip=1, win=ms["GF"]["win"], lose=ms["GF"]["lose"])
            elif len(real) >= 2:
                m["st"] = "ready"
            else:
                m.update(st="done", bye=1, win=real[0] if real else None)
        played, idle = max((m["r"] for m in st["matches"]), default=0), all(m["st"] == "done" for m in st["matches"])
        if st["type"] in ("suico", "mesas") and played < st["rounds"] and idle:
            next_round(st)
            changed = True
        elif st["type"] == "rei" and played < st["rounds"] and idle:  # o rei contra o primeiro da fila
            h = hill(st)
            st["matches"].append(M(f"K{played + 1}", "K", played + 1, [h["king"], h["queue"][0]]))
            changed = True
        elif st["type"] == "grupos" and not st.get("final") and idle:
            knockout(st)
            changed = True
        if not changed:
            break
    if all(m["st"] == "done" for m in st["matches"]) and st["matches"]:
        t, st["over"] = st["type"], True
        if st.get("final"):
            st["champion"] = {m["id"]: m for m in st["matches"]}[st["final"]]["win"]
        elif t == "gauntlet":
            me = next(x for x in standings(st) if x["i"] == st["ch"])
            st["champion"] = st["ch"] if me["v"] >= GAUNTLET_WIN * (st["n"] - 1) else None
        elif t == "equipas":
            st["champion"] = team_table(st)[0]["p"][0]
        else:
            st["champion"] = standings(st)[0]["i"]


def over(st):
    """Acabou (os torneios antigos não têm `over`; o gauntlet pode acabar sem campeão)."""
    return bool(st.get("over")) or st.get("champion") is not None


def champs(st):
    """Os decks que ganham com o campeão: na modalidade de equipas, a equipa inteira."""
    c = st.get("champion")
    if c is None:
        return set()
    if st["type"] != "equipas":
        return {c}
    s = st["team"]
    return set(range(c // s * s, c // s * s + s))


def hill(st):
    """Rei da colina refeito das partidas (puro: o Monte Carlo das apostas só copia as partidas): rei, fila e séries.
    Ganha o desafiante -> passa a rei (série 1) e o antigo vai para o fim da fila; ganha o rei -> série +1; empate -> o
    rei fica e a série volta a 0. O desafiante de uma partida por acabar já saiu da fila."""
    king, q, cur, best = 0, list(range(1, st["n"])), 0, [0] * st["n"]
    for m in st["matches"]:
        a, b = m["p"]
        q.remove(b)
        if m["st"] != "done":
            continue
        if m["win"] == b:
            king, cur = b, 1
        else:
            cur = cur + 1 if m["win"] == a else 0
        q.append(a if m["win"] == b else b)
        best[king] = max(best[king], cur)
    return {"king": king, "queue": q, "streak": cur, "best": best}


def group_table(st, g):
    s = {**st, "type": "liga", "matches": [m for m in st["matches"] if m.get("grp") == g]}
    return [t for t in standings(s) if t["i"] in st["groups"][g]]


def knockout(st):
    """Fim dos grupos: os 2 primeiros de cada grupo vão à chave (com 3.º lugar). Seeds: os 1.ºs de grupo primeiro, depois
    os 2.ºs, cada lote pela campanha (pontos por partida, GW%); na 1.ª ronda um 1.º nunca apanha o 2.º do grupo dele
    (A1–B2, B1–A2…): troca-se a ordem dos 2.ºs até dar (com 3 grupos a rotação simples não chega)."""
    G = len(st["groups"])
    tabs = [group_table(st, g) for g in range(G)]
    camp = lambda t: (-t["pts"] / max(1, t["v"] + t["d"] + t["e"]), -t["gwp"])  # noqa: E731 — os grupos de 3 jogam menos
    gw, Q = sorted(range(G), key=lambda g: (camp(tabs[g][0]), g)), 2 * G
    o = seeds(1 << (Q - 1).bit_length())
    first = [(o[2 * i], o[2 * i + 1]) for i in range(len(o) // 2)]
    ok = lambda s: all(a > Q or b > Q or s[a - 1] != s[b - 1] for a, b in first)  # noqa: E731 — s = grupo de cada seed
    gr = next(p for p in itertools.permutations(sorted(range(G), key=lambda g: (camp(tabs[g][1]), g))) if ok(gw + list(p)))
    q = [tabs[g][0]["i"] for g in gw] + [tabs[g][1]["i"] for g in gr]
    ms, st["final"] = bracket(Q, third=True)
    for m in ms:
        m["p"] = [q[x] if isinstance(x, int) and x >= 0 else x for x in m["p"]]
    st["seed"] = [q.index(i) if i in q else 99 for i in range(st["n"])]  # desempate pelo seed na chave
    st["matches"] += ms


def team_table(st):
    """Classificação das equipas: vitória 3 (maioria dos tabuleiros), empate 1, depois tabuleiros ganhos. Uma partida de
    equipas só conta com todos os tabuleiros acabados."""
    s = st["team"]
    R = [{"t": e, "p": list(range(e * s, e * s + s)), "pts": 0, "v": 0, "d": 0, "e": 0, "bw": 0, "bl": 0} for e in range(st["n"] // s)]
    tms = {}
    for m in st["matches"]:
        tms.setdefault(m["tm"], []).append(m)
    for bs in tms.values():
        if any(m["st"] != "done" for m in bs):
            continue
        a, b = bs[0]["p"][0] // s, bs[0]["p"][-1] // s
        wa, wb = (sum(1 for m in bs if m["win"] is not None and m["win"] // s == e) for e in (a, b))
        for e, w, l in ((a, wa, wb), (b, wb, wa)):
            R[e]["bw"] += w
            R[e]["bl"] += l
            R[e]["pts"] += 3 if w > l else 1 if w == l else 0
            R[e]["v" if w > l else "e" if w == l else "d"] += 1
    return sorted(R, key=lambda r: (-r["pts"], -r["bw"], r["t"]))


def balance_teams(fmts, elo, s, by_fmt=True, by_elo=True):
    """Equipas sorteadas mas equilibradas -> a nova ordem (equipa e = posições e·s … e·s+s−1). Os decks já vêm
    baralhados; entram pelo formato mais comum primeiro (com by_fmt) e, dentro dele, do Elo mais alto para o mais baixo
    (com by_elo); cada um vai para a equipa com vaga que tem menos decks desse formato e, no empate (formatos que não dá
    para espalhar mais), a de menos Elo somado: a equipa mais fraca recebe o deck mais forte. Dentro de cada equipa os
    tabuleiros ficam pela mesma ordem de formatos, para o tabuleiro k apanhar o mesmo formato do outro lado."""
    n, cnt = len(fmts), Counter(fmts)
    rank = {f: k for k, (f, _) in enumerate(cnt.most_common())}
    order = sorted(range(n), key=lambda i: ((rank[fmts[i]] if by_fmt else 0), (-elo[i] if by_elo else 0)))
    teams = [[] for _ in range(n // s)]
    for i in order:
        e = min((e for e in range(len(teams)) if len(teams[e]) < s), key=lambda e: (
            sum(fmts[j] == fmts[i] for j in teams[e]) if by_fmt else 0, sum(elo[j] for j in teams[e]) if by_elo else 0, len(teams[e])))
        teams[e].append(i)
    return [i for tm in teams for i in sorted(tm, key=lambda i: (rank[fmts[i]], -elo[i]))]


def standings(st):
    T = [{"i": i, "pts": 0, "v": 0, "d": 0, "e": 0, "gw": 0, "gl": 0, "gd": 0, "opp": [], "bye": 0} for i in range(st["n"])]
    for m in st["matches"]:
        if m["st"] != "done" or m.get("skip"):
            continue
        if m["b"] == "P":
            if m.get("pl"):
                for k, x in enumerate(m["pl"]):
                    T[x]["pts"] += 3 if k == 0 else len(m["pl"]) - 1 - k
                    T[x]["v" if k == 0 else "d"] += 1
            else:
                for x in m["p"]:
                    T[x]["pts"] += 1
                    T[x]["e"] += 1
            continue
        if m.get("bye"):
            if m["win"] is not None and st["type"] == "suico":
                T[m["win"]]["pts"] += 3
                T[m["win"]]["v"] += 1
                T[m["win"]]["bye"] += 1
            continue
        gd = sum(1 for x in m.get("g") or [] if x.get("w") is None and not x.get("x"))  # jogos empatados (os falhados não contam)
        for a, b in ((m["p"][0], m["p"][2]), (m["p"][1], m["p"][3])) if m["b"] == "T" else [m["p"]]:  # 2 contra 2: cada um conta como o par
            T[a]["opp"].append(b)
            T[b]["opp"].append(a)
            for k, x in enumerate((a, b)):
                T[x]["gw"] += m["w"][k]
                T[x]["gl"] += m["w"][1 - k]
                T[x]["gd"] += gd
            if m["win"] is None:
                for x in (a, b):
                    T[x]["pts"] += 1
                    T[x]["e"] += 1
            else:
                w, l = (a, b) if m["win"] == m["p"][0] else (b, a)  # 2 contra 2: ganhou a equipa de p[0] ou a outra
                T[w]["pts"] += 3
                T[w]["v"] += 1
                T[l]["d"] += 1
    mwp = lambda t: max(1 / 3, t["pts"] / (3 * (t["v"] + t["d"] + t["e"]))) if t["v"] + t["d"] + t["e"] else 1 / 3
    for t in T:
        t["omw"] = round(sum(mwp(T[o]) for o in t["opp"]) / len(t["opp"]), 4) if t["opp"] else 0
        ng = t["gw"] + t["gl"] + t["gd"]  # MTR: 3 pontos por jogo ganho, 1 por empate
        t["gwp"] = round(max(1 / 3, (3 * t["gw"] + t["gd"]) / (3 * ng)), 4) if ng else 0
    key = (lambda t: (-t["pts"], -t["v"], t["i"])) if st["type"] == "mesas" else \
        (lambda t: (-t["pts"], -t["omw"], -t["gwp"], t["i"]))
    if st["type"] == "rei":  # a série mais longa, depois vitórias, depois menos derrotas
        best = hill(st)["best"]
        for t in T:
            t["best"] = best[t["i"]]
        key = lambda t: (-t["best"], -t["v"], t["d"], t["i"])  # noqa: E731
    return sorted(T, key=key)


def seats_for(m):
    """Lugares no Forge (a, b, …) para o próximo jogo: troca/roda a cada jogo (2 contra 2: troca a equipa que fica em a+b)."""
    k = len(m["g"]) % len(m["p"]) if m["b"] != "T" else 2 * (len(m["g"]) % 2)
    return m["p"][k:] + m["p"][:k]


def ko(st, m):
    """Partida a eliminar (sem empates): as chaves e a fase final dos grupos."""
    return st["type"] in ("elim", "dupla") or st["type"] == "grupos" and m["b"] in ("W", "3")


# Condição de vitória de uma partida empatada (st["tie"]; sem ela, o empate normal de sempre):
# pts   progresso rumo à vitória somado dos jogos (a conta das estrelas vermelhas, ratings.progress)
# life  soma da vida final dos jogos · clock contra-relógio: quem ganhou em menos tempo de jogo (ms do Forge; sem eles, rondas) · all os três, à maioria
# extra jogos a mais até desempatar (MAX_EXTRA) · seed o melhor seed/lugar na lista
TIES = ("pts", "life", "clock", "all", "extra", "seed")
TIE_W = {"all": 0.5, "pts": 0.4, "life": 0.3, "clock": 0.3}  # quanto a decisão mexe no resultado que conta para os ratings


def metrics(st, m, g):
    """O que o desempate precisa de um jogo, por equipa (2 lados): l = vida final somada, pr = progresso rumo à vitória."""
    out, sides = {}, sim.SIDES[:len(m["seats"])]
    last = ((g.get("summary") or {}).get("life") or [None])[-1]
    h = len(m["p"]) // 2
    team = [m["p"].index(i) // h for i in m["seats"]]
    if last and len(last) == len(sides):
        out["l"] = [sum(max(0, v) for v, t in zip(last, team) if t == k) for k in (0, 1)]
    if len(sides) == 2 and ratings is not None and hasattr(ratings, "progs_of") and g.get("summary"):
        pg = ratings.progs_of(g, st.get("base") or st["format"], (sides[team.index(0)], sides[team.index(1)]))
        if pg:
            out["pr"] = [pg[0]["p"], pg[1]["p"]]
    return out


def pace(m):
    """Como se mede a velocidade dos jogos desta partida: em ms se todos os ganhos têm duração, senão em rondas (turnos do
    Forge a dividir pelos jogadores) — jogos de pessoas e os de antes não a guardam."""
    h, won = len(m["p"]) // 2, [x for x in m["g"] if x.get("w") is not None and not x.get("x")]
    if won and all(x.get("ms") for x in won):
        return "ms", lambda x: x["ms"]
    return "r", lambda x: math.ceil(x["t"] / (2 * h)) if x.get("t") else None


def fastest(m):
    """[o jogo mais rápido que cada equipa ganhou | None], na medida de pace(m)."""
    h, best, f = len(m["p"]) // 2, [None, None], pace(m)[1]
    for x in m["g"]:
        if x.get("w") is not None and not x.get("x") and (v := f(x)) is not None:
            k = m["p"].index(x["w"]) // h
            best[k] = v if best[k] is None else min(best[k], v)
    return best


def tiebreak(st, m, rule=None):
    """Partida empatada e a condição de vitória do torneio -> (equipa 0/1 | None, [valor de cada uma] | None)."""
    rule = rule or st.get("tie")
    gs = [x for x in m["g"] if not x.get("x")]
    if rule == "all":
        ks = [tiebreak(st, m, r)[0] for r in ("pts", "life", "clock")]
        v = [ks.count(0), ks.count(1)]
    elif rule == "clock":
        v = [-x if x is not None else None for x in fastest(m)]
    elif rule in ("life", "pts"):
        c = "l" if rule == "life" else "pr"
        v = [round(sum(x[c][k] for x in gs), 3) for k in (0, 1)] if gs and all(c in x for x in gs) else [None, None]
    else:
        return None, None
    if None in v:
        return None, None
    show = [-x for x in v] if rule == "clock" else v
    return (None if v[0] == v[1] else int(v[1] > v[0])), show


def decide(st, m, note=None):
    """Fecha a partida: ganha quem tem mais vitórias; empatada → a condição de vitória do torneio (st["tie"]) e, se não
    houver ou não desempatar, o melhor seed na eliminação e empate nos outros."""
    if note:
        m["note"] = note
    if m["b"] == "P":
        return m.update(st="done", win=None, pl=None)
    h = len(m["p"]) // 2  # 2 contra 2: a equipa k é p[k·2], p[k·2+1]; ganha (win) o 1.º dela
    if m["w"][0] != m["w"][1]:
        k = 0 if m["w"][0] > m["w"][1] else 1
    elif (tb := tiebreak(st, m))[0] is not None:
        k, m["tie"] = tb[0], {"r": st["tie"], "v": tb[1], **({"u": "ms"} if st["tie"] == "clock" and pace(m)[0] == "ms" else {})}
    elif ko(st, m) or st.get("tie") == "seed":
        sd = st.get("seed") or range(st["n"])
        k, m["tb"] = (0 if sd[m["p"][0]] < sd[m["p"][1]] else 1), 1  # desempate pelo seed
    else:
        return m.update(st="done", win=None, lose=None)
    m.update(st="done", win=m["p"][k * h], lose=m["p"][(1 - k) * h])


def record(st, m, g, gid):
    """Um jogo acabado (resultado do sim) -> partida atualizada."""
    seats = m["seats"]
    side = lambda s: seats[sim.SIDES.index(s)] if s in sim.SIDES[:len(seats)] else None
    win = None if g.get("crashed") else side(g.get("winner"))
    m["g"].append({"id": gid, "w": win, "t": g.get("turns"), "s": seats, **({"x": 1} if g.get("crashed") else {}),
                   **({"h": 1} if g.get("human") else {}),  # jogado por pessoas (Forge Play ou mesa livre)
                   **({"r": 1} if g.get("snaps") else {}),  # … mas com fotografias do estado: dá para rever
                   **({"sb": m["sb"]} if m.get("sb") else {}),
                   **({"ms": int(g["ms"])} if g.get("ms") else {}),  # quanto durou: o contra-relógio
                   **({"tm": 1} if g.get("time") else {}),  # acabou pelo relógio: pesa menos nos ratings
                   **(metrics(st, m, g) if st.get("tie") in TIE_W and m["b"] != "P" and not g.get("crashed") else {})})
    if g.get("crashed"):
        m["err"] = m.get("err", 0) + 1
        if m["err"] >= MAX_ERRORS:
            decide(st, m, "O Forge falhou vários jogos desta partida.")
        return
    if m["b"] == "P":
        if win is None:
            m["draws"] = m.get("draws", 0) + 1
            if g.get("time"):  # «empate» escolhido para o fim do tempo (ou vidas iguais): não se joga a mesa outra vez
                return decide(st, m, "Tempo esgotado: 1 ponto a cada.")
            if m["draws"] > MAX_EXTRA:
                decide(st, m, "Empates seguidos: 1 ponto a cada.")
            return
        pl = [side(s) for s in g.get("places") or [g["winner"]]]
        return m.update(st="done", win=win, pl=pl + [x for x in seats if x not in pl])
    if win is not None:
        m["w"][m["p"].index(win) // (len(m["p"]) // 2)] += 1  # 2 contra 2: o lado que ganhou -> a equipa
    counted = sum(1 for x in m["g"] if not x.get("x"))
    tie = st.get("tie")
    if tie == "clock" and st["bo"] == 3 and m["w"] == [1, 1] and counted == 2:
        # contra-relógio à melhor de 3: quem responde tem de ganhar em menos tempo; senão perde já a partida
        h, (g1, g2) = len(m["p"]) // 2, [x for x in m["g"] if not x.get("x")]
        u, f = pace(m)
        r1, r2 = f(g1), f(g2)
        if r1 is not None and r2 is not None:
            if r2 >= r1:
                k = m["p"].index(g1["w"]) // h
                m["tie"] = {"r": "clock", "v": [r1, r2] if k == 0 else [r2, r1], **({"u": "ms"} if u == "ms" else {})}
                return m.update(st="done", win=m["p"][k * h], lose=m["p"][(1 - k) * h])
    extra = MAX_EXTRA if tie == "extra" or ko(st, m) and not tie else 0
    if max(m["w"]) > st["bo"] // 2 or counted >= st["bo"] + extra or tie == "extra" and counted >= st["bo"] and m["w"][0] != m["w"][1]:
        decide(st, m)


def ranking(st):
    """Lugar final [de, até] de cada participante (com o torneio acabado). Nas chaves conta a última partida jogada:
    ronda mais adiantada primeiro e, na mesma, quem a ganhou; quem cai na mesma ronda empata (ex.: 5.º–8.º)."""
    if st["type"] == "gauntlet":  # só há o 1.º (o desafiante, se chegou aos 75%); os outros ficam todos atrás
        return {i: [1, 1] if i == st.get("champion") else [2, st["n"]] for i in range(st["n"])}
    if st["type"] == "equipas":  # o lugar da equipa
        return {i: [k + 1, k + 1] for k, r in enumerate(team_table(st)) for i in r["p"]}
    if st["type"] not in ("elim", "dupla") and not (st["type"] == "grupos" and st.get("final")):
        return {t["i"]: [k + 1, k + 1] for k, t in enumerate(standings(st))}
    grp, key = {}, {}
    for g in range(len(st["groups"]) if st["type"] == "grupos" else 0):  # quem ficou nos grupos: os 3.ºs, depois os 4.ºs
        key |= {t["i"]: (-1, -k) for k, t in enumerate(group_table(st, g))}
    for m in st["matches"]:
        if m["b"] == "R":  # fase de grupos: já contou acima
            continue
        g = grp.setdefault((m["b"], m["r"]), len(grp))  # a lista já está pela ordem de jogo
        if m["st"] == "done" and not m.get("bye") and not m.get("skip") and m["win"] is not None:
            key[m["win"]], key[m["lose"]] = (g, 1), (g, 0)
    ks = [key.get(i, (-1, 0)) for i in range(st["n"])]
    return {i: [1 + sum(x > k for x in ks), sum(x >= k for x in ks)] for i, k in enumerate(ks)}


def podium(st):
    P, me = st["players"], st.get("me")
    return sorted(({"i": i, "place": lo, **{k: P[i].get(k) for k in ("name", "src", "ref", "cover", "colors", "format")},
                    **{k: P[i][k] for k in ("com", "fr") if P[i].get(k)},  # da comunidade / de um amigo (filtros da galeria)
                    **({"me": True} if i == me else {})} for i, (lo, _) in ranking(st).items()
                   if lo <= 3 and (st["type"] != "gauntlet" or i == st.get("champion"))), key=lambda x: (x["place"], x["i"]))


def me_state(st):
    """Onde está «o meu deck»: in (a jogar / à espera da próxima partida), out (eliminado, a chave segue) ou done."""
    i = st.get("me")
    if i is None:
        return None
    if over(st):
        return {"phase": "done", "place": ranking(st)[i]}
    nxt = next((m for m in st["matches"] if m["st"] != "done" and i in m["p"]), None)
    if nxt or st["type"] not in ("elim", "dupla", "grupos") or st["type"] == "grupos" and not st.get("final"):
        return {"phase": "in", "match": nxt and nxt["id"]}
    ms = [m for m in st["matches"] if m["st"] == "done" and m.get("lose") == i and not m.get("skip") and m["b"] != "R"]
    if not ms:  # grupos: ficou na fase de grupos
        return {"phase": "out", "match": None, "by": None, "groups": True}
    return {"phase": "out", "match": ms[-1]["id"], "by": ms[-1]["win"]}


# ---------- sideboard entre jogos (porta de web/src/sideboard.js e do perfil de web/src/tests.js) ----------

HATE = [(k, re.compile(r, re.I), label) for k, r, label in (
    ("artifacts", r"destroy (target|all|each)[^.]*artifact|artifacts? (can't|cost)|exile target artifact", "remove artefactos"),
    ("enchantments", r"destroy (target|all|each)[^.]*enchantment|exile target enchantment", "remove encantamentos"),
    ("graveyard", r"exile (all|each)[^.]*graveyards?|target player's graveyard|card (from|in) (a|an opponent's) graveyard|search its owner's graveyard"
                  r"|graveyards? (can't|lose)|cards in graveyards can't", "castiga o cemitério"),
    ("spells", r"counter target (spell|instant|sorcery|noncreature)|instant (and|or) sorcery spells? cost|nonland card from it|instant or sorcery card from it",
     "trava instantâneos e feitiços"),
    ("creatures", r"counter target creature spell|destroy all creatures|damage to each creature|each creature gets -|destroy target creature|exile target creature",
     "trava criaturas"),
    ("flyers", r"creature with flying|reach|destroy target creature with flying", "trava voadores"),
    ("lifegain", r"can't gain life|life total can't|players can't gain", "corta o ganho de vida"))]
CAT_LABEL = {"creatures": "criaturas", "flyers": "criaturas voadoras", "artifacts": "artefactos", "enchantments": "encantamentos",
             "spells": "instantâneos e feitiços", "graveyard": "cemitério", "lifegain": "ganho de vida"}
CARDS = {}  # nome -> o essencial do cards.json (só as cartas que já apareceram; None = desconhecida)


def cards(names):
    miss = set(names) - CARDS.keys()
    if miss:
        try:
            with open(os.path.join(DATA, "data", "cards.json"), encoding="utf-8") as f:
                for c in json.load(f):
                    if c["n"] in miss:
                        front = c["t"].split("//")[0]
                        CARDS[c["n"]] = {"o": c.get("o") or "", "t": c["t"], "cmc": c.get("cmc") or 0, "tg": c.get("tg") or [], "kw": c.get("kw") or [],
                                         "mt": next((t for t in ("Land", "Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact",
                                                                 "Enchantment") if t in front), "Artifact")}
        except (OSError, ValueError, TypeError) as e:
            print(f"[torneio] cards.json: {e!r}", file=sys.stderr, flush=True)
        for n in miss:
            CARDS.setdefault(n, None)
    return CARDS


def profile(C, w):
    """Perfil de {nome: peso} (cópias, vezes lançada ou dano) pelas categorias de CAT_LABEL."""
    pr = dict.fromkeys(CAT_LABEL, 0) | {"total": 0}
    for n, q in w.items():
        c = C.get(n)
        if not c or c["mt"] == "Land":
            continue
        pr["total"] += q
        for k, ok in (("creatures", c["mt"] == "Creature"), ("artifacts", "Artifact" in c["t"]), ("enchantments", "Enchantment" in c["t"]),
                      ("spells", "Instant" in c["t"] or "Sorcery" in c["t"]), ("graveyard", "graveyard" in c["tg"] or "recursion" in c["tg"]),
                      ("lifegain", "lifegain" in c["tg"]), ("flyers", "Flying" in c["kw"])):
            pr[k] += q * ok
    return pr


def stuck_in(g, s, mn=2):
    """Cartas na mão de `s` em `mn` inícios de turno dele e nunca usadas (jogo exato: o «hd» só vem quando muda)."""
    held, hand = Counter(), []
    for e in g.get("events") or ():
        if s in (e.get("hd") or {}):
            hand = e["hd"][s]
        if e.get("k") == "turn" and e.get("p") == s:
            held.update(set(hand))
    used = set(((g.get("summary") or {}).get(s) or {}).get("used") or ())
    return [n for n, t in held.items() if t >= mn and n not in used]


def plan_side(C, deck, opp, games, lost=(), mx=5, noai=()):
    """games: [(jogo, o meu lado, o lado dele)] desta partida -> trocas [{in, out, q, why, outWhy}].
    noai: cartas que a IA do Forge nunca lança (AI:RemoveDeck:All) — não entram, ficavam paradas na mão."""
    S = lambda g, s: (g.get("summary") or {}).get(s) or {}  # noqa: E731
    exact = [x for x in games if x[0].get("exact")]
    pl = profile(C, opp.get("main") or {})
    pc = profile(C, Counter(n for g, _, op in exact for _, n in S(g, op).get("cast") or ()))
    dmg = Counter()
    for g, _, op in games:
        dmg.update(S(g, op).get("damage_by_card") or {})
    ph = profile(C, dmg)
    sh = lambda p, k: p[k] / p["total"] if p["total"] else 0  # noqa: E731
    seen = pc["total"] >= 3  # jogou o suficiente para valer mais do que a lista
    share = lambda k: (0.65 * sh(pc, k) + 0.35 * sh(pl, k) if seen else sh(pl, k)) + 0.15 * sh(ph, k)  # noqa: E731
    cand = []
    for n, q in (deck.get("side") or {}).items():
        c = C.get(n)
        if n in noai:
            continue
        best = c and max(((share(k), label, k) for k, rx, label in HATE if rx.search(c["o"])), default=None, key=lambda x: x[0])
        if not best or best[0] < 0.12:
            continue
        v, label, k = best
        src = f"lançou {pc[k]} {CAT_LABEL[k]}" if seen and pc[k] else f"o adversário tem {round(sh(pl, k) * 100)}% de {CAT_LABEL[k]}"
        why = f"{label} ({src}{f'; tiraram-te {ph[k]} de vida' if ph[k] else ''})"
        if n in lost:
            v, why = v * 0.6, why + " · já perdeu com esta troca, vale menos"
        cand.append((v, n, q, why))
    cand.sort(key=lambda x: -x[0])
    # jogada = lançada ou usada de outra forma; nos jogos exatos só conta como parada a carta que chegou à mão
    cast = {e.get("card") for g, me, _ in games for e in g.get("events") or () if e.get("p") == me and e.get("k") == "cast"} | \
        {n for g, me, _ in games for n in S(g, me).get("used") or ()}
    drawn = {n for g, me, _ in exact for e in g.get("events") or () for n in (e.get("hd") or {}).get(me) or ()}
    idle = lambda n: n not in cast and (not exact or n in drawn)  # noqa: E731
    stuck = Counter(n for g, me, _ in exact for n in stuck_in(g, me))
    outs = []
    for n, q in deck["main"].items():
        c = C.get(n)
        if c and c["mt"] != "Land" and q < 4:  # um 4-of é o plano do deck (rituais e Medallion do Storm): não sai
            v = 0.4 + 0.1 * stuck[n] if stuck[n] else 0.3 if idle(n) else 0
            v += 0.15 * (c["cmc"] >= 5) + 0.3 * ("removal" in c["tg"] and share("creatures") < 0.25) + 0.2 * ("counter" in c["tg"] and share("spells") < 0.2)
            if v > 0:  # só sai com uma razão (presa, parada, cara, remoção/contra-feitiço sem alvos); o resto é o plano do deck
                outs.append((v, n, q, c))
    outs.sort(key=lambda x: -x[0])
    swaps = []
    for (_, n, q, why), (_, o, oq, c) in zip(cand[:mx], outs):
        swaps.append({"in": n, "out": o, "q": min(q, oq, 2), "why": why,
                      "outWhy": (f"ficou presa na mão{f' em {stuck[o]} jogos' if stuck[o] > 1 else ''}" if stuck[o] else "não chegou a ser jogada"
                                 if idle(o) else "cara para este confronto" if c["cmc"] >= 5 else "sem alvos neste confronto")})
    return swaps


def apply_swaps(deck, swaps):
    main, side = dict(deck["main"]), dict(deck.get("side") or {})
    for s in swaps:
        for a, b in ((main, s["out"]), (side, s["in"])):
            a[b] -= s["q"]
            if a[b] <= 0:
                del a[b]
        main[s["in"]] = main.get(s["in"], 0) + s["q"]
        side[s["out"]] = side.get(s["out"], 0) + s["q"]
    return {**deck, "main": main, "side": side}


def side_ok(st, i):
    f = st["players"][i]["format"]
    return st["bo"] > 1 and not st.get("noside") and bool(st["decks"][i].get("side")) and sim.GAME_TYPE.get(f, "Constructed") == "Constructed" and f != "limited"


def lost_with(con, tid, owner, st, i, j):
    """Aprendizagem: cartas que este deck meteu do sideboard em jogos que perdeu contra este adversário (este torneio,
    os anteriores e o Laboratório)."""
    me, op = st["players"][i], st["players"][j]
    key = lambda p: (p["src"], p["ref"])  # noqa: E731
    out = set()
    for s in [st] + [json.loads(x) for (x,) in con.execute("SELECT state FROM tournaments WHERE owner=? AND id!=? AND instr(state, ?) > 0",
                                                           (owner, tid, me["ref"] if isinstance(me.get("ref"), str) else ""))]:  # só os torneios onde este deck jogou
        P = s["players"]
        for m in s["matches"]:
            for x in m["g"]:
                for a, sw in (x.get("sb") or {}).items():
                    b = next((y for y in m["p"] if y != int(a)), None)
                    if b is not None and x["w"] == b and key(P[int(a)]) == key(me) and key(P[b]) == key(op):
                        out |= {y["in"] for y in sw}
    if me["src"] == "meus":
        try:
            for (r,) in con.execute("SELECT a_side_in FROM sim_games WHERE deck_id=? AND opp_name=? AND winner='b'",
                                    (me["ref"], re.sub(r" \(\d+\)$", "", op["name"]))):
                out |= set(json.loads(r or "[]"))
        except (sqlite3.Error, ValueError, TypeError):
            pass
    return out


def sideboard(con, tid, owner, st, m, i):
    """Trocas do deck i para o próximo jogo da partida m, a partir dos jogos já jogados nela."""
    j = next(x for x in m["p"] if x != i)
    gs = [x for x in m["g"] if not x.get("x") and not x.get("h")]  # os jogos das pessoas não contam aqui
    if not gs:
        return []
    rows = dict(con.execute(f"SELECT id, game FROM tournament_games WHERE tid=? AND id IN ({','.join('?' * len(gs))})",
                            (tid, *[x["id"] for x in gs])).fetchall())
    games = []
    for x in gs:
        if x["id"] in rows:
            g = json.loads(zlib.decompress(rows[x["id"]]))
            games.append((g, sim.SIDES[x["s"].index(i)], sim.SIDES[x["s"].index(j)]))
    deck, opp = st["decks"][i], st["decks"][j]
    names = [*deck["main"], *deck.get("side", {}), *opp["main"], *opp.get("side", {})] + \
        [n for g, _, op in games for _, n in ((g.get("summary") or {}).get(op) or {}).get("cast") or ()]
    return plan_side(cards(names), deck, opp, games, lost_with(con, tid, owner, st, i, j), noai=set(sim.ai_flags(DATA)))


# ---------- base de dados ----------

def db():
    con = sqlite3.connect(DB, timeout=15)
    con.execute("CREATE TABLE IF NOT EXISTS tournaments (id TEXT PRIMARY KEY, owner TEXT, ts REAL, name TEXT, type TEXT,"
                " format TEXT, status TEXT, champion TEXT, n INTEGER, state TEXT NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS tournament_games (id INTEGER PRIMARY KEY, tid TEXT, ts REAL, game BLOB)")
    con.execute("CREATE INDEX IF NOT EXISTS tournament_games_tid ON tournament_games (tid)")
    con.execute("CREATE TABLE IF NOT EXISTS wallets (owner TEXT PRIMARY KEY, coins INTEGER, subsidy TEXT)")
    con.execute("CREATE TABLE IF NOT EXISTS bets (id INTEGER PRIMARY KEY, owner TEXT, tid TEXT, kind TEXT, mid TEXT, pick INTEGER,"
                " stake INTEGER, odds REAL, ts REAL, status TEXT, payout INTEGER)")
    con.execute("CREATE INDEX IF NOT EXISTS bets_tid ON bets (tid, status)")
    con.execute("CREATE TABLE IF NOT EXISTS ratings_kv (k TEXT PRIMARY KEY, v TEXT)")  # o mesmo do ratings.py (cortes e recomeços)
    return con


def save(con, tid, st, status=None):
    champ = " + ".join(st["players"][i]["name"] for i in sorted(champs(st))) or None  # equipas: a equipa toda
    if over(st):
        status, st["podium"] = "done", podium(st)
    con.execute("UPDATE tournaments SET state=?, champion=?" + (", status=?" if status else "") + " WHERE id=?",
                (json.dumps(st, ensure_ascii=False), champ, *([status] if status else []), tid))
    settle(con, tid, st)


# formatos que englobam outros: com «cross», decks destes formatos (legais carta a carta) entram no torneio
CROSS = {"legacy": ("modern", "pioneer", "standard", "premodern", "pauper"), "vintage": ("legacy", "modern", "pioneer", "standard", "premodern", "pauper"),
         "modern": ("pioneer", "standard"), "pioneer": ("standard",)}
_LEGAL = {}


def legal_in(deck, fmt):
    """Todas as cartas do deck (main + side) são legais em `fmt`? Pelos bits de legalidade do cards.json."""
    if "bits" not in _LEGAL:
        try:
            with open(os.path.join(DATA, "data", "meta.json")) as f:
                _LEGAL["fmts"] = json.load(f)["formats"]
            with open(os.path.join(DATA, "data", "cards.json")) as f:
                cards = json.load(f)
            bits = {}
            for c in cards:
                bits[c["n"]] = c["lg"]
                for part in c["n"].split(" // "):
                    bits.setdefault(part, c["lg"])
            _LEGAL["bits"] = bits
        except (OSError, ValueError, KeyError):
            return False
    if fmt not in _LEGAL["fmts"]:
        return False
    b = 1 << _LEGAL["fmts"].index(fmt)
    return all(_LEGAL["bits"].get(n, 0) & b for sec in ("main", "side") for n in (deck.get(sec) or {}))


def create(owner, d):
    t, fmt = d.get("type"), str(d.get("format") or "").lower()[:40]
    if t not in TYPES:
        raise ValueError("Tipo de torneio desconhecido.")
    ps = d.get("players")
    lo, hi = TYPES[t]
    if not isinstance(ps, list) or not lo <= len(ps) <= hi:
        raise ValueError(f"Este tipo de torneio leva entre {lo} e {hi} participantes.")
    casual = bool(d.get("casual"))
    cmd = sim.GAME_TYPE.get(fmt, "Constructed") != "Constructed" and not casual
    cross = bool(d.get("cross")) and not casual and fmt in CROSS  # decks legais de formatos «menores» (ex.: Modern num Legacy)
    meta_ok = lambda ref: re.fullmatch(r"(%s)-\d{1,10}|edhrec-[a-z0-9-]{1,120}" % "|".join(sim.META_FORMATS), ref) if casual else \
        ref.startswith(fmt + "-") or fmt in sim.EDH_FORMATS and ref.startswith("edhrec-") or \
        cross and any(ref.startswith(f + "-") for f in CROSS[fmt])  # noqa: E731
    diffs = {x[0] for x in sim.DIFFICULTIES}
    misto = bool(d.get("misto")) and not d.get("free")
    room = d.get("free") or misto
    players, decks = [], []
    with db() as con:
        for x in ps:
            x = x if isinstance(x, dict) else {}
            src, ref, deck = x.get("src"), str(x.get("ref") or "")[:140], None
            if src == "meus":
                r = con.execute("SELECT body FROM decks WHERE id=? AND owner=? AND deleted IS NULL", (ref, owner)).fetchone()
                deck = json.loads(r[0]) if r else None
                if deck and not casual and deck.get("casual"):
                    raise ValueError(f"«{deck.get('name')}» é um deck casual: só entra em torneios casuais.")
                if deck and not casual and str(deck.get("format") or "").lower() != fmt and not (cross and legal_in(deck, fmt)):
                    raise ValueError(f"«{deck.get('name')}» não é um deck de {fmt}" + (" nem é legal nele." if cross else ": num torneio todos jogam o mesmo formato."))
                if deck and not casual and deck.get("casual"):
                    raise ValueError(f"«{deck.get('name')}» é um deck casual: só entra em torneios casuais.")
            elif src == "draft" and fmt == "limited":  # um bot de um draft/selado meu (limited.py): «<evento>:<lugar>»
                try:
                    eid, seat = ref.split(":")
                    deck = limited.deck_of(limited.load(DATA, eid, owner), int(seat))
                except (KeyError, ValueError, IndexError):
                    deck = None
            # do meta: do formato (ou dos menores com «cross»); de outro formato (ex.: o campeão de um torneio com formatos
            # menores, num torneio dos campeões) entra se for legal aqui — a verificação de legalidade logo abaixo diz porquê
            elif src == "meta" and (meta_ok(ref) or re.fullmatch(r"(%s)-\d{1,10}" % "|".join(sim.META_FORMATS), ref)):
                deck = sim.opponent(DATA, ref)
                if deck and not casual and not ref.startswith(fmt + "-") and not ref.startswith("edhrec-") and not legal_in(deck, fmt):
                    raise ValueError(f"«{deck.get('name')}» não é legal em {fmt}.")
            if not deck or not isinstance(deck.get("main"), dict) or not deck["main"]:
                nm = str(x.get("name") or "").strip()[:80]
                raise ValueError(f"«{nm}» não existe ou está vazio." if nm else "Um dos decks não existe ou está vazio.")
            if cmd and not deck.get("commanders"):
                raise ValueError(f"«{deck.get('name')}»: falta o comandante.")
            name = str(deck.get("name") or "Deck")[:120]
            same = sum(1 for p in players if re.sub(r" \(\d+\)$", "", p["name"]) == name)  # só o sufixo « (n)» posto aqui
            players.append({"name": f"{name} ({same + 1})" if same else name, "src": src, "ref": ref,
                            "difficulty": x.get("difficulty") if x.get("difficulty") in diffs else "default",
                            "format": str(deck.get("format") or (ref.split("-")[0] if src == "meta" else fmt)).lower()[:40]
                            .replace("edhrec", "commander"),
                            "cover": str(x.get("cover") or "")[:200],
                            "colors": "".join(c for c in str(x.get("colors") or "") if c in "WUBRG")[:5],
                            **({"com": True} if src == "meus" and deck.get("community") and not deck.get("friend") else {}),  # da comunidade (não é meu)
                            **({"fr": str(deck.get("friendName") or "?")[:40]} if src == "meus" and deck.get("friend") else
                               {"fr": str(x["byName"])[:40]} if room and x.get("byName") else {}),  # de um amigo convidado (ou o deck com que se sentou)
                            **({"me": True} if x.get("me") and src == "meus" and not any(p.get("me") for p in players) else {}),
                            # mesa livre / misto: de quem é o deck (quem o joga): o anfitrião ou um amigo
                            **({"by": x["by"] if re.fullmatch(r"host|guest:[a-f0-9]{12}", str(x.get("by") or "")) else
                                f"guest:{deck['friend']}" if src == "meus" and deck.get("friend") else "host"} if room else {}),
                            **({"ctl": True} if misto and x.get("plays") == "dono" else {})})  # misto: joga o dono (senão o bot)
            decks.append({k: deck.get(k) or ({} if k in ("main", "side") else []) for k in ("commanders", "main", "side")} |
                         ({"signature": deck["signature"]} if deck.get("signature") else {}) |
                         ({"art": deck["art"]} if isinstance(deck.get("art"), dict) and deck["art"] else {}) |  # artes próprias para o tabuleiro
                         ({"split": deck["split"]} if isinstance(deck.get("split"), dict) and deck["split"] else {}) |  # básicos divididos por artes
                         ({"prints": {n: {"id": p["id"]} for n, p in deck["prints"].items() if isinstance(p, dict) and p.get("id")}}
                          if isinstance(deck.get("prints"), dict) and deck["prints"] else {}))  # edições escolhidas
        first = players[0]  # gauntlet sem «o meu deck»: o desafiante é o 1.º da lista (antes do sorteio)
        if d.get("seeding") != "ordem":
            order = random.sample(range(len(players)), len(players))
            players, decks = [players[i] for i in order], [decks[i] for i in order]
        n = len(players)
        team = 3 if d.get("team") == 3 else 2
        if t == "equipas" and (n % team or not 3 <= n // team <= 8):
            raise ValueError(f"Com equipas de {team} são precisos entre {3 * team} e {8 * team} decks, em múltiplos de {team}.")
        # 2 contra 2 à mesma mesa: «equipas» (cada um com a sua vida) ou «2hg» (Two-Headed Giant, fora do Commander)
        table = d.get("table") if d.get("table") in ("equipas", "2hg") else "2hg" if d.get("table") is True else None
        table = table if t == "equipas" and team == 2 and not (cmd and table == "2hg") else None
        if t == "equipas" and d.get("seeding") != "ordem" and (d.get("bal_fmt") or d.get("bal_elo")):  # equipas equilibradas
            elo = elos(con, {"format": fmt, "players": players, **({"casual": True} if casual else {})})
            order = balance_teams([p["format"] for p in players], elo, team, bool(d.get("bal_fmt")), bool(d.get("bal_elo")))
            players, decks = [players[i] for i in order], [decks[i] for i in order]
        mixed = casual and len({p["format"] for p in players}) > 1
        bo = d.get("bo") if d.get("bo") in BO_OK and t != "mesas" and (d.get("bo") != 2 or t in BO2_OK) else 1
        rounds = None
        loops = d["loops"] if t == "rei" and d.get("loops") in (1, 2, 3) else None
        if t in ("suico", "mesas", "rei"):  # no rei da colina `rounds` é o número de partidas
            base = {"suico": math.ceil(math.log2(n)), "mesas": 3, "rei": 3 * (n - 1)}[t]
            if loops:  # rei da colina por voltas: em cada uma todos da fila desafiam uma vez
                d = {**d, "rounds": loops * (n - 1)}
            try:
                rounds = max(n - 1 if t == "rei" else 1, min(REI_MAX if t == "rei" else base + 3, int(d.get("rounds") or base)))  # rei: todos jogam pelo menos uma vez
                if t == "suico":  # mais rondas que isto obriga a repetir adversários (ou a dar 2 isenções)
                    rounds = min(rounds, n - 1 if n % 2 == 0 else n)
            except (TypeError, ValueError):
                rounds = base
        me = next((i for i, p in enumerate(players) if p.pop("me", None)), None)
        jogo = t == "jogo"
        if jogo:  # por dentro é uma eliminação de 2 (melhor de N) ou uma ronda de mesas de 3–4
            t, rounds = ("elim", None) if n == 2 else ("mesas", 1)
            bo = bo if n == 2 else 1
        st = build(t, n, bo, False if jogo else bool(d.get("third")), rounds, me if me is not None else players.index(first), team,
                   table, [p["format"] for p in players] if mixed and d.get("same_fmt") and not table else None)
        if jogo:
            st["jogo"] = True
        if table:
            st["table"] = table
        st.update(format=fmt, players=players, decks=decks, **({"casual": True} if casual else {}), **({"me": me} if me is not None else {}))
        if misto and all(p.get("ctl") for p in players):  # misto só com pessoas: é um torneio de mesa livre
            misto, d = False, {**d, "free": True}
            for p in players:
                p.pop("ctl", None)
        if misto and (cmd or t == "mesas" or table):
            raise ValueError("Com bots no torneio misto não há Commander nem mesas de 3–4 (o Forge Play é um contra um). Para isso, jogam todos eles mesmos.")
        if d.get("strict") and (cmd or t in ("mesas", "equipas") or table):
            raise ValueError("A mesa estrita é 1 contra 1 sem Commander (o Forge faz cumprir as regras entre duas pessoas).")
        if d.get("strict"):  # pessoa contra pessoa na mesa estrita (o Forge com as duas) em vez da mesa livre
            st["strict"] = True
        if d.get("free"):  # mesa livre: sem bots; cada partida joga-se numa mesa livre entre os donos dos decks
            st.update(free=True, friends=True, start_at=0)
        elif misto:  # misto: cada partida joga-se conforme quem joga cada deck (ver how())
            st.update(misto=True, friends=True)
            try:
                st["wait"] = max(0, min(120, int(d.get("wait") or 0)))  # minutos à espera das pessoas; depois joga o bot (0 = sem limite)
            except (TypeError, ValueError):
                pass
        elif d.get("play_me") and me is not None and t != "equipas":
            # os meus jogos jogo-os eu no Forge Play (1 contra 1 ou a minha mesa de 3–4, Commander incluído); os outros são
            # bot contra bot. Equipas (2 contra 2 / Two-Headed Giant) ficam de fora: o Forge Play não tem parceiro de equipa
            st["play_me"] = True
        if d.get("tie") in TIES and t != "mesas" and not (d["tie"] == "clock" and bo == 1):  # o contra-relógio pede mais de um jogo
            st["tie"] = d["tie"]
        if d.get("noside") and bo > 1:  # série sem sideboard entre jogos (bots e pessoas)
            st["noside"] = True
        if casual and d.get("life") in sim.LIVES:
            st["life"] = d["life"]
        if t == "rei" and loops:
            st["loops"] = loops
        st.update(sim.game_time(d))  # tempo por jogo, o que acontece no fim dele e o tempo para decidir (mesa estrita)
        st["ranked"] = ranked_rule(st)
        # começo: START_WAIT s para apostar (ou, com hold, só quando o dono carregar em «Começar»)
        st.update(start_at=0 if st.get("free") else time.time() + START_WAIT, **({"hold": True} if d.get("hold") else {}))
        if cross:
            st["cross"] = True
        if d.get("friends_open"):
            st["friends_open"] = True  # nasceu de uma sala: os amigos convidados veem-no ao vivo e apostam
        if any(p.get("fr") for p in players) and all(p["src"] == "meus" and not p.get("com") for p in players):
            st["friends"] = True  # só eu e amigos: troféu com contorno de amigos em vez do azul
        if d.get("podiums") and not d.get("champions"):  # liga dos pódios: troféus normais que valem menos
            st["podiums"] = True
        if d.get("champions"):  # torneio dos campeões (vencedores de torneios anteriores): o 1.º leva o troféu de platina
            st["champions"] = True
        tid = uuid.uuid4().hex[:12]
        name = str(d.get("name") or "").strip()[:120] or ("Jogo avulso" if st.get("jogo") else "Torneio")
        con.execute("INSERT INTO tournaments VALUES (?,?,?,?,?,?,?,?,?,?)",  # tipo «jogo» na lista; por dentro elim/mesas
                    (tid, owner, time.time(), name, "jogo" if st.get("jogo") else t, fmt, "running", None, n, json.dumps(st, ensure_ascii=False)))
    return tid


def public(row):
    tid, ts, name, t, fmt, status, champ, n, state = row
    st = json.loads(state)
    st.pop("decks", None)
    st.pop("hsb", None)  # as listas do sideboard das pessoas (side_pick), como os decks
    for m in st["matches"] if st.get("misto") or st.get("free") or st.get("play_me") else ():
        if -1 not in m["p"]:  # (com um lugar por decidir ainda não se sabe)
            m["how"] = how(st, m)  # 🤖 Forge · 🎮 Forge Play · 🃏 mesa livre
    lives = []  # todas as partidas no Forge (com vários jogos ao mesmo tempo há mais do que uma); `live` = a 1.ª
    for m in (m for m in st["matches"] if m.get("job")):
        s = sim.status(m["job"]) or {"status": "queued"}
        lives.append({"match": m["id"], "job": m["job"], "status": s["status"], "position": s.get("position"), "seats": m.get("seats")})
    live = lives[0] if lives else None
    return {"id": tid, "ts": ts, "name": name, "type": t, "format": fmt, "status": status, "champion": champ, "n": n,
            **st, "standings": standings(st), "live": live, "lives": lives, "me_state": me_state(st),
            "starts_in": None if st.get("hold") else max(0.0, round(st.get("start_at", 0) - time.time(), 1)),
            **({"teams": team_table(st)} if t == "equipas" else {}), **({"hill": hill(st)} if t == "rei" else {}),
            **({"group_tabs": [group_table(st, g) for g in range(len(st["groups"]))]} if t == "grupos" else {}),
            "podium": st.get("podium") or (podium(st) if over(st) else None)}


def people_avs(con, owner, st):
    """As imagens de perfil das pessoas por detrás dos decks (avatars.py): {índice do jogador: imagem}. Nas salas (by) de
    todos, quem aloja incluído; nos outros torneios só os decks de amigos (o deck guarda de quem é)."""
    av = avatars.many(con, owner)
    out = {}
    for i, p in enumerate((st.get("players") or []) if av else []):
        w = p.get("by")
        if not w and p.get("fr") and p.get("src") == "meus":
            r = con.execute("SELECT json_extract(body, '$.friend') FROM decks WHERE id=? AND owner=?", (str(p.get("ref")), owner)).fetchone()
            w = r and r[0] and f"guest:{r[0]}"
        if w and av.get(w):
            out[str(i)] = av[w]
    return out


def similarity(a, b):
    """Semelhança entre duas listas (0–1): soma dos mínimos / soma dos máximos das quantidades de cada carta, o
    comandante conta como uma cópia (o mesmo que web/src/DeckCompare.jsx)."""
    def q(d):
        m = dict(d.get("main") or {})
        for n in d.get("commanders") or []:
            m[n] = m.get(n, 0) + 1
        return m
    A, B = q(a), q(b)
    hi = sum(max(A.get(n, 0), B.get(n, 0)) for n in set(A) | set(B))
    return sum(min(A.get(n, 0), B.get(n, 0)) for n in set(A) | set(B)) / hi if hi else 0.0


SAME = 0.9  # um troféu conta enquanto a lista de hoje tiver ≥ 90% da que ganhou (mudou no máximo 10%)


def trophy_cut(con, owner):
    """Hora a partir da qual contam os troféus (Definições › repor os troféus); 0 = desde sempre. Os torneios ficam no
    registo; só os pódios de antes deixam de dar troféus (Biblioteca, hall da fama e galeria)."""
    try:
        r = con.execute("SELECT v FROM ratings_kv WHERE k=?", (f"trophies_reset:{owner}",)).fetchone()
    except sqlite3.OperationalError:
        return 0
    return float(json.loads(r[0])) if r else 0


# Valor de um troféu: o mesmo que web/src/trophyvalue.js (trophyValue); aqui só para o desempenho (perf em trophies)
TIER_PTS = {"plat": 1000, "safira": 300, "rubi": 150, 1: 100, 2: 40, 3: 15}
KIND_W = {"grupos": 1.3, "dupla": 1.25, "suico": 1.2, "liga": 1.15, "elim": 1, "mesas": 1, "equipas": 0.9, "rei": 0.8, "gauntlet": 0.7}
PERF_K = 10  # desempenho: puxado para a média do campo como se o deck tivesse mais 10 torneios exatamente na média


def n_real(st):
    """Partidas a sério (sem isenções nem as que não se jogaram): a duração do torneio no valor dos troféus."""
    return sum(1 for m in st["matches"] if not m.get("bye") and not m.get("skip"))


def trophy_w(typ, st):
    """Peso do torneio (tudo menos os pontos do lugar): tipo × jogadores × duração × azul × liga dos pódios."""
    n, m = st["n"], n_real(st)
    typical = {"rei": 3 * (n - 1), "suico": math.ceil(math.log2(n)) * (n // 2), "mesas": 3 * math.ceil(n / 4)}.get(typ) if n > 1 else None
    return (KIND_W.get(typ, 1) * min(1.6, max(0.6, math.sqrt(n / 8))) * (min(1.5, max(0.5, math.sqrt(m / typical))) if typical and m else 1)
            * (1 if ranked(st) else 0.5) * (0.6 if st.get("podiums") and not st.get("champions") else 1))


def trophies(con, owner):
    """{id do deck: [pódios em torneios: ouro, prata e bronze, cada lugar do mais recente]}: resumo de cada um (data, tipo,
    formato, nº de decks, lugar, registo, 1.º e 2.º lugar) e `same` = semelhança da lista de hoje com a do torneio;
    `valid` = same ≥ SAME (o troféu só conta enquanto a lista não mudar mais de 10%).
    `_perf` = {"src:ref": {k: torneios jogados, q: desempenho, rec: {torneio: [V, D, E] nos pódios]}}} de todos os decks que jogaram (meus, amigos, meta): q =
    pontos de troféus ganhos ÷ os esperados (cada torneio reparte os pontos do pódio pelos n decks: a média do campo é 1),
    puxado para 1 com PERF_K torneios a mais na média. Os meus decks só contam os torneios em que a lista ainda vale
    (mesma regra dos troféus). As estrelas brancas juntam-lhe os pontos (web/src/trophyvalue.js trophyStars)."""
    cur = {i: json.loads(b or "{}") for i, b in con.execute(
        "SELECT id, body FROM decks WHERE owner=? AND (deleted IS NULL OR deleted=0)", (owner,))}
    out, cut, acc = {}, trophy_cut(con, owner), {}  # acc: deck -> [torneios, pontos ganhos, pontos esperados, registos]
    for tid, ts, name, typ, fmt, raw in con.execute("SELECT id, ts, name, type, format, state FROM tournaments"
                                                    " WHERE owner=? AND status='done' ORDER BY ts DESC", (owner,)):
        st = json.loads(raw)
        if st.get("champion") is None or not st.get("decks") or ts < cut or st.get("jogo"):  # jogos avulsos não dão troféus
            continue
        pod, rows = podium(st), {x["i"]: x for x in standings(st)}
        sims = {i: similarity(st["decks"][i], cur[p["ref"]]) for i, p in enumerate(st["players"])
                if p.get("src") == "meus" and p.get("ref") in cur and i < len(st["decks"])}
        w = trophy_w(typ, st)
        won = {x["i"]: TIER_PTS[{1: "plat", 2: "safira", 3: "rubi"}[x["place"]] if st.get("champions") else x["place"]] * w for x in pod}
        exp = sum(won.values()) / st["n"]
        for i, p in enumerate(st["players"]):
            if sims.get(i, 1) >= SAME:
                a = acc.setdefault(f"{p.get('src')}:{p.get('ref')}", [0, 0.0, 0.0, {}])
                a[0] += 1; a[1] += won.get(i, 0); a[2] += exp  # noqa: E702
        for x in pod:  # ouro, prata e bronze (empates no 3.º: todos bronze)
            row = rows.get(x["i"], {})
            if f"{x.get('src')}:{x.get('ref')}" in acc:  # o registo do pódio (V/D/E) de qualquer deck: a vista do deck na galeria
                acc[f"{x.get('src')}:{x.get('ref')}"][3][tid] = [row.get("v", 0), row.get("d", 0), row.get("e", 0)]
            if x.get("src") != "meus" or x.get("ref") not in cur:
                continue
            same = round(sims[x["i"]], 3)
            out.setdefault(x["ref"], []).append({
                "tid": tid, "ts": ts, "name": name, "type": typ, "format": fmt, "n": st["n"], "m": n_real(st), "casual": not ranked(st),
                "place": x["place"], "platinum": bool(st.get("champions")) and x["place"] == 1, "champions": bool(st.get("champions")), "podiums": bool(st.get("podiums")), "friends": bool(st.get("friends")),
                "rec": [row.get("v", 0), row.get("d", 0), row.get("e", 0)],
                "first": [y["name"] for y in pod if y["place"] == 1 and y["i"] != x["i"]],
                "second": [y["name"] for y in pod if y["place"] == 2 and y["i"] != x["i"]], "same": same, "valid": same >= SAME})
    for v in out.values():
        v.sort(key=lambda t: (t["place"], -t["ts"]))
    if acc:
        out["_perf"] = {k: {"k": n, "q": round((a + PERF_K * e / n) / (e + PERF_K * e / n), 3), **({"rec": r} if r else {})}
                        for k, (n, a, e, r) in acc.items() if e}
    return out


@contextlib.contextmanager
def locked(con):
    """O LOCK com o commit lá dentro: o step() (que também o segura) nunca lê um estado por gravar e o escreve por cima."""
    with LOCK:
        yield
        con.commit()


def route(method, path, owner, body=None, bettor=None):
    """/api/tournaments… -> (código, objeto). `bettor`: de quem é a carteira das apostas (um convidado aposta com a sua)."""
    bettor = bettor or owner
    parts = path.split("?")[0].strip("/").split("/")[2:]
    tid = parts[0] if parts and len(parts[0]) == 12 and parts[0].isalnum() else None
    if method == "GET" and parts == ["trophies"]:
        with db() as con:
            return 200, trophies(con, owner)
    if method == "POST" and parts == ["trophies-reset"]:  # Definições: os troféus recomeçam (os torneios ficam no registo)
        if (body or {}).get("confirm") != "REPOR":
            return 400, {"erro": "Falta a confirmação."}
        with db() as con:
            con.execute("INSERT OR REPLACE INTO ratings_kv (k, v) VALUES (?, ?)", (f"trophies_reset:{owner}", json.dumps(time.time())))
        return 200, {"ok": True}
    if method == "POST" and parts == ["wallet-reset"]:  # separador Apostas: a carteira volta às moedas do começo
        if (body or {}).get("confirm") is not True:
            return 400, {"erro": "Falta a confirmação."}
        with db() as con:
            wallet(con, bettor)
            con.execute("UPDATE wallets SET coins=? WHERE owner=?", (START_COINS, bettor))
            k = f"wallet_resets:{bettor}"
            r = con.execute("SELECT v FROM ratings_kv WHERE k=?", (k,)).fetchone()
            con.execute("INSERT OR REPLACE INTO ratings_kv (k, v) VALUES (?, ?)", (k, json.dumps((json.loads(r[0]) if r else []) + [time.time()])))
            return 200, bets_all(con, bettor)
    if method == "GET" and parts == ["bets"]:  # separador Apostas: todas as minhas apostas, com os nomes
        with db() as con:
            return 200, bets_all(con, bettor)
    if parts and not tid:
        return 404, {"erro": "não existe"}
    if method == "POST" and not parts:
        try:
            return 201, {"id": create(owner, body or {})}
        except ValueError as e:
            return 400, {"erro": str(e)}
    with db() as con:
        if method == "GET" and not parts:
            # ?status=running: só os que estão a decorrer (a barra do topo pergunta de 15 em 15 s e não precisa do registo inteiro)
            m = re.fullmatch(r"status=(running|paused|done|cancelled)", path.partition("?")[2])
            only = m and m.group(1)
            rows = con.execute("SELECT id, ts, name, type, format, status, champion, n, json_extract(state, '$.casual'),"
                               " json_extract(state, '$.podium'), json_extract(state, '$.me'), json_extract(state, '$.champions'),"
                               " COALESCE(json_extract(state, '$.ranked'), json_extract(state, '$.casual') IS NULL AND EXISTS (SELECT 1 FROM json_each(state, '$.players') WHERE json_extract(value, '$.src') = 'meta')),"
                               " json_array_length(state, '$.matches'), json_extract(state, '$.podiums'), json_extract(state, '$.friends'),"
                               " (SELECT COUNT(*) FROM tournament_games WHERE tid=tournaments.id),"  # jogos jogados (painel do Registo)
                               " EXISTS (SELECT 1 FROM json_each(state, '$.players') WHERE json_extract(value, '$.src') = 'meus'"
                               "  AND json_extract(value, '$.fr') IS NULL AND json_extract(value, '$.com') IS NULL),"  # tem decks meus
                               " json_extract(state, '$.table') FROM tournaments WHERE owner=?" + (" AND status=?" if only else "") + " ORDER BY ts DESC",
                               (owner, *([only] if only else []))).fetchall()
            cut = trophy_cut(con, owner)
            out = [{**dict(zip(("id", "ts", "name", "type", "format", "status", "champion", "n", "casual", "podium", "me", "champions", "ranked", "m", "podiums", "friends", "g", "mine", "table"), r)),
                    **({"old": True} if r[1] < cut else {})} for r in rows]  # old: de antes de repor os troféus
            for x in out:  # os acabados antes de haver pódio calculam-no agora
                x["podium"] = json.loads(x["podium"]) if x["podium"] else podium(json.loads(con.execute(
                    "SELECT state FROM tournaments WHERE id=?", (x["id"],)).fetchone()[0])) if x["champion"] is not None else None
                for p in x["podium"] or []:  # pódios guardados antes de haver com/fr: vêm dos jogadores
                    if p.get("src") == "meus" and "com" not in p and "fr" not in p:
                        c, f = con.execute("SELECT json_extract(state, '$.players[' || ? || '].com'), json_extract(state, '$.players[' || ? || '].fr')"
                                           " FROM tournaments WHERE id=?", (p["i"], p["i"], x["id"])).fetchone()
                        p.update({k: v for k, v in (("com", c), ("fr", f)) if v})
            return 200, out
        row = con.execute("SELECT id, ts, name, type, format, status, champion, n, state FROM tournaments WHERE id=? AND owner=?",
                          (tid, owner)).fetchone()
        if not row:
            return 404, {"erro": "Esse torneio não existe."}
        if method == "GET" and len(parts) == 1:
            return 200, {**public(row), "you": "host" if bettor == owner else bettor, **({"pav": pav} if (pav := people_avs(con, owner, json.loads(row[8]))) else {})}
        if method == "GET" and len(parts) == 3 and parts[1] == "games" and parts[2].isdigit():
            r = con.execute("SELECT game FROM tournament_games WHERE id=? AND tid=?", (int(parts[2]), tid)).fetchone()
            if not r:
                return 404, {"erro": "Esse jogo não existe."}
            g, ds = json.loads(zlib.decompress(r[0])), json.loads(row[8]).get("decks") or []
            st, mine = json.loads(row[8]), {}
            for p in st.get("players") or []:  # os meus decks: as artes de agora (edições e básicos divididos escolhidos no Construir)
                if p.get("src") == "meus" and p.get("ref") not in mine:
                    r2 = con.execute("SELECT body FROM decks WHERE id=? AND owner=?", (p.get("ref"), owner)).fetchone()
                    mine[p.get("ref")] = sim.art_map(json.loads(r2[0])) if r2 else {}
            P = st.get("players") or []
            arts = lambda i: {**sim.art_map(ds[i]), **(mine.get(P[i].get("ref"), {}) if i < len(P) and P[i].get("src") == "meus" else {})}  # noqa: E731
            g["arts"] = {"abcd"[k]: m for k, i in enumerate(g.get("seats") or []) if k < 4 and isinstance(i, int) and i < len(ds) and (m := arts(i))}
            return 200, g
        if method == "POST" and len(parts) == 2 and parts[1] in ("ready", "open", "result"):  # torneio de mesa livre
            who = "host" if bettor == owner else bettor
            with locked(con):
                st = json.loads(con.execute("SELECT state FROM tournaments WHERE id=?", (tid,)).fetchone()[0])
                m = next((x for x in st["matches"] if x["id"] == str((body or {}).get("mid"))), None)
                kind = m and how(st, m)
                if not m or m["st"] != "ready" or row[5] != "running" or not started(st) or \
                        kind == "forge" or kind == "play" and parts[1] != "result":  # resultado: mesa livre ou Forge Play
                    return 409, {"erro": "Essa partida não está à espera de jogadores."}
                owners = {ctl(st, i) for i in m["p"]}
                if parts[1] == "ready":  # «Pronto»: com todos os donos dos decks prontos, a mesa abre
                    if who not in owners:
                        return 403, {"erro": "Não jogas esta partida."}
                    rdy, on = set(m.get("rdy") or []), (body or {}).get("on")
                    on = who not in rdy if on is None else bool(on)
                    rdy = rdy | {who} if on else rdy - {who}
                    m["rdy"] = sorted(rdy)
                    if not m.get("table") and owners <= rdy:
                        start_pvp(st, m, owner) if kind == "pvp" else open_table(con, owner, st, m, row[2])
                elif who != "host":
                    return 403, {"erro": "Só quem aloja pode fazer isto."}
                elif parts[1] == "open" and not m.get("table"):  # quem aloja abre já a mesa
                    start_pvp(st, m, owner) if kind == "pvp" else open_table(con, owner, st, m, row[2])
                elif parts[1] == "result":  # quem aloja marca o resultado do jogo (índice do jogador no torneio, None = empate)
                    w = (body or {}).get("w")
                    if w is not None and w not in m["p"]:
                        return 400, {"erro": "Esse deck não joga esta partida."}
                    if kind in ("play", "pvp"):  # o jogo do Forge Play em curso pára: conta o que quem aloja marcou
                        drop_play(m, owner)
                    m.setdefault("seats", list(m["p"]))
                    table_game(con, tid, st, m, None if w is None else m["seats"].index(w), owner, "Marcado por quem aloja")
                    resolve(st)
                save(con, tid, st)
                return 200, {"match": m, "you": who}
        if method == "POST" and len(parts) == 2 and parts[1] == "play":  # o meu jogo seguinte no Forge Play {mid}
            who = "host" if bettor == owner else bettor
            with locked(con):
                st = json.loads(con.execute("SELECT state FROM tournaments WHERE id=?", (tid,)).fetchone()[0])
                m = next((x for x in st["matches"] if x["id"] == str((body or {}).get("mid"))), None)
                if not m or how(st, m) != "play" or m["st"] != "ready" or row[5] != "running" or not started(st):
                    return 409, {"erro": "Essa partida não está à tua espera."}
                if who not in {ctl(st, i) for i in m["p"]}:
                    return 403, {"erro": "Não jogas esta partida."}
                if m.get("play") and (r := playnet.result(m["play"])) and not r["ended"]:
                    return 200, {"sid": m["play"]}  # já está a decorrer: volta à mesa
                name = str((body or {}).get("name") or "")[:30] or "Tu"
                try:  # jogo 2+ da partida: primeiro o sideboard (o browser volta com a lista escolhida em `deck`)
                    pick = side_pick(st, m, who, (body or {}).get("deck"))
                except ValueError as e:
                    return 400, {"erro": str(e)}
                if pick:
                    return 200, {"side": pick}
                if not play_room():  # sem lugar (ou RAM) agora: fica na fila e o runner abre-o quando houver
                    m["want"] = {"by": who, "name": name, "ts": m.get("want", {}).get("ts") or time.time()}
                    save(con, tid, st)
                    return 200, {"queued": True}
                try:
                    start_play(st, m, tid, owner, who, name)
                except ValueError as e:
                    return 400, {"erro": str(e)}
                save(con, tid, st)
            return 200, {"sid": m["play"]}
        if method == "POST" and len(parts) == 2 and parts[1] == "bot":  # quem aloja: esta partida joga-a o bot {mid}
            if bettor != owner:
                return 403, {"erro": "Só quem aloja pode fazer isto."}
            with locked(con):
                st = json.loads(con.execute("SELECT state FROM tournaments WHERE id=?", (tid,)).fetchone()[0])
                m = next((x for x in st["matches"] if x["id"] == str((body or {}).get("mid"))), None)
                if not m or m["st"] != "ready" or how(st, m) == "forge":
                    return 409, {"erro": "Essa partida não está à espera de pessoas."}
                to_bot(st, m, owner, "Quem aloja deu a partida ao bot.")
                save(con, tid, st)
                return 200, {"match": m}
        if method == "GET" and len(parts) == 2 and parts[1] == "bets":
            return 200, bets_view(con, bettor, tid, row[5], json.loads(row[8]))
        if method == "POST" and len(parts) == 2 and parts[1] == "bets":
            with locked(con):  # o step() também segura o LOCK: a janela não fecha a meio da aposta
                status, state = con.execute("SELECT status, state FROM tournaments WHERE id=?", (tid,)).fetchone()
                try:
                    place(con, bettor, tid, status, json.loads(state), body or {})
                except ValueError as e:
                    return 400, {"erro": str(e)}
            return 201, bets_view(con, bettor, tid, status, json.loads(state))
        if method == "DELETE" and len(parts) == 1:  # só este torneio, pelo id
            with locked(con):
                settle(con, tid, json.loads(row[8]), cancelled=True)
                stop(con, tid, row[8])
                import backup  # marca de apagado: os outros aparelhos também o apagam (e repõe-se em Definições › Dados durante 30 dias)
                backup.tomb(con, "tournament", tid, owner, data=backup.deleted_tournament(con, tid))
                con.execute("DELETE FROM tournament_games WHERE tid=?", (tid,))
                con.execute("DELETE FROM tournaments WHERE id=? AND owner=?", (tid, owner))
            return 200, {"ok": True}
        if method == "POST" and len(parts) == 2 and parts[1] == "start":  # «Começar» / «Começar já»
            with locked(con):
                row = con.execute("SELECT status, state FROM tournaments WHERE id=?", (tid,)).fetchone()
                st = json.loads(row[1])
                st.pop("hold", None)
                st["start_at"] = time.time()
                con.execute("UPDATE tournaments SET state=? WHERE id=?", (json.dumps(st, ensure_ascii=False), tid))
            return 200, {"status": row[0]}
        if method == "POST" and len(parts) == 2 and parts[1] in ("pause", "resume", "cancel"):
            with locked(con):
                status = con.execute("SELECT status FROM tournaments WHERE id=?", (tid,)).fetchone()[0]
                if status in ("done", "cancelled"):
                    return 409, {"erro": "Este torneio já acabou."}
                if parts[1] == "cancel":
                    stop(con, tid, con.execute("SELECT state FROM tournaments WHERE id=?", (tid,)).fetchone()[0])
                new = {"pause": "paused", "resume": "running", "cancel": "cancelled"}[parts[1]]
                con.execute("UPDATE tournaments SET status=? WHERE id=?", (new, tid))
                if new == "cancelled":
                    settle(con, tid, json.loads(con.execute("SELECT state FROM tournaments WHERE id=?", (tid,)).fetchone()[0]), cancelled=True)
            return 200, {"status": new}
    return 404, {"erro": "rota desconhecida"}


def stop(con, tid, state):
    """Pára já o jogo em curso deste torneio (cancelar/apagar)."""
    with LOCK:
        st = json.loads(state)
        for m in st["matches"]:
            if m.get("job"):
                sim.cancel(m.pop("job"))
                m.pop("seats", None)
                m.pop("sb", None)
        con.execute("UPDATE tournaments SET state=? WHERE id=?", (json.dumps(st, ensure_ascii=False), tid))


# ---------- apostas: moedas virtuais (🪙), nada se compra nem vale dinheiro ----------
# Carteira por dono (1000 ao começar; abaixo de 50 recebe um subsídio até 100, uma vez por dia, ao abrir o torneio).
# Apostas no campeão (até começar a 2.ª ronda) e no vencedor de uma partida/mesa (até o Forge a começar).
# Probabilidades pelo Elo (força 10^(elo/400); a dois é ratings.expected()); o campeão por Monte Carlo do resto do torneio.
# Odd = 0,95 / p entre 1,05 e 50, fixa no momento da aposta. Liquida-se em save(); cancelar/apagar devolve tudo.

START_COINS, SUBSIDY, BROKE, MC_RUNS = 1000, 100, 50, 400
_ODDS = {}  # (tid, assinatura do estado) -> odds; ponytail: cache em memória, limpa-se toda aos 64


def wallet(con, owner, top=False):
    con.execute("INSERT OR IGNORE INTO wallets VALUES (?,?,NULL)", (owner, START_COINS))
    coins, last = con.execute("SELECT coins, subsidy FROM wallets WHERE owner=?", (owner,)).fetchone()
    today = time.strftime("%Y-%m-%d")
    if top and coins < BROKE and last != today:
        coins, last = SUBSIDY, today
        con.execute("UPDATE wallets SET coins=?, subsidy=? WHERE owner=?", (coins, today, owner))
    return {"coins": coins, "subsidy": last == today}


def elos(con, st):
    """Elo atual de cada participante no formato do torneio (o casual primeiro se o torneio conta para o casual)."""
    fmts = [st["format"]] if counts_yellow(st) else ["casual", st["format"]]
    out = []
    for p in st["players"]:
        key, r = ("deck:" if p["src"] == "meus" else "meta:") + str(p["ref"]), None
        for f in fmts:
            try:
                r = r or con.execute("SELECT elo FROM ratings WHERE key=? AND format=?", (key, f)).fetchone()
            except sqlite3.OperationalError:  # sem tabela de ratings: todos a 1500
                break
        out.append(r[0] if r else 1500.0)
    return out


def win_probs(m, elo):
    if m.get("b") == "T":  # 2 contra 2: a equipa vale a média do Elo dos dois; cada deck tem a probabilidade da equipa
        a, b = (sum(elo[i] for i in m["p"][k:k + 2]) / 2 for k in (0, 2))
        pa = 1 / (1 + 10 ** ((b - a) / 400))
        return [pa, pa, 1 - pa, 1 - pa]  # (o sorteio do Monte Carlo normaliza os pesos)
    s = [10 ** (elo[i] / 400) for i in m["p"]]
    return [x / sum(s) for x in s]


def to_odds(p):
    return round(min(50.0, max(1.05, 0.95 / p)) if p > 0 else 50.0, 2)


def champ_probs(st, elo, runs=MC_RUNS, rng=random):
    """Joga o resto do torneio `runs` vezes com as probabilidades do Elo -> probabilidade de cada um ser campeão."""
    cnt, base = [0] * st["n"], json.dumps(st["matches"])
    for _ in range(runs):
        s = {**st, "matches": json.loads(base), "champion": None}
        while s["champion"] is None:
            todo = [m for m in s["matches"] if m["st"] == "ready"]
            if not todo:
                break
            for m in todo:
                k = rng.choices(range(len(m["p"])), win_probs(m, elo))[0]
                w = m["p"][k]
                if m["b"] == "P":
                    m.update(st="done", win=w, pl=[w] + rng.sample([x for x in m["p"] if x != w], len(m["p"]) - 1))
                else:
                    h = len(m["p"]) // 2  # 2 contra 2: k é um lugar; ganha a equipa dele
                    k //= h
                    m.update(st="done", win=m["p"][k * h], lose=m["p"][(1 - k) * h], w=[1, 0] if k == 0 else [0, 1])
            resolve(s)
        for c in champs(s):  # equipas: conta para cada deck da equipa campeã
            cnt[c] += 1
    return [c / runs for c in cnt]


def champ_open(st, status):
    # gauntlet: sem apostas no campeão (é sempre o desafiante ou ninguém)
    return status in ("running", "paused") and not over(st) and st["type"] != "gauntlet" and \
        not any(m["r"] >= 2 and (m.get("job") or m["g"]) for m in st["matches"])


def match_open(m, status):  # até o 1.º jogo começar (no Forge, no Forge Play ou à mesa livre)
    return status in ("running", "paused") and m["st"] == "ready" and not (m.get("job") or m.get("play") or m.get("table")) and not m["g"]


def odds_of(con, tid, st, status):
    sig = (tid, status, tuple((m["st"], bool(m.get("job") or m.get("play") or m.get("table")), len(m["g"])) for m in st["matches"]))
    o = _ODDS.get(sig)  # outro pedido pode limpar a cache entre o teste e a leitura: lê-se uma vez só
    if o is None:
        elo = elos(con, st)
        if len(_ODDS) > 64:
            _ODDS.clear()
        o = _ODDS[sig] = {"champ": [to_odds(p) if p > 0 else None for p in champ_probs(st, elo)] if champ_open(st, status) else None,  # None = já não pode ganhar
                          "match": {m["id"]: [to_odds(p) for p in win_probs(m, elo)] for m in st["matches"] if match_open(m, status)}}
    return o


def place(con, owner, tid, status, st, d):
    kind, pick = d.get("kind"), d.get("pick")
    try:
        stake = int(d.get("stake"))
    except (TypeError, ValueError):
        raise ValueError("Aposta inválida.") from None
    if not 1 <= stake <= wallet(con, owner)["coins"]:
        raise ValueError("Não tens moedas que cheguem para essa aposta.")
    o, mid = odds_of(con, tid, st, status), None
    if not isinstance(pick, int) or isinstance(pick, bool):
        raise ValueError("Aposta inválida.")
    if kind == "champ":
        if not o["champ"]:
            raise ValueError("As apostas no campeão já fecharam.")
        if not 0 <= pick < st["n"]:
            raise ValueError("Aposta inválida.")
        x = o["champ"][pick]
        if x is None:
            raise ValueError("Esse deck já não pode ganhar o torneio.")
    elif kind == "match":
        m = next((m for m in st["matches"] if m["id"] == d.get("mid")), None)
        if not m or m["id"] not in o["match"]:
            raise ValueError("As apostas nesta partida já fecharam.")
        if pick not in m["p"]:
            raise ValueError("Aposta inválida.")
        x, mid = o["match"][m["id"]][m["p"].index(pick)], m["id"]
    else:
        raise ValueError("Aposta inválida.")
    con.execute("UPDATE wallets SET coins=coins-? WHERE owner=?", (stake, owner))
    con.execute("INSERT INTO bets (owner, tid, kind, mid, pick, stake, odds, ts, status) VALUES (?,?,?,?,?,?,?,?, 'open')",
                (owner, tid, kind, mid, pick, stake, x, time.time()))


def settle(con, tid, st, cancelled=False):
    """Apostas abertas deste torneio -> ganhas (stake × odd), perdidas ou devolvidas (empate, isento, cancelado)."""
    ms = {m["id"]: m for m in st["matches"]}
    for bid, owner, kind, mid, pick, stake, x in con.execute(
            "SELECT id, owner, kind, mid, pick, stake, odds FROM bets WHERE tid=? AND status='open'", (tid,)).fetchall():
        if cancelled:
            res = "refund"
        elif kind == "champ":
            if not over(st):
                continue
            res = "won" if pick in champs(st) else "lost"
        else:
            m = ms.get(mid)
            if not m or m["st"] != "done":
                continue
            won = m["win"] == pick or m["b"] == "T" and (pick in m["p"][:2]) == (m["win"] in m["p"][:2])  # 2 contra 2: a equipa
            res = "refund" if m["win"] is None or m.get("skip") or m.get("bye") else "won" if won else "lost"
        pay = round(stake * x) if res == "won" else stake if res == "refund" else 0
        con.execute("UPDATE bets SET status=?, payout=? WHERE id=?", (res, pay, bid))
        if pay:
            con.execute("UPDATE wallets SET coins=coins+? WHERE owner=?", (pay, owner))


def bets_all(con, owner):
    """Todas as apostas do dono, da mais recente para a mais antiga, com o torneio e os decks pelo nome."""
    out, states = [], {}
    for r in con.execute("SELECT b.id, b.tid, b.kind, b.mid, b.pick, b.stake, b.odds, b.ts, b.status, b.payout, t.name, t.type, t.format, t.state"
                         " FROM bets b JOIN tournaments t ON t.id=b.tid WHERE b.owner=? ORDER BY b.id DESC", (owner,)):
        st = states.setdefault(r[1], json.loads(r[13]))
        names = [p.get("name", "?") for p in st.get("players", [])]
        m = next((m for m in st.get("matches", []) if m["id"] == r[3]), None) if r[2] == "match" else None
        out.append({**dict(zip(("id", "tid", "kind", "mid", "pick", "stake", "odds", "ts", "status", "payout", "tname", "type", "format"), r[:13])),
                    "who": names[r[4]] if 0 <= r[4] < len(names) else "?", "vs": [names[i] for i in m["p"] if i != r[4]] if m else [],
                    "casual": bool(st.get("casual"))})
    r = con.execute("SELECT v FROM ratings_kv WHERE k=?", (f"wallet_resets:{owner}",)).fetchone()
    return {**wallet(con, owner), "bets": out, "start": START_COINS, "resets": json.loads(r[0]) if r else []}


def bets_view(con, owner, tid, status, st):
    mine = [dict(zip(("id", "kind", "mid", "pick", "stake", "odds", "ts", "status", "payout"), r)) for r in con.execute(
        "SELECT id, kind, mid, pick, stake, odds, ts, status, payout FROM bets WHERE owner=? AND tid=? ORDER BY id DESC", (owner, tid))]
    return {**wallet(con, owner, top=True), "bets": mine, **odds_of(con, tid, st, status)}


# ---------- a thread que faz avançar os torneios ----------

REI_MAX = 200  # partidas no máximo num rei da colina (por omissão 3 × (decks − 1))
RANKED_META = 0.2  # parte mínima de decks do meta para um torneio ser «ranked»


def meta_needed(n):
    return max(1, math.ceil(RANKED_META * n - 1e-9))


def ranked_rule(st):
    """A regra atual (ao criar): não casual e pelo menos 20% de decks do meta."""
    return not st.get("casual") and sum(1 for p in st["players"] if p.get("src") == "meta") >= meta_needed(len(st["players"]))


def ranked(st):
    """Ranked = não casual e com pelo menos 20% de decks do meta (o meta é a referência das estrelas). Só estes contam para
    o rating normal (amarelo) e dão troféus normais; os outros contam no azul e no vermelho e os troféus saem casuais
    (azuis). Fica guardado ao criar; os torneios de antes desta regra mantêm a antiga (bastava um deck do meta)."""
    if "ranked" in st:
        return bool(st["ranked"])
    return not st.get("casual") and any(p.get("src") == "meta" for p in st["players"])


def counts_yellow(st):
    """O rating normal (amarelo) só se mexe nos torneios ranked (ver ranked())."""
    return ranked(st)


def life_weight(st):
    """Quanto pesa nos ratings um jogo com a vida mudada (casual): cada 10 a mais ou a menos que as regras tira 15%."""
    return max(0.55, 1 - 0.15 * abs(st["life"] - sim.base_life(st["format"], 2)) / 10) if st.get("life") else 1.0


def rate_rules(st, m, gs):
    """(peso, resultado para o 1.º lado) de cada jogo: a vida mudada e o fim pelo relógio pesam menos; uma partida decidida
    pela condição de vitória puxa o resultado de todos os seus jogos para quem a ganhou (TIE_W)."""
    ks = [round(life_weight(st) * (0.5 if x.get("tm") else 1), 3) for x in gs]
    s0 = [1.0 if x["w"] == m["p"][0] else 0.5 if x["w"] is None else 0.0 for x in gs]
    q = TIE_W.get((m.get("tie") or {}).get("r"), 0)
    return ks, [round(s + q * (float(m["win"] == m["p"][0]) - s), 3) for s in s0] if q else s0


def rate(con, tid, st, m, owner):
    """Partida a dois acabada -> ratings; isentos, 2.ª final saltada, mesas e 2 contra 2 ficam de fora."""
    if ratings is None or m["b"] in ("P", "T") or m.get("bye") or m.get("skip"):  # mesas e 2 contra 2: o Elo é a dois
        return
    a, b = m["p"]
    gs = [x for x in m["g"] if not x.get("x") and not x.get("h")]  # os jogos das pessoas não contam aqui
    games = ["a" if x["w"] == a else "b" if x["w"] == b else "draw" for x in gs]
    who = lambda i: ratings.ref(st["players"][i]["src"], st["players"][i]["ref"], st["players"][i]["name"], owner)  # noqa: E731
    if games:
        try:
            kw = {} if counts_yellow(st) else {"casual": True}
            kw["weights"], kw["scores"] = rate_rules(st, m, gs)
            if hasattr(ratings, "progs_of"):  # progresso rumo à vitória de cada um (estrelas vermelhas), dos jogos inteiros
                rows = dict(con.execute(f"SELECT id, game FROM tournament_games WHERE id IN ({','.join('?' * len(gs))})",
                                        [x["id"] for x in gs]).fetchall())
                kw["progs"] = [ratings.progs_of(json.loads(zlib.decompress(rows[x["id"]])), st.get("base") or st["format"],
                                                (sim.SIDES[x["s"].index(a)], sim.SIDES[x["s"].index(b)]))
                               if x["id"] in rows else None for x in gs]
            try:
                ratings.record_round(con, st["format"], a=who(a), b=who(b), games=games, source="torneio", round_id=f"{tid}:{m['id']}", **kw)
            except TypeError:  # ratings sem rating casual: os casuais ficam de fora
                if not kw:
                    raise
        except Exception as e:  # os ratings são um extra: o torneio segue
            print(f"[torneio {tid}] ratings: {e!r}", file=sys.stderr, flush=True)


def started(st):
    """Já pode jogar: passou o tempo de apostas e não está à espera do OK do dono."""
    return not st.get("hold") and time.time() >= st.get("start_at", 0)


def next_match(st):
    """A próxima partida a mandar para o Forge: pronta, sem trabalho, e sem nenhum deck que já esteja a jogar noutra mesa
    (com vários jogos ao mesmo tempo, cada deck joga uma partida de cada vez: o sideboard e a aprendizagem usam o jogo
    anterior). Os jogos da mesma partida são sempre seguidos: um trabalho = um jogo."""
    busy = {i for x in st["matches"] if x.get("job") or x.get("play") for i in x["p"]}
    return next((m for m in st["matches"] if m["st"] == "ready" and not m.get("job") and not busy & set(m["p"]) and not mine_to_play(st, m)), None)


def ctl(st, i):
    """Quem joga o deck i: "host" / "guest:<id>" (uma pessoa) ou None (o bot do Forge). Mesa livre: sempre o dono; misto:
    os decks marcados «joga o dono»; play_me: o meu deck."""
    if st.get("free") or st.get("misto") and st["players"][i].get("ctl"):
        return st["players"][i].get("by") or "host"
    return "host" if st.get("play_me") and i == st.get("me") else None


def how(st, m):
    """Como se joga a partida: "forge" (bot contra bot, no simulador), "play" (uma pessoa contra o bot, no Forge Play) ou
    "mesa" (pessoas entre si, numa mesa livre). Quem aloja pode dar a partida ao bot (m["bot"]), e o tempo de espera também."""
    hs = [ctl(st, i) for i in m["p"] if i is not None and i >= 0]
    if m.get("bot") or not any(hs):
        return "forge"
    return ("pvp" if st.get("strict") else "mesa") if all(hs) else "play"


def chooser(m, seats):
    """Jogo 2+ de uma série: quem perdeu o anterior escolhe jogar ou comprar ('a'/'b' nestes lugares); None = moeda."""
    last = next((g for g in reversed(m.get("g") or []) if g.get("w") is not None), None)
    if not last or last["w"] not in seats:
        return None
    loser = next((i for i in seats if i != last["w"]), None)
    return "ab"[seats.index(loser)] if loser is not None else None


def start_pvp(st, m, owner):
    """Mesa estrita: o jogo do Forge com as duas pessoas desta partida (playnet.start_pvp); a mesa vai como «fp:<sessão>»
    (o browser abre o Forge Play) e o resultado chega como o de um jogo do Forge Play (m["play"], lado a/b = m["seats"])."""
    a, b = m["p"][0], m["p"][1]
    P, hsb = st["players"], st.get("hsb") or {}
    by = lambda i: ctl(st, i) or "host"  # noqa: E731
    key = lambda i: owner if by(i) == "host" else f"{owner}~{by(i)}"  # noqa: E731
    flat = lambda d: {**d, "main": {**(d.get("main") or {}), **{c: 1 for c in d.get("commanders") or []}}, "commanders": []}  # noqa: E731
    decks = {s: flat({**st["decks"][i], "name": P[i]["name"], **(hsb.get(f"{m['id']}:{by(i)}") or {})}) for s, i in (("a", a), ("b", b))}
    names = {s: (P[i].get("fr") or ("Anfitrião" if by(i) == "host" else "Convidado"))[:40] for s, i in (("a", a), ("b", b))}
    try:  # a imagem de perfil das duas pessoas (avatars.py), na etiqueta da esfera
        with sqlite3.connect(DB, timeout=15) as c:
            av = avatars.many(c, owner)
    except sqlite3.Error:
        av = {}
    sid = playnet.start_pvp(DATA, {"a": key(a), "b": key(b)}, decks, names, chooser=chooser(m, [a, b]), avs={s: av.get(by(i)) for s, i in (("a", a), ("b", b))}, afk=st.get("afk") or playnet.AFK)
    m.update(play=sid, seats=[a, b], by="host", pvp=True, table="fp:" + sid)
    m.pop("want", None)


def mine_to_play(st, m):
    """A partida espera por pessoas (Forge Play ou mesa livre): não vai para o simulador."""
    return how(st, m) != "forge"


def play_room():
    """Há lugar para mais um jogo do Forge Play (~1 GB): conta como um jogo do simulador (lugares e RAM livre)."""
    cap = max(1, sim.PAR["n"] if sim._worker else sim.load_parallel(DATA))
    used = sim.busy_slots() + playnet.running()
    return used < cap and (not used or sim.mem_free() >= sim.MEM_MIN)


def start_play(st, m, tid, owner, who, name):
    """Abre o jogo do Forge Play da pessoa `who` nesta partida (o deck dela contra o bot do outro; numa mesa de 3–4,
    contra os bots dos outros todos, cada um com a sua dificuldade)."""
    h = next(i for i in m["p"] if ctl(st, i) == who)
    others = [i for i in seats_for(m) if i != h]  # a ordem dos lugares roda a cada jogo, como nas mesas do simulador
    other = others[0]
    P = st["players"]
    mine, *opps = ({**st["decks"][i], "name": P[i]["name"]} for i in [h] + others)
    opp = opps[0]
    mine.update((st.get("hsb") or {}).get(f"{m['id']}:{who}") or {})  # o sideboard dela para este jogo (side_pick)
    if st.get("casual") or sim.GAME_TYPE.get(st["format"], "Constructed") == "Constructed":  # casual: o comandante joga como carta do deck
        mine, *opps = ({**x, "main": {**x["main"], **{c: 1 for c in x.get("commanders") or []}}, "commanders": []} for x in [mine] + opps)
        opp = opps[0]
    # misto: o jogo conta para os ratings como qualquer jogo do Forge Play (ratings.from_forgeplay): o meu deck guardado
    # contra um deck do meta ou outro deck guardado; o play_me de sempre não conta (mede o deck nas mãos dos bots)
    rate = {"deck_id": P[h]["ref"], "owner": owner, "format": st["format"], "casual": not counts_yellow(st),
            "opp": f"{'meta' if P[other]['src'] == 'meta' else 'deck'}:{P[other]['ref']}", "opp_name": P[other]["name"],
            "round": f"{tid}:{m['id']}", "bo": st["bo"]} if st.get("misto") and P[h]["src"] == "meus" and P[other]["src"] in ("meus", "meta") and not others[1:] else None
    key = owner if who == "host" else f"{owner}~{who}"  # cada convidado tem as suas sessões (playnet: uma por dono)
    m["play"] = playnet.start(DATA, key, mine, opp, P[other].get("difficulty") or "default", name or "Tu", rate, chooser(m, [h, other]) if not others[1:] else None,
                              [(d, P[i].get("difficulty") or "default") for d, i in zip(opps[1:], others[1:])], **({"life": st["life"]} if st.get("casual") and st.get("life") else {}))
    m["seats"], m["by"] = [h] + others, who
    m.pop("want", None)


def side_pick(st, m, who, deck=None):
    """Sideboard da pessoa antes do jogo 2+ de uma partida no Forge Play (SideboardStep.jsx). Sem `deck`: o que o ecrã
    precisa ({deck: a lista do jogo anterior, base: a guardada}) ou None (Bo1, 1.º jogo, deck sem sideboard). Com `deck`:
    a nova divisão, que tem de ser a mesma pilha de cartas; vale para o resto da partida."""
    h = next(i for i in m["p"] if ctl(st, i) == who)
    base, key = st["decks"][h], f"{m['id']}:{who}"
    if st["bo"] < 2 or st.get("noside") or not m["g"] or not base.get("side"):
        return None
    if deck is None:
        return {"deck": (st.get("hsb") or {}).get(key) or {"main": base["main"], "side": base["side"]}, "base": {"main": base["main"], "side": base["side"]}}
    ok = isinstance(deck, dict) and all(isinstance(deck.get(k) or {}, dict) and all(type(q) is int and q > 0 for q in (deck.get(k) or {}).values())
                                        for k in ("main", "side"))
    new = {k: dict(deck.get(k) or {}) for k in ("main", "side")} if ok else None
    pool = lambda d: Counter(d["main"]) + Counter(d.get("side") or {})  # noqa: E731
    if not ok or pool(new) != pool(base) or sum(new["main"].values()) < min(60, sum(base["main"].values())):
        raise ValueError("Essa lista não é o teu deck com o sideboard.")
    st.setdefault("hsb", {})[key] = new
    return None


def open_table(con, owner, st, m, name="", prev=None):
    """Torneio de mesa livre: a mesa desta partida (ou do jogo seguinte de uma série), com os decks dela. No jogo 2+ de
    uma série cada um escolhe primeiro o sideboard na mesa (freetable: as listas do jogo anterior vêm de `prev`)."""
    seats = [{"by": st["players"][i].get("by") or "host", "name": (st["players"][i].get("fr") or owner)[:40],
              "deck": {**st["decks"][i], "name": st["players"][i]["name"], "format": st["players"][i].get("format")}} for i in m["p"]]
    # as listas do jogo anterior ficam também no torneio (escondidas como o side_pick): se esta mesa se perder, a que
    # reabre («Pronto»/«Abrir», sem `prev`) começa o sideboard da escolha do jogo anterior e não da lista guardada
    key, hsb = f"{m['id']}:mesa", st.setdefault("hsb", {})
    if prev and (ls := freetable.lists(con, prev)):
        hsb[key] = ls
    ch = chooser(m, list(m["p"])) if len(m["p"]) == 2 else None  # série a dois: começa quem perdeu o jogo anterior
    m["table"] = freetable.create(con, owner, f"{name} · {m['id']}"[:80], seats, side=len(m["g"]) + 1 if st["bo"] > 1 and not st.get("noside") and m["g"] else 0, prev=prev, was=hsb.get(key),
                                  **({"first": "ab".index(ch)} if ch else {}))
    m["seats"] = list(m["p"])  # (os «prontos» ficam: quem estava pronto vai direto à mesa)


def drop_play(m, owner):
    """Fecha o jogo do Forge Play desta partida (se houver) e tira-a da fila."""
    if m.get("play") and m.get("pvp"):  # mesa estrita: fecha o jogo para os dois
        playnet.kill(m["play"])
    elif m.get("play"):
        try:
            playnet.stop(m["play"], owner if m.get("by", "host") == "host" else f"{owner}~{m['by']}")
        except KeyError:
            pass
    for k in ("play", "want", "by", "seats", "pvp") + (("table",) if str(m.get("table") or "").startswith("fp:") else ()):
        m.pop(k, None)


def to_bot(st, m, owner, note):
    """A partida passa para o bot (quem aloja, ou ninguém apareceu a tempo): os jogos que faltam vão para o simulador."""
    drop_play(m, owner)
    for k in ("table", "rdy", "since"):
        m.pop(k, None)
    m.update(bot=1, note=note)


def table_game(con, tid, st, m, w, owner, reason="Mesa livre", snaps=None):
    """Um jogo de uma partida do torneio de mesa livre acabou (w = índice do lugar que ganhou, None = empate)."""
    g = {"winner": sim.SIDES[w] if w is not None else "draw", "turns": None, "reason": reason, "events": [], "human": True,
         **({"snaps": snaps, "ft": True} if snaps else {})}  # fotografias da mesa livre: dá para rever (ft: o formato da mesa livre)
    gid = con.execute("INSERT INTO tournament_games (tid, ts, game) VALUES (?,?,?)", (tid, time.time(), zlib.compress(
        json.dumps({**g, "match": m["id"], "seats": m["seats"]}, ensure_ascii=False).encode(), 6))).lastrowid
    record(st, m, g, gid)  # sem ratings: jogos entre amigos à mesa livre não medem os decks
    prev = m.pop("table", None)
    m.pop("since", None)
    if m["st"] != "done" and how(st, m) == "mesa":  # série (melhor de 3…): a mesa do jogo seguinte abre logo (sideboard primeiro)
        open_table(con, owner, st, m, prev=prev)
    else:
        m.pop("seats", None)


def step():
    """Um passo: trata os jogos em curso (o que acabou regista-se e avança) e manda partidas prontas para a fila,
    até `cap` ao mesmo tempo (partidas da mesma ronda são independentes)."""
    with LOCK, db() as con:
        # partidas em jogo ao mesmo tempo, somando todos os torneios (definição «jogos do Forge ao mesmo tempo»); antes de o
        # simulador arrancar lê-se do ficheiro, senão o 1.º passo depois de reiniciar mandava só uma
        cap = max(1, sim.PAR["n"] if sim._worker else sim.load_parallel(DATA))
        rows = con.execute("SELECT id, status, state, owner FROM tournaments WHERE status IN ('running', 'paused') ORDER BY ts").fetchall()
        tours = [(tid, status, json.loads(s), owner) for tid, status, s, owner in rows]
        for tid, status, st, owner in tours:
            for m in [m for m in st["matches"] if m.get("table") and m["st"] == "ready" and not str(m["table"]).startswith("fp:")]:  # torneio de mesa livre
                r = freetable.result(m["table"], db)
                if r and not r["ended"]:
                    continue
                if r:
                    table_game(con, tid, st, m, r["w"], owner, snaps=r.get("snaps"))
                else:  # a mesa perdeu-se: a partida volta a esperar pelos jogadores
                    m.pop("table"); m.pop("seats", None)
                resolve(st)
                save(con, tid, st)
                return
            for m in [m for m in st["matches"] if m.get("play")]:  # os meus jogos no Forge Play
                r = playnet.result(m["play"])
                if r and not r["ended"]:
                    continue
                if r and r["side"]:  # acabou com vencedor: regista como um jogo do torneio (mesa de 3–4: com os lugares)
                    g = {"winner": r["side"], "turns": r["turns"], "reason": "Jogado no Forge Play", "events": [], "human": True,
                         **({"places": r["places"]} if r.get("places") else {}),
                         **({"snaps": r["snaps"]} if r.get("snaps") else {})}  # fotografias do estado: dá para rever o jogo
                    gid = con.execute("INSERT INTO tournament_games (tid, ts, game) VALUES (?,?,?)", (tid, time.time(), zlib.compress(
                        json.dumps({**g, "match": m["id"], "seats": m["seats"]}, ensure_ascii=False).encode(), 6))).lastrowid
                    record(st, m, g, gid)  # ratings: só no misto, pelo playnet (ver start_play)
                m.pop("play")  # parado sem vencedor (ou o servidor reiniciou): a partida volta a esperar por mim
                m.pop("seats", None)
                m.pop("since", None)
                if m.pop("pvp", None):  # mesa estrita: o jogo seguinte da série abre logo para os dois (ou volta ao «Pronto»)
                    m.pop("table", None)
                    if r and r["side"] and m["st"] != "done" and how(st, m) == "pvp":
                        start_pvp(st, m, owner)
                resolve(st)
                save(con, tid, st)
                return
            for m in [m for m in st["matches"] if m.get("job")]:
                j, was = sim.status(m["job"]), m["st"]
                if j and j["status"] in ("queued", "running"):
                    continue
                if j is None:  # o servidor reiniciou: o trabalho perdeu-se, volta à fila
                    pass
                elif j["status"] == "done":
                    for g in j["games"]:
                        gid = con.execute("INSERT INTO tournament_games (tid, ts, game) VALUES (?,?,?)", (tid, time.time(), zlib.compress(
                            json.dumps({**g, "match": m["id"], "seats": m["seats"], "unknown": j.get("unknown")}, ensure_ascii=False).encode(), 6))).lastrowid
                        if m["st"] != "done":
                            record(st, m, g, gid)
                else:
                    m["err"] = m.get("err", 0) + 1
                    m["error"] = j.get("error")
                    if m["err"] >= MAX_ERRORS:
                        decide(st, m, f"O Forge falhou {m['err']}×: {j.get('error')}")
                m.pop("job")
                m.pop("seats", None)
                m.pop("sb", None)
                if was != "done" and m["st"] == "done":
                    rate(con, tid, st, m, owner)
                resolve(st)
                save(con, tid, st)
                return
        if BUSY():
            return
        now = time.time()
        for tid, status, st, owner in tours:  # as pessoas: Forge Play na fila (primeiro que os bots) e o tempo de espera
            if status != "running" or not started(st):
                continue
            changed = False
            for m in [m for m in st["matches"] if m["st"] == "ready" and mine_to_play(st, m)]:
                if m.get("want") and not m.get("play") and play_room():
                    try:
                        start_play(st, m, tid, owner, m["want"]["by"], m["want"]["name"])
                    except ValueError as e:
                        m.pop("want")
                        m["note"] = str(e)
                    changed = True
                elif st.get("wait") and not (m.get("play") or m.get("table") or m.get("want")):
                    if "since" not in m:
                        m["since"], changed = now, True
                    elif now - m["since"] > st["wait"] * 60:
                        to_bot(st, m, owner, "Ninguém apareceu a tempo: jogou o bot.")
                        changed = True
            if changed:
                save(con, tid, st)
        # Lugares livres no simulador (contam os testes, os torneios e a Arena). Definições › Jogos do Forge: prioridade ao
        # torneio mais antigo ou ao mais recente; «quota» = jogos no máximo por torneio na 1.ª volta (0 = todos: enche um de
        # cada vez); na 2.ª volta os lugares que sobram vão para quem ainda tiver partidas; com a Arena durante os
        # torneios, um lugar fica para ela.
        sch = sim.PAR.get("sched") or sim.load_sched(DATA)
        reserve = 1 if sch.get("arena") and sim.ARENA_ON.get("on") and cap > 1 else 0
        free = cap - reserve - sim.busy_slots() - playnet.running()  # um jogo do Forge Play ocupa um lugar
        run = [x for x in tours if x[1] == "running" and started(x[2])]
        if sch.get("dist") == "recente":
            run.reverse()
        own = {tid: sum(1 for m in st["matches"] if m.get("job")) for tid, _, st, _ in run}
        quota = sch.get("quota") or cap
        for lap in (1, 2):
            for tid, status, st, owner in run:
                while free > 0 and (lap == 2 or own[tid] < quota):
                    if not launch(con, tid, st, owner):
                        break
                    own[tid] += 1
                    free -= 1


def launch(con, tid, st, owner):
    """Manda a próxima partida pronta deste torneio para o simulador; False se não há nenhuma (ou falhou)."""
    m = next_match(st)
    if not m:
        if not any(x.get("job") or x.get("play") or x["st"] == "ready" and mine_to_play(st, x) for x in st["matches"]):
            resolve(st)  # não devia acontecer; fecha o torneio se já tem campeão
            save(con, tid, st, None if over(st) else "error")
        return False
    seats = seats_for(m)
    mode = ("equipas" if st.get("table") == "equipas" else "2hg") if m["b"] == "T" else {2: "1v1", 3: "ffa3", 4: "ffa4"}[len(seats)]
    if mode == "equipas":  # o sim.py põe os parceiros em lugares alternados (a+c contra b+d)
        seats = [seats[0], seats[2], seats[1], seats[3]]
    m["sb"], decks = {}, {}
    for i in seats:
        sw = []
        if len(seats) == 2 and side_ok(st, i):
            try:
                sw = sideboard(con, tid, owner, st, m, i)
            except Exception as e:  # o sideboard é um extra: sem ele joga a lista base
                print(f"[torneio {tid}] sideboard: {e!r}", file=sys.stderr, flush=True)
        if sw:
            m["sb"][str(i)] = sw
        decks[i] = apply_swaps(st["decks"][i], sw) if sw else st["decks"][i]
    cmd = sim.GAME_TYPE.get(st["format"], "Constructed") != "Constructed"
    body = {"format": st["format"], "casual": st.get("casual"), "mode": mode, "games": 1,
            "clock": st.get("clock") or ((1500 if cmd else 900) if len(seats) > 2 else (600 if cmd else 300)),
            "clock_exact": bool(st.get("clock")), "on_time": st.get("on_time"), "life": st.get("life") if st.get("casual") else None,
            "seats": [{"deck": decks[i], "difficulty": st["players"][i]["difficulty"]} for i in seats]}
    try:
        m["job"], m["seats"] = sim.submit(DATA, body), seats
    except ValueError as e:
        st["error"] = str(e)
        save(con, tid, st, "error")
        return False
    st.pop("error", None)
    save(con, tid, st)
    return True


def runner():
    while True:
        try:
            step()
        except Exception as e:  # um torneio estragado não pode parar os outros
            print(f"[torneio] {e!r}", file=sys.stderr, flush=True)
        time.sleep(2)


def init(data_dir, busy=None):
    global DATA, DB, BUSY
    DATA, DB = data_dir, os.path.join(data_dir, "grimorio.db")
    BUSY = busy or BUSY
    db().close()
    threading.Thread(target=runner, daemon=True).start()


# ---------- verificação ----------

def bets_selfcheck(rng):
    """Odds pelo Elo, campeão por Monte Carlo e liquidação (ganha, perde, devolve), numa base temporária."""
    global DB
    import tempfile
    assert abs(win_probs({"p": [0, 1]}, [1700, 1500])[0] - 1 / (1 + 10 ** (-200 / 400))) < 1e-12  # = ratings.expected()
    assert (to_odds(0.5), to_odds(0.99), to_odds(0.001), to_odds(0)) == (1.9, 1.05, 50.0, 50.0)
    st = build("elim", 4)
    st.update(format="modern", players=[{"name": f"D{i}", "src": "meta", "ref": f"modern-{i}"} for i in range(4)])
    ps = champ_probs(st, [1800, 1500, 1500, 1200], 600, rng)
    assert abs(sum(ps) - 1) < 1e-9 and ps[0] == max(ps) and ps[3] == min(ps), ps
    old, DB = DB, os.path.join(tempfile.mkdtemp(), "t.db")
    try:
        with db() as con:
            r1 = [m for m in st["matches"] if m["r"] == 1]
            place(con, "x", "t1", "running", st, {"kind": "champ", "pick": 0, "stake": 100})
            place(con, "x", "t1", "running", st, {"kind": "match", "mid": r1[0]["id"], "pick": r1[0]["p"][0], "stake": 50})
            place(con, "x", "t1", "running", st, {"kind": "match", "mid": r1[1]["id"], "pick": r1[1]["p"][0], "stake": 50})
            assert wallet(con, "x")["coins"] == 800
            for bad in ({"kind": "champ", "pick": 0, "stake": 801}, {"kind": "match", "mid": "nope", "pick": 0, "stake": 1}, {"kind": "champ", "pick": 9, "stake": 1}):
                try:
                    place(con, "x", "t1", "running", st, bad)
                    raise AssertionError(bad)
                except ValueError:
                    pass
            o = {b[0]: b[1] for b in con.execute("SELECT mid, odds FROM bets")}
            gone = {**st, "matches": json.loads(json.dumps(st["matches"]))}
            m0 = next(m for m in gone["matches"] if m["r"] == 1)
            m0.update(st="done", win=m0["p"][0], lose=m0["p"][1])
            resolve(gone)
            try:
                place(con, "x", "t3", "running", gone, {"kind": "champ", "pick": m0["p"][1], "stake": 1})
                raise AssertionError("aposta num eliminado")
            except ValueError:
                pass
            r1[0].update(st="done", win=r1[0]["p"][0], lose=r1[0]["p"][1])  # ganha
            r1[1].update(st="done", win=None)  # empate: devolve
            settle(con, "t1", st)
            assert wallet(con, "x")["coins"] == 800 + round(50 * o[r1[0]["id"]]) + 50
            st["champion"] = 1  # o campeão foi outro: perde
            settle(con, "t1", st)
            assert [r[0] for r in con.execute("SELECT status FROM bets ORDER BY id")] == ["lost", "won", "refund"]
            place(con, "x", "t2", "running", build("elim", 4) | {"players": st["players"], "format": "modern"}, {"kind": "champ", "pick": 2, "stake": 30})
            before = wallet(con, "x")["coins"]
            settle(con, "t2", {"matches": []}, cancelled=True)
            assert wallet(con, "x")["coins"] == before + 30
            con.execute("UPDATE wallets SET coins=10 WHERE owner='x'")
            assert wallet(con, "x", top=True) == {"coins": SUBSIDY, "subsidy": True} and wallet(con, "x", top=True)["coins"] == SUBSIDY
            con.execute("UPDATE wallets SET coins=10 WHERE owner='x'")
            assert wallet(con, "x", top=True)["coins"] == 10  # um subsídio por dia
        assert route("POST", "/api/tournaments/wallet-reset", "x", {})[0] == 400  # sem confirmação não mexe
        code, v = route("POST", "/api/tournaments/wallet-reset", "x", {"confirm": True})
        assert code == 200 and v["coins"] == START_COINS and len(v["resets"]) == 1, v  # (sem torneios na base de teste, a lista vem vazia)
    finally:
        DB = old


def selfcheck():
    rng = random.Random(7)

    def series(t, bo, ws):  # joga uma partida com os vencedores dados (0/1/None) e devolve-a
        st = build(t, 4, bo=bo)
        m = next(m for m in st["matches"] if m["st"] == "ready")
        for k in ws:
            m["seats"] = seats_for(m)
            record(st, m, {"winner": "draw" if k is None else sim.SIDES[m["seats"].index(m["p"][k])]}, 0)
        return m
    m = series("liga", 2, [0, 1])
    assert m["st"] == "done" and m["win"] is None, m  # Bo2: 1-1 é empate
    assert series("liga", 2, [0, 0])["win"] is not None
    m = series("liga", 5, [0, 0, 1])
    assert m["st"] != "done"  # Bo5: com 2-1 ainda não acabou
    m = series("liga", 5, [0, 0, 1, 0])
    assert m["st"] == "done" and m["win"] == m["p"][0]

    # condição de vitória: Bo2 a 1-1 por vida, contra-relógio (Bo2 e a resposta no Bo3), extra, e o resultado nos ratings
    def tie_series(rule, bo, gs, t="liga"):  # gs = [(vencedor 0/1/None, turnos, [vida, vida])]
        st = build(t, 4, bo=bo) | {"format": "modern", "tie": rule}
        m = next(m for m in st["matches"] if m["st"] == "ready")
        for k, turns, life in gs:
            assert m["st"] != "done", (rule, bo, m)
            m["seats"] = seats_for(m)
            sw = m["seats"] != m["p"]
            record(st, m, {"winner": "draw" if k is None else sim.SIDES[m["seats"].index(m["p"][k])], "turns": turns,
                           "summary": {"life": [life[::-1] if sw else life]}}, 0)
        return st, m
    st, m = tie_series("life", 2, [(0, 9, [20, 0]), (1, 9, [-3, 4])])
    assert m["win"] == m["p"][0] and m["tie"] == {"r": "life", "v": [20, 4]}, m
    assert rate_rules(st, m, m["g"]) == ([1.0, 1.0], [1.0, 0.3]), rate_rules(st, m, m["g"])
    assert tie_series("life", 2, [(0, 9, [5, 0]), (1, 9, [0, 5])])[1]["win"] is None  # vidas iguais: empate
    sd = {"bo": 2, "players": [{"format": "modern"}], "decks": [{"side": {"Opt": 1}}]}
    assert side_ok(sd, 0) and not side_ok({**sd, "noside": True}, 0) and not side_ok({**sd, "bo": 1}, 0)  # Bo2 também tem sideboard, se não for desligado
    st, m = tie_series("clock", 2, [(0, 12, [1, 0]), (1, 7, [0, 1])])
    assert m["win"] == m["p"][1] and m["tie"]["v"] == [6, 4], m
    st, m = tie_series("clock", 3, [(0, 8, [1, 0]), (1, 10, [0, 1])])
    assert m["st"] == "done" and m["win"] == m["p"][0], m  # respondeu mais devagar: perde
    st, m = tie_series("clock", 3, [(0, 10, [1, 0]), (1, 8, [0, 1])])
    assert m["st"] != "done", m  # respondeu mais depressa: há 3.º jogo
    for x, ms in zip(m["g"], (90000, 60000)):  # com a duração guardada vale o tempo, não as rondas
        x["ms"] = ms
    assert pace(m)[0] == "ms" and fastest(m) == [90000, 60000] and tiebreak({**st, "tie": "clock"}, m) == (1, [90000, 60000])
    st, m = tie_series("extra", 2, [(0, 9, [1, 0]), (1, 9, [0, 1]), (1, 9, [0, 1])])
    assert m["win"] == m["p"][1], m
    st, m = tie_series("pts", 2, [(0, 9, [20, 0]), (1, 9, [8, -9])][:1] + [(1, 9, [0, 20])])
    assert m["st"] == "done", m
    st, m = tie_series("all", 2, [(0, 6, [20, 0]), (1, 15, [0, 2])])
    assert m["win"] == m["p"][0] and m["tie"]["r"] == "all", m
    assert tie_series("seed", 2, [(0, 9, [1, 0]), (1, 9, [0, 1])])[1]["win"] is not None
    assert life_weight({"format": "modern", "life": 40}) == 0.7 and life_weight({"format": "commander", "life": 40}) == 1 and life_weight({}) == 1

    def play(st, pick):
        """Joga o torneio até ao fim; pick(m) -> lugar vencedor (0/1) ou None (empate)."""
        for _ in range(500):
            m = next((m for m in st["matches"] if m["st"] == "ready"), None)
            if not m:
                break
            m["seats"] = seats_for(m)
            k = pick(m)
            if m["b"] == "P":
                order = sorted(m["seats"], key=lambda x: rng.random())
                g = {"winner": sim.SIDES[m["seats"].index(order[0])], "places": [sim.SIDES[m["seats"].index(x)] for x in order]}
            else:
                g = {"winner": "draw" if k is None else sim.SIDES[m["seats"].index(m["p"][k])]}
            record(st, m, g, 0)
            m.pop("seats")
            resolve(st)
        return [m for m in st["matches"] if m["st"] == "done" and not m.get("bye") and not m.get("skip")]

    better = lambda m: 0 if m["p"][0] < m["p"][1] else 1
    # eliminação simples: 5 jogadores -> chave de 8, os 3 primeiros isentos na 1.ª ronda; o melhor seed ganha sempre
    st = build("elim", 5)
    assert [m["p"] for m in st["matches"] if m["r"] == 1] == [[0, None], [3, 4], [1, None], [2, None]]
    assert sum(1 for m in st["matches"] if m.get("bye")) == 3
    played = play(st, better)
    assert len(played) == 4 and st["champion"] == 0, (len(played), st["champion"])
    st = build("elim", 8, third=True)
    played = play(st, better)
    assert len(played) == 8 and st["champion"] == 0
    assert next(m for m in st["matches"] if m["id"] == "3")["win"] == 2  # 3.º lugar: seed 3 contra seed 4
    # empates na eliminação Bo1: repete até MAX_EXTRA; depois ganha o melhor seed
    st = build("elim", 4)
    played = play(st, lambda m: None)
    assert st["champion"] == 0 and all(len(m["g"]) == 1 + MAX_EXTRA and m.get("tb") for m in played)
    # Bo3: acaba aos 2
    st = build("elim", 4, bo=3)
    played = play(st, better)
    assert all(m["w"] in ([2, 0], [0, 2]) and len(m["g"]) == 2 for m in played)
    # dupla eliminação: cada um sai à 2.ª derrota; o campeão tem no máximo 1
    for n in (4, 5, 6, 8, 11, 16):
        for trial in range(30):
            st = build("dupla", n)
            played = play(st, lambda m: rng.randrange(2))
            losses = [0] * n
            for m in played:
                losses[m["lose"]] += 1
            ch = st["champion"]
            assert ch is not None and losses[ch] <= 1, (n, losses, ch)
            assert sorted(losses[i] for i in range(n) if i != ch) == [2] * (n - 1), (n, losses)
            assert 2 * n - 2 <= len(played) <= 2 * n - 1
            w1 = {frozenset(m["p"]) for m in played if m["b"] == "W" and m["r"] == 1}
            assert n == 4 or not any(frozenset(m["p"]) in w1 for m in played if m["id"].startswith("L2-")), (n, "repetição logo a seguir")
    st = build("dupla", 4)
    play(st, lambda m: 0 if m["id"] != "GF" else 1)  # o vindo dos vencidos ganha a 1.ª final: há 2.ª
    assert not next(m for m in st["matches"] if m["id"] == "GF2").get("skip")
    # suíço: sem repetir adversários, um jogo por ronda, isento só uma vez
    for n in (4, 7, 8, 13):
        st = build("suico", n, rounds=3)
        play(st, lambda m: rng.choice([0, 1, None]))
        pairs, byes = set(), []
        for r in (1, 2, 3):
            ms = [m for m in st["matches"] if m["r"] == r]
            seen = [x for m in ms for x in m["p"] if x is not None]
            assert sorted(seen) == list(range(n)), (n, r, seen)
            for m in ms:
                if m.get("bye"):
                    byes.append(m["win"])
                else:
                    pr = frozenset(m["p"])
                    assert pr not in pairs, ("repetição", n, m)
                    pairs.add(pr)
        assert len(byes) == len(set(byes)) == (3 if n % 2 else 0)
        tab = standings(st)
        assert st["champion"] == tab[0]["i"] and sum(t["pts"] for t in tab) <= 3 * (3 * (n // 2) + (n % 2) * 3)
    # liga: cada par uma só vez, ninguém joga duas vezes na mesma ronda
    for n in (4, 5, 6, 9):
        st = build("liga", n)
        pr = [frozenset(m["p"]) for m in st["matches"]]
        assert len(pr) == len(set(pr)) == n * (n - 1) // 2
        for r in {m["r"] for m in st["matches"]}:
            xs = [x for m in st["matches"] if m["r"] == r for x in m["p"]]
            assert len(xs) == len(set(xs))
        play(st, lambda m: rng.choice([0, 1, None]))
        assert st["champion"] is not None
    # mesas: tamanhos 2–4, pontos 3/2/1/0 pelo lugar
    for n, sizes in ((4, [4]), (5, [3, 2]), (7, [4, 3]), (10, [4, 3, 3]), (16, [4, 4, 4, 4])):
        st = build("mesas", n, rounds=3)
        assert [len(m["p"]) for m in st["matches"]] == sizes, (n, [m["p"] for m in st["matches"]])
        play(st, lambda m: None)
        assert len({m["r"] for m in st["matches"]}) == 3 and st["champion"] == standings(st)[0]["i"]
    st = build("mesas", 4, rounds=1)
    m = st["matches"][0]
    m["seats"] = seats_for(m)
    record(st, m, {"winner": "c", "places": ["c", "a", "d", "b"]}, 0)
    resolve(st)
    assert m["pl"] == [2, 0, 3, 1] and [t["pts"] for t in sorted(standings(st), key=lambda t: t["i"])] == [2, 0, 3, 1]
    assert st["champion"] == 2
    # pódio e lugares: com 3.º lugar 1/2/3/4 e 5.º–8.º; sem ele os dois das meias empatam em 3.º
    st = build("elim", 8, third=True)
    st["players"], st["me"] = [{"name": f"D{i}", "src": "meta", "ref": str(i)} for i in range(8)], 7
    assert me_state(st) == {"phase": "in", "match": "W1-1"}
    play(st, better)
    rk = ranking(st)
    assert [rk[i] for i in range(5)] == [[1, 1], [2, 2], [3, 3], [4, 4], [5, 8]] and rk[7] == [5, 8], rk
    assert me_state(st) == {"phase": "done", "place": [5, 8]}
    assert [(x["i"], x["place"]) for x in podium(st)] == [(0, 1), (1, 2), (2, 3)] and "me" not in podium(st)[0]
    st = build("elim", 8)
    st["players"], st["me"] = [{"name": f"D{i}", "src": "meta", "ref": str(i)} for i in range(8)], 7
    m = st["matches"][0]  # W1-1: 0 contra 7; o 7 perde e a chave segue
    m["seats"] = seats_for(m)
    record(st, m, {"winner": sim.SIDES[m["seats"].index(0)]}, 0)
    resolve(st)
    assert me_state(st) == {"phase": "out", "match": "W1-1", "by": 0}
    play(st, better)
    assert [x["place"] for x in podium(st)] == [1, 2, 3, 3]
    st["me"] = 0
    assert me_state(st)["place"] == [1, 1] and podium(st)[0].get("me")
    assert counts_yellow(st) and not counts_yellow({**st, "casual": True})
    assert not counts_yellow({"players": [{"src": "meus"}, {"src": "meus"}]})
    c0 = sqlite3.connect(":memory:")
    assert trophy_cut(c0, "x") == 0  # sem a tabela: desde sempre
    c0.execute("CREATE TABLE ratings_kv (k TEXT PRIMARY KEY, v TEXT)")
    c0.execute("INSERT INTO ratings_kv VALUES ('trophies_reset:x', '123.5')")
    assert trophy_cut(c0, "x") == 123.5 and trophy_cut(c0, "y") == 0
    P = lambda nm, nt: [{"src": "meta"}] * nm + [{"src": "meus"}] * nt  # noqa: E731
    assert meta_needed(4) == 1 and meta_needed(10) == 2 and meta_needed(16) == 4
    assert ranked_rule({"players": P(2, 8)}) and not ranked_rule({"players": P(1, 9)}) and not ranked_rule({"players": P(5, 5), "casual": True})
    _LEGAL.update(fmts=["modern", "legacy"], bits={"Bolt": 3, "Lotus": 0, "Ragavan": 1})  # legal_in: bit 0 modern, bit 1 legacy
    assert legal_in({"main": {"Bolt": 4}}, "legacy") and not legal_in({"main": {"Ragavan": 4}}, "legacy") and not legal_in({"main": {"Bolt": 1}, "side": {"Lotus": 1}}, "legacy")
    _LEGAL.clear()
    assert ranked({"players": P(1, 9)}) and not ranked({"players": P(0, 9)}) and not ranked({"players": P(1, 9), "ranked": False})  # antigos: regra antiga
    assert not ranked({"players": P(4, 0), "ranked": False}) and ranked({"players": P(0, 4), "ranked": True})  # o guardado ganha
    for _ in range(20):  # dupla: 1.º, 2.º e 3.º sem empates
        st = build("dupla", 6)
        st["players"] = [{"name": str(i)} for i in range(6)]
        play(st, lambda m: rng.randrange(2))
        assert [x["place"] for x in podium(st)] == [1, 2, 3] and podium(st)[0]["i"] == st["champion"]
    named = lambda st: st.update(players=[{"name": f"D{i}", "src": "meta", "ref": str(i)} for i in range(st["n"])]) or st  # noqa: E731
    # gauntlet: o desafiante (2) contra todos pela ordem; campeão só com ≥ 75%
    st = named(build("gauntlet", 5, ch=2))
    assert [m["p"] for m in st["matches"]] == [[2, 0], [2, 1], [2, 3], [2, 4]]
    play(st, lambda m: 0 if m["p"][1] != 0 else 1)  # perde só com o 0: 3/4 = 75%
    assert st["champion"] == 2 and over(st) and [(x["i"], x["place"]) for x in podium(st)] == [(2, 1)]
    st = named(build("gauntlet", 5, ch=2))
    st["me"] = 2
    play(st, lambda m: 0 if m["p"][1] > 2 else 1)  # 2/4: acaba sem campeão nem pódio
    assert st["champion"] is None and over(st) and podium(st) == [] and me_state(st)["phase"] == "done" and not champs(st)
    assert not champ_open(st, "running") and not champ_open(named(build("gauntlet", 3)), "running")
    # rei da colina: o rei fica, o vencido vai para o fim da fila; manda a série mais longa
    st = named(build("rei", 4, rounds=6))
    play(st, better)  # o 0 ganha sempre: 6 seguidas
    assert [m["p"] for m in st["matches"]] == [[0, 1], [0, 2], [0, 3], [0, 1], [0, 2], [0, 3]]
    assert st["champion"] == 0 and hill(st)["best"][0] == 6 and [x["place"] for x in podium(st)] == [1, 2, 3]
    st = named(build("rei", 4, rounds=6))
    play(st, lambda m: 1)  # o desafiante ganha sempre: todos com série 1, desempate pelas vitórias
    assert [m["p"] for m in st["matches"]] == [[0, 1], [1, 2], [2, 3], [3, 0], [0, 1], [1, 2]]
    h = hill(st)
    assert h["king"] == 2 and h["queue"] == [3, 0, 1] and h["best"] == [1, 1, 1, 1]
    assert [t["i"] for t in standings(st)][:2] == [2, 1] and st["champion"] == 2  # 1 e 2 com 2 vitórias; o 2 tem menos derrotas
    st = named(build("rei", 5, rounds=3))
    play(st, lambda m: None)  # empates: o rei fica, a série é 0
    assert [m["p"] for m in st["matches"]] == [[0, 1], [0, 2], [0, 3]] and hill(st)["streak"] == 0
    # grupos + eliminação: liga em cada grupo, 2 primeiros à chave, A1–B2 e B1–A2; 3.º lugar
    for n in range(6, 17):
        for trial in range(8):
            st = named(build("grupos", n))
            G = len(st["groups"])
            assert sorted(x for g in st["groups"] for x in g) == list(range(n)) and all(3 <= len(g) <= 4 for g in st["groups"])
            played = play(st, lambda m: rng.choice([0, 1] if m["b"] != "R" else [0, 1, None]))
            gm = [frozenset(m["p"]) for m in played if m["b"] == "R"]
            assert len(gm) == len(set(gm)) == sum(len(g) * (len(g) - 1) // 2 for g in st["groups"])
            top = [{t["i"] for t in group_table(st, g)[:2]} for g in range(G)]
            ko1 = [m for m in st["matches"] if m["b"] == "W"]
            assert {x for m in ko1 if m["r"] == 1 for x in m["p"] if x is not None} == set().union(*top), (n, top)
            gof = {x: g for g, gp in enumerate(st["groups"]) for x in gp}
            assert all(gof[m["p"][0]] != gof[m["p"][1]] for m in ko1 if m["r"] == 1 and None not in m["p"]), (n, "mesmo grupo na 1.ª ronda")
            assert st["champion"] == next(m for m in st["matches"] if m["id"] == st["final"])["win"]
            assert [x["place"] for x in podium(st)] == [1, 2, 3] and podium(st)[0]["i"] == st["champion"]
            rk = ranking(st)
            assert all(rk[i][0] > 2 * G for i in range(n) if not any(i in t for t in top))
    st = named(build("grupos", 8))
    play(st, better)
    w1 = [m["p"] for m in st["matches"] if m["b"] == "W" and m["r"] == 1]
    assert w1 == [[0, 3], [1, 2]] and st["champion"] == 0, w1  # A1(0)–B2(3), B1(1)–A2(2)
    st = named(build("grupos", 6))
    st["me"] = 5
    play(st, better)
    assert me_state(st)["phase"] == "done" and ranking(st)[5][0] > 4
    st = named(build("grupos", 6))
    st["me"] = 5
    for m in [m for m in st["matches"] if m["b"] == "R"]:
        m["seats"] = seats_for(m)
        record(st, m, {"winner": sim.SIDES[m["seats"].index(min(m["p"]))]}, 0)
        resolve(st)
    assert me_state(st) == {"phase": "out", "match": None, "by": None, "groups": True}
    # equipas: tabuleiro k contra tabuleiro k, maioria; o pódio leva a equipa inteira
    for n, s in ((6, 2), (9, 3), (16, 2), (24, 3), (10, 2)):
        st = named(build("equipas", n, team=s))
        T = n // s
        tm = {}
        for m in st["matches"]:
            tm.setdefault(m["tm"], []).append(m)
        assert len(tm) == T * (T - 1) // 2 and all(len(bs) == s for bs in tm.values())
        assert all(m["p"][0] % s == m["p"][1] % s == k for bs in tm.values() for k, m in enumerate(bs))
        play(st, better)  # o deck de índice mais baixo ganha: a equipa 0 ganha tudo, depois a 1…
        tab = team_table(st)
        assert [r["t"] for r in tab] == list(range(T)) and tab[0]["pts"] == 3 * (T - 1) and tab[0]["bw"] == s * (T - 1)
        assert st["champion"] == 0 and champs(st) == set(range(s))
        assert [(x["i"], x["place"]) for x in podium(st)] == [(i, i // s + 1) for i in range(3 * s)]
    st = named(build("equipas", 6, team=2))
    play(st, lambda m: 0 if m["p"][0] % 2 == 0 else 1)  # o tabuleiro 1 ganha para a equipa da esquerda, o 2 para a da direita: empates
    assert all(r["pts"] == 2 and r["e"] == 2 for r in team_table(st))
    # equipas de 2 à mesma mesa: uma partida «T» por par de equipas; ganha a equipa (p[0] ou p[2]), sem tabuleiros
    st = named(build("equipas", 8, team=2, table=True))
    assert len(st["matches"]) == 6 and all(m["b"] == "T" and len(m["p"]) == 4 and m["p"][0] // 2 == m["p"][1] // 2 for m in st["matches"])
    play(st, lambda m: 0 if m["p"][0] < m["p"][2] else 2)  # a equipa de índices mais baixos ganha sempre
    tab = team_table(st)
    assert [r["t"] for r in tab] == [0, 1, 2, 3] and tab[0]["pts"] == 9 and tab[0]["bw"] == 3 and champs(st) == {0, 1}
    assert [(x["i"], x["place"]) for x in podium(st)] == [(i, i // 2 + 1) for i in range(6)]
    sd = {t["i"]: t for t in standings(st)}
    assert sd[0]["v"] == sd[1]["v"] == 3 and sd[6]["d"] == sd[7]["d"] == 3
    m = {"b": "T", "p": [4, 5, 0, 1], "g": [], "w": [0, 0], "st": "ready"}
    assert seats_for(m) == [4, 5, 0, 1] and seats_for({**m, "g": [{}]}) == [0, 1, 4, 5]  # o 2.º jogo troca as equipas de lado
    m["seats"] = [4, 0, 5, 1]  # modo «equipas» (a+c contra b+d): ganhou o lado d -> a equipa de 0 e 1
    record({"bo": 1, "type": "equipas"}, m, {"winner": "d"}, 0)
    assert m["w"] == [0, 1] and m["win"] == 0 and m["lose"] == 4
    assert abs(sum(win_probs({"b": "T", "p": [0, 1, 2, 3]}, [1600, 1600, 1500, 1500])[:2]) / 2 - 0.64) < 0.01
    # equipas equilibradas: os formatos espalham-se e a equipa mais fraca recebe o deck mais forte
    f6, e6 = ["pauper"] * 3 + ["modern"] * 3, [1500, 1600, 1700, 1400, 1500, 1800]
    o = balance_teams(f6, e6, 2)
    assert sorted(o) == list(range(6)) and all(f6[o[2 * k]] != f6[o[2 * k + 1]] for k in range(3)), o
    sums = [e6[o[2 * k]] + e6[o[2 * k + 1]] for k in range(3)]
    assert max(sums) - min(sums) <= 200, sums  # sem equilíbrio: até 1700+1800 contra 1400+1500
    o = balance_teams(["modern"] * 6, [1000, 1100, 1200, 1300, 1400, 2000], 2, by_fmt=False)
    assert {frozenset((o[2 * k], o[2 * k + 1])) for k in range(3)} >= {frozenset((5, 0))}  # o mais forte com o mais fraco
    # formatos misturados: o tabuleiro k junta decks do mesmo formato quando as duas equipas o têm
    fm = ["pauper", "modern", "modern", "pauper", "pauper", "modern"]
    st = build("equipas", 6, team=2, fmts=fm)
    assert all(fm[m["p"][0]] == fm[m["p"][1]] for m in st["matches"]), [m["p"] for m in st["matches"]]
    # apostas no campeão: o Monte Carlo acaba em todos os tipos novos
    for st, tot in ((named(build("rei", 6, rounds=10)), 1), (named(build("grupos", 10)), 1), (named(build("equipas", 9, team=3)), 3)):
        st["format"] = "modern"
        ps = champ_probs(st, [1500 + 50 * i for i in range(st["n"])], 100, rng)
        assert abs(sum(ps) - tot) < 1e-9, (st["type"], ps)
    # sideboard: o adversário lançou artefactos (jogo exato) -> entra o que os destrói; sai o que ficou preso na mão
    C = {"Shatter": {"o": "Destroy target artifact.", "t": "Instant", "mt": "Instant", "cmc": 2, "tg": ["removal"], "kw": []},
         "Fog": {"o": "Prevent all combat damage.", "t": "Instant", "mt": "Instant", "cmc": 1, "tg": [], "kw": []},
         "Bear": {"o": "", "t": "Creature — Bear", "mt": "Creature", "cmc": 2, "tg": [], "kw": []},
         "Dragon": {"o": "Flying", "t": "Creature — Dragon", "mt": "Creature", "cmc": 6, "tg": [], "kw": ["Flying"]},
         "Ornithopter": {"o": "Flying", "t": "Artifact Creature — Thopter", "mt": "Creature", "cmc": 0, "tg": [], "kw": ["Flying"]},
         "Bauble": {"o": "", "t": "Artifact", "mt": "Artifact", "cmc": 0, "tg": [], "kw": []}}
    deck = {"main": {"Bear": 4, "Dragon": 2}, "side": {"Shatter": 3, "Fog": 2}}
    opp = {"main": {"Ornithopter": 4, "Bauble": 4}}
    g = {"exact": True, "winner": "a", "summary": {"b": {"cast": [[1, "Bauble"], [2, "Bauble"], [2, "Ornithopter"]], "damage_by_card": {"Ornithopter": 3}},
                                                   "a": {"used": ["Bear"]}},
         "events": [{"k": "turn", "p": "b", "hd": {"b": ["Bauble"], "a": ["Dragon", "Bear"]}}, {"k": "turn", "p": "b"},
                    {"k": "turn", "p": "b"}, {"k": "turn", "p": "b"}]}
    flip = json.loads(json.dumps(g).replace('"a"', '"X"').replace('"b"', '"a"').replace('"X"', '"b"'))  # o mesmo jogo, lugares trocados
    sw = plan_side(C, deck, opp, [(g, "a", "b")])
    assert sw == plan_side(C, deck, opp, [(flip, "b", "a")])  # os lugares rodam a cada jogo: conta o lado de cada um
    assert [(x["in"], x["out"], x["q"]) for x in sw] == [("Shatter", "Dragon", 2)], sw
    assert "lançou 3 artefactos" in sw[0]["why"] and sw[0]["outWhy"] == "não chegou a ser jogada"
    g["events"] = [{"k": "turn", "p": "a", "hd": {"a": ["Dragon", "Bear"]}}, {"k": "turn", "p": "a"}]
    sw = plan_side(C, deck, opp, [(g, "a", "b")])
    assert sw[0]["outWhy"] == "ficou presa na mão" and stuck_in(g, "a") == ["Dragon"]
    assert "vale menos" in plan_side(C, deck, opp, [(g, "a", "b")], lost={"Shatter"})[0]["why"]
    assert not plan_side(C, deck, {"main": {"Bear": 20}}, [])  # nada a responder: fica a lista base
    assert not plan_side(C, deck, opp, [(g, "a", "b")], noai={"Shatter"})  # a IA nunca a lança: não entra
    d2 = apply_swaps(deck, sw)
    assert d2["main"] == {"Bear": 4, "Shatter": 2} and d2["side"] == {"Shatter": 1, "Fog": 2, "Dragon": 2} and deck["main"]["Dragon"] == 2
    bets_selfcheck(rng)
    assert similarity({"main": {"A": 4, "B": 4}}, {"main": {"A": 4, "B": 4}}) == 1
    assert similarity({"main": {"A": 4, "B": 4}, "commanders": ["C"]}, {"main": {"A": 4, "B": 3, "D": 1}, "commanders": ["C"]}) == 8 / 10
    lg = {"matches": [{"id": "a", "st": "ready", "p": [0, 1], "job": "j1"}, {"id": "b", "st": "ready", "p": [1, 2]}, {"id": "c", "st": "ready", "p": [2, 3]}]}
    assert next_match(lg)["id"] == "c"  # o deck 1 está a jogar: «b» espera, «c» (decks livres) avança
    assert next_match({**lg, "play_me": True, "me": 2}) is None  # jogo eu as minhas: «c» espera por mim no Forge Play
    assert mine_to_play({"play_me": True, "me": 2}, lg["matches"][2]) and not mine_to_play({"me": 2}, lg["matches"][2])
    assert started({"start_at": 0}) and not started({"start_at": time.time() + 9}) and not started({"start_at": 0, "hold": True})
    # torneio misto: cada partida pelo que joga cada deck (bot contra bot, pessoa contra bot, pessoas entre si)
    mx = {"misto": True, "players": [{"by": "host", "ctl": True}, {"by": "guest:aaaaaaaaaaaa", "ctl": True}, {"by": "host"}, {"by": "guest:aaaaaaaaaaaa"}]}
    kinds = {k: how(mx, {"p": p}) for k, p in {"pp": [0, 1], "pb": [0, 2], "bp": [3, 1], "bb": [2, 3]}.items()}
    assert kinds == {"pp": "mesa", "pb": "play", "bp": "play", "bb": "forge"}, kinds
    assert chooser({"g": [{"w": 1}]}, [0, 1]) == "a" and chooser({"g": [{"w": 1}]}, [1, 0]) == "b" and chooser({"g": []}, [0, 1]) is None
    assert how({**mx, "strict": True}, {"p": [0, 1]}) == "pvp" and how({**mx, "strict": True}, {"p": [0, 2]}) == "play"  # mesa estrita só entre pessoas
    assert ctl(mx, 1) == "guest:aaaaaaaaaaaa" and ctl(mx, 3) is None and how(mx, {"p": [0, 1], "bot": 1}) == "forge"
    assert next_match({**mx, "matches": [{"id": "x", "st": "ready", "p": [0, 2]}, {"id": "y", "st": "ready", "p": [3, 1]}, {"id": "z", "st": "ready", "p": [2, 3]}]})["id"] == "z"
    m = {"id": "x", "st": "ready", "p": [0, 1], "g": [], "w": [0, 0], "table": "t1", "rdy": ["host"], "since": 1}
    to_bot(mx, m, "o", "nota")
    assert how(mx, m) == "forge" and not ({"table", "rdy", "since", "play"} & set(m)) and m["note"] == "nota"
    assert ctl({"free": True, "players": [{}]}, 0) == "host"  # mesa livre: sempre o dono
    m = {**M("R1-1", "R", 1, [0, 1]), "seats": [0, 1]}
    record({"bo": 3, "type": "liga"}, m, {"winner": "a", "human": True}, 1)
    assert m["g"][0]["h"] == 1  # jogo das pessoas: marcado (rate() deixa-o de fora)
    m = {**M("R1-1", "R", 1, [0, 1]), "st": "done", "g": [{"w": 0}, {"w": None}, {"w": None, "x": 1}], "w": [1, 0]}  # GW% da MTR: o empate vale 1
    assert [t["gwp"] for t in sorted(standings({"type": "liga", "n": 2, "matches": [m]}), key=lambda t: t["i"])] == [0.6667, 0.3333]
    m.update(g=[{"w": None}] * 2, w=[0, 0])
    assert [t["gwp"] for t in standings({"type": "liga", "n": 2, "matches": [m]})] == [0.3333] * 2  # só empates: não é 0
    # jogo avulso (salas fora de torneio): 2 decks = uma partida Bo-N, 3 = uma mesa; tipo «jogo», sem troféus
    import tempfile
    global DB, DATA
    keep = (DB, DATA)
    with tempfile.TemporaryDirectory() as tmp:
        DB, DATA = os.path.join(tmp, "g.db"), tmp
        with db() as c:
            c.execute("CREATE TABLE IF NOT EXISTS decks (id TEXT PRIMARY KEY, name TEXT, format TEXT, body TEXT, updated REAL, owner TEXT, deleted REAL)")
            for k in "abce":
                c.execute("INSERT INTO decks VALUES (?,?,?,?,?,?,NULL)", (k, k, "modern", json.dumps({"name": "X (Y)" if k == "e" else f"D{k}", "format": "modern", "main": {"Island": 60}}), 0, "o"))
        t2 = create("o", {"type": "jogo", "format": "modern", "bo": 3, "players": [{"src": "meus", "ref": "a"}, {"src": "meus", "ref": "b"}]})
        t3 = create("o", {"type": "jogo", "format": "modern", "players": [{"src": "meus", "ref": k} for k in "abc"]})
        t4 = create("o", {"type": "suico", "format": "modern", "rounds": 9, "players": [{"src": "meus", "ref": k} for k in "eeab"]})
        with db() as c:  # suíço de 4: no máximo 3 rondas (mais obrigava a repetir); nomes repetidos com « (» lá dentro
            s4 = json.loads(c.execute("SELECT state FROM tournaments WHERE id=?", (t4,)).fetchone()[0])
            assert s4["rounds"] == 3 and sorted(p["name"] for p in s4["players"]) == ["Da", "Db", "X (Y)", "X (Y) (2)"], s4["players"]
            c.execute("DELETE FROM tournaments WHERE id=?", (t4,))
        with db() as c:
            r2, r3 = (c.execute("SELECT type, name, state FROM tournaments WHERE id=?", (t,)).fetchone() for t in (t2, t3))
            s2, s3 = json.loads(r2[2]), json.loads(r3[2])
            assert r2[:2] == ("jogo", "Jogo avulso") and s2["jogo"] and s2["type"] == "elim" and s2["bo"] == 3 and len(s2["matches"]) == 1, r2[:2]
            assert s3["type"] == "mesas" and s3["rounds"] == 1 and s3["matches"][0]["p"] == [0, 1, 2] or sorted(s3["matches"][0]["p"]) == [0, 1, 2]
            assert trophies(c, "o") == {}
            # desempenho (_perf): eliminação de 4 sem 3.º lugar, ganha o seed mais alto; o meta «m» perde na 1.ª ronda
            st = build("elim", 4)
            st.update(players=[{"name": k, "src": "meus", "ref": k} for k in "abc"] + [{"name": "m", "src": "meta", "ref": "m"}],
                      decks=[{"main": {"Island": 60}}] * 3 + [{"main": {"Bear": 60}}], ranked=True)
            play(st, better)
            c.execute("INSERT INTO tournaments VALUES ('t4', 'o', 1, 'T', 'elim', 'modern', 'done', 0, 4, ?)", (json.dumps(st),))
            c.execute("UPDATE decks SET body=? WHERE id='c'", (json.dumps({"main": {"Swamp": 60}}),))  # a lista do c mudou: não conta
            pf, e = trophies(c, "o")["_perf"], (100 + 40 + 15 + 15) * trophy_w("elim", st) / 4
            assert set(pf) == {"meus:a", "meus:b", "meta:m"} and pf["meus:a"]["k"] == 1 and pf["meus:a"]["rec"]["t4"][0] == 2 and "rec" in pf["meta:m"], pf
            assert pf["meus:a"]["q"] == round((100 * trophy_w("elim", st) + PERF_K * e) / ((1 + PERF_K) * e), 3) > 1 > pf["meus:b"]["q"] > pf["meta:m"]["q"]
    assert round(100 * trophy_w("elim", {"n": 8, "matches": [{}] * 7, "ranked": True})) == 100  # o mesmo que trophyValue no
    assert round(100 * trophy_w("rei", {"n": 4, "matches": [{}] * 3, "ranked": True})) == 33     # web/selfcheck.mjs
    assert round(100 * trophy_w("elim", {"n": 8, "matches": [], "ranked": False})) == 50
    assert trophy_w("suico", {"n": 5, "matches": [{}] * 4 + [{"bye": 1}] * 2, "ranked": True}) == trophy_w("suico", {"n": 5, "matches": [{}] * 4, "ranked": True})  # isenções não contam
    # sideboard da pessoa antes do jogo 2+ (side_pick): a mesma pilha de cartas, vale para o resto da partida
    st = build("elim", 2, bo=3)
    st.update(players=[{"name": "Eu", "src": "meus", "ref": "a"}, {"name": "Bot", "src": "meta", "ref": "m"}], play_me=True, me=0,
              format="modern", decks=[{"main": {"Island": 56, "Opt": 4}, "side": {"Negate": 2}}, {"main": {"Mountain": 60}}])
    m = st["matches"][0]
    assert side_pick(st, m, "host") is None  # 1.º jogo
    m["g"].append({"w": 1, "s": [0, 1], "id": 1})
    assert side_pick(st, m, "host")["deck"] == st["decks"][0]
    for bad in ({"main": {"Island": 56, "Opt": 4, "Negate": 2}, "side": {"Black Lotus": 1}}, {"main": {"Island": 54, "Opt": 4}, "side": {"Negate": 2, "Island": 2}}, "x"):
        try:
            side_pick(st, m, "host", bad)
            raise AssertionError(bad)
        except ValueError:
            pass
    assert side_pick(st, m, "host", {"main": {"Island": 56, "Opt": 2, "Negate": 2}, "side": {"Opt": 2}}) is None
    real, got = playnet.start, {}
    playnet.start = lambda data, key, mine, *a: got.update(mine=mine) or "sid"
    try:
        start_play(st, m, "t", "o", "host", "Eu")
    finally:
        playnet.start = real
    assert got["mine"]["main"]["Negate"] == 2 and st["decks"][0]["main"]["Opt"] == 4 and "hsb" not in public(("t", 0, "n", "elim", "modern", "running", None, 2, json.dumps(st)))
    # mesa de 3 (Commander) com «jogo eu»: o meu deck contra os bots dos outros dois, com comandante; os lugares do Forge
    # Play (a = eu) registam a mesa pela ordem certa
    pod = {"format": "commander", "type": "mesas", "bo": 1, "play_me": True, "me": 1, "n": 3,
           "players": [{"name": n, "src": "meta", "ref": n, "difficulty": d} for n, d in (("A", "default"), ("Eu", "default"), ("C", "forte"))],
           "decks": [{"commanders": [f"Cmd {n}"], "main": {"Forest": 99}, "side": {}} for n in "ABC"]}
    pm = {"id": "R1-1", "b": "P", "r": 1, "st": "ready", "p": [0, 1, 2], "g": [], "w": [0, 0, 0]}
    assert how(pod, pm) == "play" and mine_to_play(pod, pm)
    playnet.start = lambda data, key, mine, opp, dif, name, rate, ch, more=(): got.update(pm=(mine, opp, dif, rate, ch, more)) or "sid3"
    try:
        start_play(pod, pm, "t", "o", "host", "Eu")
    finally:
        playnet.start = real
    mine, opp, dif, rate, ch, more = got["pm"]
    assert mine["commanders"] == ["Cmd B"] and opp["name"] == "A" and dif == "default" and [(d["name"], x) for d, x in more] == [("C", "forte")] and rate is None and ch is None, got["pm"]
    assert pm["seats"] == [1, 0, 2] and pm["play"] == "sid3"
    record(pod, pm, {"winner": "b", "places": ["b", "a", "c"]}, 1)
    assert pm["st"] == "done" and pm["win"] == 0 and pm["pl"] == [0, 1, 2], pm
    real, rl, got = freetable.create, freetable.lists, {}  # mesa livre: o jogo 2+ abre com o sideboard primeiro e as listas da mesa anterior
    freetable.create = lambda con, owner, name, seats, **kw: got.update(kw, seats=seats) or "t2"
    freetable.lists = lambda con, tid: {"0": {"main": {"Island": 56, "Negate": 2}}} if tid == "t1" else None
    try:
        open_table(None, "o", st, m, "n", prev="t1")
        assert got["side"] == 2 and got["prev"] == "t1" and got["seats"][0]["deck"]["side"] == {"Negate": 2} and m["table"] == "t2"
        open_table(None, "o", st, m, "n")  # a mesa perdeu-se e reabre sem `prev`: as listas do jogo anterior continuam
        assert got["prev"] is None and got["was"]["0"]["main"]["Negate"] == 2 and "hsb" not in public(("t", 0, "n", "elim", "modern", "running", None, 2, json.dumps(st)))
    finally:
        freetable.create, freetable.lists = real, rl
    DB, DATA = keep
    print("selfcheck ok")


if __name__ == "__main__":
    selfcheck()
