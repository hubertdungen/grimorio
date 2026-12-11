"""Grimório — servidor (Python stdlib).

Serve a app React compilada (web/dist), os dados gerados por build/build.sh
(já comprimidos em .gz) e guarda os decks numa SQLite fora do exFAT.
"""
import argparse, contextlib, functools, gzip, hashlib, json, os, re, secrets, sqlite3, tempfile, threading, time, traceback, zipfile, zlib, urllib.error, urllib.parse, urllib.request, uuid
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from deck_import import UpstreamError, fetch_deck, list_profile, search_decks
import ia
import imagegen
import play
import playnet
import limited
import backup
import devsync
import ratings
import sim
import tournament
import artfolder
import guests
import rooms
import taverna
import freetable
import share
import rules
import avatars

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "web", "dist")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
         ".svg": "image/svg+xml", ".json": "application/json", ".bin": "application/octet-stream",
         ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm"}
DECK_ID = re.compile(r"^[a-z0-9-]{8,40}$")
META_PATH = re.compile(r"^/api/meta/(standard|pioneer|modern|legacy|vintage|pauper|premodern)$")
L17_PATH = re.compile(r"^/api/l17/(expansions|ratings/[A-Z0-9]{2,6})$")
EDHREC_PATH = re.compile(r"^/api/edhrec/(commanders|cards)/([a-z0-9-]{1,120})$")
# imagens da Scryfall servidas pelo Grimório (redes que bloqueiam scryfall.io, ex.: PCs de trabalho): /sf/<host>/<caminho>
# imagens próprias de decks importados (TappedOut, Archidekt): o browser tenta direto e, se falhar, pede-as aqui
EXT_PATH = re.compile(r"^/ext/(static\.tappedout\.net|storage\.googleapis\.com)/([A-Za-z0-9][A-Za-z0-9/_.%-]{0,300}\.(?:jpg|jpeg|png|webp))$")
SF_PATH = re.compile(r"^/sf/(cards|svgs|backs)/([A-Za-z0-9][A-Za-z0-9/_.-]{0,200}\.(?:jpg|png|svg))$")
SIM_OPP = re.compile(r"^/api/sim/opponents/([a-z0-9-]{1,130})$")
SIM_JOB = re.compile(r"^/api/sim/jobs/([0-9a-f]{12})$")


def write_atomic(path, data, mode=0o644):
    """Grava `data` (bytes) de uma vez: quem lê ao mesmo tempo vê o ficheiro antigo ou o novo, nunca meio, um corte a meio
    não deixa um ficheiro estragado na cache, e dois pedidos a gravar o mesmo ficheiro não se pisam (nome temporário único)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.remove(tmp)
        raise


def keep_game(owner, g):
    """Guarda um jogo avulso contra o Forge para rever («Os meus jogos»); ficam os 60 últimos de cada dono."""
    with db() as con:
        con.execute("INSERT INTO my_games (owner, ts, game) VALUES (?,?,?)", (owner, g.get("ts") or time.time(), zlib.compress(json.dumps(g, ensure_ascii=False).encode(), 6)))
        con.execute("DELETE FROM my_games WHERE owner=? AND id NOT IN (SELECT id FROM my_games WHERE owner=? ORDER BY ts DESC LIMIT 60)", (owner, owner))


def db():
    con = sqlite3.connect(os.path.join(ARGS.data_dir, "grimorio.db"))
    con.execute("CREATE TABLE IF NOT EXISTS my_games (id INTEGER PRIMARY KEY, owner TEXT, ts REAL, game BLOB)")  # «Os meus jogos»
    con.execute("CREATE TABLE IF NOT EXISTS decks (id TEXT PRIMARY KEY, name TEXT, format TEXT,"
                " body TEXT NOT NULL, updated REAL NOT NULL)")
    con.execute("CREATE TABLE IF NOT EXISTS sim_games (id INTEGER PRIMARY KEY, ts REAL, deck_id TEXT, deck_name TEXT,"
                " format TEXT, opp_name TEXT, opp_archetype TEXT, game_no INTEGER, match_id TEXT, winner TEXT,"
                " turns INTEGER, a_side_in TEXT, a_side_out TEXT, summary TEXT)")
    # dono (login do proxy em Remote-User; sem login é o utilizador por omissão) e caixote do lixo (apagar é recuperável 30 dias)
    # sessões de testes do Laboratório guardadas no deck (séries, jogos com registo, relatório)
    con.execute("CREATE TABLE IF NOT EXISTS sim_runs (id TEXT PRIMARY KEY, deck_id TEXT, owner TEXT, ts REAL, label TEXT,"
                " summary TEXT, body TEXT NOT NULL)")
    # perfis das edições sem login (desktop): quem joga escolhe-se no browser e fica num cookie
    con.execute("CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT, color TEXT, created REAL)")
    for col in ("owner TEXT DEFAULT 'local'", "deleted REAL"):
        try:
            con.execute(f"ALTER TABLE decks ADD COLUMN {col}")
        except sqlite3.OperationalError:
            pass
    if getattr(_REQ, "cons", None) is not None:
        _REQ.cons.append(con)
    return con


# as ligações abertas pelo pedido em curso: gravam-se antes de a resposta sair. As rotas respondem dentro do `with db() as con:`
# (que só grava ao sair do bloco) e o pedido seguinte do mesmo browser podia ler a base de dados antes disso — um amigo
# acabado de criar não vinha na lista, quem entrou na Taverna ainda não era membro (o selfcheck falhava 1 vez em 3)
_REQ = threading.local()


GAME_EV = {"turn", "phase", "cast", "activate", "trigger", "resolve", "life", "damage", "mill", "draw", "block", "countered",
           "destroy", "exile", "bounce", "outcome"}


def light_game(g, me="a"):
    """Jogo para as provas das trocas (gameEvidence em swap.js): o nosso lugar passa a 'a' (troca com o que lá estava)
    e os eventos ficam só com o que se lê; os que mexem cartas (terreno, ficha, zona) ficam pelo `zn` (quem está em campo)."""
    sw = lambda s: ("a" if s == me else me if s == "a" else s) if isinstance(s, str) else s  # noqa: E731
    out = []
    for e in g.get("events") or []:
        k = e.get("k")
        if k not in GAME_EV and k != "mulligan" and not e.get("zn"):
            continue
        o = {x: e[x] for x in ("t", "k", "card", "id", "n", "x", "ph", "combat") if x in e}
        for x in ("p", "target"):
            if x in e:
                o[x] = sw(e[x])
        if k in ("turn", "mulligan") and me in (e.get("hd") or {}):
            o["hd"] = {"a": e["hd"][me]}
        if e.get("zn"):
            o["zn"] = [{"id": z.get("id"), "card": z.get("card"), "from": z.get("from"), "to": z.get("to"), "fp": sw(z.get("fp")), "tp": sw(z.get("tp"))}
                       for z in e["zn"]]
        if k == "outcome":
            o["txt"] = e.get("txt") or ""  # «X has lost because …»: a via da vitória
        out.append(o)
    return {"winner": sw(g.get("winner")), "reason": g.get("reason"), "exact": bool(g.get("exact")),
            "summary": {sw(s): v for s, v in (g.get("summary") or {}).items()}, "events": out,
            **({"places": [sw(s) for s in g["places"]]} if g.get("places") else {})}


def deck_games(con, did, owner, limit=40):
    """Jogos do deck, os mais recentes primeiro: sessões do Laboratório guardadas e jogos de torneio em que esteve
    sentado (players[].src='meus', ref=did), sempre com o deck no lado 'a'."""
    out = []
    for ts, body in con.execute("SELECT ts, body FROM sim_runs WHERE deck_id=? AND owner=? ORDER BY ts DESC LIMIT 20", (did, owner)):
        for r in json.loads(body).get("runs") or []:
            for g in r.get("games") or []:
                if not g.get("crashed"):
                    out.append({"source": "lab", "ts": ts, "startLife": g.get("startLife") or 20, **light_game(g)})
        if len(out) >= limit:
            break
    seat = {}  # id do jogo -> (lado do deck, vida inicial)
    # instr: só se leem os torneios onde o id do deck aparece (ler os ~100 estados inteiros custava ~0,2 s a cada pedido)
    for (st,) in con.execute("SELECT state FROM tournaments WHERE owner=? AND instr(state, ?) > 0 ORDER BY ts DESC", (owner, did)):
        st = json.loads(st)
        mine = {i for i, p in enumerate(st.get("players") or []) if p.get("src") == "meus" and p.get("ref") == did}
        if not mine:
            continue
        life = {"commander": 40, "predh": 40, "paupercommander": 30, "brawl": 25, "standardbrawl": 25}.get(st.get("format"), 20)  # baseLife (formats.js)
        for m in st.get("matches") or []:
            for x in m.get("g") or []:
                k = next((k for k, i in enumerate(x.get("s") or []) if i in mine), None)
                if k is not None and not x.get("x") and x.get("id") is not None:
                    seat[x["id"]] = (sim.SIDES[k], life)
    if seat:
        ids = list(seat)
        rows = con.execute(f"SELECT id, ts, game FROM tournament_games WHERE id IN ({','.join('?' * len(ids))}) ORDER BY ts DESC LIMIT ?",
                           (*ids, limit)).fetchall()
        for gid, ts, blob in rows:
            me, life = seat[gid]
            g = json.loads(zlib.decompress(blob))
            out.append({"source": "tournament", "ts": ts, "startLife": 30 if g.get("mode") == "2hg" else life, **light_game(g, me)})
    return sorted(out, key=lambda g: -g["ts"])[:limit]


def ai_flags():
    """Nomes das cartas que a IA do Forge nunca lança (AI:RemoveDeck:All) — sim.ai_flags."""
    return sim.ai_flags(ARGS.data_dir)


def scryfall_tokens(data_dir, names, prints=None):
    """Os tokens (e emblemas) que as cartas criam, pela lista «all_parts» da Scryfall (/cards/collection, 75 de cada vez):
    [{id, name, type, from: [cartas]}]. prints {carta: id}: a edição escolhida no deck (ex.: as artes do tema), para os
    tokens virem dessa coleção; sem ela, a edição por omissão. Cada carta/edição fica 30 dias em <dados>/cache/tokens.json."""
    prints = {n: p for n, p in (prints or {}).items() if re.fullmatch(r"[0-9a-f-]{36}", str(p or ""))}
    ck = lambda n: f"{n}|{prints[n]}" if n in prints else n  # noqa: E731
    cf = os.path.join(data_dir, "cache", "tokens.json")
    try:
        with open(cf, encoding="utf-8") as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    now, front = time.time(), lambda n: n.split(" // ")[0]
    todo = [n for n in dict.fromkeys(names) if now - cache.get(ck(n), {}).get("ts", 0) > 30 * 86400]
    for i in range(0, len(todo), 75):
        chunk = todo[i:i + 75]
        req = urllib.request.Request("https://api.scryfall.com/cards/collection", method="POST",
                                     data=json.dumps({"identifiers": [{"id": prints[n]} if n in prints else {"name": front(n)} for n in chunk]}).encode(),
                                     headers={"User-Agent": "Grimorio/1.0 (uso pessoal)", "Content-Type": "application/json", "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=30) as r:
            got = json.load(r).get("data") or []
        by, byid = {front(c.get("name", "")).lower(): c for c in got}, {c.get("id"): c for c in got}
        for n in chunk:
            c = (byid.get(prints[n]) if n in prints else None) or by.get(front(n).lower()) or {}
            toks = [{"id": p["id"], "name": p.get("name"), "type": p.get("type_line", "")} for p in c.get("all_parts") or []
                    if p.get("component") == "token" and p.get("id") != c.get("id")]
            cache[ck(n)] = {"ts": now, "t": toks}
        time.sleep(0.1)  # a Scryfall pede 50–100 ms entre pedidos
    if todo:
        write_atomic(cf, json.dumps(cache).encode())
    out = {}
    for n in names:
        for t in cache.get(ck(n), {}).get("t", []):
            x = out.setdefault(t["id"], {**t, "from": []})
            if n not in x["from"]:
                x["from"].append(n)
    return sorted(out.values(), key=lambda t: (t["type"].startswith("Emblem"), t["name"] or ""))


def update_state(raw=False):
    """O que o launcher dos pacotes escreveu em <data>/update.json, mais a versão que está a correr."""
    try:
        with open(os.path.join(ARGS.data_dir, "update.json"), encoding="utf-8") as f:
            st = json.load(f)
    except (OSError, ValueError):
        st = {}
    if raw:
        return st
    ver = os.environ.get("GRIMORIO_VERSION")
    return {"version": ver, "packaged": bool(ver and ver != "dev"), "auto": st.get("auto") is not False, "latest": st.get("latest"),
            "ready": st.get("ready") if st.get("ready") and st.get("ready") != ver else None, "downloading": st.get("downloading"),
            "err": st.get("err"), "checked": st.get("checked"), "url": st.get("url")}


APP_TOKEN = os.environ.get("GRIMORIO_APP_TOKEN") or ""
IMG_MAX = 8_000_000  # uma imagem de carta pela cache (/sf/, /ext/): as da Scryfall têm até ~2 MB (png)


def read_cookie(raw, name):
    """O valor de um cookie (à mão, como guests.cookie_token: o SimpleCookie parava no primeiro cookie que não percebia)."""
    for part in (raw or "").split(";"):
        k, _, v = part.strip().partition("=")
        if k == name:
            return v.strip()
    return ""


def app_cookie(raw):
    return read_cookie(raw, "grimorio_app")



# Lixo dos decks apagados: quantos dias fica (por dono; 0 = desligado, apagar é de vez). Os decks apagados antes desta
# opção existir (TRASH_SINCE) mantêm os 30 dias que tinham quando foram para o lixo.
TRASH_SINCE, TRASH_DAYS = 1795389235, (0, 7, 30)


def trash_days(owner):
    try:
        with open(os.path.join(ARGS.data_dir, "trash.json"), encoding="utf-8") as f:
            v = json.load(f).get(owner)
        return v if v in TRASH_DAYS else 7
    except (OSError, ValueError, AttributeError):
        return 7


JSON_LOCK = threading.Lock()  # ler, mudar e gravar trash.json e remote-keys.json: dois pedidos ao mesmo tempo não se pisam


def set_trash_days(owner, days):
    f = os.path.join(ARGS.data_dir, "trash.json")
    with JSON_LOCK:
        try:
            with open(f, encoding="utf-8") as h:
                d = json.load(h)
        except (OSError, ValueError):
            d = {}
        d[owner] = days
        write_atomic(f, json.dumps(d).encode())


def trash_expired(owner, deleted, now=None):
    now = now or time.time()
    days = 30 if deleted < TRASH_SINCE else trash_days(owner)
    return days == 0 or deleted < now - days * 86400


class H(BaseHTTPRequestHandler):
    server_version = "Grimorio/1.0"

    def parse_request(self):
        """App Android: o servidor da app ouve em 127.0.0.1 do telemóvel, onde outras apps também chegam; só responde a quem
        traz o cookie que a própria app pôs na WebView (GRIMORIO_APP_TOKEN, MainActivity)."""
        if not super().parse_request():
            return False
        if APP_TOKEN and not secrets.compare_digest(app_cookie(self.headers.get("Cookie")).encode(), APP_TOKEN.encode()):
            self.send_error(403)
            return False
        return True

    def handle_one_request(self):
        _REQ.cons, self._sent = [], False
        try:
            super().handle_one_request()
        finally:
            _REQ.cons = None

    def log_message(self, *a):
        pass

    def send(self, code, body=b"", ctype="application/json", headers=None):
        self._sent = True
        for c in getattr(_REQ, "cons", None) or []:  # grava o que o pedido mudou antes de responder (ver _REQ)
            try:
                c.commit()
            except sqlite3.Error:
                pass
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")  # uma imagem carregada (capa, arte) nunca se lê como página
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        if self._cors:  # a app de um amigo (outra origem) a falar com as salas, autenticada pelo convite (guests.BEARER)
            self.send_header("Access-Control-Allow-Origin", self._cors)
            self.send_header("Vary", "Origin")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, obj, code=200):
        body, hd = json.dumps(obj, ensure_ascii=False).encode(), None
        # comprimido para quem aceita: a lista de decks, os torneios, os jogos de um deck e a mesa livre (cada resposta da
        # espera longa) iam por inteiro, dezenas a centenas de KB, pelo túnel e pelos dados móveis
        if len(body) > 1400 and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            body, hd = gzip.compress(body, 5), {"Content-Encoding": "gzip", "Vary": "Accept-Encoding"}
        self.send(code, body, headers=hd)

    def scryfall_img(self, host, path, url=None, sub="sf"):
        """Uma imagem de cards/svgs/backs.scryfall.io (ou `url`, com `sub` = ext), guardada em <dados>/cache/<sub> (as
        imagens de uma carta não mudam).
        ponytail: cache sem limite de tamanho; limpar as mais antigas se um dia passar de alguns GB."""
        f = os.path.join(ARGS.data_dir, "cache", sub, host, path)
        if not os.path.isfile(f):
            try:
                req = urllib.request.Request(url or f"https://{host}.scryfall.io/{path}", headers={"User-Agent": "Grimorio/1.0 (uso pessoal)"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    body = r.read(IMG_MAX + 1)
            except Exception:
                return self.send(502, b"scryfall indisponivel", "text/plain")
            if len(body) > IMG_MAX:  # /ext/ chega a qualquer pasta pública do Google Storage: nada de ficheiros enormes no disco
                return self.send(502, b"imagem grande demais", "text/plain")
            write_atomic(f, body)
        return self.file(f, "public, max-age=2592000, immutable")

    def file(self, path, cache):
        if not os.path.isfile(path):
            return self.send(404, b"nao existe", "text/plain")
        st = os.stat(path)
        etag = f'"{int(st.st_mtime)}-{st.st_size}"'
        if self.headers.get("If-None-Match") == etag:
            return self.send(304, headers={"ETag": etag})
        headers = {"ETag": etag, "Cache-Control": cache}
        ctype = TYPES.get(os.path.splitext(path)[1], "application/octet-stream")
        gz = path + ".gz"
        if os.path.isfile(gz) and "gzip" in self.headers.get("Accept-Encoding", ""):
            path, headers["Content-Encoding"] = gz, "gzip"
        with open(path, "rb") as f:
            self.send(200, f.read(), ctype, headers)

    def do_HEAD(self):
        self.do_GET()

    def do_OPTIONS(self):  # pré-voo do CORS: só as rotas das salas que aceitam o convite em Authorization (sem cookies)
        p, o = self.path.split("?")[0], self.headers.get("Origin")
        if not (o and guests.BEARER.match(p)):
            return self.send(404, b"", "text/plain")
        self._cors = o
        return self.send(204, b"", "text/plain", {"Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Authorization, Content-Type",
                                                   "Access-Control-Max-Age": "600"})

    # entrada única: convite, convidado (lista fechada em guests.py) ou dono
    _as_guest = None
    _cors = None
    _sent = False

    def guest(self):
        tok = guests.cookie_token(self.headers)
        if not tok:
            return None
        with db() as con:
            return guests.by_token(con, tok)

    def other_site(self):
        """Pedido que o browser fez a partir de uma página de outro endereço: a Origin não é este Grimório (Host, ou
        X-Forwarded-Host atrás do Caddy/nginx) e o browser também não diz same-origin (Sec-Fetch-Site)."""
        o = self.headers.get("Origin")
        if not o or self.headers.get("Sec-Fetch-Site") in ("same-origin", "none"):
            return False
        here = {(v or "").split(",")[0].strip().lower() for v in (self.headers.get("Host"), self.headers.get("X-Forwarded-Host"))}
        return urllib.parse.urlsplit(o).netloc.lower() not in here - {""}

    def _route(self, method, inner):
        p = self.path.split("?")[0]
        # escritas só a partir das páginas deste Grimório; a app de um amigo e os outros aparelhos vêm com Bearer (sem cookies)
        if method not in ("GET", "HEAD") and not guests.bearer(self.headers) and self.other_site():
            return self.json({"erro": "Pedido recusado: não veio deste Grimório."}, 403)
        if devsync.route(self, method, p, ARGS.data_dir, db):  # outro aparelho do dono (pelo código ou pelo token dele: devsync.py)
            return None
        if p.startswith("/avatars/") and method == "GET":  # imagens de perfil: nomes ao acaso, para todos (avatars.serve)
            return avatars.serve(self, p[len("/avatars/"):])
        if p.startswith("/sala/") and method in ("GET", "POST"):  # link de uma sala: quem aloja, um perfil deste Grimório, outra app ou um convidado novo
            tok, _, act = p[len("/sala/"):].partition("/")
            with db() as con:
                if method == "POST":
                    return guests.room_post(self, con, tok, act, self.visitor(), ARGS.data_dir)
                return guests.room_link(self, con, tok, urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("nome", [""])[0], self.visitor(), act)
        if p.startswith("/taverna/") and method in ("GET", "POST"):  # link da Taverna (taverna.py): entra-se como membro
            tok, _, act = p[len("/taverna/"):].partition("/")
            with db() as con:
                if method == "POST":
                    return taverna.link_post(self, con, tok, act, self.visitor())
                return taverna.link_page(self, con, tok, urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("nome", [""])[0], self.visitor(), act)
        if p.startswith("/convite/") and method in ("GET", "POST"):  # convite: página, /info (para outra app) e /trazer (decks dela)
            tok, _, act = p[len("/convite/"):].partition("/")
            with db() as con:
                if method == "POST":
                    return guests.invite_post(self, con, tok, act)
                return guests.accept(self, con, p[len("/convite/"):], urllib.parse.urlsplit(self.path).query)
        bt = guests.bearer(self.headers)
        if bt:  # a app de um amigo: o convite em Authorization, só nas rotas das salas, nunca com cookies
            self._cors = self.headers.get("Origin")
            if not guests.BEARER.match(p) or method not in ("GET", "POST"):
                return self.json({"erro": "Os convidados não podem fazer isto."}, 403)
            with db() as con:
                g = guests.by_token(con, bt)
            if not g:
                return self.json({"erro": "Este convite já não é válido.", "code": "invite"}, 401)
            self._as_guest = g
            return guests.handle(self, method, g, db, tournament)
        g = self.guest()
        if g:
            self._as_guest = g
            return guests.handle(self, method, g, db, tournament)
        if p == "/api/guest/me":  # a app pergunta se é convidada; com um convite revogado diz-lho
            return self.json({"guest": None, "expired": bool(guests.cookie_token(self.headers)), "guestHost": guests.is_guest_host(self.headers)})
        if guests.is_guest_host(self.headers) and not guests.public_ok(method, p):
            return self.json({"erro": "Precisas de um convite para entrar.", "code": "invite"}, 403)
        if p.startswith("/api/share") and method in ("GET", "POST"):  # partilhar pela internet (túnel da Cloudflare)
            return self.json(*reversed(share.route(method, p, ARGS.data_dir, ARGS.port, getattr(ARGS, "host", "0.0.0.0"), self.body() if method == "POST" else None)))
        if p == "/api/rooms/remote" and method == "POST":  # entrar na sala de outro Grimório como o meu perfil, com os meus decks
            return self.remote_join()
        if p.startswith("/api/rooms") and method in ("GET", "POST"):  # salas de torneio com amigos (rooms.py)
            body = self.body() if method == "POST" else None
            with db() as con:
                return self.json(*reversed(rooms.route(con, method, p, self.owner(), body)))
        if p == "/api/freetables" and method == "POST":  # mesa livre a solo: testar um deck teu (sem sala nem convidados)
            try:
                d = self.body()
                with db() as con:
                    r = con.execute("SELECT name, body FROM decks WHERE id=? AND owner=? AND deleted IS NULL", (str(d.get("deck") or ""), self.owner())).fetchone()
                    if not r:
                        return self.json({"erro": "Esse deck não existe."}, 404)
                    tid = freetable.create(con, self.owner(), f"Solo · {r[0]}"[:80], [{"by": "host", "name": self.owner(), "deck": json.loads(r[1])}], solo=True)
                return self.json({"id": tid}, 201)
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
        if p.startswith("/api/freetables/") and method in ("GET", "POST"):  # mesa livre (freetable.py): o dono é um dos jogadores
            return self.freetable_route(method, p, self.owner(), "host")
        if (p == "/api/taverna" or p.startswith("/api/taverna/")) and method in ("GET", "POST"):  # a Taverna dos amigos (taverna.py)
            return self.taverna_route(method, p, self.owner(), "host")
        if p == "/api/avatar" and method in ("GET", "POST"):  # a minha imagem de perfil (quem aloja / o perfil escolhido)
            return None if self.no_profile() else self.avatar_route(method, avatars.owner_key(self.owner()))
        if p.startswith("/api/friends") and method != "HEAD":  # o dono gere os amigos
            body = self.body() if method in ("POST",) and not p.endswith("/revoke") else None
            with db() as con:
                return self.json(*reversed(guests.owner_route(con, method, p, self.owner(), body, ARGS.port, share.status()["url"], getattr(ARGS, "host", "0.0.0.0"))))
        return inner()

    def remote_join(self):
        """POST /api/rooms/remote {url, decks?: [ids], dry?}: leva o nome do perfil e os decks (todos, até 80, os escolhidos ou
        nenhum: []) ao Grimório de um amigo — link de uma sala (/sala/<t>/trazer) ou um convite (/convite/<t>/trazer) —, com uma
        chave secreta deste perfil (a mesma de cada vez: lá reconhecem-me e os decks atualizam-se em vez de se duplicarem)
        -> {go: o convite lá, base}. dry: só pergunta lá que sala/convite é (/info) -> {info, base}. Quem aloja pode ser outro
        servidor, o .exe de um amigo pelo túnel, … — só se usa o endereço do link."""
        try:
            d = self.body()
        except ValueError as e:
            return self.json({"erro": str(e)}, 400)
        m = isinstance(d, dict) and re.fullmatch(r"(https?://[^/\s?#]+)/(sala|convite|taverna)/([A-Za-z0-9_-]{8,40})/?(?:\?[^#\s]*)?(?:#\S*)?", str(d.get("url") or "").strip())
        if not m:
            return self.json({"erro": "Cola o link que o teu amigo te mandou (…/sala/… ou …/convite/…)."}, 400)
        base, kind, tok = m.group(1), m.group(2), m.group(3)
        if d.get("dry"):
            try:
                with urllib.request.urlopen(f"{base}/{kind}/{tok}/info", timeout=15) as r:
                    info = json.loads(r.read(100_000))
            except urllib.error.HTTPError as e:  # 404 num Grimório antigo (sem /info): a sala ainda se pode abrir no browser
                try:
                    err = (json.loads(e.read() or b"{}") or {}).get("erro")
                except ValueError:
                    err = None
                return self.json({"info": {"old": True} if not err and kind == "sala" else None, "base": base, "kind": kind,
                                  **({"erro": err or "O Grimório do teu amigo tem uma versão antiga: atualizem os dois (ou abre o link no browser)."} if err or kind != "sala" else {})})
            except (OSError, ValueError):
                return self.json({"erro": "Não consegui chegar a esse Grimório (o link está certo? está ligado à internet?)."}, 502)
            return self.json({"info": info if isinstance(info, dict) else {}, "base": base, "kind": kind})
        owner, want = self.owner(), d.get("decks")
        with db() as con:
            rows = con.execute("SELECT id, body FROM decks WHERE owner=? AND deleted IS NULL ORDER BY updated DESC", (owner,)).fetchall()
        decks = [json.loads(b) | {"id": i} for i, b in rows if not isinstance(want, list) or i in want]
        decks = [x for x in decks if not x.get("friend")][:80]
        kf = os.path.join(ARGS.data_dir, "remote-keys.json")
        with JSON_LOCK:
            try:
                with open(kf) as f:
                    keys = json.load(f)
            except (OSError, ValueError):
                keys = {}
            if owner not in keys:
                keys[owner] = secrets.token_urlsafe(32)
                write_atomic(kf, json.dumps(keys).encode(), 0o600)  # a chave nunca fica legível por outros, nem por um instante
        name = ((self.profile() or {}).get("name") if self.mode() == "profiles" else owner) or owner
        with db() as con:
            av = avatars.export(con, avatars.owner_key(owner))  # a minha imagem vai também: lá fica uma cópia, validada
        body = json.dumps({"name": name, "key": keys[owner], "decks": [{k: x.get(k) for k in (*guests.DECK_KEYS, "id")} for x in decks],
                           **({"avatar": av} if av else {})}).encode()
        try:
            with urllib.request.urlopen(urllib.request.Request(f"{base}/{kind}/{tok}/trazer", body, {"Content-Type": "application/json"}, method="POST"), timeout=25) as r:
                go = json.loads(r.read()).get("go")
        except urllib.error.HTTPError as e:
            return self.json({"erro": (json.loads(e.read() or b"{}") or {}).get("erro") or f"O outro Grimório respondeu {e.code}."}, 502)
        except (OSError, ValueError):
            return self.json({"erro": "Não consegui chegar a esse Grimório (o link está certo? está ligado à internet?)."}, 502)
        if not str(go or "").startswith("/convite/"):
            return self.json({"erro": "Resposta estranha do outro Grimório."}, 502)
        return self.json({"go": base + go, "base": base, "decks": len(decks)})

    def avatar_route(self, method, key):
        try:
            body = self.body(200_000) if method == "POST" else None
        except ValueError:
            return self.json({"erro": "A imagem tem de ter até 100 KB."}, 413)
        with db() as con:
            return self.json(*reversed(avatars.route(con, method, key, body)))

    def taverna_route(self, method, p, owner, who):
        if self.no_profile():
            return None
        try:
            body = self.body(300_000) if method == "POST" else None
        except ValueError as e:
            return self.json({"erro": str(e)}, 400)
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        with db() as con:
            return self.json(*reversed(taverna.route(con, method, p, owner, body, who, q)))

    def freetable_route(self, method, p, owner, who):
        try:
            body = self.body(200_000) if method == "POST" else None
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            since, seat = int(q.get("since", ["0"])[0]), (int(q["seat"][0]) if q.get("seat") else None)
        except ValueError:
            return self.json({"erro": "pedido inválido"}, 400)
        return self.json(*reversed(freetable.route(db, method, p, owner, body, who, since, seat)))

    def _safe(self, method, inner):
        """Um erro por apanhar numa rota respondia com a ligação cortada (o browser só via «Failed to fetch»): desfaz o que o
        pedido ia gravar e responde em JSON — 400 para um corpo que não é JSON, 500 para o resto (com o erro no registo)."""
        try:
            return self._route(method, inner)
        except (BrokenPipeError, ConnectionResetError):
            raise
        except Exception as e:
            for c in getattr(_REQ, "cons", None) or []:
                with contextlib.suppress(sqlite3.Error):
                    c.rollback()
            bad = isinstance(e, ValueError)  # corpo que não é JSON (json.JSONDecodeError) ou um número inválido
            if not bad:
                traceback.print_exc()
            if not self._sent:
                self.json({"erro": "pedido inválido" if bad else "Erro interno do servidor."}, 400 if bad else 500)

    def do_GET(self):
        return self._safe("GET", self._get)

    def do_POST(self):
        return self._safe("POST", self._post)

    def do_PUT(self):
        return self._safe("PUT", self._put)

    def do_DELETE(self):
        return self._safe("DELETE", self._delete)

    def _get(self):
        p = self.path.split("?")[0]
        if p == "/api/profiles":
            return self.profiles_route("GET")
        if p in ("/api/backup/export", "/api/sync"):  # cópias e sincronização por pasta (backup.py)
            return backup.http(self, "GET", p, ARGS.data_dir)
        if p.startswith(("/api/storage", "/api/devices")):  # onde ficam os dados: só aqui, pasta na nuvem ou o meu servidor (devsync.py)
            return devsync.http(self, "GET", self.path, ARGS.data_dir, db)
        if self.no_profile():
            return
        if p == "/play/ws":  # jogar contra o Forge: websocket do noVNC -> VNC do contentor (play.py)
            return play.ws_bridge(self)
        if p.startswith("/play/novnc/"):  # cliente noVNC (build/play/build.sh põe-no em <data>/novnc)
            root = os.path.realpath(os.path.join(ARGS.data_dir, "novnc"))
            f = os.path.realpath(os.path.join(root, p[len("/play/novnc/"):]))
            return self.file(f, "no-cache") if f.startswith(root + os.sep) else self.send(404, b"nao existe", "text/plain")
        if p == "/api/play/status":
            return self.json(play.status())
        if p.startswith("/api/playnet"):
            return self.playnet_route("GET")
        if p.startswith("/api/limited"):
            return self.limited_route("GET")
        if p == "/api/update":  # pacotes (exe/Linux): versão, a nova e o estado da atualização automática (launcher.py)
            return self.json(update_state())
        msf = SF_PATH.match(p)
        if msf and ".." not in msf.group(2):
            return self.scryfall_img(msf.group(1), msf.group(2))
        mx = EXT_PATH.match(p)
        if mx and ".." not in mx.group(2):
            return self.scryfall_img(mx.group(1), mx.group(2), f"https://{mx.group(1)}/{mx.group(2)}", "ext")
        m = EDHREC_PATH.match(p)
        if m:
            return self.edhrec(m.group(1), m.group(2))
        ml = L17_PATH.match(p)
        if ml:  # 17lands (o browser não pode pedir a lista de sets por CORS); cache de 1 dia
            return self.l17(ml.group(1))
        mm = META_PATH.match(p)
        if mm:  # meta de torneios (build/meta_mtgtop8.py)
            return self.file(os.path.join(ARGS.data_dir, "meta", f"{mm.group(1)}.json"), "no-cache")
        if p == "/api/rules":  # biblioteca de regras (rules.py)
            return self.json(*reversed(rules.route(self.path, ARGS.data_dir)))
        if p == "/api/ia/config":
            return self.json(ia.public_config(ARGS.data_dir))
        if p == "/api/ia/image":  # alter arts: fornecedores de imagens, se têm chave e o preço por imagem (imagegen.py)
            return self.json(imagegen.config(ARGS.data_dir))
        if p == "/api/ia/image/recent":  # alter art: as gerações guardadas (30 dias) deste utilizador; ?card= de uma carta
            if not self.owner():
                return self.json([])
            return self.json(imagegen.recent(ARGS.data_dir, self.owner(), urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("card", [""])[0]))
        if p == "/api/ia/image/recent/file":
            f = imagegen.recent_path(ARGS.data_dir, self.owner(), urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("f", [""])[0]) if self.owner() else None
            return self.file(f, "private, max-age=86400") if f else self.send(404, b"nao existe", "text/plain")
        if p == "/api/ia/image/job":  # alter art: o estado de uma geração (running | done com as imagens | error)
            j = imagegen.job(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("id", [""])[0])
            return self.json(j if j else {"erro": "trabalho desconhecido"}, 200 if j else 404)
        if p == "/api/ia/models":  # modelos mais recentes do fornecedor (pela chave guardada)
            try:
                return self.json(ia.models(ARGS.data_dir, urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("provider", [""])[0]))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except RuntimeError as e:
                return self.json({"erro": str(e)}, 502)
        if p.startswith("/api/sim/"):  # laboratório de testes (sim.py)
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            m = SIM_JOB.match(p) or SIM_OPP.match(p)
            if p == "/api/sim/active":  # os meus jogos do Laboratório a decorrer (qualquer separador/dispositivo)
                return self.json(sim.active(self.owner()))
            if p == "/api/sim/aiflags":  # cartas que o próprio Forge diz que a IA joga mal (AI:RemoveDeck:All)
                return self.json(ai_flags())
            if p == "/api/sim/settings":  # jogos do Forge em simultâneo
                return self.json(sim.settings(ARGS.data_dir))
            if p == "/api/sim/difficulties":
                return self.json([{"id": i, "label": l, "description": d} for i, _, l, d in sim.DIFFICULTIES])
            if p == "/api/sim/opponents":
                return self.json(sim.opponents(ARGS.data_dir, q.get("format", [""])[0], **({"top": min(sim.EDH_TOP, int(q["top"][0]))} if re.fullmatch(r"\d{1,3}", q.get("top", [""])[0]) else {})))
            if p == "/api/sim/runs":
                with db() as con:
                    rows = con.execute("SELECT id, ts, label, summary FROM sim_runs WHERE deck_id=? AND owner=? ORDER BY ts DESC",
                                       (q.get("deck_id", [""])[0], self.owner())).fetchall()
                return self.json([{"id": r[0], "ts": r[1], "label": r[2], "summary": json.loads(r[3] or "{}")} for r in rows])
            mr = re.match(r"^/api/sim/runs/([a-f0-9-]{8,40})$", p)
            if mr:
                with db() as con:
                    r = con.execute("SELECT body FROM sim_runs WHERE id=? AND owner=?", (mr.group(1), self.owner())).fetchone()
                return self.send(200, r[0].encode()) if r else self.json({"erro": "não existe"}, 404)
            if p == "/api/sim/history":
                with db() as con:
                    return self.json(sim.history(con, q.get("deck_id", [""])[0]))
            r = m and (sim.status(m.group(1)) if p.startswith("/api/sim/jobs/") else sim.opponent(ARGS.data_dir, m.group(1)))
            return self.json(r) if r else self.json({"erro": "não existe"}, 404)
        if p == "/api/import/profile":  # perfil -> lista de decks públicos para escolher
            url = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("url", [""])[0]
            try:
                return self.json({"decks": list_profile(url)})
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception as e:
                return self.json({"erro": str(e) if isinstance(e, UpstreamError) else "O site devolveu uma resposta inesperada."}, 502)
        if p == "/api/search/decks":  # decks públicos (Archidekt) com filtros -> {count, next, decks}
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            g = lambda k: q.get(k, [""])[0]
            try:
                return self.json(search_decks(g("q"), g("format"), g("colors"), g("card"), g("order") or "vistos", g("page") or 1))
            except Exception as e:
                return self.json({"erro": str(e) if isinstance(e, UpstreamError) else "O Archidekt devolveu uma resposta inesperada."}, 502)
        if p == "/api/import":  # deck a partir do URL de um site -> {name, format, source, text}
            url = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("url", [""])[0]
            try:
                return self.json(fetch_deck(url))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception as e:  # rede, Cloudflare, resposta inesperada do site
                msg = str(e) if isinstance(e, UpstreamError) else "O site devolveu uma resposta inesperada."
                return self.json({"erro": msg}, 502)
        if p == "/api/health":
            ok = os.path.isfile(os.path.join(ARGS.data_dir, "data", "meta.json"))
            return self.json({"ok": ok, "forge": not sim.NO_FORGE}, 200 if ok else 503)  # forge=false: app Android (sim.need_forge)
        if p == "/api/arts/proxy":  # imagem de uma pasta na net, para o browser a comprimir antes de a guardar (artfolder.py)
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            try:
                body, ctype = artfolder.fetch(urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get("url", [""])[0])
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception:
                return self.json({"erro": "Não consegui trazer essa imagem."}, 502)
            return self.send(200, body, ctype, {"Cache-Control": "private, max-age=600"})
        ma = re.match(r"^/arts/([a-f0-9]{20}\.(?:jpg|png|webp|gif))$", p)  # imagens próprias das cartas (POST /api/arts)
        if ma:
            return self.file(os.path.join(ARGS.data_dir, "arts", ma.group(1)), "max-age=31536000, immutable")
        mc = re.match(r"^/covers/([a-z0-9-]{8,40}\.(?:jpg|png|webp|gif))$", p)
        if mc:  # capas próprias dos decks (carregadas pelo dono)
            return self.file(os.path.join(ARGS.data_dir, "covers", mc.group(1)), "max-age=31536000")
        if p.startswith("/data/"):
            name = os.path.basename(p)
            return self.file(os.path.join(ARGS.data_dir, "data", name), "no-cache")
        if p.startswith("/api/tournaments"):  # torneios (tournament.py)
            return self.json(*reversed(tournament.route("GET", self.path, self.owner())))
        if p.startswith(("/api/ratings", "/api/arena")):  # ratings dos decks e Arena automática (ratings.py)
            return self.json(*reversed(ratings.route("GET", self.path, self.owner())))
        if p == "/api/decks/trash/settings":  # Definições › Decks apagados: quantos dias ficam no lixo
            return self.json({"days": trash_days(self.owner()), "options": list(TRASH_DAYS)})
        if p in ("/api/decks", "/api/decks/trash"):
            trash = p.endswith("trash")
            with db() as con:
                for did, own, dl in [r for r in con.execute("SELECT id, owner, deleted FROM decks WHERE deleted IS NOT NULL").fetchall() if trash_expired(r[1], r[2])]:
                    backup.tomb(con, "deck", did, own, ts=dl)  # o lixo esvazia: a marca impede que um aparelho antigo o traga de volta
                    con.execute("DELETE FROM decks WHERE id=?", (did,))
                rows = con.execute("SELECT id, name, format, updated, body, deleted FROM decks WHERE owner=? AND deleted IS "
                                   + ("NOT NULL" if trash else "NULL") + " ORDER BY updated DESC", (self.owner(),)).fetchall()
            out = []
            for r in rows:  # resumo para a caixa do deck: capa, comandantes e lista (as cores calculam-se no browser)
                d = json.loads(r[4])
                if self._as_guest and d.get("friend") != self._as_guest["id"]:
                    continue  # convidado: só os decks dele
                out.append({"id": r[0], "name": r[1], "format": r[2], "updated": r[3], "deleted": r[5], "count": d.get("count", 0), "created": d.get("created") or r[3], "community": bool(d.get("community")), **({"friend": d["friend"], "friendName": d.get("friendName")} if d.get("friend") else {}),
                            "cover": d.get("cover"), "coverImg": d.get("coverImg"), "fav": bool(d.get("fav")), "casual": bool(d.get("casual")), "commanders": d.get("commanders") or [], "seeds": (d.get("seeds") or [])[:3],
                            "main": d.get("main") or {}, **({"art": d["art"]} if d.get("art") else {}), **({"artRecipe": d["artRecipe"]} if d.get("artRecipe") else {}),
                            **cover_prints(d)})  # artes próprias (capa) e como foram feitas; a edição escolhida das cartas que fazem a capa
            return self.json(out)
        if p == "/api/decks/export":  # «Exportar decks»: os meus decks inteiros num ficheiro, para levar ao Grimório de um amigo
            with db() as con:
                rows = con.execute("SELECT id, body FROM decks WHERE owner=? AND deleted IS NULL ORDER BY updated DESC", (self.owner(),)).fetchall()
            # o deck inteiro (capa, artes escolhidas, sideboard, maybeboard, notas…), menos o que é só deste Grimório
            decks = [{k: v for k, v in b.items() if k not in ("updated", "friend", "friendName", "rating", "ratings")} | {"id": i}
                     for i, b in ((i, json.loads(b)) for i, b in rows) if not b.get("friend")]
            name = ((self.profile() or {}).get("name") if self.mode() == "profiles" else self.owner()) or ""
            return self.json({"grimorio": "decks", "v": 1, "name": name, "decks": decks})
        if p == "/api/mygames":  # «Os meus jogos»: os jogos avulsos contra o Forge, para rever (os 60 últimos)
            with db() as con:
                rows = con.execute("SELECT id, ts, game FROM my_games WHERE owner=? ORDER BY ts DESC LIMIT 60", (self.owner(),)).fetchall()
            out = []
            for i, ts, g in rows:
                g = json.loads(zlib.decompress(g))
                out.append({"id": i, "ts": ts, "names": g.get("names"), "players": g.get("players"), "winner": g.get("winner"), "turns": g.get("turns"),
                            **{k: g[k] for k in ("ft", "me") if k in g}})
            return self.json(out)
        mg2 = re.match(r"^/api/mygames/(\d+)$", p)
        if mg2:
            with db() as con:
                r = con.execute("SELECT game FROM my_games WHERE id=? AND owner=?", (int(mg2.group(1)), self.owner())).fetchone()
            return self.json(json.loads(zlib.decompress(r[0]))) if r else self.json({"erro": "Esse jogo já não existe."}, 404)
        if p == "/api/me":  # nome para mostrar (o do perfil, nunca o id interno)
            return self.json({"user": (self.profile() or {}).get("name") if self.mode() == "profiles" else self.owner()})
        mg = re.match(r"^/api/decks/([a-z0-9-]{8,40})/games$", p)
        if mg:  # jogos do deck (Laboratório + torneios, o deck sempre em 'a') para as provas das trocas (swap.js)
            try:
                self.own_deck(mg.group(1))
            except ValueError:
                return self.json({"erro": "deck não existe"}, 404)
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            n = q.get("limit", ["40"])[0]
            n = min(200, int(n)) if n.isdigit() and int(n) > 0 else 40
            with db() as con:
                return self.json(deck_games(con, mg.group(1), self.owner(), n))
        mrec = re.match(r"^/api/decks/([a-z0-9-]{8,40})/record$", p)
        if mrec:  # Análise: contra quem ganhou e perdeu, dano feito/levado e as cartas que mais dano fazem (ratings.py)
            with db() as con:
                r = ratings.deck_record(con, mrec.group(1), self.owner())
            return self.json(r) if r else self.json({"erro": "deck não existe"}, 404)
        if p.startswith("/api/decks/"):
            did = p.rsplit("/", 1)[1]
            with db() as con:
                r = con.execute("SELECT body FROM decks WHERE id=? AND owner=?", (did, self.owner())).fetchone()
                return self.json(with_rated(con, did, json.loads(r[0]))) if r else self.json({"erro": "deck não existe"}, 404)
        root = os.path.realpath(DIST)
        f = os.path.realpath(os.path.join(root, p.lstrip("/")))
        if f != root and not f.startswith(root + os.sep):  # só ficheiros dentro de web/dist
            return self.send(404, b"nao existe", "text/plain")
        if p.startswith("/assets/"):
            return self.file(f, "public, max-age=31536000, immutable")
        if p.lstrip("/") and os.path.isfile(f):
            return self.file(f, "no-cache")
        return self.file(os.path.join(DIST, "index.html"), "no-cache")

    def l17(self, what):
        cache_dir = os.path.join(ARGS.data_dir, "l17")
        os.makedirs(cache_dir, exist_ok=True)
        path = os.path.join(cache_dir, what.replace("/", "-") + ".json")
        if not (os.path.isfile(path) and time.time() - os.path.getmtime(path) < 86400):
            url = "https://www.17lands.com/data/expansions" if what == "expansions" else \
                f"https://www.17lands.com/card_ratings/data?expansion={what.split('/')[1]}&format=PremierDraft"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Grimorio/1.0 (uso pessoal)"})
                with urllib.request.urlopen(req, timeout=20) as r:
                    body = r.read(10_000_000)
                json.loads(body)
                write_atomic(path, body)
            except Exception:
                if not os.path.isfile(path):
                    return self.json([], 200)
        with open(path, "rb") as f:
            return self.send(200, f.read())

    def edhrec(self, kind, slug):
        """Co-ocorrência em decks reais (EDHREC), reduzida e guardada 7 dias em disco.
        Devolve {decks, cards: [[nome, num_decks, potential_decks, lift, synergy]]}."""
        cache_dir = os.path.join(ARGS.data_dir, "edhrec")
        os.makedirs(cache_dir, exist_ok=True)
        path = os.path.join(cache_dir, f"{kind}-{slug}.json")
        if os.path.isfile(path) and time.time() - os.path.getmtime(path) < 7 * 86400:
            with open(path, "rb") as f:
                return self.send(200, f.read())
        try:
            req = urllib.request.Request(f"https://json.edhrec.com/pages/{kind}/{slug}.json",
                                         headers={"User-Agent": "Grimorio/1.0 (uso pessoal)"})
            with urllib.request.urlopen(req, timeout=15) as r:
                d = json.load(r)
        except urllib.error.HTTPError as e:
            out = json.dumps({"decks": 0, "cards": [], "erro": e.code}).encode()
            if e.code == 404:  # carta sem página: guardar o vazio para não voltar a perguntar
                write_atomic(path, out)
            return self.send(200, out)
        except Exception as e:  # sem rede: as sugestões seguem sem este sinal
            return self.json({"decks": 0, "cards": [], "erro": str(e)[:100]})
        seen, cards = set(), []
        for lst in d.get("container", {}).get("json_dict", {}).get("cardlists", []):
            for cv in lst.get("cardviews", []):
                if cv.get("name") in seen or "num_decks" not in cv:
                    continue
                seen.add(cv["name"])
                cards.append([cv["name"], cv["num_decks"], cv.get("potential_decks") or 0,
                              round(cv.get("lift") or 0, 3), round(cv.get("synergy") or 0, 3)])
        decks = max((c[2] for c in cards), default=0) if kind == "commanders" else 0
        out = json.dumps({"decks": d.get("num_decks_avg") or decks, "cards": cards}, ensure_ascii=False).encode()
        write_atomic(path, out)
        return self.send(200, out)

    def body(self, limit=2_000_000):
        n = int(self.headers.get("Content-Length") or 0)
        if n < 0:  # read(-1) esperava pelo fim da ligação
            raise ValueError("pedido inválido")
        if n > limit:
            raise ValueError("deck grande demais")
        return json.loads(self.rfile.read(n) or b"{}")

    def own_deck(self, did):
        with db() as con:
            r = con.execute("SELECT body FROM decks WHERE id=? AND owner=?", (str(did), self.owner())).fetchone()
        if not r:
            raise ValueError("Esse deck não existe.")
        return json.loads(r[0])

    def play_route(self):
        """POST /api/play/start {deck_id|deck, opponent: {id}|{deck_id}|{deck}, format, difficulty} -> {session, url};
        /api/play/from-state {state, control, format, difficulty}; /api/play/stop."""
        if self.path == "/api/play/stop":
            with play.LOCK:
                return self.json(play.stop())
        try:
            d = self.body()
            if self.path == "/api/play/from-state":
                return self.json(play.from_state(ARGS.data_dir, d, self.owner()), 201)
            a = self.own_deck(d["deck_id"]) if d.get("deck_id") else d.get("deck")
            o = d.get("opponent") or {}
            b = o.get("deck") or (self.own_deck(o["deck_id"]) if o.get("deck_id") else
                                  sim.opponent(ARGS.data_dir, str(o.get("id") or "")))
            if not b:
                raise ValueError("Adversário desconhecido.")
            return self.json(play.start(ARGS.data_dir, {**d, "a": a, "b": b}, self.owner()), 201)
        except (ValueError, TypeError, AttributeError, KeyError) as e:
            return self.json({"erro": str(e) if isinstance(e, ValueError) else "pedido inválido"}, 400)
        except RuntimeError as e:
            return self.json({"erro": str(e)}, 409)

    def playnet_route(self, method, as_guest=None):
        """Forge Play nativo (playnet.py). POST /api/playnet {deck_id|deck, opponent: {id}|{deck_id}|{deck}, difficulty,
        more?: [{id}|{deck_id}|{deck}, …] (mais bots na mesa, todos contra todos)} -> {id};
        GET /api/playnet -> jogos meus; GET /api/playnet/<id>?since=N (espera até 20 s por novidades);
        POST /api/playnet/<id>/cmd {c, …}; POST /api/playnet/<id>/stop; POST /api/playnet/<id>/finish (mesa de 3+, depois de
        saíres: acaba já, os que restam pela vida)."""
        u = urllib.parse.urlsplit(self.path)
        m = re.fullmatch(r"/api/playnet(?:/([a-f0-9]{12})(?:/(cmd|stop|finish))?)?", u.path)
        if not m:
            return self.json({"erro": "rota desconhecida"}, 404)
        sid, act, owner = m.group(1), m.group(2), as_guest or self.owner()  # convidado: as sessões «<dono>~guest:<id>»
        try:
            if method == "GET" and not sid:
                return self.json(playnet.active(owner))
            if method == "GET" and not act:
                since = int((urllib.parse.parse_qs(u.query).get("since") or ["0"])[0] or 0)
                return self.json(playnet.poll(sid, owner, since))
            if method != "POST":
                return self.json({"erro": "rota desconhecida"}, 404)
            d = self.body() or {}
            if not sid:
                a = self.own_deck(d["deck_id"]) if d.get("deck_id") else d.get("deck")
                o = d.get("opponent") or {}
                one = lambda o: o.get("deck") or (self.own_deck(o["deck_id"]) if o.get("deck_id") else sim.opponent(ARGS.data_dir, str(o.get("id") or "")))  # noqa: E731
                b = one(o)
                more = [one(x) if isinstance(x, dict) else None for x in (d.get("more") or [])[:playnet.MAX_OPPS - 1]]
                if not a or not b or not all(more):
                    raise ValueError("Falta um dos decks.")
                flat = lambda x: {**x, "main": {**(x.get("main") or {}), **{c: 1 for c in x.get("commanders") or []}}, "commanders": []}  # noqa: E731
                if d.get("casual") or not a.get("commanders"):  # modo casual: decks de qualquer formato; o comandante joga como carta do deck
                    a, b, more = flat(a), flat(b), [flat(x) for x in more]
                prof = self.profile()
                # ratings: o meu deck guardado (rate_id; o jogo pode levar a lista com trocas do sideboard) contra um deck do
                # meta ou outro deck meu; o espelho e listas coladas não contam (ratings.from_forgeplay)
                did = str(d.get("rate_id") or d.get("deck_id") or "")[:130]
                okey = f"meta:{o['id']}" if o.get("id") else f"deck:{o['deck_id']}" if o.get("deck_id") else ""
                rate = {"deck_id": did, "owner": owner, "format": str(d.get("format") or a.get("format") or "")[:40], "casual": bool(d.get("casual")),
                        "opp": str(okey)[:140], "opp_name": b.get("name"), "round": str(d.get("round") or "")[:60] or None, "bo": d.get("bo") or 1} if did and okey else None
                if more:  # mesa de 3+: não conta para os ratings (que medem 1 contra 1)
                    rate = None
                dif = str(d.get("difficulty") or "default")
                sid = playnet.start(ARGS.data_dir, owner, a, b, dif, (prof or {}).get("name") or str(d.get("name") or "")[:30] or "Tu", rate,
                                    d.get("chooser") if d.get("chooser") in ("a", "b") else None, [(x, dif) for x in more])
                with playnet.COND:
                    if sid in playnet.S:
                        playnet.S[sid]["keep"] = owner  # jogo avulso: fica em «Os meus jogos» quando acabar
                return self.json({"id": sid}, 201)
            if act == "cmd":
                playnet.cmd(sid, owner, d)
                return self.json({"ok": True})
            if act == "stop":
                playnet.stop(sid, owner)
                return self.json({"ok": True})
            if act == "finish":
                playnet.finish(sid, owner)
                return self.json({"ok": True})
            return self.json({"erro": "rota desconhecida"}, 404)
        except KeyError:
            return self.json({"erro": "Esse jogo já não existe."}, 404)
        except (ValueError, TypeError, AttributeError) as e:
            return self.json({"erro": str(e) if isinstance(e, ValueError) else "pedido inválido"}, 400)

    def limited_route(self, method):
        """Limitado (limited.py). GET /api/limited -> eventos meus; GET /api/limited/sets; POST /api/limited {kind, sets, human,
        players} -> {id}; GET /api/limited/<id>?since=N (espera até 20 s pelo pack seguinte); GET /api/limited/<id>/event;
        POST /api/limited/<id>/pick {i} | /stop | /deck (o teu pool vira um deck Limitado) | /tournament {type, bo, difficulty}."""
        u = urllib.parse.urlsplit(self.path)
        m = re.fullmatch(r"/api/limited(?:/(sets|[a-f0-9]{12})(?:/(pick|stop|deck|tournament|event))?)?", u.path)
        if not m:
            return self.json({"erro": "rota desconhecida"}, 404)
        eid, act, owner, D = m.group(1), m.group(2), self.owner(), ARGS.data_dir
        try:
            if method == "GET":
                if not eid:
                    return self.json(limited.events(D, owner))
                if eid == "sets":
                    return self.json(limited.sets(D))
                if act == "event":
                    return self.json(limited.load(D, eid, owner))
                if not act:
                    since = int((urllib.parse.parse_qs(u.query).get("since") or ["0"])[0] or 0)
                    try:
                        return self.json(limited.poll(eid, owner, since))
                    except KeyError:  # já não está em memória (acabou ou o servidor reiniciou): o que ficou gravado
                        ev = limited.load(D, eid, owner)
                        return self.json({"seq": since + 1, "pack": None, "ended": True, "status": ev["status"], "error": ev.get("error")})
                return self.json({"erro": "rota desconhecida"}, 404)
            d = self.body() or {}
            if not eid:
                return self.json({"id": limited.start(D, owner, d.get("kind"), d.get("sets") or [], d.get("human", True) is not False, d.get("players") or 8)}, 201)
            if act == "pick":
                limited.pick(eid, owner, int(d.get("i")))
                return self.json({"ok": True})
            if act == "stop":
                limited.stop(eid, owner)
                return self.json({"ok": True})
            ev = limited.load(D, eid, owner)
            if ev["status"] not in ("built", "tournament"):
                raise ValueError("O draft ainda não acabou.")
            if act == "deck":  # o teu pool num deck Limitado (o deck sugerido pelo Forge no main, o resto no sideboard)
                if ev.get("deck_id"):
                    with db() as con:
                        if con.execute("SELECT 1 FROM decks WHERE id=? AND owner=? AND deleted IS NULL", (ev["deck_id"], owner)).fetchone():
                            return self.json({"deck_id": ev["deck_id"]})
                title = "Draft" if ev["kind"] == "draft" else "Selado"
                dk = limited.deck_of(ev, 0, f"{title} {'/'.join(dict.fromkeys(ev['sets']))} · {time.strftime('%d/%m')}")
                now = time.time()
                dk.update(id=uuid.uuid4().hex, created=now, updated=now, notes="", limited=eid)
                with db() as con:
                    con.execute("INSERT INTO decks (id, name, format, body, updated, owner, deleted) VALUES (?,?,?,?,?,?,NULL)",
                                (dk["id"], dk["name"][:200], "limited", json.dumps(dk, ensure_ascii=False), now, owner))
                ev["deck_id"] = dk["id"]
                limited.save(D, ev)
                return self.json({"deck_id": dk["id"]}, 201)
            if act == "tournament":
                seats = range(1 if ev["human"] else 0, len(ev["players"]))
                ps = [{"src": "meus", "ref": ev["deck_id"], "me": True}] if ev["human"] else []
                if ev["human"] and not ev.get("deck_id"):
                    raise ValueError("Primeiro guarda o teu deck.")
                diff = str(d.get("difficulty") or "default")
                ps += [{"src": "draft", "ref": f"{eid}:{i}", "difficulty": diff, "colors": limited.colors(ev, i)} for i in seats]
                title = "Draft" if ev["kind"] == "draft" else "Selado"
                tid = tournament.create(owner, {"type": d.get("type") or "suico", "format": "limited", "players": ps, "bo": d.get("bo") or 1,
                                                "name": f"{title} {'/'.join(dict.fromkeys(ev['sets']))}", "rounds": d.get("rounds"),
                                                "play_me": bool(d.get("play_me")) and ev["human"]})
                ev.update(status="tournament", tid=tid)
                limited.save(D, ev)
                return self.json({"tid": tid}, 201)
            return self.json({"erro": "rota desconhecida"}, 404)
        except KeyError:
            return self.json({"erro": "Esse draft já não existe."}, 404)
        except (ValueError, TypeError, AttributeError) as e:
            return self.json({"erro": str(e) if isinstance(e, ValueError) else "pedido inválido"}, 400)

    def _post(self):
        if self.path.startswith("/api/profiles"):
            return self.profiles_route("POST")
        if self.path.startswith(("/api/backup/", "/api/sync")):
            return backup.http(self, "POST", self.path, ARGS.data_dir)
        if self.path.startswith(("/api/storage", "/api/devices")):
            return devsync.http(self, "POST", self.path, ARGS.data_dir, db)
        if self.no_profile():
            return
        if self.path.startswith("/api/tournaments"):
            try:
                d = self.body()
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            return self.json(*reversed(tournament.route("POST", self.path, self.owner(), d)))
        if self.path in ("/api/arena", "/api/ratings/reset-all"):
            try:
                d = self.body()
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            return self.json(*reversed(ratings.route("POST", self.path, self.owner(), d)))
        if self.path in ("/api/play/start", "/api/play/from-state", "/api/play/stop"):
            return self.play_route()
        if self.path.startswith("/api/playnet"):
            return self.playnet_route("POST")
        if self.path.startswith("/api/limited"):
            return self.limited_route("POST")
        if self.path == "/api/clienterr":  # um erro do ecrã (ErrorBoundary, window.onerror): para <dados>/logs/client-errors.log
            try:
                b = self.body(limit=20_000) or {}
            except ValueError:
                return self.json({"ok": False}, 400)
            p = os.path.join(ARGS.data_dir, "logs", "client-errors.log")
            os.makedirs(os.path.dirname(p), exist_ok=True)
            if os.path.isfile(p) and os.path.getsize(p) > 1_000_000:  # um só ficheiro antigo (.1), nunca cresce sem fim
                os.replace(p, p + ".1")
            rec = {"ts": time.strftime("%Y-%m-%d %H:%M:%S"), **{k: str(b.get(k) or "")[:3000] for k in ("msg", "stack", "comp", "url", "ua")}}
            with open(p, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            return self.json({"ok": True})
        if self.path == "/api/update":  # {auto: true|false}: atualizar sozinho (o launcher lê-o ao arrancar)
            try:
                auto = bool((self.body() or {}).get("auto"))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            p = os.path.join(ARGS.data_dir, "update.json")
            st = update_state(raw=True)
            st["auto"] = auto
            write_atomic(p, json.dumps(st).encode())
            return self.json(update_state())
        if self.path in ("/api/ia/config", "/api/ia/ask", "/api/ia/names"):
            try:
                d = self.body()
                if self.path == "/api/ia/config":
                    return self.json(ia.save(ARGS.data_dir, d))
                if self.path == "/api/ia/names":  # «✨ Epificar nomes»: nomes + descrição (ia.names)
                    return self.json(ia.names(ARGS.data_dir, d))
                return self.json(ia.ask(ARGS.data_dir, d))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except RuntimeError as e:
                return self.json({"erro": str(e)}, 502)
        if self.path == "/api/ia/image":  # alter art: gerar 1-4 imagens com a chave guardada (imagegen.generate)
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            try:
                b = self.body(60_000_000)
                if b.get("async"):  # pedidos longos: trabalho em segundo plano (a Cloudflare corta aos 100 s)
                    return self.json({"job": imagegen.start(ARGS.data_dir, b, self.owner())})
                return self.json(imagegen.generate(ARGS.data_dir, b))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except RuntimeError as e:
                return self.json({"erro": str(e)}, 502)
        if self.path == "/api/sim/runs":  # guardar uma sessão de testes no deck
            try:
                d = self.body(20_000_000)
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            rid = str(uuid.uuid4())
            with db() as con:
                con.execute("INSERT INTO sim_runs VALUES (?,?,?,?,?,?,?)", (rid, str(d.get("deck_id") or ""), self.owner(), time.time(),
                            str(d.get("label") or "")[:200], json.dumps(d.get("summary") or {}), json.dumps(d, ensure_ascii=False)))
            return self.json({"id": rid}, 201)
        if self.path == "/api/sim/settings":
            try:
                return self.json(sim.settings(ARGS.data_dir, self.body()))
            except (ValueError, TypeError) as e:
                return self.json({"erro": str(e) or "pedido inválido"}, 400)
        mc = re.match(r"^/api/sim/jobs/([a-f0-9]{12})/cancel$", self.path)
        if mc:  # «Parar» do Laboratório: tira da fila ou mata o jogo a decorrer (o resto da sessão fica guardado no browser)
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            sim.cancel(mc.group(1))
            return self.json({"ok": True})
        if self.path in ("/api/sim/run", "/api/sim/record"):
            try:
                d = self.body()
                if self.path == "/api/sim/run":
                    if play.status().get("running"):  # a RAM não chega para um jogo teu no Forge e testes ao mesmo tempo
                        return self.json({"erro": "Há um jogo teu aberto contra o Forge (Coliseu › Jogar). Pára-o antes de correr testes."}, 409)
                    return self.json({"job": sim.submit(ARGS.data_dir, {**d, "_src": "lab", "_owner": self.owner()})}, 202)
                with db() as con:
                    rid = sim.record(con, d)
                    ratings.from_lab(con, d, self.owner())  # 1 contra 1 com opp_key: conta para os ratings
                    return self.json({"id": rid}, 201)
            except (ValueError, TypeError, AttributeError) as e:
                return self.json({"erro": str(e) if isinstance(e, ValueError) else "pedido inválido"}, 400)
        if self.path == "/api/tokens":  # {names} -> os tokens que estas cartas criam (Scryfall all_parts), para os proxies
            try:
                b = self.body(200_000)
                names = [str(n)[:150] for n in (b.get("names") or [])][:400]
                pr = b.get("prints") if isinstance(b.get("prints"), dict) else {}
                return self.json(scryfall_tokens(ARGS.data_dir, names, {str(k)[:150]: v for k, v in list(pr.items())[:400]}))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception:
                return self.json({"erro": "A Scryfall não respondeu; tenta daqui a pouco."}, 502)
        if self.path == "/api/proxies.zip":  # imagens do deck para gráficas de proxies (artfolder.proxies_zip)
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            try:
                b = self.body(4_000_000)  # vários decks de uma vez
                data, missed = artfolder.proxies_zip(b.get("items") or [], os.path.join(ARGS.data_dir, "arts"), str(b.get("list") or ""), bool(b.get("perCopy")))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception:
                return self.json({"erro": "Não consegui juntar as imagens (a Scryfall ou um dos links não respondeu)."}, 502)
            name = re.sub(r"[^\w\- ]+", "", str(b.get("name") or "deck"))[:60] or "deck"
            return self.send(200, data, "application/zip", {"Content-Disposition": f'attachment; filename="{name} - proxies.zip"', "X-Missed": str(len(missed))})
        if self.path == "/api/arts/folder":  # lista as imagens de uma pasta na net: {url} → [{name, url}] (artfolder.py)
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            try:
                return self.json(artfolder.listing(str((self.body() or {}).get("url") or "")))
            except ValueError as e:
                return self.json({"erro": str(e)}, 400)
            except Exception:
                return self.json({"erro": "Não consegui abrir esse link."}, 502)
        if self.path.split("?")[0] == "/api/ia/image/recent/save":  # ★ guardar para sempre uma imagem pronta de uma carta
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get((self.headers.get("Content-Type") or "").split(";")[0].strip().lower())
            n = int(self.headers.get("Content-Length") or 0)
            q = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
            if not ext or not 0 < n <= 30_000_000 or not q.get("card"):
                return self.json({"erro": "Falta a carta, ou a imagem não é png, jpg ou webp até 30 MB."}, 400)
            data = self.rfile.read(n)
            if len(data) != n:
                return self.json({"erro": "A imagem não chegou inteira; tenta outra vez."}, 400)
            return self.json({"id": imagegen.save_final(ARGS.data_dir, self.owner(), data, ext, q["card"][0], q.get("deck", [""])[0])})
        if self.path == "/api/ia/image/recent/pin":  # ★ / tirar a ★ de uma geração guardada
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            b = self.body(10_000)
            return self.json({"ok": True}) if imagegen.pin(ARGS.data_dir, self.owner(), str(b.get("id") or ""), b.get("pin")) else self.json({"erro": "não existe"}, 404)
        if self.path == "/api/arts":  # imagem própria de uma carta: guarda-se pelo conteúdo e devolve o link relativo
            if not self.owner():
                return self.json({"erro": "sem utilizador"}, 401)
            ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get((self.headers.get("Content-Type") or "").split(";")[0].strip().lower())
            n = int(self.headers.get("Content-Length") or 0)
            if not ext or not 0 < n <= 6_000_000:
                return self.json({"erro": "A imagem tem de ser jpg, png, webp ou gif até 6 MB."}, 400)
            data = self.rfile.read(n)
            name = f"{hashlib.sha1(data).hexdigest()[:20]}.{ext}"
            adir = os.path.join(ARGS.data_dir, "arts")
            if len(data) != n:  # a ligação caiu a meio: não guardar meia imagem com o nome da inteira
                return self.json({"erro": "A imagem não chegou inteira; tenta outra vez."}, 400)
            if not os.path.exists(os.path.join(adir, name)):
                write_atomic(os.path.join(adir, name), data)
            return self.json({"url": f"arts/{name}"}, 201)
        m = re.match(r"^/api/decks/([a-z0-9-]{8,40})/cover$", self.path)
        if m:  # capa própria: imagem no corpo (jpg/png/webp/gif até 6 MB) ou {"url": "https://…"}; {"url": null} tira-a
            did, ct = m.group(1), (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            with db() as con:
                r = con.execute("SELECT body FROM decks WHERE id=? AND owner=?", (did, self.owner())).fetchone()
            if not r:
                return self.json({"erro": "deck não existe"}, 404)
            d, cdir = json.loads(r[0]), os.path.join(ARGS.data_dir, "covers")
            ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}.get(ct)
            if ext:
                n = int(self.headers.get("Content-Length") or 0)
                if not 0 < n <= 6_000_000:
                    return self.json({"erro": "A imagem tem de ter até 6 MB."}, 400)
                img = self.rfile.read(n)
                if len(img) != n:
                    return self.json({"erro": "A imagem não chegou inteira; tenta outra vez."}, 400)
            else:
                try:
                    url = str(self.body().get("url") or "").strip()
                except (ValueError, AttributeError):
                    return self.json({"erro": "pedido inválido"}, 400)
                if url and not re.match(r"^https://[^\s\"'<>]{4,1000}$", url):
                    return self.json({"erro": "O link da imagem tem de começar por https://"}, 400)
            for old in os.listdir(cdir) if os.path.isdir(cdir) else []:
                if old.startswith(did + "."):
                    os.remove(os.path.join(cdir, old))
            if ext:
                write_atomic(os.path.join(cdir, f"{did}.{ext}"), img)
                d["coverImg"] = f"covers/{did}.{ext}?v={int(time.time())}"
            else:
                d["coverImg"] = url or None
            with db() as con:
                con.execute("UPDATE decks SET body=? WHERE id=? AND owner=?", (json.dumps(d, ensure_ascii=False), did, self.owner()))
            return self.json({"coverImg": d["coverImg"]})
        m = re.match(r"^/api/decks/([a-z0-9-]{8,40})/restore$", self.path)
        if m:
            with db() as con:
                n = con.execute("UPDATE decks SET deleted=NULL, updated=? WHERE id=? AND owner=?", (time.time(), m.group(1), self.owner())).rowcount
            return self.json({"ok": bool(n)}, 200 if n else 404)
        if self.path != "/api/decks":
            return self.json({"erro": "rota desconhecida"}, 404)
        try:
            d = self.body()
        except ValueError as e:
            return self.json({"erro": str(e)}, 400)
        d["id"] = str(uuid.uuid4())
        return self.save(d, 201)

    def _put(self):
        if self.path.startswith("/api/profiles"):
            return self.profiles_route("PUT")
        if self.no_profile():
            return
        if self.path == "/api/decks/trash/settings":
            try:
                days = int(self.body().get("days"))
            except (ValueError, TypeError, AttributeError):
                return self.json({"erro": "dias inválidos"}, 400)
            if days not in TRASH_DAYS:
                return self.json({"erro": "dias inválidos"}, 400)
            set_trash_days(self.owner(), days)
            return self.json({"days": days})
        did = self.path.split("?")[0].rsplit("/", 1)[1]
        if not self.path.startswith("/api/decks/") or not DECK_ID.match(did):
            return self.json({"erro": "rota desconhecida"}, 404)
        try:
            d = self.body()
        except ValueError as e:
            return self.json({"erro": str(e)}, 400)
        d["id"] = did
        return self.save(d, 200)

    def save(self, d, code):
        if not isinstance(d, dict) or not isinstance(d.get("main", {}), dict) or not isinstance(d.get("side") or {}, dict):
            return self.json({"erro": "deck inválido"}, 400)
        for z in ("main", "side"):  # quantidades: só inteiros de 1 a 250 (como guests.clean_deck); o resto sai da lista
            if isinstance(d.get(z), dict):
                d[z] = {k: v for k, v in d[z].items() if type(v) is int and 0 < v <= 250}
        d["updated"] = time.time()
        with db() as con:
            r = con.execute("SELECT owner, body FROM decks WHERE id=?", (d["id"],)).fetchone()
            if r and r[0] != self.owner():
                return self.json({"erro": "este deck é de outro utilizador"}, 403)
            for k in ("cover", "coverImg", "art", "tokenArt"):  # o editor pode guardar uma cópia antiga: a capa e as artes do site mantêm-se
                if r and k not in d and json.loads(r[1]).get(k):
                    d[k] = json.loads(r[1])[k]
            d["created"] = (r and json.loads(r[1]).get("created")) or d["updated"]  # data de criação: a da 1.ª gravação, nunca muda
            # ratings presos à lista: se mudar mais de 10% da lista de referência, recomeçam do zero (o editor avisa antes)
            d.pop("rated", None)
            reset = False
            if r and ratings.rated(con, f"deck:{d['id']}"):
                base = with_rated(con, d["id"], json.loads(r[1]))["rated"]["list"]
                if tournament.similarity(base, rated_list(d)) < tournament.SAME:
                    ratings.reset(con, f"deck:{d['id']}")
                    reset = True
                else:
                    d["rated"] = {"list": base}
            con.execute("INSERT OR REPLACE INTO decks (id, name, format, body, updated, owner, deleted) VALUES (?,?,?,?,?,?,NULL)",
                        (d["id"], str(d.get("name", ""))[:200], str(d.get("format", ""))[:40],
                         json.dumps(d, ensure_ascii=False), d["updated"], self.owner()))
        return self.json({**d, **({"rated_reset": True} if reset else {})}, code)

    def owner(self):
        if self._as_guest:  # convidado: os dados vivem no espaço do anfitrião que o convidou
            return self._as_guest["owner"]
        # 1) login do proxy (Caddy + Authelia) em Remote-User; 2) --owner/GRIMORIO_OWNER fixo; 3) perfil do cookie (None sem perfil)
        if self.mode() != "profiles":
            return (self.headers.get("Remote-User") or ARGS.owner).strip()[:64]
        p = self.profile()
        return p and p["id"]

    def visitor(self):
        """Quem abre o link de uma sala, se for deste Grimório: {owner, profile: {id, name}} (None num endereço de convidados)."""
        if guests.is_guest_host(self.headers) or guests.cookie_token(self.headers):
            return None
        o = self.owner()
        if not o:
            return None
        name = (self.profile() or {}).get("name") if self.mode() == "profiles" else o
        return {"owner": o, "profile": {"id": o, "name": name or o}}

    def mode(self):
        return "login" if (self.headers.get("Remote-User") or "").strip() else "fixed" if ARGS.owner else "profiles"

    def profile(self):
        pid = read_cookie(self.headers.get("Cookie"), "grimorio_profile")[:80]
        with db() as con:
            r = con.execute("SELECT id, name, color FROM profiles WHERE id=?", (pid,)).fetchone() if pid else None
        return r and {"id": r[0], "name": r[1], "color": r[2]}

    # rotas que precisam de saber de quem são os dados: sem perfil escolhido respondem 401 com code "profile"
    OWNED = ("/api/decks", "/api/sim/runs", "/api/sim/record", "/api/tournaments", "/api/ratings", "/api/arena", "/api/play/start", "/api/play/from-state", "/api/playnet", "/api/limited", "/api/taverna", "/api/avatar")

    def no_profile(self):
        # um convidado (cookie ou Bearer) não escolhe perfil: os dados dele vivem no espaço de quem o convidou (o .exe de um
        # amigo, sem login, está sempre em modo de perfis)
        if self.path.startswith(self.OWNED) and not self._as_guest and self.mode() == "profiles" and not self.profile():
            self.json({"erro": "Escolhe um perfil primeiro.", "code": "profile"}, 401)
            return True
        return False

    def profiles_route(self, method):
        """GET /api/profiles -> {mode, current, list}; POST {name, color} cria e escolhe; POST /<id>/select;
        PUT /<id> {name, color}; DELETE /<id> (os decks vão para o lixo)."""
        cookie = lambda pid, age=31536000: {"Set-Cookie": f"grimorio_profile={pid}; Path=/; Max-Age={age}; SameSite=Lax; HttpOnly"}  # noqa: E731
        mode, path = self.mode(), self.path.split("?")[0]
        if method == "GET" and path == "/api/profiles":
            if mode != "profiles":
                with db() as con:
                    av = avatars.get(con, avatars.owner_key(self.owner()))
                return self.json({"mode": mode, "current": {"id": None, "name": self.owner(), "color": None, **({"avatar": av} if av else {})}, "list": []})
            with db() as con:
                rows = con.execute("SELECT id, name, color FROM profiles ORDER BY created").fetchall()
                av = {i: avatars.get(con, avatars.owner_key(i)) for i, _, _ in rows}  # a imagem de cada perfil (avatars.py)
            cur = self.profile()
            return self.json({"mode": mode, "current": cur and {**cur, "avatar": av.get(cur["id"])},
                              "list": [{"id": i, "name": n, "color": c, **({"avatar": av[i]} if av.get(i) else {})} for i, n, c in rows]})
        if mode != "profiles":
            return self.json({"erro": "Os perfis só existem sem login nem dono fixo."}, 400)
        m = re.match(r"^/api/profiles(?:/([a-z0-9]{1,32})(/select)?)?$", path)
        if not m or (method, bool(m.group(1)), bool(m.group(2))) not in {("POST", False, False), ("POST", True, True), ("PUT", True, False), ("DELETE", True, False)}:
            return self.json({"erro": "rota desconhecida"}, 404)
        pid = m.group(1)
        try:
            d = self.body() if method in ("POST", "PUT") and not m.group(2) else {}
            name = str(d.get("name") or "").strip()
            color = d.get("color") if re.match(r"^#[0-9a-fA-F]{6}$", str(d.get("color") or "")) else "#7c5cff"
            if method in ("POST", "PUT") and not m.group(2) and not 1 <= len(name) <= 40:
                raise ValueError("O nome tem de ter 1 a 40 caracteres.")
        except (ValueError, TypeError, AttributeError) as e:
            return self.json({"erro": str(e) if isinstance(e, ValueError) else "pedido inválido"}, 400)
        with db() as con:
            if method == "POST" and not pid:
                # o primeiro perfil fica com os dados de antes ("local", o dono por omissão das versões anteriores)
                pid = "local" if not con.execute("SELECT 1 FROM profiles").fetchone() else uuid.uuid4().hex[:12]
                con.execute("INSERT INTO profiles VALUES (?,?,?,?)", (pid, name, color, time.time()))
                return self.send(201, json.dumps({"id": pid, "name": name, "color": color}, ensure_ascii=False).encode(), headers=cookie(pid))
            if not con.execute("SELECT 1 FROM profiles WHERE id=?", (pid,)).fetchone():
                return self.json({"erro": "Esse perfil não existe."}, 404)
            if method == "POST":
                return self.send(200, b'{"ok": true}', headers=cookie(pid))
            if method == "PUT":
                con.execute("UPDATE profiles SET name=?, color=? WHERE id=?", (name, color, pid))
                return self.json({"id": pid, "name": name, "color": color})
            con.execute("UPDATE decks SET deleted=? WHERE owner=? AND deleted IS NULL", (time.time(), pid))
            backup.tomb(con, "profile", pid, pid, data=backup.row_of(con, "profiles", pid))  # nos outros aparelhos também sai (repõe-se em Dados)
            con.execute("DELETE FROM profiles WHERE id=?", (pid,))
            avatars.clear(con, avatars.owner_key(pid))  # e a imagem de perfil dele
        cur = self.profile()
        return self.send(200, b'{"ok": true}', headers=None if cur else cookie("", 0))

    def _delete(self):
        if self.path.startswith("/api/profiles"):
            return self.profiles_route("DELETE")
        if self.path.startswith("/api/devices/"):
            return devsync.http(self, "DELETE", self.path, ARGS.data_dir, db)
        if self.no_profile():
            return
        if self.path.startswith("/api/tournaments/"):
            return self.json(*reversed(tournament.route("DELETE", self.path, self.owner())))
        mr = re.match(r"^/api/sim/runs/([a-f0-9-]{8,40})$", self.path)
        if mr:
            with db() as con:
                if con.execute("SELECT 1 FROM sim_runs WHERE id=? AND owner=?", (mr.group(1), self.owner())).fetchone():
                    backup.tomb(con, "sim_run", mr.group(1), self.owner(), data=backup.row_of(con, "sim_runs", mr.group(1)))
                con.execute("DELETE FROM sim_runs WHERE id=? AND owner=?", (mr.group(1), self.owner()))
            return self.json({"ok": True})
        path, _, qs = self.path.partition("?")
        did = path.rsplit("/", 1)[1]
        if not path.startswith("/api/decks/") or not DECK_ID.match(did):
            return self.json({"erro": "rota desconhecida"}, 404)
        forever = "forever=1" in qs or trash_days(self.owner()) == 0
        with db() as con:
            if forever:  # de vez: a marca (backup.tomb) impede que um aparelho antigo o traga de volta
                if con.execute("SELECT 1 FROM decks WHERE id=? AND owner=?", (did, self.owner())).fetchone():
                    backup.tomb(con, "deck", did, self.owner())
                con.execute("DELETE FROM decks WHERE id=? AND owner=?", (did, self.owner()))
            else:  # vai para o lixo (recuperável os dias escolhidos nas Definições)
                con.execute("UPDATE decks SET deleted=? WHERE id=? AND owner=?", (time.time(), did, self.owner()))
        return self.json({"ok": True, "forever": forever})


def selfcheck():
    """Perfis: `python3 -c "import server; server.selfcheck()"` (servidor numa pasta temporária, porta livre)."""
    import io, tempfile, threading
    global ARGS, APP_TOKEN
    tmp = tempfile.mkdtemp(prefix="grim-prof-")
    ARGS = argparse.Namespace(data_dir=tmp, owner=None, port=0)
    imagegen.selfcheck()  # alter arts: OpenAI, Gemini, A1111 e ComfyUI falsos (sem rede, sem chaves reais)
    avatars.selfcheck()  # a validação das imagens de perfil (bytes, limites); aqui em baixo, pelas rotas
    avatars.DIR = os.path.join(tmp, "avatars")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"

    def call(method, path, body=None, cookie="", user="", host=""):
        h = {"Content-Type": "application/json", **({"Cookie": cookie} if cookie else {}), **({"Remote-User": user} if user else {}), **({"Host": host} if host else {})}
        req = urllib.request.Request(base + path, json.dumps(body).encode() if body is not None else None, h, method=method)
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, json.loads(r.read() or b"null"), r.headers.get("Set-Cookie") or ""
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null"), ""
    ck = lambda sc: sc.split(";")[0]  # noqa: E731
    procs = []  # outros Grimórios abertos pelo selfcheck (o «portátil» do servidor pessoal)
    try:
        st, j, _ = call("GET", "/api/profiles")
        assert st == 200 and j == {"mode": "profiles", "current": None, "list": []}, j
        assert call("GET", "/api/decks")[:2] == (401, {"erro": "Escolhe um perfil primeiro.", "code": "profile"})
        assert call("POST", "/api/profiles", {"name": " "})[0] == 400 and call("POST", "/api/profiles", {"name": "x" * 41})[0] == 400
        st, a, sa = call("POST", "/api/profiles", {"name": "Ana", "color": "#ff0000"})
        assert st == 201 and a["id"] == "local" and "HttpOnly" in sa, (a, sa)  # o primeiro fica com os dados antigos
        st, b, sb = call("POST", "/api/profiles", {"name": "Rui", "color": "nada"})
        assert st == 201 and b["color"] == "#7c5cff" and b["id"] != "local"
        A, B = ck(sa), ck(sb)
        assert call("POST", "/api/decks", {"name": "Deck da Ana", "main": {"Forest": 1}}, A)[0] == 201
        assert call("POST", "/api/decks", {"name": "x", "main": []}, A)[0] == 400
        st, z, *_ = call("POST", "/api/decks", {"name": "x", "main": {"Forest": "x", "Island": True, "Swamp": 0, "Plains": 2}, "side": {"Mountain": 251}}, A)
        assert st == 201 and z["main"] == {"Plains": 2} and z["side"] == {}, z
        call("DELETE", f"/api/decks/{z['id']}", cookie=A)
        assert [d["name"] for d in call("GET", "/api/decks", cookie=A)[1]] == ["Deck da Ana"]
        assert call("GET", "/api/decks", cookie=B)[1] == []  # decks separados por perfil
        assert call("GET", "/api/me", cookie=B)[1] == {"user": "Rui"} and call("GET", "/api/me")[1] == {"user": None}
        st, _, s2 = call("POST", f"/api/profiles/{a['id']}/select", cookie=B)
        assert st == 200 and ck(s2) == A  # trocar de perfil
        assert call("PUT", f"/api/profiles/{b['id']}", {"name": "Rui M.", "color": "#00ff00"}, B)[1]["name"] == "Rui M."
        j = call("GET", "/api/profiles", cookie=B)[1]
        assert j["current"]["name"] == "Rui M." and [p["name"] for p in j["list"]] == ["Ana", "Rui M."]
        st, _, s3 = call("DELETE", "/api/profiles/local", cookie=A)
        assert st == 200 and "Max-Age=0" in s3  # apagou o próprio perfil: o cookie sai
        with db() as con:
            assert con.execute("SELECT deleted IS NOT NULL FROM decks WHERE owner='local'").fetchone() == (1,)  # deck no lixo
        assert call("GET", "/api/decks", cookie=A)[0] == 401 and call("DELETE", "/api/profiles/nada")[0] == 404
        ARGS.owner = "hubert"  # dono fixo: sem perfis, tudo como antes
        assert call("GET", "/api/profiles")[1] == {"mode": "fixed", "current": {"id": None, "name": "hubert", "color": None}, "list": []}
        assert call("GET", "/api/decks")[0] == 200 and call("POST", "/api/profiles", {"name": "X"})[0] == 400
        assert call("GET", "/api/me", user="eva")[1] == {"user": "eva"} and call("GET", "/api/profiles", user="eva")[1]["mode"] == "login"
        os.environ["GRIMORIO_IMG_MOCK"] = "1"  # alter art pela rota, com o fornecedor de teste
        st, ic = call("GET", "/api/ia/image")[:2]
        assert st == 200 and "mock" in [x["id"] for x in ic["providers"]] and ic["local"]["url"] == "", ic
        st, ig = call("POST", "/api/ia/image", {"provider": "mock", "prompt": "Original art for Llanowar Elves", "n": 3, "size": "1536x1024"})[:2]
        assert st == 200 and len(ig["images"]) == 3 and ig["images"][0].startswith("data:image/png;base64,") and ig["cost"] == 0, ig.keys()
        assert call("POST", "/api/ia/image", {"provider": "mock", "prompt": "#erro"})[:2] == (502, {"erro": imagegen.SAFETY})
        assert call("POST", "/api/ia/image", {"provider": "openai", "prompt": "x"})[0] == 400  # sem chave: nem tenta a rede
        st, jb = call("POST", "/api/ia/image", {"provider": "mock", "prompt": "Original art", "n": 2, "async": True})[:2]
        assert st == 200 and jb.get("job"), jb
        for _ in range(100):
            st, js = call("GET", "/api/ia/image/job?id=" + jb["job"])[:2]
            if js.get("state") != "running":
                break
            time.sleep(0.05)
        assert st == 200 and js["state"] == "done" and len(js["images"]) == 2, js.get("state")
        st, jb = call("POST", "/api/ia/image", {"provider": "mock", "prompt": "Original art", "n": 1, "async": True, "meta": {"card": "Llanowar Elves", "fin": {"mode": "art"}}})[:2]
        for _ in range(100):
            if call("GET", "/api/ia/image/job?id=" + jb["job"])[1].get("state") != "running":
                break
            time.sleep(0.05)
        st, rc = call("GET", "/api/ia/image/recent?card=Llanowar%20Elves")[:2]  # guardada em disco, só a dessa carta
        assert st == 200 and len(rc) == 1 and rc[0]["fin"] == {"mode": "art"} and rc[0]["images"][0].startswith("/api/ia/image/recent/file?f="), rc
        with urllib.request.urlopen(base + rc[0]["images"][0]) as r:
            assert r.status == 200 and r.read(4) == b"\x89PNG"
        assert call("POST", "/api/ia/image/recent/pin", {"id": rc[0]["id"], "pin": True})[:2] == (200, {"ok": True})
        assert call("POST", "/api/ia/image/recent/pin", {"id": "0" * 32, "pin": True})[0] == 404
        rq = urllib.request.Request(base + "/api/ia/image/recent/save?card=Llanowar%20Elves", b"\x89PNG fake", {"Content-Type": "image/png"}, method="POST")
        with urllib.request.urlopen(rq) as r:
            assert r.status == 200 and json.loads(r.read())["id"]
        rc = call("GET", "/api/ia/image/recent?card=Llanowar%20Elves")[1]
        assert len(rc) == 2 and all(r["pinned"] for r in rc) and rc[0]["fin"] is None, rc
        try:
            urllib.request.urlopen(base + "/api/ia/image/recent/file?f=../../x.json")
            raise AssertionError("caminho fora da pasta servido")
        except urllib.error.HTTPError as e:
            assert e.code == 404
        st, jb = call("POST", "/api/ia/image", {"provider": "mock", "prompt": "#erro", "async": True})[:2]
        for _ in range(100):
            js = call("GET", "/api/ia/image/job?id=" + jb["job"])[1]
            if js.get("state") != "running":
                break
            time.sleep(0.05)
        assert js == {"state": "error", "erro": imagegen.SAFETY, "code": 502}, js
        assert call("GET", "/api/ia/image/job?id=nada")[0] == 404
        del os.environ["GRIMORIO_IMG_MOCK"]
        os.environ["GRIMORIO_IA_MOCK"] = "1"  # nomes épicos pela rota, com o fornecedor de teste
        st, nm = call("POST", "/api/ia/names", {"context": "Comandante: Teval, the Balanced Scale"})[:2]
        assert st == 200 and nm["names"][0] == "Teval and the Mock Armada" and nm["description"], nm
        assert call("POST", "/api/ia/names", {"context": "#erro"})[0] == 502
        del os.environ["GRIMORIO_IA_MOCK"]
        assert call("POST", "/api/ia/names", {"context": "x"})[0] == 400  # IA desligada: erro claro, sem rede
        assert call("POST", "/api/ia/image", {"provider": "mock", "prompt": "x"})[0] == 400
        APP_TOKEN = "t0k3n"  # app Android: o servidor só responde à WebView da app (cookie grimorio_app)
        try:
            for c, want in (("", 403), ("grimorio_app=outro", 403), ("grimorio_profile=x; grimorio_app=t0k3n", 200)):
                try:
                    with urllib.request.urlopen(urllib.request.Request(base + "/api/me", headers={"Cookie": c} if c else {})) as r:
                        got = r.status
                except urllib.error.HTTPError as e:
                    got = e.code
                assert got == want, (c, got)
        finally:
            APP_TOKEN = ""
        assert call("GET", "/api/health")[1]["forge"] is True
        # robustez: um corpo que não é JSON responde 400 em JSON (antes a ligação caía sem resposta); um erro por apanhar
        # responde 500 e não grava nada a meio; o JSON grande vai comprimido a quem o aceita; nosniff em tudo
        raw = lambda m, p, data=b"", hd=None: urllib.request.urlopen(urllib.request.Request(base + p, data or None, {"Content-Type": "application/json", **(hd or {})}, method=m))  # noqa: E731
        for p_ in ("/api/rooms", "/api/friends", "/api/share/start"):
            try:
                raw("POST", p_, b"isto nao e json")
                raise AssertionError(p_)
            except urllib.error.HTTPError as e:
                assert e.code == 400 and json.loads(e.read())["erro"] == "pedido inválido", p_
        def boom(*_):  # uma rota que grava e depois rebenta: o send() do 500 gravava a meia escrita
            db().execute("INSERT INTO profiles VALUES ('boom','x','#000000',0)")
            raise RuntimeError("boom")
        rules_route, rules.route = rules.route, boom
        try:
            with contextlib.redirect_stderr(io.StringIO()) as err:
                try:
                    raw("GET", "/api/rules")
                finally:
                    assert "boom" in err.getvalue()  # o erro fica no registo
            raise AssertionError("boom")
        except urllib.error.HTTPError as e:
            assert e.code == 500 and json.loads(e.read())["erro"] == "Erro interno do servidor."
        finally:
            rules.route = rules_route
        with db() as con:
            assert not con.execute("SELECT 1 FROM profiles WHERE id='boom'").fetchone()  # desfeito
        # lixo dos decks: 7 dias por omissão, 0 = apagar de vez, «forever=1» tira do lixo; os antigos guardam os 30 dias
        assert call("GET", "/api/decks/trash/settings")[1]["days"] == 7
        st, dk = call("POST", "/api/decks", {"name": "Para o lixo", "main": {"Forest": 1}})[:2]
        assert call("DELETE", f"/api/decks/{dk['id']}")[1] == {"ok": True, "forever": False}
        assert any(d["id"] == dk["id"] for d in call("GET", "/api/decks/trash")[1])
        assert call("DELETE", f"/api/decks/{dk['id']}?forever=1")[1]["forever"] and not any(d["id"] == dk["id"] for d in call("GET", "/api/decks/trash")[1])
        assert call("PUT", "/api/decks/trash/settings", {"days": 3})[0] == 400 and call("PUT", "/api/decks/trash/settings", {"days": 0})[1] == {"days": 0}
        st, dk = call("POST", "/api/decks", {"name": "De vez", "main": {"Forest": 1}})[:2]
        assert call("DELETE", f"/api/decks/{dk['id']}")[1]["forever"] and not any(d["id"] == dk["id"] for d in call("GET", "/api/decks/trash")[1])
        call("PUT", "/api/decks/trash/settings", {"days": 7})
        assert not trash_expired("x", TRASH_SINCE - 20 * 86400, TRASH_SINCE + 86400)  # apagado antes da opção: 30 dias
        assert trash_expired("x", TRASH_SINCE + 1, TRASH_SINCE + 8 * 86400) and not trash_expired("x", TRASH_SINCE + 1, TRASH_SINCE + 6 * 86400)
        for i in range(30):
            call("POST", "/api/decks", {"name": f"Deck {i}", "main": {"Forest": 20, "Llanowar Elves": 4}})
        with raw("GET", "/api/decks", hd={"Accept-Encoding": "gzip"}) as r:
            assert r.headers["Content-Encoding"] == "gzip" and r.headers["X-Content-Type-Options"] == "nosniff"
            assert len(json.loads(gzip.decompress(r.read()))) >= 30
        guests._HITS.update({f"pair:10.0.{i // 256}.{i % 256}": [time.time() - 7200] for i in range(5001)})  # IPs inventados
        assert not guests.slow("x") and len(guests._HITS) < 100  # as chaves paradas saem
        with raw("GET", "/api/decks") as r:  # sem Accept-Encoding: como antes
            assert not r.headers.get("Content-Encoding") and len(json.loads(r.read())) >= 30
        print("selfcheck perfis ok")
        # amigos e convidados (guests.py): o convidado só vê o que é dele e nunca chega às rotas do dono
        tournament.DATA, tournament.DB = tmp, os.path.join(tmp, "grimorio.db")
        assert call("POST", "/api/decks", {"name": "Deck do Hubert", "main": {"Island": 1}})[0] == 201
        assert call("POST", "/api/friends", {"name": "Rui"})[0] == 201
        fr = call("GET", "/api/friends")[1]["friends"][0]
        G = f"grimorio_guest={fr['token']}"
        assert call("GET", "/api/guest/me", cookie=G)[1]["guest"]["name"] == "Rui"
        assert call("GET", "/api/decks", cookie=G)[1] == []  # não vê os decks do anfitrião
        st, dk, _ = call("POST", "/api/decks", {"name": "Deck do Rui", "main": {"Swamp": 1}, "community": True}, G)
        assert st == 201 and dk["friend"] == fr["id"] and "community" not in dk
        assert [d["name"] for d in call("GET", "/api/decks", cookie=G)[1]] == ["Deck do Rui"]
        own = [d for d in call("GET", "/api/decks")[1] if d["name"] == "Deck do Hubert"][0]
        assert call("GET", f"/api/decks/{own['id']}", cookie=G)[0] == 404 and call("PUT", f"/api/decks/{own['id']}", {"name": "x"}, G)[0] == 403
        assert call("DELETE", f"/api/decks/{own['id']}", cookie=G)[0] == 403
        assert call("GET", "/api/friends", cookie=G)[0] == 403 and call("POST", "/api/arena", {}, G)[0] == 403  # rotas do dono: não
        assert call("GET", "/api/backup/export", cookie=G)[0] == 403 and call("GET", "/api/tournaments", cookie=G)[1] == []
        assert any(d.get("friendName") == "Rui" for d in call("GET", "/api/decks")[1])  # o anfitrião vê o deck do amigo
        os.environ["GRIMORIO_GUEST_HOSTS"] = "amigos.exemplo.pt"  # endereço público de convidados: sem convite, nada de APIs
        assert call("GET", "/api/decks", host="amigos.exemplo.pt")[0] == 403 and call("GET", "/api/decks", cookie=G, host="amigos.exemplo.pt")[0] == 200
        del os.environ["GRIMORIO_GUEST_HOSTS"]
        # sala: o anfitrião abre com 3 decks seus, o amigo entra com o dele, o anfitrião começa
        hs = [call("POST", "/api/decks", {"name": f"H{i}", "format": "modern", "main": {"Island": 60}})[1]["id"] for i in range(3)]
        st, room, _ = call("POST", "/api/rooms", {"name": "Sala QA", "type": "elim", "format": "modern", "casual": True, "players": [{"src": "meus", "ref": h} for h in hs]})
        assert st == 201
        assert call("POST", "/api/rooms", {"type": "elim", "format": "modern"}, G)[0] == 403  # convidado não abre salas
        assert call("POST", "/api/rooms", {"type": "mesas", "format": "commander"})[0] == 400  # sem Commander online
        assert call("POST", f"/api/rooms/{room['id']}/join", {"deck": hs[0]}, G)[0] == 400  # deck do anfitrião: não
        st, rv, _ = call("POST", f"/api/rooms/{room['id']}/join", {"deck": dk["id"]}, G)
        assert st == 200 and len(rv["players"]) == 4 and rv["players"][3]["mine"], rv
        _r = call("POST", f"/api/rooms/{room['id']}/join", {"deck": dk["id"]}, G); assert _r[0] == 409, _r  # um deck por amigo
        assert call("POST", f"/api/rooms/{room['id']}/start", None, G)[0] == 403  # só o anfitrião começa
        st, sr, _ = call("POST", f"/api/rooms/{room['id']}/start")
        assert st == 200 and sr["tid"], sr
        assert [t["id"] for t in call("GET", "/api/tournaments", cookie=G)[1]] == [sr["tid"]]  # o amigo vê o torneio da sala
        st_ = {t["id"]: t["status"] for t in call("GET", "/api/tournaments")[1]}[sr["tid"]]  # ?status=: a barra do topo só pede os a decorrer
        assert [t["id"] for t in call("GET", f"/api/tournaments?status={st_}")[1]] == [sr["tid"]]
        assert call("GET", "/api/tournaments?status=" + ("done" if st_ != "done" else "running"))[1] == []
        # sala de jogo avulso com link: quem não está nos amigos pede o nome e entra como convidado
        st, jr, _ = call("POST", "/api/rooms", {"name": "Jogo QA", "type": "jogo", "format": "modern", "casual": True, "players": [{"src": "meus", "ref": hs[0]}]})
        assert st == 201, jr
        rv = next(r for r in call("GET", "/api/rooms")[1] if r["id"] == jr["id"])
        assert rv["type"] == "jogo" and rv["min"] == 2 and rv["link"].startswith("/sala/"), rv

        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        op = urllib.request.build_opener(NoRedir)
        try:  # quem aloja (dono fixo, mesmo endereço) vai direto às salas
            op.open(base + rv["link"])
            raise AssertionError("quem aloja devia ir direto às salas")
        except urllib.error.HTTPError as e:
            assert e.code == 302 and "grimorio_guest" not in (e.headers.get("Set-Cookie") or "")
        os.environ["GRIMORIO_GUEST_HOSTS"] = "amigos.exemplo.pt"  # pelo endereço de convidados: pede o nome
        AH = {"Host": "amigos.exemplo.pt"}
        with op.open(urllib.request.Request(base + rv["link"], headers=AH)) as r:
            pg = r.read()
            assert b"name=nome" in pg and b"Entrar como" not in pg and b".grimorio" in pg
        try:
            op.open(urllib.request.Request(base + rv["link"] + "?nome=Bia", headers=AH))
            raise AssertionError("o link da sala devia redirecionar")
        except urllib.error.HTTPError as e:
            assert e.code == 302 and "grimorio_guest=" in (e.headers.get("Set-Cookie") or ""), e.code
        assert any(f["name"] == "Bia (sala)" for f in call("GET", "/api/friends")[1]["friends"])
        # outro Grimório (a app de um amigo) traz o perfil e os decks; a mesma chave é o mesmo amigo, os decks atualizam-se
        def post_raw(path, data, ctype="application/json"):
            req = urllib.request.Request(base + path, data, {"Content-Type": ctype, **AH}, method="POST")
            try:
                with urllib.request.urlopen(req) as r:
                    return r.status, json.loads(r.read())
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read() or b"null")
        K = "k" * 30
        st, tr = post_raw(rv["link"] + "/trazer", json.dumps({"name": "Miguel <b>", "key": K, "decks": [{"id": "d1", "name": "Elfos", "format": "modern", "main": {"Llanowar Elves": 4, "Forest": 56}}, {"name": "vazio"}]}).encode())
        assert st == 200 and tr["go"].startswith("/convite/"), tr
        M = f"grimorio_guest={tr['go'].split('/')[-1].split('?')[0]}"
        assert [d["name"] for d in call("GET", "/api/decks", cookie=M)[1]] == ["Elfos"] and call("GET", "/api/guest/me", cookie=M)[1]["guest"]["name"] == "Miguel b"
        st, tr2 = post_raw(rv["link"] + "/trazer", json.dumps({"name": "Miguel", "key": K, "decks": [{"id": "d1", "name": "Elfos v2", "main": {"Forest": 60}}]}).encode())
        assert tr2["go"] == tr["go"] and [d["name"] for d in call("GET", "/api/decks", cookie=M)[1]] == ["Elfos v2"]  # o mesmo amigo, deck atualizado
        assert post_raw(rv["link"] + "/trazer", json.dumps({"name": "X", "key": "curta", "decks": []}).encode())[0] == 400
        del os.environ["GRIMORIO_GUEST_HOSTS"]
        # na app: «Entrar numa sala de outro Grimório» (aqui o outro Grimório é este mesmo servidor)
        st, rj, _ = call("POST", "/api/rooms/remote", {"url": base + rv["link"], "decks": [hs[0]]})
        assert st == 200 and rj["go"].startswith(base + "/convite/") and rj["decks"] == 1, rj
        assert call("POST", "/api/rooms/remote", {"url": "http://exemplo/x"})[0] == 400
        # uma cópia .grimorio: escolhe-se o perfil e entram o nome e os decks dele
        import backup
        cp = os.path.join(tmp, "copia.grimorio")
        backup.snapshot(tmp, cp, device="pc-do-ze")
        with open(cp, "rb") as f:
            raw = f.read()
        st, ip = post_raw(rv["link"] + "/importar", raw, "application/octet-stream")
        assert st == 200 and (ip.get("go") or any(p["id"] == "hubert" for p in ip["profiles"])), ip
        st, ip = post_raw(rv["link"] + "/importar?perfil=hubert", raw, "application/octet-stream")
        assert st == 200 and ip["go"].startswith("/convite/"), ip
        I = f"grimorio_guest={ip['go'].split('/')[-1].split('?')[0]}"
        assert {"H0", "H1"} <= {d["name"] for d in call("GET", "/api/decks", cookie=I)[1]}
        assert post_raw(rv["link"] + "/importar", b"lixo", "application/octet-stream")[0] == 400
        try:
            op.open(base + "/sala/naoexiste")
        except urllib.error.HTTPError as e:
            assert e.code == 404
        # mesa livre: o anfitrião abre com um deck seu, o amigo entra com o dele, começam e jogam eles (freetable.py)
        assert call("POST", "/api/rooms", {"name": "Livre QA", "type": "livre", "max": 2, "players": [{"src": "meus", "ref": dk["id"]}]})[0] == 400  # deck do amigo: não
        st, lr, _ = call("POST", "/api/rooms", {"name": "Livre QA", "type": "livre", "max": 2, "players": [{"src": "meus", "ref": hs[0]}, {"src": "meus", "ref": hs[1]}]})
        assert st == 201, lr
        _r = call("POST", f"/api/rooms/{lr['id']}/join", {"deck": hs[1]}); assert _r[0] == 409, _r  # um lugar por pessoa, também para o anfitrião
        st, rv, _ = call("POST", f"/api/rooms/{lr['id']}/join", {"deck": dk["id"]}, G)
        assert st == 200 and rv["type"] == "livre" and rv["max"] == 2 and len(rv["players"]) == 2, rv
        assert call("POST", f"/api/rooms/{lr['id']}/start", None, G)[0] == 403
        st, sr, _ = call("POST", f"/api/rooms/{lr['id']}/start")
        assert st == 200 and sr["table"], sr
        # pedidos em paralelo (a lista de cada um na contagem): só o primeiro abre a mesa; os outros saltam-na (rooms.due)
        assert not rooms.claim(lr["id"]) and rooms.claim("outra-sala") and not rooms.claim("outra-sala")
        tb = f"/api/freetables/{sr['table']}"
        st, gv, _ = call("GET", tb + "?since=0", cookie=G)
        assert st == 200 and gv["me"] == 1 and gv["seats"][1]["hand"][0]["n"] == "Swamp" and all("n" not in c for c in gv["seats"][0]["hand"]), gv
        st, hv, _ = call("POST", tb, {"c": "draw", "n": 2})
        assert st == 200 and len(hv["seats"][0]["hand"]) == 9 and all("n" in c for c in hv["seats"][0]["hand"])
        assert call("POST", tb, {"c": "move", "id": hv["seats"][0]["hand"][0]["id"], "to": "graveyard"}, G)[0] == 403  # a mão do anfitrião não é dele
        assert call("POST", "/api/friends", {"name": "Eva"})[0] == 201
        G2 = f"grimorio_guest={[f for f in call('GET', '/api/friends')[1]['friends'] if f['name'] == 'Eva'][0]['token']}"
        assert call("GET", tb, cookie=G2)[0] == 404 and call("POST", tb, {"c": "draw"}, G2)[0] == 404  # outro amigo, fora da mesa
        assert next(r for r in call("GET", "/api/rooms", cookie=G)[1] if r["id"] == lr["id"])["tid"] == sr["table"]
        # convidado sem decks: senta-se com um deck emprestado pelo anfitrião ou do meta; prontos -> a mesa começa sozinha
        assert call("POST", "/api/friends", {"name": "Zé"})[0] == 201
        Z = f"grimorio_guest={[f for f in call('GET', '/api/friends')[1]['friends'] if f['name'] == 'Zé'][0]['token']}"
        st, lr2, _ = call("POST", "/api/rooms", {"name": "Livre 2", "type": "livre", "max": 3, "players": [{"src": "meus", "ref": hs[0]}]})
        R2 = f"/api/rooms/{lr2['id']}"
        assert call("POST", R2 + "/join", {"deck": hs[1], "src": "lend"}, Z)[0] == 400  # não emprestado: não
        assert call("POST", R2 + "/lend", {"deck": hs[1]}, Z)[0] == 403
        assert call("POST", R2 + "/lend", {"deck": hs[1]})[0] == 200
        zv = next(r for r in call("GET", "/api/rooms", cookie=Z)[1] if r["id"] == lr2["id"])
        assert [d["name"] for d in zv["lend"]] == ["H1"] and zv["lend"][0]["main"] == {"Island": 60}, zv
        st, zv, _ = call("POST", R2 + "/join", {"deck": hs[1], "src": "lend"}, Z)
        assert st == 200 and zv["players"][1]["src"] == "lend", zv
        real = sim.opponent
        sim.opponent = lambda d, oid: {"name": "Meta X", "format": "modern", "main": {"Forest": 60}} if oid == "modern-1" else None
        try:
            assert call("POST", R2 + "/join", {"deck": "modern-1", "src": "meta"}, G)[0] == 200
            assert call("POST", R2 + "/ready", None, Z)[1]["players"][1]["ready"] and call("POST", R2 + "/ready", None, G)[0] == 200
            st, rv, _ = call("POST", R2 + "/ready", {"on": True})
            assert rv["go"] > 0, rv  # todos prontos: contagem
            with db() as con:
                sp = json.loads(con.execute("SELECT spec FROM rooms WHERE id=?", (lr2["id"],)).fetchone()[0]); sp["go"] = time.time() - 1
                con.execute("UPDATE rooms SET spec=? WHERE id=?", (json.dumps(sp), lr2["id"]))
            zv = next(r for r in call("GET", "/api/rooms", cookie=Z)[1] if r["id"] == lr2["id"])
            assert zv["status"] == "started" and zv["tid"], zv
            tv = call("GET", f"/api/freetables/{zv['tid']}", cookie=Z)[1]
            assert [s["deck"] for s in tv["seats"]] == ["H0", "H1", "Meta X"] and tv["me"] == 1 and all("n" not in c for c in tv["seats"][0]["hand"])
        finally:
            sim.opponent = real
        # torneio de mesa livre: o anfitrião e o amigo entram com decks seus; cada partida abre uma mesa quando os dois estão prontos
        st, tr, _ = call("POST", "/api/rooms", {"name": "Torneio livre", "type": "jogo", "free": True, "bo": 3, "players": [{"src": "meus", "ref": hs[0]}]})
        assert st == 201, tr
        TR = f"/api/rooms/{tr['id']}"
        assert call("POST", TR + "/join", {"deck": dk["id"]}, G)[0] == 200 and next(r for r in call("GET", "/api/rooms", cookie=G)[1] if r["id"] == tr["id"])["free"]
        st, ts, _ = call("POST", TR + "/start")
        assert st == 200 and ts["tid"], ts
        TT = f"/api/tournaments/{ts['tid']}"
        tv = call("GET", TT, cookie=G)[1]
        assert tv["free"] and tv["you"].startswith("guest:") and [p["by"] for p in tv["players"]].count("host") == 1, tv["players"]
        mid = tv["matches"][0]["id"]
        assert call("POST", TT + "/ready", {"mid": mid}, Z)[0] == 403  # quem não joga a partida
        assert call("POST", TT + "/open", {"mid": mid}, G)[0] == 403  # só quem aloja abre à força
        call("POST", TT + "/ready", {"mid": mid}, G)
        st, rr, _ = call("POST", TT + "/ready", {"mid": mid})
        assert st == 200 and rr["match"]["table"], rr
        tb2 = f"/api/freetables/{rr['match']['table']}"
        gs = call("GET", tb2, cookie=G)[1]["me"]
        call("POST", tb2, {"c": "concede"}, G)  # o amigo desiste do 1.º jogo
        tournament.step()
        m = next(x for x in call("GET", TT)[1]["matches"] if x["id"] == mid)
        assert len(m["g"]) == 1 and m["table"] and m["table"] != rr["match"]["table"] and m["st"] == "ready", m  # melhor de 3: abre o 2.º
        st, rr, _ = call("POST", TT + "/result", {"mid": mid, "w": m["p"][1 - gs]})  # quem aloja marca o 2.º: o anfitrião ganha a série
        assert st == 200 and rr["match"]["st"] == "done", rr
        assert call("GET", TT)[1]["status"] in ("running", "done")
        # torneio misto: o anfitrião joga um deck e dá dois ao bot; o amigo joga o dele. Cada partida vai pelo seu caminho:
        # bot contra bot -> simulador, pessoa contra bot -> Forge Play (cada um só o seu, na fila se não houver lugar),
        # pessoas entre si -> mesa livre; quem aloja pode dar uma partida ao bot; o tempo de espera também
        assert call("POST", "/api/rooms", {"type": "liga", "format": "commander", "misto": True})[0] == 201  # EDH só se jogarem todos (vê-se ao começar)
        st, mr, _ = call("POST", "/api/rooms", {"name": "Misto QA", "type": "liga", "format": "modern", "casual": True, "misto": True, "seeding": "ordem", "wait": 1,
                                                "players": [{"src": "meus", "ref": hs[0], "plays": "dono"}, {"src": "meus", "ref": hs[1]}, {"src": "meus", "ref": hs[2], "difficulty": "default"}]})
        assert st == 201, mr
        MR = f"/api/rooms/{mr['id']}"
        st, rv, _ = call("POST", MR + "/join", {"deck": dk["id"]}, G)
        assert st == 200 and rv["misto"] and [p["plays"] for p in rv["players"]] == ["dono", "bot", "bot", "dono"], rv
        assert call("POST", MR + "/plays", {"ref": hs[1], "plays": "dono"}, G)[0] == 403  # o deck do anfitrião não é do amigo
        assert call("POST", MR + "/plays", {"ref": dk["id"], "plays": "bot"}, G)[1]["players"][3]["plays"] == "bot"
        assert call("POST", MR + "/plays", {"ref": dk["id"], "plays": "dono"}, G)[1]["players"][3]["plays"] == "dono"
        import subprocess
        fake, subs, real_start, real_submit, real_status = {}, [], playnet.start, sim.submit, sim.status

        def fake_start(data_dir, owner, deck, opp, difficulty="default", name="Tu", rate=None, chooser=None, more=()):
            sid = f"{len(fake) + 1:012x}"
            fake[sid] = {"owner": owner, "rate": rate, "deck": deck["name"], "opp": opp["name"]}
            with playnet.COND:
                playnet.S[sid] = {"owner": owner, "p": subprocess.Popen(["cat"], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL), "container": None, "seq": 0,
                                  "state": None, "prompt": None, "asks": {}, "log": [], "ended": False, "winner": None, "ts": time.time(), "names": {}}
            return sid
        playnet.start, sim.submit, sim.status = fake_start, lambda d, body: subs.append(body) or f"job{len(subs)}", lambda j: {"status": "running"}
        try:
            st, ms, _ = call("POST", MR + "/start")
            assert st == 200 and ms["tid"], ms
            TM = f"/api/tournaments/{ms['tid']}"
            call("POST", TM + "/start")
            tv = call("GET", TM, cookie=G)[1]
            kinds = {m["id"]: m["how"] for m in tv["matches"]}
            assert tv["misto"] and tv["friends"] and kinds == {"R1-1": "mesa", "R1-2": "forge", "R2-1": "play", "R2-2": "play", "R3-1": "play", "R3-2": "play"}, kinds
            tournament.step()  # bot contra bot: para o simulador
            assert len(subs) == 1 and [x["deck"]["main"] for x in subs[0]["seats"]] == [{"Island": 60}] * 2
            assert call("POST", TM + "/play", {"mid": "R2-1"}, G)[0] == 403  # a partida é do anfitrião
            st, gp, _ = call("POST", TM + "/play", {"mid": "R2-2"}, G)
            assert st == 200 and gp["sid"] and fake[gp["sid"]]["owner"] == f"hubert~guest:{fr['id']}", (gp, fake)
            assert fake[gp["sid"]]["rate"]["deck_id"] == dk["id"] and fake[gp["sid"]]["rate"]["opp"] == f"deck:{hs[1]}"  # conta como Forge Play
            assert call("GET", f"/api/playnet/{gp['sid']}?since=99", cookie=G)[0] == 200 and call("GET", f"/api/playnet/{gp['sid']}")[0] == 404
            assert call("POST", "/api/playnet", {"deck_id": dk["id"]}, G)[0] == 403  # o convidado não abre jogos à parte
            st, hp, _ = call("POST", TM + "/play", {"mid": "R2-1"})
            assert st == 200 and hp == {"queued": True}, hp  # o simulador e o Forge Play do amigo ocupam os lugares: fica na fila
            assert call("GET", TM)[1]["matches"][2]["want"]["by"] == "host"
            assert call("POST", TM + "/bot", {"mid": "R1-1"}, G)[0] == 403
            assert call("POST", TM + "/bot", {"mid": "R1-1"})[1]["match"]["bot"] == 1 and call("GET", TM)[1]["matches"][0]["how"] == "forge"
            with playnet.COND:
                playnet.S[gp["sid"]].update(ended=True, side="a", state={"turn": 7})  # o amigo ganhou ao bot
            sim.status = lambda j: {"status": "done", "games": [{"winner": "a", "turns": 9}]}
            for _ in range(4):
                tournament.step()
            tv = call("GET", TM)[1]
            m22, m21 = (next(m for m in tv["matches"] if m["id"] == k) for k in ("R2-2", "R2-1"))
            assert m22["st"] == "done" and m22["win"] == 3 and m22["g"][0]["h"] == 1, m22
            assert m21.get("play") and not m21.get("want") and fake[m21["play"]]["owner"] == "hubert", m21  # abriu o da fila
            with db() as con:  # ninguém apareceu à partida do amigo (R3-2) há mais de 1 min: joga o bot
                sv = json.loads(con.execute("SELECT state FROM tournaments WHERE id=?", (ms["tid"],)).fetchone()[0])
                next(m for m in sv["matches"] if m["id"] == "R3-2")["since"] = time.time() - 120
                con.execute("UPDATE tournaments SET state=? WHERE id=?", (json.dumps(sv), ms["tid"]))
            tournament.step()
            m32 = next(m for m in call("GET", TM)[1]["matches"] if m["id"] == "R3-2")
            assert m32["how"] == "forge" and m32["bot"] and "Ninguém" in m32["note"], m32
            st, rr, _ = call("POST", TM + "/result", {"mid": "R2-1", "w": 0})  # quem aloja marca o jogo do Forge Play em curso
            assert st == 200 and rr["match"]["st"] == "done" and rr["match"]["win"] == 0 and m21["play"] not in playnet.S, rr
        finally:
            playnet.start, sim.submit, sim.status = real_start, real_submit, real_status
            for sid in fake:
                with playnet.COND:
                    x = playnet.S.pop(sid, None)
                if x:
                    x["p"].kill()
        # a solo: só o dono abre; um convidado não chega lá
        assert call("POST", "/api/freetables", {"deck": dk["id"]}, G)[0] == 403
        st, so, _ = call("POST", "/api/freetables", {"deck": hs[2]})
        assert st == 201, so
        st, sv, _ = call("POST", f"/api/freetables/{so['id']}", {"c": "newturn"})
        assert st == 200 and sv["solo"] and sv["turn"] == 2 and len(sv["seats"]) == 1 and len(sv["seats"][0]["hand"]) == 8, sv
        assert call("POST", f"/api/freetables/{so['id']}", {"c": "gf", "d": -3})[1]["gf"] == 17
        st, sv, _ = call("POST", f"/api/freetables/{so['id']}", {"c": "newgame"})
        assert sv["turn"] == 1 and sv["gf"] == 20 and len(sv["seats"][0]["hand"]) == 7 and sv["seats"][0]["library"] == 53
        assert call("GET", f"/api/freetables/{so['id']}", cookie=G)[0] == 404
        # túnel: um X-Forwarded-Host «127.0.0.1» vindo de fora não faz de ninguém dono (o Host do túnel conta)
        TH = {"Host": "abc-1.trycloudflare.com", "X-Forwarded-Host": "127.0.0.1", "Remote-User": "hubert"}
        for path in ("/api/decks", "/api/friends", "/api/share"):
            try:
                urllib.request.urlopen(urllib.request.Request(base + path, headers=TH))
                raise AssertionError(f"{path} pelo túnel sem convite")
            except urllib.error.HTTPError as e:
                assert e.code == 403, (path, e.code)
        assert guests.is_guest_host({"Host": "127.0.0.1:8107", "X-Forwarded-Host": "x.trycloudflare.com"}) and not guests.is_guest_host({"Host": "127.0.0.1:8107"})
        # convite: página com «Abrir na app» (sem cookie), ?entrar=1 entra; /info e /trazer para a app de um amigo
        with op.open(base + f"/convite/{fr['token']}") as r:
            pg = r.read()
            assert b"grimorio://join" in pg and b"entrar=1" in pg and not r.headers.get("Set-Cookie")
        try:
            op.open(base + f"/convite/{fr['token']}?entrar=1&volta=http%3A%2F%2F127.0.0.1%3A8108%2F")
            raise AssertionError("?entrar=1 devia entrar")
        except urllib.error.HTTPError as e:
            assert e.code == 302 and e.headers["Location"] == "/?volta=http%3A%2F%2F127.0.0.1%3A8108%2F#online" and "grimorio_guest=" in e.headers["Set-Cookie"], (e.code, dict(e.headers))
        try:
            op.open(base + f"/convite/{fr['token']}?entrar=1&volta=javascript%3Aalert(1)")
        except urllib.error.HTTPError as e:
            assert e.headers["Location"] == "/"  # volta só com uma origem http(s)
        _inf = call("GET", f"/convite/{fr['token']}/info")[1]; assert {k: _inf.get(k) for k in ("api", "kind", "name")} == {"api": guests.API, "kind": "convite", "name": "Rui"} and len(_inf.get("hid") or "") == 16, _inf
        assert call("GET", "/convite/naoexiste123/info")[0] == 404
        ir = call("POST", "/api/rooms", {"name": "Info QA", "type": "jogo", "format": "modern", "casual": True, "players": [{"src": "meus", "ref": hs[1]}]})[1]
        assert ir.get("id"), ir
        lk = next(r for r in call("GET", "/api/rooms")[1] if r["id"] == ir["id"])["link"]
        _inf = call("GET", f"{lk}/info")[1]; assert {k: v for k, v in _inf.items() if k != "hid"} == {"api": guests.API, "kind": "sala", "name": "Info QA", "type": "jogo", "format": "modern", "casual": True} and _inf.get("hid"), _inf
        assert call("POST", "/api/rooms/remote", {"url": base + lk, "dry": True})[1]["info"]["format"] == "modern"
        # as páginas dos links na língua de quem as abre (Accept-Language ou ?lang=), sem frases em pt nas outras línguas
        os.environ["GRIMORIO_GUEST_HOSTS"] = "amigos.exemplo.pt"  # pelo endereço de convidados (quem aloja iria direto à app)
        for path, keys in ((f"/convite/{fr['token']}", ("inv_h", "browser", "app")), (lk, ("bots", "room_p", "enter", "copy")), ("/convite/naoexiste123", ("inv_bad",)),
                           ("/sala/naoexiste", ("room_bad",))):
            for al, q, L in (("pt-PT,pt;q=0.9", "", "pt"), ("en-US,en;q=0.8", "", "en"), ("es-ES", "", "es"), ("de-DE", "", "de"), ("zh-CN,zh;q=0.9", "", "zh"),
                             ("ja-JP", "", "en"), ("pt-BR", "?lang=en", "en"), ("en", "?lang=pt", "pt")):
                try:
                    with op.open(urllib.request.Request(base + path + q, headers={"Accept-Language": al, "Host": "amigos.exemplo.pt"})) as r:
                        pg = r.read().decode()
                except urllib.error.HTTPError as e:
                    pg = e.read().decode()
                assert f"<html lang={guests.LANGS[L][0]}>" in pg and all(guests.TXT[L][k] in pg for k in keys), (path, al, L)
                assert L == "pt" or not guests.pt_left(pg, L), (path, L, guests.pt_left(pg, L))
                assert ("localStorage.setItem('grimorio.lang','" + L + "')" in pg) == bool(q) and pg.count("hreflang=") == len(guests.LANGS)
        del os.environ["GRIMORIO_GUEST_HOSTS"]
        K2 = "z" * 30
        st, it, _ = call("POST", f"/convite/{fr['token']}/trazer", {"key": K2, "decks": [{"id": "a1", "name": "Mono U", "format": "modern", "main": {"Island": 60}}]})
        assert st == 200 and it["go"] == f"/convite/{fr['token']}?entrar=1" and len(it["ids"]) == 1, it
        st, it2, _ = call("POST", f"/convite/{fr['token']}/trazer", {"key": K2, "decks": [{"id": "a1", "name": "Mono U v2", "format": "modern", "main": {"Island": 60}}]})
        assert it2["ids"] == it["ids"] and "Mono U v2" in [d["name"] for d in call("GET", "/api/decks", cookie=G)[1]]  # atualiza, não duplica
        assert call("POST", "/convite/naoexiste123/trazer", {"decks": []})[0] == 404 and call("POST", f"/convite/{fr['token']}/trazer", {"key": "curta", "decks": []})[0] == 400
        # a app de um amigo: as salas daqui com «Authorization: Bearer <convite>», CORS só aí, sem cookies
        def bearer(method, path, body=None, tok=fr["token"], origin="http://127.0.0.1:9999"):
            req = urllib.request.Request(base + path, json.dumps(body).encode() if body is not None else None,
                                         {"Content-Type": "application/json", "Authorization": f"Bearer {tok}", "Origin": origin}, method=method)
            try:
                with urllib.request.urlopen(req) as r:
                    return r.status, json.loads(r.read() or b"null"), r.headers.get("Access-Control-Allow-Origin")
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read() or b"null"), e.headers.get("Access-Control-Allow-Origin")
        st, me, ao = bearer("GET", "/api/guest/me")
        assert st == 200 and me["api"] == guests.API and me["guest"]["name"] == "Rui" and ao == "http://127.0.0.1:9999", (st, me, ao)
        assert bearer("GET", "/api/rooms")[0] == 200 and bearer("GET", "/api/guest/me", tok="mau" * 9)[0] == 401
        for path in ("/api/decks", "/api/friends", "/api/tournaments", "/api/backup/export", "/api/decks/export"):
            assert bearer("GET", path)[0] == 403, path  # só as rotas das salas
        st, gd, _ = bearer("POST", "/api/guest/decks", {"decks": [{"id": "local-1", "name": "Do meu PC", "format": "modern", "main": {"Swamp": 60}}, {"name": "sem cartas"}]})
        assert st == 200 and gd["n"] == 1 and bearer("POST", "/api/guest/decks", {"decks": [{"id": "local-1", "name": "Do meu PC 2", "main": {"Swamp": 60}}]})[1]["ids"] == gd["ids"]
        assert call("POST", "/api/guest/decks", {"decks": []})[0] == 404  # o dono não usa esta rota
        pre = urllib.request.Request(base + "/api/rooms", method="OPTIONS", headers={"Origin": "http://x", "Access-Control-Request-Method": "POST"})
        with urllib.request.urlopen(pre) as r:
            assert r.status == 204 and r.headers["Access-Control-Allow-Origin"] == "http://x" and "Authorization" in r.headers["Access-Control-Allow-Headers"]
        try:
            urllib.request.urlopen(urllib.request.Request(base + "/api/decks", method="OPTIONS", headers={"Origin": "http://x"}))
            raise AssertionError("CORS fora das salas")
        except urllib.error.HTTPError as e:
            assert e.code == 404
        assert call("GET", "/api/decks", cookie=G)[0] == 200 and not urllib.request.urlopen(urllib.request.Request(base + "/api/rooms", headers={"Origin": "http://x"})).headers.get("Access-Control-Allow-Origin")
        ex = call("GET", "/api/decks/export")[1]
        assert ex["grimorio"] == "decks" and ex["decks"] and not any(d.get("friend") for d in ex["decks"]) and call("GET", "/api/decks/export", cookie=G)[0] == 403
        # na app: o mesmo link de convite, levado pelo servidor desta app (aqui o anfitrião é este mesmo servidor)
        st, dry, _ = call("POST", "/api/rooms/remote", {"url": f"{base}/convite/{fr['token']}", "dry": True})
        assert st == 200 and dry["info"]["kind"] == "convite" and dry["base"] == base, dry
        st, rj, _ = call("POST", "/api/rooms/remote", {"url": f"{base}/convite/{fr['token']}?entrar=1", "decks": []})
        assert st == 200 and rj["go"] == f"{base}/convite/{fr['token']}?entrar=1" and rj["decks"] == 0, rj
        assert call("POST", "/api/rooms/remote", {"url": "https://exemplo.pt/outra/coisa"})[0] == 400 and call("POST", "/api/rooms/remote", ["x"])[0] == 400
        def orig(o, **hd):  # escritas vindas de páginas de outro endereço: 403 (com Bearer, a app de um amigo, passam)
            try:
                return urllib.request.urlopen(urllib.request.Request(base + "/api/rooms/remote", b"{}", {"Origin": o, **hd}, method="POST")).status
            except urllib.error.HTTPError as e:
                return e.code
        assert orig("http://x") == 403 and orig("null") == 403 and orig(base) == 400 and orig("http://x", **{"Sec-Fetch-Site": "same-origin"}) == 400
        assert orig("https://grimorio.exemplo.pt", **{"X-Forwarded-Host": "grimorio.exemplo.pt"}) == 400
        assert call("POST", "/api/rooms/remote", {"url": f"{base}/convite/{fr['token']}"}, G)[0] in (403, 404)  # convidado: não
        # a Taverna (taverna.py): quem aloja cria; um amigo entra pelo link (browser ou app) e só faz ações de membro
        assert call("GET", "/api/taverna", cookie=G)[1] == {"exists": False, "host": False} and call("POST", "/api/taverna", {"name": "T"}, G)[0] == 403
        st, tv, _ = call("POST", "/api/taverna", {"name": "Taverna QA"})
        assert st == 201 and tv["taverna"]["link"].startswith("/taverna/")
        assert call("GET", "/api/taverna", cookie=G)[1]["member"] is False and bearer("POST", "/api/taverna/say", {"m": "x"})[0] == 403
        try:  # um convidado deste Grimório que abre o link fica membro e vai para a Taverna
            op.open(urllib.request.Request(base + tv["taverna"]["link"], headers={"Cookie": G}))
            raise AssertionError("o link da Taverna devia redirecionar")
        except urllib.error.HTTPError as e:
            assert e.code == 302 and e.headers["Location"] == "/#taverna"
        st, tg, ao = bearer("GET", "/api/taverna")  # a app do amigo (Bearer + CORS) vê a Taverna como membro
        assert st == 200 and tg["member"] and ao == "http://127.0.0.1:9999" and "link" not in tg["taverna"], tg
        assert bearer("POST", "/api/taverna/say", {"m": "olá @hubert <b>"})[0] == 201 and call("GET", "/api/taverna")[1]["at"] == 1
        assert bearer("POST", "/api/taverna/kick", {"who": "host"})[0] == 403 and bearer("POST", "/api/taverna/link")[0] == 403
        with urllib.request.urlopen(base + tv["taverna"]["link"] + "/info") as r:
            assert json.loads(r.read())["kind"] == "taverna"
        # imagens de perfil (avatars.py): validadas aqui, servidas com o tipo certo, nos membros, lugares e mesas
        b64 = lambda b: __import__("base64").b64encode(b).decode()  # noqa: E731
        assert call("POST", "/api/avatar", {"img": b64(b"<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>")})[0] == 415  # SVG: nunca
        assert call("POST", "/api/avatar", {"img": b64(b"GIF89a" + b"\0" * 64)})[0] == 415 and call("POST", "/api/avatar", {"img": 5})[0] == 400
        assert call("POST", "/api/avatar", {"img": b64(b"\xff\xd8\xff" + b"\0" * 120_000)})[0] == 413  # grande demais
        assert call("POST", "/api/avatar", {"img": "A" * 300_000})[0] == 413  # nem chega a ler-se
        st, av, _ = call("POST", "/api/avatar", {"img": b64(avatars.test_png(96, 96))})
        assert st == 200 and av["avatar"].startswith("/avatars/") and call("GET", "/api/avatar")[1] == av, av
        assert call("GET", "/api/profiles")[1]["current"]["avatar"] == av["avatar"]
        with urllib.request.urlopen(base + av["avatar"]) as r:
            assert r.headers["Content-Type"] == "image/png" and r.headers["X-Content-Type-Options"] == "nosniff" and "sandbox" in r.headers["Content-Security-Policy"]
            assert r.read()[:4] == b"\x89PNG" and "immutable" in r.headers["Cache-Control"]
            et = r.headers["ETag"]
        try:
            urllib.request.urlopen(urllib.request.Request(base + av["avatar"], headers={"If-None-Match": et}))
            raise AssertionError("devia ser 304")
        except urllib.error.HTTPError as e:
            assert e.code == 304
        for bad in ("/avatars/..%2Fgrimorio.db", "/avatars/" + "a" * 24 + ".svg", "/avatars/grimorio.db"):
            try:
                urllib.request.urlopen(base + bad)
                raise AssertionError(bad)
            except urllib.error.HTTPError as e:
                assert e.code == 404, bad
        assert bearer("POST", "/api/avatar", {"clear": True})[0] == 403  # a app do amigo não mexe na imagem de quem aloja
        st, ga, _ = bearer("POST", "/api/guest/avatar", {"card": "Llanowar Elves", "id": "6a0b230b-d391-4998-a3f7-7b158a0ec2cd"})
        assert st == 200 and ga["avatar"]["card"] == "Llanowar Elves" and call("GET", "/api/guest/avatar", cookie=G)[1] == ga
        mem = {m["who"]: m for m in call("GET", "/api/taverna")[1]["members"]}
        assert mem["host"]["avatar"] == av["avatar"] and mem[f"guest:{fr['id']}"]["avatar"] == ga["avatar"], mem
        assert call("GET", "/api/taverna/fame", cookie=G)[1]["avs"][f"guest:{fr['id']}"] == ga["avatar"]
        assert call("POST", "/api/taverna/unavatar", {"who": "host"})[0] == 404 and bearer("POST", "/api/taverna/unavatar", {"who": f"guest:{fr['id']}"})[0] == 403
        assert call("POST", "/api/taverna/unavatar", {"who": f"guest:{fr['id']}"}, G2)[0] == 403  # quem não é membro: não
        st, ar, _ = call("POST", "/api/rooms", {"name": "Livre Av", "type": "livre", "max": 2, "players": [{"src": "meus", "ref": hs[2]}]})
        st, rv, _ = call("POST", f"/api/rooms/{ar['id']}/join", {"deck": dk["id"]}, G)
        assert st == 200 and [p.get("av") for p in rv["players"]] == [av["avatar"], ga["avatar"]], rv
        st, sr, _ = call("POST", f"/api/rooms/{ar['id']}/start")
        st, gv, _ = call("GET", f"/api/freetables/{sr['table']}?since=0", cookie=G)
        assert st == 200 and [x.get("av") for x in gv["seats"]] == [av["avatar"], ga["avatar"]], gv["seats"]
        assert call("POST", "/api/taverna/unavatar", {"who": f"guest:{fr['id']}"})[0] == 200 and call("GET", "/api/guest/avatar", cookie=G)[1] == {"avatar": None}
        st, tj, _ = call("POST", "/api/rooms/remote", {"url": base + tv["taverna"]["link"], "decks": []})  # na app: entrar com o link
        assert st == 200 and tj["go"].startswith(base + "/convite/"), tj
        TJ = f"grimorio_guest={tj['go'].split('/')[-1].split('?')[0]}"
        assert call("GET", "/api/taverna", cookie=TJ)[1]["member"] is True
        tja = call("GET", "/api/guest/avatar", cookie=TJ)[1]["avatar"]  # a app leva a imagem dela: aqui fica uma cópia
        assert tja and tja.startswith("/avatars/") and tja != av["avatar"], tja
        pre = urllib.request.Request(base + "/api/taverna/say", method="OPTIONS", headers={"Origin": "http://x", "Access-Control-Request-Method": "POST"})
        with urllib.request.urlopen(pre) as r:
            assert r.status == 204
        assert call("POST", f"/api/friends/{fr['id']}/revoke")[0] == 200 and call("GET", "/api/guest/me", cookie=G)[1]["expired"] is True  # revogado
        assert bearer("GET", "/api/rooms")[0] == 401  # e a app do amigo deixa de entrar
        ARGS.owner = None  # o .exe de um amigo a alojar: sem dono fixo (perfis); o convidado não escolhe perfil
        st, _, sc = call("POST", "/api/profiles", {"name": "Ana"})
        PC = ck(sc)
        assert call("POST", "/api/friends", {"name": "Tó"}, PC)[0] == 201
        T = f"grimorio_guest={[f for f in call('GET', '/api/friends', cookie=PC)[1]['friends'] if f['name'] == 'Tó'][0]['token']}"
        assert call("GET", "/api/decks", cookie=T)[0] == 200 and call("GET", "/api/tournaments", cookie=T)[0] == 200
        assert call("GET", "/api/decks")[0] == 401  # sem perfil e sem convite: continua a pedir o perfil
        ARGS.owner = "hubert"
        print("selfcheck convidados ok")
        # ---- o meu servidor Grimório (devsync.py): este servidor é o «servidor» (dono fixo hubert) e um segundo Grimório
        # noutro processo é o «portátil» (perfis), ligado por código; os dois juntam-se pela API, com donos diferentes ----
        import subprocess, sys as _sys, socket as _so
        with _so.socket() as s_:
            s_.bind(("127.0.0.1", 0))
            lport = s_.getsockname()[1]
        LD = os.path.join(tmp, "portatil")
        os.makedirs(LD)
        lap = subprocess.Popen([_sys.executable, os.path.join(HERE, "server.py"), "--host", "127.0.0.1", "--port", str(lport), "--data-dir", LD],
                               env={**os.environ, "GRIMORIO_OWNER": ""}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        procs.append(lap)
        LB = f"http://127.0.0.1:{lport}"

        def lcall(method, path, body=None, cookie=""):
            req = urllib.request.Request(LB + path, json.dumps(body).encode() if body is not None else None,
                                         {"Content-Type": "application/json", **({"Cookie": cookie} if cookie else {})}, method=method)
            try:
                with urllib.request.urlopen(req, timeout=120) as r:
                    return r.status, json.loads(r.read() or b"null"), r.headers.get("Set-Cookie") or ""
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read() or b"null"), ""
        for _ in range(100):
            try:
                urllib.request.urlopen(LB + "/api/profiles", timeout=2)
                break
            except OSError:
                time.sleep(0.1)
        st, _, sc = lcall("POST", "/api/profiles", {"name": "Ana"})
        LC = ck(sc)
        st, ls, _ = lcall("GET", "/api/storage", cookie=LC)
        assert ls["mode"] == "local" and ls["fresh"] and not ls["chosen"] and ls["can"]["server"] and ls["remote_url"] is None, ls
        assert lcall("POST", "/api/decks", {"name": "Do portátil", "format": "modern", "main": {"Forest": 60}}, LC)[0] == 201
        sdeck = call("POST", "/api/decks", {"name": "Do servidor", "format": "modern", "main": {"Island": 60}})[1]
        assert call("POST", "/api/decks", {"name": "Da Eva", "main": {"Swamp": 60}}, user="eva")[0] == 201  # outro dono (login) no servidor
        # emparelhar: código errado, link inválido, código bom (uma vez só)
        st, bad, _ = lcall("POST", "/api/storage/pair", {"link": f"{base}/ligar/AAAA-BBBB"}, LC)
        assert st == 403 and bad["code"] == "code", (st, bad)
        assert lcall("POST", "/api/storage/pair", {"link": "isto não é um link"}, LC)[1]["code"] == "link"
        st, cd, _ = call("POST", "/api/devices/code", {})
        assert st == 201 and re.fullmatch(r"[A-Z2-9]{4}-[A-Z2-9]{4}", cd["code"]), cd
        with urllib.request.urlopen(f"{base}/ligar/{cd['code']}/info") as r:
            assert json.loads(r.read())["valid"] is True
        with urllib.request.urlopen(f"{base}/ligar/{cd['code']}") as r:
            assert cd["code"] in r.read().decode()
        assert lcall("POST", "/api/storage/pair", {"url": base, "code": cd["code"].lower().replace("-", "")}, LC)[0] == 200  # endereço + código
        assert lcall("POST", "/api/storage/pair", {"link": f"{base}/ligar/{cd['code']}"}, LC)[1]["code"] == "code"  # já foi usado
        st, ls, _ = lcall("POST", "/api/storage/now", {}, LC)
        assert ls["mode"] == "server" and ls["server"]["state"] == "ok" and ls["chosen"] and ls["sync"]["kind"] == "server", ls
        dv = call("GET", "/api/devices")[1]["devices"]
        assert len(dv) == 1 and not dv[0]["revoked"] and call("GET", "/api/devices", user="eva")[1]["devices"] == []  # a Eva não o vê
        # juntaram-se: o portátil vê os decks do hubert (não os da Eva nem os dos amigos), o servidor os do portátil como hubert
        lnames = {d["name"] for d in lcall("GET", "/api/decks", cookie=LC)[1]}
        assert {"Do servidor", "Do portátil"} <= lnames and "Da Eva" not in lnames and "Deck do Rui" not in lnames, lnames
        assert "Do portátil" in {d["name"] for d in call("GET", "/api/decks")[1]} and "Do portátil" not in {d["name"] for d in call("GET", "/api/decks", user="eva")[1]}
        ldb = sqlite3.connect(os.path.join(LD, "grimorio.db"))
        assert not ldb.execute("SELECT 1 FROM sqlite_master WHERE name='friends'").fetchone() or not ldb.execute("SELECT 1 FROM friends").fetchone()
        assert not ldb.execute("SELECT 1 FROM decks WHERE owner != 'local'").fetchone()  # tudo é do perfil que se ligou
        ldb.close()
        # nada mudou: a volta seguinte é só um «hello» (não manda cópias)
        import devsync as _dv
        cfg_ = json.load(open(os.path.join(LD, "storage.json")))["server"]
        req = urllib.request.Request(base + "/api/device/hello", headers={"Authorization": f"Bearer {cfg_['token']}"})
        with urllib.request.urlopen(req) as r:
            hello = json.loads(r.read())
        assert hello["fp"] == cfg_["fp_pull"] and backup.fingerprint(LD, "local") == cfg_["fp_push"] and hello["owner"] == "hubert", (hello, cfg_)
        # conflito: o mesmo deck muda nos dois antes de se juntarem -> as duas versões ficam, nos dois lados, e resolve-se
        sid = sdeck["id"]
        assert call("PUT", f"/api/decks/{sid}", {"name": "Do servidor", "format": "modern", "main": {"Island": 58, "Opt": 2}})[0] == 200
        time.sleep(0.02)
        assert lcall("PUT", f"/api/decks/{sid}", {"name": "Do servidor", "format": "modern", "main": {"Island": 56, "Brainstorm": 4}}, LC)[0] == 200
        ls = lcall("POST", "/api/storage/now", {}, LC)[1]
        assert ls["server"]["state"] == "ok", ls
        sc_, lc_ = call("GET", "/api/storage/conflicts")[1]["conflicts"], lcall("GET", "/api/storage/conflicts", cookie=LC)[1]["conflicts"]
        assert len(sc_) == 1 and [c["id"] for c in sc_] == [c["id"] for c in lc_] and sc_[0]["orig"] == sid, (sc_, lc_)
        assert call("GET", "/api/storage/conflicts", user="eva")[1]["conflicts"] == []
        assert call("POST", f"/api/storage/conflicts/{sc_[0]['id']}", {"keep": "other"})[0] == 200
        lcall("POST", "/api/storage/now", {}, LC)
        assert lcall("GET", "/api/storage/conflicts", cookie=LC)[1]["conflicts"] == []
        l_main = [json.loads(b) for b in [json.dumps(lcall("GET", f"/api/decks/{sid}", cookie=LC)[1])]][0]["main"]
        s_main = call("GET", f"/api/decks/{sid}")[1]["main"]
        assert l_main == s_main and len(l_main) == 2, (l_main, s_main)  # os dois ficaram com a mesma versão
        # apagados: uma sessão de testes apagada no servidor desaparece no portátil e repõe-se dos dois lados
        run = lcall("POST", "/api/sim/runs", {"deck_id": sid, "label": "QA", "runs": []}, LC)[1]["id"]
        lcall("POST", "/api/storage/now", {}, LC)
        assert any(r["id"] == run for r in call("GET", f"/api/sim/runs?deck_id={sid}")[1])
        assert call("DELETE", f"/api/sim/runs/{run}")[0] == 200
        lcall("POST", "/api/storage/now", {}, LC)
        assert not any(r["id"] == run for r in lcall("GET", f"/api/sim/runs?deck_id={sid}", cookie=LC)[1])
        dl = call("GET", "/api/storage/deleted")[1]["deleted"]
        assert [d["id"] for d in dl] == [run] and call("POST", f"/api/storage/deleted/sim_run/{run}")[0] == 200
        lcall("POST", "/api/storage/now", {}, LC)
        assert any(r["id"] == run for r in lcall("GET", f"/api/sim/runs?deck_id={sid}", cookie=LC)[1])
        # o lixo dos decks também viaja (apagar no portátil -> no lixo do servidor)
        pid_ = next(d["id"] for d in lcall("GET", "/api/decks", cookie=LC)[1] if d["name"] == "Do portátil")
        lcall("DELETE", f"/api/decks/{pid_}", cookie=LC)
        lcall("POST", "/api/storage/now", {}, LC)
        assert pid_ in {d["id"] for d in call("GET", "/api/decks/trash")[1]}
        # o token do aparelho só abre /api/device/*; uma cópia de uma versão incompatível é recusada com a versão
        tok = json.load(open(os.path.join(LD, "storage.json")))["server"]["token"]
        req = urllib.request.Request(base + "/api/decks", headers={"Authorization": f"Bearer {tok}"})
        try:
            urllib.request.urlopen(req)
            raise AssertionError("o token do aparelho abriu os decks")
        except urllib.error.HTTPError as e:
            assert e.code in (401, 403)
        snap = os.path.join(tmp, "nova.grimorio")
        backup.snapshot(LD, snap, owner="local", scrub=True)
        with zipfile.ZipFile(snap) as zi, zipfile.ZipFile(snap + "2", "w") as zo:
            for n in zi.namelist():
                zo.writestr(n, json.dumps({**json.loads(zi.read(n)), "needs": backup.LEVEL + 1, "version": "99.0.0"}) if n == "manifest.json" else zi.read(n))
        data_ = open(snap + "2", "rb").read()
        req = urllib.request.Request(base + "/api/device/sync", data_, {"Authorization": f"Bearer {tok}", "Content-Type": "application/octet-stream"}, method="POST")
        try:
            urllib.request.urlopen(req)
            raise AssertionError("juntou uma cópia incompatível")
        except urllib.error.HTTPError as e:
            j = json.loads(e.read())
            assert e.code == 409 and j["code"] == "newer" and j["version"] == "99.0.0", j
        assert _dv.compat({"needs": backup.LEVEL + 1, "version": "99.0.0"}) == ("device", "99.0.0")
        _needs, backup.NEEDS = backup.NEEDS, backup.LEVEL + 1  # um aparelho mais novo que escreve o que este servidor não sabe juntar
        try:
            assert _dv.compat({"level": backup.LEVEL, "needs": 1}) == ("server", backup.app_version())
        finally:
            backup.NEEDS = _needs
        assert _dv.compat({"level": backup.LEVEL, "needs": backup.NEEDS}) is None
        # http:// pela internet: avisa (a rede de casa, a meshnet e https não)
        assert _dv.insecure("http://exemplo.pt:8107") and not _dv.insecure("https://exemplo.pt") and not _dv.insecure("http://192.168.1.5:8107")
        assert not _dv.insecure("http://100.101.5.6:8107") and not _dv.insecure("http://nas:8107") and not _dv.insecure("http://nas.local")
        assert lcall("POST", "/api/storage/pair", {"url": "http://exemplo.invalid:8107", "code": "ABCD-EFGH"}, LC)[1]["code"] == "http"
        # revogar no servidor: o portátil deixa de entrar e diz porquê; os dados dele ficam
        assert call("POST", f"/api/devices/{dv[0]['id']}/revoke")[0] == 200
        ls = lcall("POST", "/api/storage/now", {}, LC)[1]
        assert ls["server"]["state"] == "revoked" and "Do servidor" in {d["name"] for d in lcall("GET", "/api/decks", cookie=LC)[1]}, ls
        try:
            urllib.request.urlopen(urllib.request.Request(base + "/api/device/hello", headers={"Authorization": f"Bearer {tok}"}))
            raise AssertionError("token revogado ainda entra")
        except urllib.error.HTTPError as e:
            assert e.code == 401
        # «Só neste aparelho»: deixa de sincronizar e mantém tudo
        n_before = len(lcall("GET", "/api/decks", cookie=LC)[1])
        ls = lcall("POST", "/api/storage", {"mode": "local"}, LC)[1]
        assert ls["mode"] == "local" and ls["server"] is None and len(lcall("GET", "/api/decks", cookie=LC)[1]) == n_before
        assert lcall("POST", "/api/storage", {"mode": "remote"}, LC)[1]["code"] == "unpaired"
        assert call("GET", "/api/storage", user="eva")[1]["can"]["server"] is False and call("POST", "/api/storage/pair", {"link": "x"}, user="eva")[0] == 403
        print("selfcheck servidor pessoal ok")
    finally:
        for p_ in procs:
            p_.terminate()
            p_.wait(10)
        srv.shutdown()
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)


def cover_prints(d):
    """A edição escolhida (deck.prints) das cartas que podem ser a capa na Biblioteca: a capa marcada, os comandantes e
    a 1.ª semente. Sem isto a capa só seguia as imagens próprias e ignorava uma arte de outra edição."""
    pr = d.get("prints") if isinstance(d.get("prints"), dict) else {}
    keep = {n: {"id": pr[n]["id"]} for n in [d.get("cover"), *(d.get("commanders") or []), *(d.get("seeds") or [])[:1]]
            if n and isinstance(pr.get(n), dict) and pr[n].get("id")}
    return {"prints": keep} if keep else {}


def rated_list(d):
    return {"main": d.get("main") or {}, "commanders": d.get("commanders") or []}


def with_rated(con, did, d):
    """`rated` = a lista com que o deck ganhou os ratings (só enquanto os tiver): a guardada ou, ainda sem nenhuma, a de
    agora. Depois de um recomeço o deck fica sem `rated` até voltar a ter jogos."""
    if not ratings.rated(con, f"deck:{did}"):
        d.pop("rated", None)
    elif not (d.get("rated") or {}).get("list"):
        d["rated"] = {"list": rated_list(d)}
    return d


def backfill_created(con):
    """Decks de antes da data de criação: a mais antiga em que o deck aparece (gravação, testes, ratings, torneios)."""
    rows = con.execute("SELECT id, body, updated FROM decks WHERE json_extract(body, '$.created') IS NULL").fetchall()
    for did, body, upd in rows:
        ts = [upd]
        for q, a in (("SELECT min(ts) FROM sim_games WHERE deck_id=?", (did,)), ("SELECT min(ts) FROM sim_runs WHERE deck_id=?", (did,)),
                     ("SELECT min(ts) FROM rating_games WHERE a_key=? OR b_key=?", (f"deck:{did}",) * 2),
                     ("SELECT min(ts) FROM tournaments WHERE instr(state, ?) > 0", (did,))):
            try:
                ts.append(con.execute(q, a).fetchone()[0])
            except sqlite3.Error:  # tabela ainda não existe (instalação nova)
                pass
        d = json.loads(body)
        d["created"] = min(x for x in ts if x)
        con.execute("UPDATE decks SET body=? WHERE id=?", (json.dumps(d, ensure_ascii=False), did))
    return len(rows)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=8107)
    ap.add_argument("--data-dir", default=os.path.expanduser("~/.local/share/grimorio"))
    ap.add_argument("--owner", default=os.environ.get("GRIMORIO_OWNER") or None,
                    help="dono fixo dos decks quando não há login; sem ele, cada um escolhe um perfil no browser")
    ARGS = ap.parse_args()
    os.makedirs(ARGS.data_dir, exist_ok=True)
    sim.INSTANCE = hashlib.sha1(os.path.realpath(ARGS.data_dir).encode()).hexdigest()[:12]  # os contentores deste servidor (sim.label)
    avatars.DIR = os.path.join(ARGS.data_dir, "avatars")  # imagens de perfil (avatars.py)
    play.init(ARGS.data_dir)
    with db() as con:
        backfill_created(con)
    tournament.init(ARGS.data_dir, busy=lambda: bool(play.S))  # retoma os torneios a decorrer
    ratings.init(ARGS.data_dir, busy=lambda: bool(play.S))  # retoma a Arena automática se estava ligada
    playnet.ON_END = ratings.forgeplay_end  # jogos do Forge Play acabados com vencedor contam para os ratings
    playnet.ON_KEEP = freetable.ON_KEEP = keep_game  # jogos avulsos contra o Forge e das salas de mesa livre: «Os meus jogos» (réplicas)
    backup.init(ARGS.data_dir)  # pasta na nuvem (se ligada): traz o que mudou noutros aparelhos e leva o daqui
    devsync.init(ARGS.data_dir)  # o meu servidor Grimório (se ligado): sincroniza de CHECK em CHECK segundos, sem rede espera
    share.adopt(ARGS.data_dir)  # a partilha que estava ligada continua com o mesmo endereço depois de reiniciar
    print(f"Grimório em http://{ARGS.host}:{ARGS.port}", flush=True)
    ThreadingHTTPServer((ARGS.host, ARGS.port), H).serve_forever()
