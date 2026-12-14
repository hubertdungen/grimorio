// Grimório — Forge Play nativo (Forge 2.0.15, GPL-3.0): joga-se pelo browser, sem a janela do Forge.
// Arranca um jogo do humano contra a IA (1 contra 1, ou contra 2–5 bots numa mesa, Commander incluído) e faz de «ecrã» do humano: implementa o IGuiGame (o mesmo papel que o
// cliente do jogo em rede do Forge), escreve o que o motor mostra em linhas JSON e recebe as ações do browser.
//   saída (stdout):  @@GN {"t":"state",...}  estado do jogo (zonas, vida, pilha, fase, combate), no máximo ~7x por segundo
//                    @@GN {"t":"prompt","msg":...,"buttons":[...],"sel":[ids]}   o que o motor espera agora
//                    @@GN {"t":"ask","id":N,"kind":...}   uma escolha que bloqueia o motor até à resposta
//                    @@GN {"t":"end","winner":...}
//   entrada (stdin): {"c":"ok"} {"c":"cancel"} {"c":"card","id":N} {"c":"player","i":N} {"c":"answer","id":N,"v":...}
//                    {"c":"mana","color":N} {"c":"alpha"} {"c":"concede"} {"c":"undo"}
// Uso: java -cp forge.jar:forge-ext GrimorioNet humano.dck ia.dck NomeHumano PerfilIA NomeIA [ai|pvp] [a|b|-] [ffa,cmd|2hg|-] [c.dck|nome|perfil ...]
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

import com.google.gson.*;

import forge.GuiDesktop;
import forge.LobbyPlayer;
import forge.deck.CardPool;
import forge.deck.Deck;
import forge.deck.io.DeckSerializer;
import forge.game.GameEntityView;
import forge.game.GameType;
import forge.game.GameView;
import forge.game.card.CardView;
import forge.game.card.CounterType;
import forge.game.combat.CombatView;
import forge.game.phase.PhaseType;
import forge.game.player.DelayedReveal;
import forge.game.player.PlayerView;
import forge.game.player.RegisteredPlayer;
import forge.game.spellability.SpellAbilityView;
import forge.game.spellability.StackItemView;
import forge.game.zone.ZoneType;
import forge.gamemodes.match.AbstractGuiGame;
import forge.gamemodes.match.HostedMatch;
import forge.gui.GuiBase;
import forge.gui.interfaces.IGuiGame;
import forge.interfaces.IGameController;
import forge.item.PaperCard;
import forge.localinstance.skin.FSkinProp;
import forge.model.FModel;
import forge.player.GamePlayerUtil;
import forge.trackable.TrackableCollection;
import forge.util.FSerializableFunction;
import forge.util.ITriggerEvent;
import forge.LobbyPlayer;
import forge.util.collect.FCollectionView;
import forge.game.GameState;
import forge.game.GameEntityView;
import forge.game.player.IHasIcon;

public class GrimorioNet {
    static final Gson G = new GsonBuilder().disableHtmlEscaping().create();

    static int logN = 0;  // n.º de cada aviso (msg/flash): o browser só recebe os últimos 12 e contava-os pelo tamanho da lista
    // jogo 2+ de uma série (7.º argumento «a»/«b»): quem perdeu o anterior escolhe jogar ou comprar, sem moeda. O Forge, em
    // cada processo novo, «atira a moeda» (Aggregates.random → MyRandom.nextInt) e quem a ganha escolhe com
    // chooseStartingPlayer: a moeda cai sempre em quem perdeu, e os textos da moeda dizem «perdeu o jogo anterior»
    static String CHOOSER = null;
    static volatile JsonObject START_ROLL = null;
    // All players roll; only the tied leaders take part in the following round.
    static JsonObject startingRoll(List<String> names, java.util.Random rng) {
        List<Integer> contenders = new ArrayList<>();
        for (int i = 0; i < names.size(); i++) contenders.add(i);
        JsonArray rounds = new JsonArray();
        while (contenders.size() > 1) {
            JsonArray round = new JsonArray(); List<Integer> leaders = new ArrayList<>(); int high = 0;
            for (int i : contenders) {
                int value = rng.nextInt(20) + 1;
                JsonObject r = new JsonObject(); r.addProperty("name", names.get(i)); r.addProperty("v", value); round.add(r);
                if (value > high) { high = value; leaders.clear(); }
                if (value == high) leaders.add(i);
            }
            rounds.add(round); contenders = leaders;
        }
        JsonObject result = new JsonObject(); result.add("rounds", rounds);
        result.addProperty("winner", names.get(contenders.get(0))); result.addProperty("index", contenders.get(0));
        return result;
    }
    static class CoinRandom extends java.util.Random {
        volatile int force = -1;
        @Override public int nextInt(int bound) {
            if ((force >= 0 || (MULTI && START_ROLL == null)) && HM != null && HM.getGame() != null
                    && bound == HM.getGame().getPlayers().size()) for (StackTraceElement f : Thread.currentThread().getStackTrace())
                if ("determineFirstTurnPlayer".equals(f.getMethodName())) {
                    if (force >= 0 && force < bound) { int r = force; force = -1; return r; }
                    List<String> names = new ArrayList<>();
                    for (forge.game.player.Player p : HM.getGame().getPlayers()) names.add(p.getName());
                    // Separate RNG avoids re-entering this hook for each d20.
                    START_ROLL = startingRoll(names, new java.util.Random(super.nextLong()));
                    return START_ROLL.get("index").getAsInt();
                }
            return super.nextInt(bound);
        }
    }
    static void send(JsonObject o) {
        synchronized (GrimorioNet.class) {
            if (CHOOSER != null && o.has("msg") && o.get("msg").isJsonPrimitive()) {
                String m = o.get("msg").getAsString();
                if (m.contains("won the coin toss")) o.addProperty("msg", m.replace("have won the coin toss", "lost the last game").replace("has won the coin toss", "lost the last game"));
            }
            if (MULTI && CHOOSER == null && o.has("msg") && o.get("msg").isJsonPrimitive())
                o.addProperty("msg", o.get("msg").getAsString().replace("won the coin toss", "won the starting roll"));
            if (o.has("t") && ("msg".equals(o.get("t").getAsString()) || "flash".equals(o.get("t").getAsString()))) o.addProperty("n", ++logN);
            System.out.println("@@GN " + G.toJson(o));
            System.out.flush();
        }
    }

    static HostedMatch HM;  // o jogo a sério (não só as vistas): para saber que cartas se podem jogar agora
    // mesa estrita (6.º argumento «pvp»): dois humanos, um Bridge por lugar («a», «b»); as linhas levam "s" = o lugar e os
    // comandos chegam com "seat"; null = contra a IA do Forge (um Bridge só, sem lugar)
    static Map<String, Bridge> PVP = null;
    static final java.util.concurrent.atomic.AtomicBoolean END_SENT = new java.util.concurrent.atomic.AtomicBoolean(false);
    static boolean MULTI = false;  // 3+ jogadores (Commander em mesa, todos contra todos): pára menos vezes nos turnos dos outros
    // quem saiu do jogo, pela ordem (nome -> turno): os lugares no fim (o último a sair fica em 2.º)
    static final Map<String, Integer> LOST = Collections.synchronizedMap(new LinkedHashMap<>());

    // Commander: os comandantes da secção [Commander] e 40 de vida (RegisteredPlayer.forCommander); sem comandante no
    // deck joga como os outros, também com 40
    static RegisteredPlayer reg(Deck d, boolean cmd) {
        if (!cmd) return new RegisteredPlayer(d);
        if (d.getCommanders() != null && !d.getCommanders().isEmpty()) return RegisteredPlayer.forCommander(d);
        RegisteredPlayer r = new RegisteredPlayer(d); r.setStartingLife(40); return r;
    }

    public static void main(String[] a) throws Exception {
        if (System.getProperty("java.awt.headless") == null) System.setProperty("java.awt.headless", "true");
        Thread.setDefaultUncaughtExceptionHandler((t, ex) -> { System.err.println("Uncaught exception in thread " + t.getName() + ":"); ex.printStackTrace(); });
        System.setProperty("java.util.Arrays.useLegacyMergeSort", "true");
        GuiBase.setInterface(new GuiDesktop());
        FModel.initialize(null, null);
        // sem placa de som no contentor: som e música desligados (senão enchem o registo de erros)
        FModel.getPreferences().setPref(forge.localinstance.properties.ForgePreferences.FPref.UI_ENABLE_SOUNDS, false);
        FModel.getPreferences().setPref(forge.localinstance.properties.ForgePreferences.FPref.UI_ENABLE_MUSIC, false);
        // procurar na biblioteca, scry, vigiar…: com isto ligado (o padrão do desktop) o Forge mostra a zona numa janela e
        // espera um clique lá; desligado pergunta por listas (getChoices/many/order), que o browser mostra como escolhas
        FModel.getPreferences().setPref(forge.localinstance.properties.ForgePreferences.FPref.UI_SELECT_FROM_CARD_DISPLAYS, false);
        Deck dh = DeckSerializer.fromFile(new File(a[0])), da = DeckSerializer.fromFile(new File(a[1]));
        boolean pvp = a.length > 5 && "pvp".equals(a[5]);
        if (a.length > 6 && a[6].length() == 1 && "abcd".contains(a[6])) {  // série: quem perdeu o jogo anterior escolhe
            CHOOSER = a[6];
            CoinRandom cr = new CoinRandom(); cr.force = "abcd".indexOf(a[6]);
            forge.util.MyRandom.setRandom(cr);
        }
        // 3+ jogadores: 8.º argumento o modo, palavras separadas por vírgulas («ffa» todos contra todos, «2hg» Two-Headed
        // Giant: a+b contra c+d, «cmd» Commander: zona de comando, imposto, 21 de dano de comandante, 40 de vida); do 9.º em
        // diante os lugares c, d, e, f como «caminho.dck|nome» (mesa estrita: pessoas) ou «caminho.dck|nome|perfil» (contra a
        // IA: mais bots, cada um com o seu perfil)
        Set<String> mode = new HashSet<>(Arrays.asList((a.length > 7 ? a[7] : "-").split(",")));
        boolean cmd = mode.contains("cmd");
        List<String[]> extra = new ArrayList<>();
        for (int k = 8; k < a.length && k < 12; k++) { String[] x = a[k].split("\\|", 3); if (x.length >= 2) extra.add(x); }
        LobbyPlayer human = GamePlayerUtil.getGuiPlayer();
        human.setName(a.length > 2 ? a[2] : "Tu");
        LobbyPlayer other = pvp ? new forge.player.LobbyPlayerHuman(a.length > 4 ? a[4] : "Jogador 2", 0, 0)  // a outra pessoa
            : GrimorioSim.withBrain((forge.ai.LobbyPlayerAi) GamePlayerUtil.createAiPlayer(a.length > 4 ? a[4] : "Forge", a.length > 3 ? a[3] : "Default"), java.util.EnumSet.noneOf(forge.ai.AIOption.class));  // com as correções do Brain (ataques em multijogador…)  // nome (o deck dele), perfil
        RegisteredPlayer rh = reg(dh, cmd), ra = reg(da, cmd);
        List<RegisteredPlayer> players = new ArrayList<>();
        players.add(rh.setPlayer(human));
        players.add(ra.setPlayer(other));
        List<RegisteredPlayer> more = new ArrayList<>();
        for (String[] x : extra) {
            RegisteredPlayer r = reg(DeckSerializer.fromFile(new File(x[0])), cmd);
            players.add(r.setPlayer(pvp ? new forge.player.LobbyPlayerHuman(x[1], 0, 0) : GrimorioSim.withBrain((forge.ai.LobbyPlayerAi) GamePlayerUtil.createAiPlayer(x[1], x.length > 2 ? x[2] : (a.length > 3 ? a[3] : "Default")), java.util.EnumSet.noneOf(forge.ai.AIOption.class))));
            more.add(r);
        }
        Integer life = Integer.getInteger("grimorio.life");  // torneio casual com a vida inicial escolhida
        if (life != null) for (RegisteredPlayer r : players) r.setStartingLife(life);
        boolean giant = pvp && mode.contains("2hg") && players.size() == 4;
        if (giant) for (int k = 0; k < 4; k++) { players.get(k).setTeamNumber(k < 2 ? 1 : 2); players.get(k).setStartingLife(30); }  // 2HG: a+b contra c+d, 30 de vida
        MULTI = players.size() > 2;
        if (MULTI && CHOOSER == null) forge.util.MyRandom.setRandom(new CoinRandom());
        GameType gt = cmd ? GameType.Commander : GameType.Constructed;
        Set<GameType> vars = cmd ? EnumSet.of(GameType.Commander) : EnumSet.noneOf(GameType.class);
        Bridge gui = new Bridge(pvp ? "a" : null);
        if (pvp) {
            PVP = new HashMap<>(); PVP.put("a", gui); PVP.put("b", new Bridge("b")); gui.pname = human.getName(); PVP.get("b").pname = other.getName();
            for (int k = 0; k < more.size(); k++) { Bridge b = new Bridge(String.valueOf("cdef".charAt(k))); b.pname = extra.get(k)[1]; PVP.put(b.seat, b); }
        }
        Thread in = new Thread(() -> gui.readCommands(), "grimorio-in");  // um só leitor: na mesa estrita encaminha pelo «seat»
        in.setDaemon(true);
        in.start();
        HostedMatch hm = new HostedMatch();  // sem o GuiDesktop.hostMatch (precisa da janela Swing)
        HM = hm;
        if (pvp) {
            Map<RegisteredPlayer, IGuiGame> guis = new HashMap<>();
            guis.put(rh, PVP.get("a")); guis.put(ra, PVP.get("b"));
            for (int k = 0; k < more.size(); k++) guis.put(more.get(k), PVP.get(String.valueOf("cdef".charAt(k))));
            hm.startMatch(gt, vars, players, guis);
            if (giant) {  // 2HG: vida e veneno da equipa, perdem juntos, a equipa que começa não compra (GrimorioSim.Giant)
                Thread gt2 = new Thread(() -> {
                    for (int k = 0; k < 200 && HM.getGame() == null; k++) try { Thread.sleep(50); } catch (InterruptedException e) { return; }
                    if (HM.getGame() != null) HM.getGame().subscribeToEvents(new GrimorioSim.Giant(HM.getGame()));
                }, "grimorio-2hg");
                gt2.setDaemon(true); gt2.start();
            }
        } else hm.startMatch(gt, vars, players, rh, gui);
        // o jogo corre noutras threads; esta espera pelo fim (o Bridge sai do processo em finishGame/afterGameEnd)
        while (true) Thread.sleep(1000);
    }

    // ---------- o «ecrã» do humano ----------
    static class Bridge extends AbstractGuiGame {
        final Map<Integer, CompletableFuture<JsonElement>> asks = new ConcurrentHashMap<>();
        int askSeq = 0;
        volatile boolean dirty = true;
        volatile JsonObject lastPrompt = new JsonObject();
        final Set<Integer> selectable = ConcurrentHashMap.newKeySet();
        final Set<Integer> hlCards = ConcurrentHashMap.newKeySet();
        final Set<Integer> hlPlayers = ConcurrentHashMap.newKeySet();

        final String seat;  // mesa estrita: «a» ou «b»; null contra a IA
        String pname;  // mesa estrita: o nome do jogador deste lugar (para desistir pelo jogador certo)
        // tudo o que este ecrã manda leva o lugar (na mesa estrita): o playnet.py separa por lugar
        void send(JsonObject o) { if (seat != null) o.addProperty("s", seat); GrimorioNet.send(o); }
        // mesa estrita: este lugar está à espera do outro (o Forge não lhe pede nada agora)
        boolean waitingForOther() {
            try {
                Object c = getGameController();
                if (c instanceof forge.player.PlayerControllerHuman) return ((forge.player.PlayerControllerHuman) c).getInputQueue().getInput() == null && asks.isEmpty();
            } catch (Throwable e) { }
            return false;
        }

        Bridge(String seat) {
            this.seat = seat;
            ScheduledExecutorService ex = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "grimorio-state"); t.setDaemon(true); return t; });
            // também sem «dirty»: no fim do jogo o Forge corre as conquistas na EDT e rebenta sem a imagem do troféu
            // (IMG_COMMON_TROPHY, não há skin sem janela) antes de chamar o finishGame; o fim sai daqui pelo estado
            ex.scheduleAtFixedRate(() -> { try { GameView gv = getGameView(); if (dirty || (!ended && gv != null && gv.isGameOver())) { dirty = false; sendState(); } } catch (Exception e) { e.printStackTrace(); } }, 300, 150, TimeUnit.MILLISECONDS);
            ex.scheduleAtFixedRate(() -> { try { watchdog(); } catch (Exception e) { e.printStackTrace(); } }, 5, 3, TimeUnit.SECONDS);
        }

        // A thread do jogo do Forge pode morrer a meio (uma exceção dentro do motor: «Report a crash») e o processo fica vivo
        // sem jogo: a mesa ficava em «o adversário está a pensar» e só restava desistir. Se nenhuma thread está dentro do
        // Match.startGame (o jogo inteiro corre lá dentro) em 3 verificações seguidas, com o jogo por acabar: avisa e sai
        // sem vencedor (o torneio põe a partida outra vez à espera).
        int deadTicks = 0;
        boolean gameAlive() {
            for (StackTraceElement[] st : Thread.getAllStackTraces().values())
                for (StackTraceElement f : st)
                    if ("forge.game.Match".equals(f.getClassName()) && "startGame".equals(f.getMethodName())) return true;
            return false;
        }
        void watchdog() {
            forge.game.Game g = HM == null ? null : HM.getGame();
            if (g == null || g.isGameOver() || ended) { deadTicks = 0; return; }
            try {  // mesa de 3+: quem já saiu (desistiu no próprio turno) ainda tinha um pedido aberto e o jogo dos outros ficava
                // parado à espera dele; passa-o (OK) para os outros continuarem
                PlayerView me = getCurrentPlayer();
                Object c = getGameController();
                if (me != null && me.getHasLost() && c instanceof forge.player.PlayerControllerHuman h && h.getInputQueue().getInput() != null && asks.isEmpty()) cmds.submit(() -> { try { ctl().selectButtonOk(); } catch (Exception e) { System.err.println("saiu: " + e); } });
            } catch (Exception e) { System.err.println("saiu: " + e); }
            deadTicks = gameAlive() ? 0 : deadTicks + 1;
            if (deadTicks < 3) return;
            System.err.println("watchdog: a thread do jogo do Forge morreu; o jogo acaba sem vencedor");
            JsonObject o = new JsonObject(); o.addProperty("t", "crash"); send(o);
            System.exit(3);
        }

        IGameController ctl() { return getGameController(); }

        void command(JsonObject c, String line) {
            busy.incrementAndGet();
            calc.lock(); calc.unlock();  // um cálculo das jogáveis a meio acaba antes de o clique soltar o jogo
            try {
                String k = c.get("c").getAsString();
                switch (k) {
                    case "ok": ctl().selectButtonOk(); break;
                    case "cancel": ctl().selectButtonCancel(); break;
                    case "card": {  // «ab»: a habilidade escolhida no browser (lealdade de um planeswalker) — o getAbilityToPlay usa-a sem perguntar
                        CardView cv = findCard(c.get("id").getAsInt());
                        wantAb = c.has("ab") ? c.get("ab").getAsString() : null;
                        try { if (cv != null) ctl().selectCard(cv, null, null); } finally { wantAb = null; }
                        break;
                    }
                    case "player": {
                        GameView gv = getGameView();
                        int pi = c.get("i").getAsInt();
                        if (gv != null && pi >= 0 && pi < gv.getPlayers().size()) {
                            PlayerView pv = gv.getPlayers().get(pi);
                            if (handlePlayerPay(pv)) break;
                            ctl().selectPlayer(pv, null);
                        }
                        break;
                    }
                    case "mana": { int mc = "WUBRGC".indexOf(c.get("color").getAsString()); if (mc >= 0) ctl().useMana(forge.card.MagicColor.WUBRGC[mc]); break; }
                    case "phy": { handlePhyCommand(c); break; }
                    case "alpha": ctl().alphaStrike(); break;
                    case "undo": ctl().undoLastAction(); break;
                    case "concede": {  // mesa estrita: desiste o jogador deste lugar (pelo nome); antes do jogo começar (moeda) o
                        // controlador do ecrã ainda não é o dele e a desistência ia para o outro
                        forge.game.Game g = HM == null ? null : HM.getGame();
                        forge.game.player.Player me = null;
                        if (seat != null && g != null && pname != null) for (forge.game.player.Player x : g.getPlayers()) if (pname.equals(x.getName())) me = x;
                        if (me != null) { me.concede(); g.getAction().checkGameOverCondition(); dirty = true; }
                        else ctl().concede();
                        break;
                    }
                    case "state": dirty = true; send(lastPrompt); break;
                    default: break;
                }
            } catch (Exception e) {
                System.err.println("comando inválido: " + line);
                e.printStackTrace();
            } finally {
                busy.decrementAndGet();
                try { syncAndBuildPhyJson(); } catch (Exception e) { }
                // os estados mandados durante o clique levaram as jogáveis de antes (busy): virar um terreno para mana
                // deixava a criatura que agora dá para pagar sem brilho até à próxima mudança; o estado volta a ir, já certo
                dirty = true;
            }
        }

        // --- comandos do browser ---
        // As respostas (answer) tratam-se aqui mesmo; o resto corre numa thread própria, por ordem. Um clique pode ficar à
        // espera de uma escolha dentro do próprio selectCard (getAbilityToPlay: jogar o terreno ou ciclar, Shattered
        // Landscape); se corresse nesta thread, ninguém lia a resposta e o jogo congelava.
        final ExecutorService cmds = Executors.newSingleThreadExecutor(r -> { Thread t = new Thread(r, "grimorio-cmd"); t.setDaemon(true); return t; });
        void readCommands() {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
                for (String line; (line = r.readLine()) != null; ) {
                    line = line.trim();
                    if (line.isEmpty()) continue;
                    final String ln = line;
                    try {
                        JsonObject c = JsonParser.parseString(line).getAsJsonObject();
                        Bridge b = PVP != null && c.has("seat") ? PVP.get(c.get("seat").getAsString()) : this;
                        if (b == null) continue;
                        if ("answer".equals(c.get("c").getAsString())) {
                            CompletableFuture<JsonElement> f = b.asks.remove(c.get("id").getAsInt());
                            if (f != null) f.complete(c.get("v"));
                            continue;
                        }
                        if ("concede".equals(c.get("c").getAsString()) && !b.asks.isEmpty()) {  // a desistir a meio de uma escolha: solta-a
                            b.cmds.submit(() -> b.command(c, ln));
                            for (CompletableFuture<JsonElement> f : b.asks.values()) f.complete(JsonNull.INSTANCE);
                            b.asks.clear();
                            continue;
                        }
                        b.cmds.submit(() -> b.command(c, ln));
                    } catch (Exception e) {
                        System.err.println("comando inválido: " + line);
                        e.printStackTrace();
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
            System.exit(0);  // o browser/servidor fechou a ligação: acaba o jogo
        }

        CardView findCard(int id) {
            GameView gv = getGameView();
            if (gv == null) return null;
            for (PlayerView p : gv.getPlayers()) {
                for (ZoneType z : new ZoneType[]{ZoneType.Hand, ZoneType.Battlefield, ZoneType.Graveyard, ZoneType.Exile, ZoneType.Command, ZoneType.Library}) {
                    FCollectionView<CardView> cs = zone(p, z);
                    if (cs != null) for (CardView cv : cs) if (cv.getId() == id) return cv;
                }
            }
            for (StackItemView si : gv.getStack()) if (si.getSourceCard() != null && si.getSourceCard().getId() == id) return si.getSourceCard();
            return null;
        }

        static FCollectionView<CardView> zone(PlayerView p, ZoneType z) {
            switch (z) {
                case Hand: return p.getHand();
                case Battlefield: return p.getBattlefield();
                case Graveyard: return p.getGraveyard();
                case Exile: return p.getExile();
                case Command: return p.getCommand();
                case Library: return p.getLibrary();
                default: return null;
            }
        }

        // --- estado do jogo em JSON ---
        JsonObject card(CardView c, boolean hidden) {
            JsonObject o = new JsonObject();
            o.addProperty("id", c.getId());
            if (hidden) { o.addProperty("hidden", true); return o; }
            CardView.CardStateView s = c.getCurrentState();
            forge.game.card.Card rc = real.get(c.getId());  // a carta do jogo (só as do campo): o que a vista não diz
            if (c.isFaceDown() && !mayView(c)) o.addProperty("hidden", true);  // morph/manifest/disfarce do adversário: sem nome, mas à vista (virada, 2/2, marcadores)
            else if (c.isFaceDown()) {  // a tua virada para baixo: o nome verdadeiro (só tu o vês)
                String n = rc != null ? rc.getState(forge.card.CardStateName.Original).getName() : c.getAlternateState() != null ? c.getAlternateState().getName() : s.getName();
                o.addProperty("name", n);
            } else { o.addProperty("name", s.getName()); o.addProperty("set", s.getSetCode()); }
            if (c.isTapped()) o.addProperty("tapped", true);
            if (c.isSick() && s.isCreature()) o.addProperty("sick", true);
            if (s.isCreature()) { JsonArray pt = new JsonArray(); pt.add(s.getPower()); pt.add(s.getToughness()); o.add("pt", pt); }
            if (s.isLand()) o.addProperty("land", true);
            if (s.isCreature()) o.addProperty("creature", true);
            if (s.isPlaneswalker()) o.addProperty("loyalty", s.getLoyalty());
            try { if (c.getProtectingPlayer() != null) o.addProperty("prot", c.getProtectingPlayer().getName()); } catch (Exception e) { System.err.println("prot: " + e); }  // batalha: quem a protege
            if (s.isPlaneswalker() && rc != null && rc.getController() != null && rc.getController().getController() instanceof forge.player.PlayerControllerHuman) {
                try {  // as habilidades de lealdade (custo + texto) e quais dá para ativar agora: o browser mostra-as e ativa a escolhida
                    JsonArray ab = new JsonArray(); Set<String> ok = pwOk.getOrDefault(c.getId(), Set.of());
                    for (forge.game.spellability.SpellAbility sa : new ArrayList<>(rc.getSpellAbilities())) if (sa.isPwAbility()) {
                        JsonObject x = new JsonObject(); x.addProperty("d", sa.getDescription()); if (ok.contains(sa.getDescription())) x.addProperty("ok", true); ab.add(x);
                    }
                    o.add("pw", ab);
                } catch (Exception e) { System.err.println("pw: " + e); }
            }
            if (c.getDamage() > 0) o.addProperty("dmg", c.getDamage());
            if (c.isToken()) {
                o.addProperty("token", true);
                // as cores da ficha (WUBRG): o browser escolhe a imagem certa entre as homónimas (Cat 1/1 verde ≠ branco)
                forge.card.ColorSet cs = s.getColors();
                if (cs != null) o.addProperty("col", (cs.hasWhite() ? "W" : "") + (cs.hasBlue() ? "U" : "") + (cs.hasBlack() ? "B" : "") + (cs.hasRed() ? "R" : "") + (cs.hasGreen() ? "G" : ""));
            }
            if (c.isFaceDown()) o.addProperty("faceDown", true);
            String stn = s.getState().toString();  // a outra face à vista: transformada, flip (Kamigawa), MDFC jogada por trás, fundida
            if (c.isFlipped() || stn.equals("Transformed") || stn.equals("Flipped") || stn.equals("Modal") || stn.equals("Meld")) o.addProperty("flipped", true);
            if (rc != null && rc.isInZone(ZoneType.Exile)) {
                // no exílio e ainda se pode lançar: plot, warp, foretell; «may» = um efeito deixa (airbend, aventura, impulso…)
                try { String w = exileWay(rc); if (w != null) o.addProperty("exw", w); } catch (Exception e) { System.err.println("exw: " + e); }
            } else if (rc != null) {
                try {
                    // exhaust/power-up já usada (só uma vez por jogo) e o que sai no fim do turno (mobilize, unearth, warp, dash…)
                    int ex = 0;
                    for (forge.game.spellability.SpellAbility sa : new ArrayList<>(rc.getSpellAbilities())) if ((sa.isExhaust() || sa.isPowerUp()) && sa.getActivationsThisGame() > 0) ex++;
                    if (ex > 0) o.addProperty("exh", ex);
                    if (rc.hasSVar("EndOfTurnLeavePlay")) o.addProperty("eot", true);
                    if (rc.isPhasedOut()) o.addProperty("phased", true);
                    if (rc.isGoaded()) o.addProperty("goad", true);
                    if (rc.getCopiedPermanent() != null || c.isCloned()) o.addProperty("copy", true);
                    if (rc.getMergedCards() != null && rc.getMergedCards().size() > 1) { JsonArray m = new JsonArray(); for (forge.game.card.Card x : rc.getMergedCards()) m.add(x.getName()); o.add("merged", m); }
                    // Salas (portas abertas), Classes (nível), Casos (resolvido), portador do Anel, suspeita
                    if (rc.isRoom()) { JsonArray d = new JsonArray(); for (String x : rc.getUnlockedRoomNames()) d.add(x); o.add("doors", d); }
                    if (rc.getType().hasSubtype("Class")) o.addProperty("lvl", rc.getClassLevel());
                    if (rc.isSolved()) o.addProperty("solved", true);
                    if (rc.isRingBearer()) o.addProperty("ringb", true);
                    if (rc.isSuspected()) o.addProperty("suspect", true);
                } catch (Exception e) { System.err.println("card: " + e); }
            }
            if (c.getAttachedTo() != null) o.addProperty("attachedTo", c.getAttachedTo().getId());
            if (c.getController() != null) o.addProperty("ctrl", c.getController().getId());
            com.google.common.collect.Multiset<CounterType> ct = c.getCounters();
            if (ct != null && !ct.isEmpty()) {
                JsonObject co = new JsonObject();
                for (CounterType t : ct.elementSet()) co.addProperty(t.getName(), ct.count(t));
                o.add("counters", co);
            }
            if (selectable.contains(c.getId())) o.addProperty("sel", true);
            if (hlCards.contains(c.getId()) || isHighlighted(c)) o.addProperty("picked", true);  // já escolhida nesta escolha (descartar 2, sacrificar…): o motor marca-a no ecrã
            if (playable.contains(c.getId())) o.addProperty("play", true);
            return o;
        }

        static String exileWay(forge.game.card.Card c) {
            return c.isPlotted() ? "plot" : c.isWarped() ? "warp" : c.isForetold() ? "foretell" : c.hasSuspend() ? "suspend" : !c.getMayPlay().isEmpty() ? "may" : null;
        }

        // zona de comando: emblemas e masmorras (com a sala atual); os efeitos internos do Forge (monarca, iniciativa…) ficam de fora
        JsonArray command(PlayerView p) {
            JsonArray a = new JsonArray();
            if (p.getCommand() != null) for (CardView c : p.getCommand()) {
                String room = c.getCurrentRoom();
                if (room != null && room.isEmpty()) room = null;  // o Forge 2.0.15 dá "" a tudo: sem isto entravam os efeitos internos (The Initiative, Start Your Engines!)
                if (!c.isEmblem() && room == null && !c.isCommander()) continue;
                JsonObject o = new JsonObject();
                o.addProperty("id", c.getId());
                o.addProperty("name", c.getCurrentState().getName());
                if (c.isEmblem()) { o.addProperty("emblem", true); try { o.addProperty("text", c.getText()); } catch (Exception e) { /* sem texto */ } }
                if (room != null) o.addProperty("room", room);
                if (playable.contains(c.getId())) o.addProperty("play", true);  // o comandante: dá para o lançar agora (com o imposto)
                if (selectable.contains(c.getId())) o.addProperty("sel", true);
                a.add(o);
            }
            return a;
        }

        JsonArray cards(Iterable<CardView> cs, boolean hidden) {
            JsonArray a = new JsonArray();
            if (cs != null) for (CardView c : cs) a.add(card(c, hidden));
            return a;
        }

        // cartas que o humano pode jogar já, com mana para as pagar (mão, cemitério com flashback, exílio, comando).
        // Só com a prioridade do humano: aí a thread do jogo está parada à espera dele e o estado não muda a meio.
        Set<Integer> playable = new HashSet<>();
        volatile boolean pfail;  // o cálculo falhou: a mesa não bloqueia (o Forge decide)
        // O cálculo lê cartas que o Forge também mexe (getAllPossibleAbilities refaz as caches de palavras-chave): fora da
        // thread do jogo só é seguro com ela parada à espera da prioridade do humano (InputPassPriority na fila). Antes
        // corria a qualquer altura e, a meio da pilha, partiu a TreeMap das palavras-chave e matou a thread do jogo
        // («o adversário está a pensar» para sempre). Um clique que chega a meio espera que o cálculo acabe (calc).
        final java.util.concurrent.locks.ReentrantLock calc = new java.util.concurrent.locks.ReentrantLock();
        final java.util.concurrent.atomic.AtomicInteger busy = new java.util.concurrent.atomic.AtomicInteger();
        Set<Integer> playableNow() {
            if (!calc.tryLock()) return playable;
            try {
                if (busy.get() > 0) return playable;  // um clique está a soltar o jogo: fica o que havia
                pfail = false;
                return playableOnce();
            } catch (Exception e) {
                System.err.println("playable: " + e);
                pfail = true;
                return playable;
            } finally {
                calc.unlock();
            }
        }
        static boolean waiting(forge.game.player.Player me) {
            return me.getController() instanceof forge.player.PlayerControllerHuman h
                    && h.getInputQueue().getInput() instanceof forge.gamemodes.match.input.InputPassPriority;
        }
        volatile String wantAb;
        Map<Integer, Set<String>> pwOk = new HashMap<>();  // planeswalker meu -> descrições das habilidades de lealdade que dá para ativar agora
        static final java.lang.reflect.Field F_IPM_COST, F_IPM_LIFE, F_IPM_PLAYER, F_IPM_SA, F_IPM_EFFECT;
        static final java.lang.reflect.Method M_IPM_INVAL, M_IPM_FINISHED;
        static {
            try {
                Class<?> c = forge.gamemodes.match.input.InputPayMana.class;
                F_IPM_COST = c.getDeclaredField("manaCost"); F_IPM_COST.setAccessible(true);
                F_IPM_LIFE = c.getDeclaredField("phyLifeToLose"); F_IPM_LIFE.setAccessible(true);
                F_IPM_PLAYER = c.getDeclaredField("player"); F_IPM_PLAYER.setAccessible(true);
                F_IPM_SA = c.getDeclaredField("saPaidFor"); F_IPM_SA.setAccessible(true);
                F_IPM_EFFECT = c.getDeclaredField("effect"); F_IPM_EFFECT.setAccessible(true);
                M_IPM_INVAL = c.getDeclaredMethod("invalidateAutoPayManaSources"); M_IPM_INVAL.setAccessible(true);
                M_IPM_FINISHED = forge.gamemodes.match.input.InputBase.class.getDeclaredMethod("isFinished"); M_IPM_FINISHED.setAccessible(true);
            } catch (Exception e) { throw new ExceptionInInitializerError(e); }
        }

        static class PhySym {
            final forge.card.mana.ManaCostShard shard;
            String mode = "mana";  // "mana" | "life" | "paid_mana"
            PhySym(forge.card.mana.ManaCostShard shard) { this.shard = shard; }
        }
        final Object payLock = new Object();
        forge.gamemodes.match.input.InputPayMana curPayInput = null;
        forge.game.spellability.SpellAbility curPaySa = null;
        final List<PhySym> phySyms = new ArrayList<>();

        forge.gamemodes.match.input.Input activeInput() {
            Object c = getGameController();
            return (c instanceof forge.player.PlayerControllerHuman h) ? h.getInputQueue().getInput() : null;
        }
        static forge.game.mana.ManaCostBeingPaid ipmCost(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return (forge.game.mana.ManaCostBeingPaid) F_IPM_COST.get(ipm); } catch (Exception e) { return null; }
        }
        static int ipmLife(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return F_IPM_LIFE.getInt(ipm); } catch (Exception e) { return 0; }
        }
        static void setIpmLife(forge.gamemodes.match.input.InputPayMana ipm, int v) {
            try { F_IPM_LIFE.setInt(ipm, v); } catch (Exception e) { /* ignore */ }
        }
        static forge.game.player.Player ipmPlayer(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return (forge.game.player.Player) F_IPM_PLAYER.get(ipm); } catch (Exception e) { return null; }
        }
        static forge.game.spellability.SpellAbility ipmSa(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return (forge.game.spellability.SpellAbility) F_IPM_SA.get(ipm); } catch (Exception e) { return null; }
        }
        static boolean ipmEffect(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return F_IPM_EFFECT.getBoolean(ipm); } catch (Exception e) { return false; }
        }
        static void ipmInvalidate(forge.gamemodes.match.input.InputPayMana ipm) {
            try { M_IPM_INVAL.invoke(ipm); } catch (Exception e) { /* ignore */ }
        }
        static boolean ipmFinished(forge.gamemodes.match.input.InputPayMana ipm) {
            try { return (Boolean) M_IPM_FINISHED.invoke(ipm); } catch (Exception e) { return false; }
        }
        static void syncSpentPhyrexian(forge.game.spellability.SpellAbility sa, List<PhySym> syms) {
            if (sa == null) return;
            sa.setSpendPhyrexianMana(false);
            for (PhySym s : syms) if ("life".equals(s.mode)) sa.setSpendPhyrexianMana(true);
        }
        static forge.game.mana.Mana popPayingManaForShard(forge.game.spellability.SpellAbility sa, forge.card.mana.ManaCostShard shard) {
            if (sa == null) return null;
            List<forge.game.mana.Mana> pm = sa.getPayingMana();
            byte mask = shard.getColorMask();
            for (int i = pm.size() - 1; i >= 0; i--) if ((pm.get(i).getColor() & mask) != 0) return pm.remove(i);
            return pm.isEmpty() ? null : pm.remove(pm.size() - 1);
        }
        JsonObject syncAndBuildPhyJson() {
            synchronized (payLock) {
                forge.gamemodes.match.input.Input inp = activeInput();
                if (!(inp instanceof forge.gamemodes.match.input.InputPayMana ipm) || ipmFinished(ipm) || ipm.isPaid()) {
                    if (curPayInput != null) {
                        if (!curPayInput.isPaid() && curPaySa != null) curPaySa.setSpendPhyrexianMana(false);
                        curPayInput = null; curPaySa = null; phySyms.clear();
                    }
                    return null;
                }
                forge.game.mana.ManaCostBeingPaid mc = ipmCost(ipm);
                forge.game.player.Player pl = ipmPlayer(ipm);
                forge.game.spellability.SpellAbility sa = ipmSa(ipm);
                if (mc == null || pl == null || sa == null) return null;
                if (ipm != curPayInput) {
                    if (curPayInput != null && !curPayInput.isPaid() && curPaySa != null) curPaySa.setSpendPhyrexianMana(false);
                    curPayInput = ipm;
                    curPaySa = sa;
                    phySyms.clear();
                    if (ipmLife(ipm) == 0) sa.setSpendPhyrexianMana(false);
                    for (forge.card.mana.ManaCostShard sh : mc.getUnpaidShards()) {
                        if (sh.isPhyrexian()) phySyms.add(new PhySym(sh));
                    }
                } else {
                    // sincroniza «mana» vs «paid_mana» com o que o jogador pagou por terrenos/reserva
                    Set<forge.card.mana.ManaCostShard> seen = new HashSet<>();
                    for (PhySym s : phySyms) seen.add(s.shard);
                    for (forge.card.mana.ManaCostShard sh : seen) {
                        int u = mc.getUnpaidShards(sh);
                        int nMana = 0;
                        for (PhySym s : phySyms) if (s.shard == sh && "mana".equals(s.mode)) nMana++;
                        if (nMana > u) {
                            int diff = nMana - u;
                            for (int i = phySyms.size() - 1; i >= 0 && diff > 0; i--) {
                                PhySym s = phySyms.get(i);
                                if (s.shard == sh && "mana".equals(s.mode)) { s.mode = "paid_mana"; diff--; }
                            }
                        } else if (u > nMana) {
                            int diff = u - nMana;
                            for (PhySym s : phySyms) {
                                if (diff <= 0) break;
                                if (s.shard == sh && "paid_mana".equals(s.mode)) { s.mode = "mana"; diff--; }
                            }
                        }
                    }
                }
                int life = ipmLife(ipm);
                boolean canLife = pl.canPayLife(life + 2, ipmEffect(ipm), sa);
                boolean blackLife = pl.hasKeyword("PayLifeInsteadOf:B") && mc.hasAnyKind(4);
                if (phySyms.isEmpty() && life == 0 && !blackLife) return null;
                JsonObject phy = new JsonObject();
                phy.addProperty("life", life);
                phy.addProperty("canLife", canLife);
                if (blackLife) phy.addProperty("blackLife", true);
                JsonArray arr = new JsonArray();
                for (int i = 0; i < phySyms.size(); i++) {
                    PhySym s = phySyms.get(i);
                    JsonObject so = new JsonObject();
                    so.addProperty("i", i);
                    so.addProperty("s", s.shard.toString());
                    so.addProperty("c", s.shard.toString().replace("/P}", "}"));
                    so.addProperty("mode", s.mode);
                    arr.add(so);
                }
                phy.add("syms", arr);
                return phy;
            }
        }
        boolean handlePlayerPay(PlayerView pv) {
            synchronized (payLock) {
                if (syncAndBuildPhyJson() == null) return false;
                if (!(activeInput() instanceof forge.gamemodes.match.input.InputPayMana ipm)) return false;
                forge.game.player.Player pl = ipmPlayer(ipm);
                if (pl == null || pv == null || pl.getId() != pv.getId()) return false;
                if (phySyms.isEmpty()) return false;  // ex.: K'rrik (PayLifeInsteadOf:B) — segue para selectPlayer
                int idx = -1;
                for (int i = 0; i < phySyms.size(); i++) if ("mana".equals(phySyms.get(i).mode)) { idx = i; break; }
                if (idx < 0) {
                    if (pl.hasKeyword("PayLifeInsteadOf:B") && ipmCost(ipm) != null && ipmCost(ipm).hasAnyKind(4)) return false;
                    for (int i = 0; i < phySyms.size(); i++) if ("paid_mana".equals(phySyms.get(i).mode)) { idx = i; break; }
                }
                if (idx < 0) return true;
                applyPhyMode(ipm, idx, "life");
                return true;
            }
        }
        void handlePhyCommand(JsonObject c) {
            synchronized (payLock) {
                if (syncAndBuildPhyJson() == null) return;
                if (!(activeInput() instanceof forge.gamemodes.match.input.InputPayMana ipm)) return;
                int idx = c.has("i") ? c.get("i").getAsInt() : -1;
                if (idx < 0 || idx >= phySyms.size()) return;
                String cur = phySyms.get(idx).mode;
                String target = c.has("mode") ? c.get("mode").getAsString() : ("life".equals(cur) ? "mana" : "life");
                applyPhyMode(ipm, idx, target);
            }
        }
        void applyPhyMode(forge.gamemodes.match.input.InputPayMana ipm, int idx, String target) {
            forge.game.mana.ManaCostBeingPaid mc = ipmCost(ipm);
            forge.game.player.Player pl = ipmPlayer(ipm);
            forge.game.spellability.SpellAbility sa = ipmSa(ipm);
            if (mc == null || pl == null || sa == null) return;
            PhySym sym = phySyms.get(idx);
            int curLife = ipmLife(ipm);
            boolean eff = ipmEffect(ipm);
            if ("life".equals(target)) {
                if ("life".equals(sym.mode)) return;
                if (!pl.canPayLife(curLife + 2, eff, sa)) {
                    JsonObject fl = new JsonObject(); fl.addProperty("t", "msg"); fl.addProperty("title", "Não é possível pagar 2 de vida"); fl.addProperty("msg", "Vida insuficiente ou um efeito em jogo impede pagar vida."); send(fl);
                    return;
                }
                if ("mana".equals(sym.mode)) {
                    if (mc.getUnpaidShards(sym.shard) <= 0) return;
                    mc.decreaseShard(sym.shard, 1);
                } else if ("paid_mana".equals(sym.mode)) {
                    forge.game.mana.Mana refunded = popPayingManaForShard(sa, sym.shard);
                    if (refunded == null) return;
                    pl.getManaPool().addMana(refunded);
                }
                setIpmLife(ipm, curLife + 2);
                sym.mode = "life";
                syncSpentPhyrexian(sa, phySyms);
                ipmInvalidate(ipm);
                ipm.showMessage();
                dirty = true;
            } else if ("mana".equals(target)) {
                if ("mana".equals(sym.mode)) {
                    // se já há mana compatível na reserva, usa-a para pagar este símbolo
                    byte mask = sym.shard.getColorMask();
                    for (int k = 0; k < 5; k++) {
                        byte mcColor = forge.card.MagicColor.WUBRGC[k];
                        if ((mask & mcColor) != 0 && pl.getManaPool().getAmountOfColor(mcColor) > 0) {
                            ctl().useMana(mcColor);
                            dirty = true;
                            return;
                        }
                    }
                    return;
                }
                if ("life".equals(sym.mode)) {
                    mc.increaseShard(sym.shard, 1);
                    setIpmLife(ipm, Math.max(0, curLife - 2));
                    sym.mode = "mana";
                    syncSpentPhyrexian(sa, phySyms);
                    ipmInvalidate(ipm);
                    ipm.showMessage();
                    dirty = true;
                } else if ("paid_mana".equals(sym.mode)) {
                    forge.game.mana.Mana refunded = popPayingManaForShard(sa, sym.shard);
                    if (refunded == null) return;
                    pl.getManaPool().addMana(refunded);
                    mc.increaseShard(sym.shard, 1);
                    sym.mode = "mana";
                    ipmInvalidate(ipm);
                    ipm.showMessage();
                    dirty = true;
                }
            }
        }

        // jogabilidade real do humano: inclui pagamento exato a 2 de vida e combinações de mana + vida em custos phyrexianos
        static boolean canPayHuman(forge.game.spellability.SpellAbility sa, forge.game.player.Player me) {
            if (forge.ai.ComputerUtilMana.canPayManaCost(sa, me, 0, false)) return true;
            forge.game.cost.Cost cost = sa.getPayCosts();
            if (cost == null || !cost.hasManaCost()) return false;
            forge.game.cost.CostPartMana pm = cost.getCostMana();
            if (pm == null) return false;
            forge.card.mana.ManaCost mc = pm.getManaCostFor(sa);
            if (mc == null || !mc.hasPhyrexian()) return false;
            forge.game.mana.ManaCostBeingPaid mbp = new forge.game.mana.ManaCostBeingPaid(mc);
            forge.game.cost.CostAdjustment.adjust(mbp, sa, me, new forge.game.card.CardCollection(), true, false);
            if (!mbp.containsPhyrexianMana()) return false;
            List<forge.card.mana.ManaCostShard> phys = new ArrayList<>();
            for (forge.card.mana.ManaCostShard sh : mbp.getUnpaidShards()) if (sh.isPhyrexian()) phys.add(sh);
            int n = Math.min(phys.size(), 6);
            for (int k = 1; k <= n; k++) {
                if (!me.canPayLife(2 * k, false, sa)) break;
                for (int mask = 1; mask < (1 << n); mask++) {
                    if (Integer.bitCount(mask) != k) continue;
                    forge.game.mana.ManaCostBeingPaid copy = new forge.game.mana.ManaCostBeingPaid(mbp);
                    for (int i = 0; i < n; i++) if ((mask & (1 << i)) != 0) copy.decreaseShard(phys.get(i), 1);
                    if (forge.ai.ComputerUtilMana.canPayManaCost(copy, sa, me, false)) return true;
                }
            }
            if (phys.size() > 6) {
                forge.game.mana.ManaCostBeingPaid copy = new forge.game.mana.ManaCostBeingPaid(mbp);
                int paid = 0;
                for (forge.card.mana.ManaCostShard sh : phys) {
                    if (!me.canPayLife(paid + 2, false, sa)) break;
                    copy.decreaseShard(sh, 1);
                    paid += 2;
                    if (forge.ai.ComputerUtilMana.canPayManaCost(copy, sa, me, false)) return true;
                }
            }
            return false;
        }
        Set<Integer> playableOnce() {
            pwOk = new HashMap<>();
            Set<Integer> out = new HashSet<>();
            forge.game.Game g = HM == null ? null : HM.getGame();
            PlayerView pv = getCurrentPlayer();
            if (g == null || pv == null) return out;
            forge.game.player.Player me = null;
            for (forge.game.player.Player p : new ArrayList<>(g.getPlayers())) if (p.getId() == pv.getId()) me = p;
            if (me == null) return out;
            // a prioridade do jogo (a da vista do jogador atualiza-se depois do pedido e chegava tarde)
            if (g.getPhaseHandler().getPriorityPlayer() != me) return out;
            if (!waiting(me)) return out;  // o jogo não está parado à espera da minha prioridade
            forge.game.card.CardCollectionView lib = me.getCardsIn(ZoneType.Library);
            for (ZoneType z : new ZoneType[]{ZoneType.Hand, ZoneType.Graveyard, ZoneType.Exile, ZoneType.Command, ZoneType.Library})
                for (forge.game.card.Card c : z == ZoneType.Library ? (lib.isEmpty() ? List.<forge.game.card.Card>of() : List.of(lib.iterator().next())) : new ArrayList<>(me.getCardsIn(z)))  // da biblioteca, só o topo
                    for (forge.game.spellability.SpellAbility sa : new ArrayList<>(c.getAllPossibleAbilities(me, true))) {
                        if (sa.isManaAbility()) continue;
                        if (sa.isLandAbility() || canPayHuman(sa, me)) { out.add(c.getId()); break; }
                    }
            for (forge.game.card.Card c : new ArrayList<>(me.getCardsIn(ZoneType.Battlefield)))  // planeswalkers: brilham com uma habilidade de lealdade por usar
                if (c.isPlaneswalker()) for (forge.game.spellability.SpellAbility sa : new ArrayList<>(c.getAllPossibleAbilities(me, true)))
                    if (sa.isPwAbility() && canPayHuman(sa, me)) { out.add(c.getId()); pwOk.computeIfAbsent(c.getId(), k -> new HashSet<>()).add(sa.getDescription()); }
            return out;
        }

        Map<Integer, forge.game.card.Card> real = new HashMap<>();  // id -> carta do jogo, no campo (fora de fase incluídas)

        void sendState() {
            GameView gv = getGameView();
            if (gv == null) return;
            playable = playableNow();
            forge.game.Game game = HM == null ? null : HM.getGame();
            Map<Integer, forge.game.card.Card> rm = new HashMap<>();
            try { if (game != null) for (ZoneType z : new ZoneType[]{ZoneType.Battlefield, ZoneType.Exile}) for (forge.game.card.Card x : game.getCardsIncludePhasingIn(z)) rm.put(x.getId(), x); } catch (Exception e) { System.err.println("real: " + e); }
            real = rm;
            JsonObject o = new JsonObject();
            o.addProperty("t", "state");
            if (pfail) o.addProperty("pfail", true);
            o.addProperty("turn", gv.getTurn());
            if (START_ROLL != null) o.add("startRoll", START_ROLL);
            if (seat != null) o.addProperty("waitme", waitingForOther());
            if (gv.getPhase() != null) o.addProperty("phase", gv.getPhase().name());
            if (gv.getPlayerTurn() != null) o.addProperty("active", gv.getPlayerTurn().getId());
            JsonArray ps = new JsonArray();
            PlayerView me = getCurrentPlayer();
            Set<Integer> selPlayers = new HashSet<>();
            try {
                Object ctlObj = getGameController();
                if (ctlObj instanceof forge.player.PlayerControllerHuman h && h.getInputQueue().getInput() instanceof forge.gamemodes.match.input.InputSelectEntitiesFromList<?> el) {
                    for (forge.game.GameEntity ge : el.getValidChoices()) {
                        if (ge instanceof forge.game.player.Player gp) selPlayers.add(gp.getId());
                        else if (ge instanceof forge.game.card.Card gc) selectable.add(gc.getId());
                    }
                }
            } catch (Exception e) { System.err.println("selPlayers: " + e); }
            JsonObject phy = null;
            try { phy = syncAndBuildPhyJson(); } catch (Exception e) { System.err.println("phy: " + e); }
            if (phy != null) o.add("phy", phy);
            for (PlayerView p : gv.getPlayers()) {
                JsonObject po = new JsonObject();
                po.addProperty("id", p.getId());
                po.addProperty("name", p.getLobbyPlayerName());
                po.addProperty("life", p.getLife());
                po.addProperty("ai", p.isAI());
                boolean isMe = me != null && p.getId() == me.getId();
                po.addProperty("me", isMe);
                if (selPlayers.contains(p.getId()) || (isMe && phy != null && phy.get("canLife").getAsBoolean())) po.addProperty("sel", true);
                if (hlPlayers.contains(p.getId())) po.addProperty("picked", true);
                if (p.getHasLost()) {  // saiu do jogo (mesa de 3+: o jogo continua entre os outros)
                    LOST.putIfAbsent(p.getLobbyPlayerName(), gv.getTurn());
                    po.addProperty("lost", true); po.addProperty("outT", LOST.getOrDefault(p.getLobbyPlayerName(), gv.getTurn()));
                }
                if (p.getHasPriority()) po.addProperty("priority", true);
                po.addProperty("library", p.getLibrary() == null ? 0 : p.getLibrary().size());
                // o topo da biblioteca quando o posso ver (Courser of Kruphix, Future Sight, Experimental Frenzy revelam; Vizier of
                // the Menagerie deixa olhar): vai com o estado e, se for meu e jogável, com «play» (playableOnce vê o topo)
                if (p.getLibrary() != null && !p.getLibrary().isEmpty()) {
                    CardView t = p.getLibrary().iterator().next();
                    if (mayView(t)) po.add("top", card(t, false));
                }
                boolean mine = me != null && p.getId() == me.getId();
                // a mão do adversário vai escondida, menos as cartas que posso ver (Telepathy, Revelation, «joga com a mão revelada»)
                JsonArray hand = new JsonArray();
                if (p.getHand() != null) for (CardView c : p.getHand()) hand.add(card(c, !mine && !mayView(c)));
                po.add("hand", hand);
                JsonObject mp = new JsonObject();  // reserva de mana: {"W": 1, "C": 2}
                for (int k = 0; k < 6; k++) { int n = p.getMana(forge.card.MagicColor.WUBRGC[k]); if (n > 0) mp.addProperty(String.valueOf("WUBRGC".charAt(k)), n); }
                if (mp.size() > 0) po.add("mana", mp);
                po.add("battlefield", cards(p.getBattlefield(), false));
                po.add("graveyard", cards(p.getGraveyard(), false));
                po.add("exile", cards(p.getExile(), false));
                po.add("command", command(p));
                try {  // comandantes: vezes lançado (imposto) e o dano de comandante que este jogador levou de cada um
                    JsonArray cm = new JsonArray(); JsonObject cd = new JsonObject();
                    if (p.getCommanders() != null) for (CardView c : p.getCommanders()) { JsonObject x = new JsonObject(); x.addProperty("id", c.getId()); x.addProperty("name", c.getCurrentState().getName()); x.addProperty("casts", p.getCommanderCast(c)); cm.add(x); }
                    for (PlayerView q : gv.getPlayers()) if (q != p && q.getCommanders() != null) for (CardView c : q.getCommanders()) { int d = p.getCommanderDamage(c); if (d > 0) cd.addProperty(c.getCurrentState().getName(), d); }
                    if (cm.size() > 0) po.add("cmdrs", cm);
                    if (cd.size() > 0) po.add("cdmg", cd);
                } catch (Exception e) { System.err.println("cmdrs: " + e); }
                forge.game.player.Player rp = null;
                if (game != null) for (forge.game.player.Player x : game.getPlayers()) if (x.getId() == p.getId()) rp = x;
                if (rp != null) try {  // designações: monarca, iniciativa, bênção da cidade, velocidade
                    if (rp.isMonarch()) po.addProperty("monarch", true);
                    if (PVP != null && PVP.size() > 2) po.addProperty("team", rp.getTeam());  // mesa estrita a 3–4: a equipa (2HG)
                    if (rp.hasInitiative()) po.addProperty("initiative", true);
                    if (rp.hasBlessing()) po.addProperty("blessing", true);
                    if (!rp.noSpeed()) po.addProperty("speed", rp.getSpeed());
                    if (rp.getNumRingTemptedYou() > 0) po.addProperty("ring", rp.getNumRingTemptedYou());  // o Anel tentou-te n vezes
                } catch (Exception e) { System.err.println("designações: " + e); }
                com.google.common.collect.Multiset<CounterType> pc = p.getCounters();
                if (pc != null && !pc.isEmpty()) { JsonObject co = new JsonObject(); for (CounterType t : pc.elementSet()) co.addProperty(t.getName(), pc.count(t)); po.add("counters", co); }
                ps.add(po);
            }
            o.add("players", ps);
            try { if (game != null && game.getDayTime() != null) o.addProperty("day", game.isDay() ? "day" : "night"); } catch (Exception e) { System.err.println("dia/noite: " + e); }
            JsonArray st = new JsonArray();
            for (StackItemView si : gv.getStack()) {
                JsonObject so = new JsonObject();
                so.addProperty("text", si.getText());
                if (si.getSourceCard() != null) { so.addProperty("card", si.getSourceCard().getId()); so.addProperty("name", si.getSourceCard().getCurrentState().getName()); }
                if (si.getActivatingPlayer() != null) so.addProperty("by", si.getActivatingPlayer().getId());
                so.addProperty("ability", si.isAbility());
                // os alvos (cartas e jogadores, também os das partes modais/encadeadas): a mesa liga o feitiço a cada um com uma linha
                JsonArray tc = new JsonArray(), tp = new JsonArray();
                try {
                    for (StackItemView x = si; x != null; x = x.getSubInstance()) {
                        if (x.getTargetCards() != null) for (CardView c : x.getTargetCards()) tc.add(c.getId());
                        if (x.getTargetPlayers() != null) for (PlayerView pv : x.getTargetPlayers()) tp.add(pv.getId());
                    }
                } catch (Exception e) { System.err.println("alvos da pilha: " + e); }
                if (tc.size() > 0) so.add("tc", tc);
                if (tp.size() > 0) so.add("tp", tp);
                st.add(so);
            }
            o.add("stack", st);
            JsonArray sl = selList;
            if (sl.size() > 0) o.add("selc", sl);
            CombatView cb = gv.getCombat();
            if (cb != null) {
                JsonArray ca = new JsonArray();
                for (CardView at : cb.getAttackers()) {
                    JsonObject x = new JsonObject();
                    x.addProperty("att", at.getId());
                    GameEntityView d = cb.getDefender(at);
                    if (d != null) x.addProperty("def", d.getId());
                    if (d instanceof CardView) x.addProperty("defc", ((CardView) d).getCurrentState().getName());  // ataca um planeswalker ou uma batalha
                    JsonArray bl = new JsonArray();
                    // a declarar bloqueadores, o CombatView só se atualiza no fim: os bloqueios vêm do combate a decorrer
                    // (sem isto o bloqueio não aparecia e um segundo clique desfazia-o sem se ver)
                    boolean live = false;
                    try {
                        forge.game.combat.Combat lc = game == null ? null : game.getCombat();
                        forge.game.card.Card ac = lc == null ? null : game.findById(at.getId());
                        if (ac != null && lc.isAttacking(ac)) { for (forge.game.card.Card b : lc.getBlockers(ac)) bl.add(b.getId()); live = true; }
                    } catch (Exception e) { bl = new JsonArray(); }
                    if (!live && cb.getBlockers(at) != null) for (CardView b : cb.getBlockers(at)) bl.add(b.getId());
                    x.add("blockers", bl);
                    ca.add(x);
                }
                o.add("combat", ca);
            }
            try {  // a declarar atacantes: quem é o defensor escolhido agora (o próximo clique numa criatura ataca-o)
                Object c = getGameController();
                if (c instanceof forge.player.PlayerControllerHuman h && h.getInputQueue().getInput() instanceof forge.gamemodes.match.input.InputAttack ia) {
                    java.lang.reflect.Field f = forge.gamemodes.match.input.InputAttack.class.getDeclaredField("currentDefender");
                    f.setAccessible(true);
                    Object d = f.get(ia);
                    if (d instanceof forge.game.GameEntity ge) { o.addProperty("atkDef", ge.getId()); if (ge instanceof forge.game.card.Card) o.addProperty("atkDefC", true); }
                }
            } catch (Throwable e) { System.err.println("atkDef: " + e); }
            if (gv.isGameOver()) { o.addProperty("over", true); o.addProperty("winner", gv.getWinningPlayerName()); }
            boolean endNow = gv.isGameOver() && !ended;
            // o registo do jogo (o mesmo do painel do Forge): as últimas 40 entradas, com o id da carta de cada uma
            if (gv.getGameLog() != null) {
                java.util.List<forge.game.GameLogEntry> es = new ArrayList<>();  // do mais antigo para o mais recente, sem as fases
                for (forge.game.GameLogEntry e : gv.getGameLog().getAllEntries()) if (e.type() != forge.game.GameLogEntryType.PHASE) es.add(e);
                JsonArray lg = new JsonArray();
                for (int k = Math.max(0, es.size() - 40); k < es.size(); k++) {
                    forge.game.GameLogEntry e = es.get(k);
                    JsonObject le = new JsonObject();
                    le.addProperty("m", e.message());
                    le.addProperty("y", e.type().name());
                    if (e.sourceCard() != null) le.addProperty("c", e.sourceCard().getId());
                    lg.add(le);
                }
                o.add("log", lg);
                o.addProperty("logN", es.size());
            }
            send(o);
            if (endNow) finishGame();
        }

        // --- pedidos que bloqueiam o motor até o browser responder ---
        JsonElement ask(String kind, JsonObject payload) {
            int id;
            synchronized (this) { id = ++askSeq; }
            CompletableFuture<JsonElement> f = new CompletableFuture<>();
            asks.put(id, f);
            payload.addProperty("t", "ask");
            payload.addProperty("id", id);
            payload.addProperty("kind", kind);
            dirty = true;
            send(payload);
            try { return f.get(); } catch (Exception e) { return JsonNull.INSTANCE; }
        }

        static String label(Object x) {
            if (x instanceof CardView) return ((CardView) x).getCurrentState().getName();
            if (x instanceof PlayerView) return ((PlayerView) x).getLobbyPlayerName();
            if (x instanceof SpellAbilityView) return ((SpellAbilityView) x).getDescription();
            if (x instanceof StackItemView) return ((StackItemView) x).getText();  // alvo na pilha (Counterspell, Negate, Stifle…)
            return String.valueOf(x);
        }

        <T> JsonArray options(List<T> xs, FSerializableFunction<T, String> display) {
            JsonArray a = new JsonArray();
            for (T x : xs) {
                JsonObject o = new JsonObject();
                o.addProperty("label", display != null ? display.apply(x) : label(x));
                if (x instanceof CardView) o.addProperty("card", ((CardView) x).getId());
                if (x instanceof PlayerView) o.addProperty("player", ((PlayerView) x).getId());
                // a carta de onde vem a habilidade (ordenar gatilhos: com duas cópias da mesma carta o texto é igual e só o id as separa)
                if (x instanceof SpellAbilityView && ((SpellAbilityView) x).getHostCard() != null) o.addProperty("src", ((SpellAbilityView) x).getHostCard().getId());
                if (x instanceof StackItemView && ((StackItemView) x).getSourceCard() != null) {  // a mesa mostra a carta do feitiço na pilha
                    CardView sc = ((StackItemView) x).getSourceCard();
                    o.addProperty("card", sc.getId()); o.addProperty("name", sc.getCurrentState().getName()); o.addProperty("stack", true);
                }
                a.add(o);
            }
            return a;
        }

        static List<Integer> idx(JsonElement v) {
            List<Integer> out = new ArrayList<>();
            if (v == null || v.isJsonNull()) return out;
            if (v.isJsonArray()) for (JsonElement e : v.getAsJsonArray()) out.add(e.getAsInt());
            else if (v.isJsonPrimitive()) out.add(v.getAsInt());
            return out;
        }

        // ---------- IGuiGame ----------
        @Override protected void updateCurrentPlayer(PlayerView p) { dirty = true; }
        @Override public void openView(TrackableCollection<PlayerView> ps) { JsonObject o = new JsonObject(); o.addProperty("t", "open"); send(o); dirty = true; }
        @Override public void showCombat() { dirty = true; }
        @Override public void showPromptMessage(PlayerView p, String msg, CardView card) {
            dirty = true;  // cada pedido novo leva o estado do jogo atrás
            JsonObject o = lastPrompt.deepCopy();
            o.addProperty("t", "prompt");
            o.addProperty("msg", msg);
            if (card != null) o.addProperty("card", card.getId()); else o.remove("card");
            if (card != null && mayView(card)) o.addProperty("cardName", card.getCurrentState().getName()); else o.remove("cardName");  // vigiar/vidência de 1: a carta vem da biblioteca
            JsonObject phy = null; try { phy = syncAndBuildPhyJson(); } catch (Exception e) { }
            if (phy != null) o.add("phy", phy); else o.remove("phy");
            lastPrompt = o;
            send(o);
        }
        @Override public void updateButtons(PlayerView p, String l1, String l2, boolean e1, boolean e2, boolean focus1) {
            dirty = true;  // botões novos = a vez mudou: o estado (prioridade, cartas jogáveis) vai atrás
            JsonObject o = lastPrompt.deepCopy();
            o.addProperty("t", "prompt");
            JsonArray b = new JsonArray();
            JsonObject b1 = new JsonObject(); b1.addProperty("label", l1); b1.addProperty("on", e1); b1.addProperty("c", "ok"); b.add(b1);
            JsonObject b2 = new JsonObject(); b2.addProperty("label", l2); b2.addProperty("on", e2); b2.addProperty("c", "cancel"); b.add(b2);
            o.add("buttons", b);
            JsonObject phy = null; try { phy = syncAndBuildPhyJson(); } catch (Exception e) { }
            if (phy != null) o.add("phy", phy); else o.remove("phy");
            lastPrompt = o;
            send(o);
        }
        // as escolhíveis também em lista (id + nome, a zona): o browser mostra-as como botões quando não estão à vista na mesa
        // (aura presa a uma criatura, Hopeful Eidolon com bestow, cartas da biblioteca/zona de comando): sem isto a mesa
        // pedia «clica numa das assinaladas» com a única escolhível escondida e o jogo não seguia (Calix, Guided by Fate)
        volatile JsonArray selList = new JsonArray();
        @Override public void setSelectables(Iterable<CardView> cs, int min, int max) {
            super.setSelectables(cs, min, max);
            selectable.clear();
            JsonArray l = new JsonArray();
            if (cs != null) for (CardView c : cs) {
                selectable.add(c.getId());
                JsonObject o = new JsonObject(); o.addProperty("id", c.getId());
                try {
                    if (mayView(c)) o.addProperty("name", c.getCurrentState().getName());
                    if (c.getZone() != null) o.addProperty("zone", c.getZone().name());
                    if (c.getAttachedTo() != null) o.addProperty("attachedTo", c.getAttachedTo().getId());
                } catch (Exception e) { System.err.println("selc: " + e); }
                l.add(o);
            }
            selList = l;
            dirty = true;
        }
        @Override public void clearSelectables() { super.clearSelectables(); selectable.clear(); selList = new JsonArray(); hlCards.clear(); hlPlayers.clear(); dirty = true; }
        @Override public void setHighlighted(Iterable<GameEntityView> ges, boolean on) {
            if (ges != null) for (GameEntityView ge : ges) {
                if (ge == null) continue;
                int id = ge.getId();
                if (ge instanceof PlayerView) { if (on) hlPlayers.add(id); else hlPlayers.remove(id); }
                else { if (on) hlCards.add(id); else hlCards.remove(id); }
            }
            super.setHighlighted(ges, on);
            dirty = true;
        }
        @Override public void flashIncorrectAction() { JsonObject o = new JsonObject(); o.addProperty("t", "flash"); send(o); }
        @Override public void alertUser() { }
        volatile boolean ended = false;  // o fim só se manda uma vez (pelo finishGame do Forge ou pelo estado que já diz «acabou»)
        @Override public synchronized void finishGame() { if (ended) return; ended = true; dirty = true; sendState(); if (END_SENT.getAndSet(true)) return; JsonObject o = new JsonObject(); o.addProperty("t", "end"); GameView gv = getGameView(); if (gv != null) o.addProperty("winner", gv.getWinningPlayerName()); outcome(o); send(o); new Thread(() -> { try { Thread.sleep(1500); } catch (InterruptedException e) { } System.exit(0); }).start(); }
        @Override public void afterGameEnd() { finishGame(); }
        // como acabou, por jogador: a causa do Forge (LifeReachedZero, Milled, Poisoned, SpellEffect, CommanderDamage,
        // OpponentWon, Conceded, IntentionalDraw; «win», «altwin», «draw») e a carta que o fez; e se foi empate
        void outcome(JsonObject o) {
            try {
                forge.game.Game game = HM == null ? null : HM.getGame();
                if (game == null) return;
                JsonArray out = new JsonArray();
                for (forge.game.player.Player p : game.getRegisteredPlayers()) {
                    forge.game.player.PlayerOutcome oc = p.getOutcome();
                    if (oc == null) continue;
                    JsonObject x = new JsonObject();
                    x.addProperty("name", p.getName());
                    x.addProperty("r", oc.lossState != null ? oc.lossState.name() : oc.altWinSourceName != null ? "altwin" : oc.hasWon() ? "win" : "draw");
                    String card = oc.loseConditionSpell != null ? oc.loseConditionSpell : oc.altWinSourceName;
                    if (card != null) x.addProperty("card", card);
                    out.add(x);
                }
                o.add("out", out);
                // os lugares (do 1.º ao último): quem ganhou, quem ainda estava em jogo (empate) e os que saíram, do último
                // para o primeiro
                JsonArray pl = new JsonArray(); List<String> seen = new ArrayList<>();
                for (forge.game.player.Player p : game.getRegisteredPlayers()) if (p.getOutcome() != null && p.getOutcome().hasWon()) { pl.add(p.getName()); seen.add(p.getName()); }
                for (forge.game.player.Player p : game.getRegisteredPlayers()) if (!seen.contains(p.getName()) && !p.hasLost() && !LOST.containsKey(p.getName())) { pl.add(p.getName()); seen.add(p.getName()); }
                List<String> gone; synchronized (LOST) { gone = new ArrayList<>(LOST.keySet()); }
                Collections.reverse(gone);
                for (String n : gone) if (!seen.contains(n)) { pl.add(n); seen.add(n); }
                for (forge.game.player.Player p : game.getRegisteredPlayers()) if (!seen.contains(p.getName())) { pl.add(p.getName()); seen.add(p.getName()); }
                o.add("places", pl);
                if (game.getOutcome() != null && game.getOutcome().isDraw()) o.addProperty("draw", true);
            } catch (Exception e) { System.err.println("outcome: " + e); }
        }
        @Override public GameState getGamestate() { return null; }
        @Override public boolean isUiSetToSkipPhase(PlayerView turn, PhaseType phase) {
            // pára só onde costuma haver decisões: as duas fases principais, atacar (no teu turno) e bloquear (no do outro)
            PlayerView me = getCurrentPlayer();
            boolean mine = me != null && turn != null && turn.getId() == me.getId();
            if (MULTI && !mine) {  // mesa de 3+: no turno dos outros só pára no fim do turno de quem joga antes de ti
                // (instantâneos, flash) e nos bloqueadores quando te atacam a ti (ou a um planeswalker teu)
                if (phase == PhaseType.END_OF_TURN) return !beforeMe(turn, me);
                if (phase == PhaseType.COMBAT_DECLARE_BLOCKERS) return !attacked(me);
                return true;
            }
            switch (phase) {
                case MAIN1: case MAIN2: return false;
                case COMBAT_DECLARE_ATTACKERS: return !mine;
                case COMBAT_DECLARE_BLOCKERS: return mine;
                case END_OF_TURN: return mine;  // no fim do turno do adversário dá para lançar instantâneos
                default: return true;
            }
        }
        // quem joga a seguir a `turn` sou eu (a ordem da mesa, sem os que já saíram)
        boolean beforeMe(PlayerView turn, PlayerView me) {
            try {
                forge.game.Game g = HM == null ? null : HM.getGame();
                if (g == null || turn == null || me == null) return false;
                forge.game.player.Player t = null;
                for (forge.game.player.Player x : g.getPlayers()) if (x.getId() == turn.getId()) t = x;
                if (t == null) return false;
                forge.game.player.Player nx = g.getNextPlayerAfter(t);
                return nx != null && nx.getId() == me.getId();
            } catch (Exception e) { return true; }
        }
        boolean attacked(PlayerView me) {
            try {
                forge.game.Game g = HM == null ? null : HM.getGame();
                forge.game.combat.Combat c = g == null ? null : g.getCombat();
                if (c == null || me == null) return false;
                for (forge.game.GameEntity d : c.getDefenders()) {
                    if (d instanceof forge.game.player.Player p && p.getId() == me.getId() && !c.getAttackersOf(d).isEmpty()) return true;
                    if (d instanceof forge.game.card.Card cd && cd.getController() != null && cd.getController().getId() == me.getId() && !c.getAttackersOf(d).isEmpty()) return true;
                }
            } catch (Exception e) { return true; }
            return false;
        }
        @Override public void setCard(CardView c) { }
        @Override public void setPanelSelection(CardView c) { }
        @Override public void setPlayerAvatar(LobbyPlayer p, IHasIcon i) { }
        @Override public void message(String msg, String title) { JsonObject o = new JsonObject(); o.addProperty("t", "msg"); o.addProperty("msg", msg); o.addProperty("title", title); send(o); }
        @Override public void showErrorDialog(String msg, String title) { message(msg, title); }
        @Override public boolean showConfirmDialog(String msg, String title, String yes, String no, boolean defYes) {
            JsonObject p = new JsonObject(); p.addProperty("msg", msg); p.addProperty("title", title);
            JsonArray o = new JsonArray(); o.add(yes); o.add(no); p.add("options", o);
            List<Integer> r = idx(ask("confirm", p));
            return r.isEmpty() ? defYes : r.get(0) == 0;
        }
        @Override public int showOptionDialog(String msg, String title, FSkinProp icon, List<String> opts, int def) {
            JsonObject p = new JsonObject(); p.addProperty("msg", msg); p.addProperty("title", title);
            JsonArray o = new JsonArray(); for (String s : opts) o.add(s); p.add("options", o);
            List<Integer> r = idx(ask("option", p));
            return r.isEmpty() ? def : r.get(0);
        }
        @Override public String showInputDialog(String msg, String title, FSkinProp icon, String initial, List<String> opts, boolean numeric) {
            JsonObject p = new JsonObject(); p.addProperty("msg", msg); p.addProperty("title", title); p.addProperty("initial", initial); p.addProperty("numeric", numeric);
            if (opts != null) { JsonArray o = new JsonArray(); for (String s : opts) o.add(s); p.add("options", o); }
            JsonElement v = ask("input", p);
            return v == null || v.isJsonNull() ? null : v.getAsString();
        }
        @Override public boolean confirm(CardView c, String question, boolean defYes, List<String> opts) {
            JsonObject p = new JsonObject(); p.addProperty("msg", question); if (c != null) { p.addProperty("card", c.getId()); if (mayView(c)) p.addProperty("cardName", c.getCurrentState().getName()); }
            JsonArray o = new JsonArray(); if (opts != null && opts.size() >= 2) { o.add(opts.get(0)); o.add(opts.get(1)); } else { o.add("Sim"); o.add("Não"); } p.add("options", o);
            List<Integer> r = idx(ask("confirm", p));
            return r.isEmpty() ? defYes : r.get(0) == 0;
        }
        @Override public <T> List<T> getChoices(String msg, int min, int max, List<T> choices, List<T> selected, FSerializableFunction<T, String> display) {
            if (choices == null || choices.isEmpty()) return new ArrayList<>();
            if (min < 0 || max < 0) {  // lista só para ler (avisos, cartas reveladas): mostra-se e não se espera resposta
                JsonObject o = new JsonObject(); o.addProperty("t", "msg"); o.addProperty("title", msg);
                JsonArray l = new JsonArray(); for (T x : choices) l.add(display != null ? display.apply(x) : label(x)); o.add("list", l);
                JsonArray cs = new JsonArray();  // cartas reveladas: o browser mostra as imagens (nome e id)
                for (T x : choices) if (x instanceof CardView) { JsonObject c = new JsonObject(); c.addProperty("name", label(x)); c.addProperty("id", ((CardView) x).getId()); cs.add(c); }
                if (cs.size() > 0) o.add("cards", cs);
                send(o);
                return new ArrayList<>();
            }
            if (min == 1 && max == 1 && choices.size() == 1) return new ArrayList<>(choices);
            JsonObject p = new JsonObject(); p.addProperty("msg", msg); p.addProperty("min", min); p.addProperty("max", max); p.add("options", options(choices, display));
            List<T> out = new ArrayList<>();
            for (int i : idx(ask("choose", p))) if (i >= 0 && i < choices.size()) out.add(choices.get(i));
            return out;
        }
        @Override public <T> List<T> many(String title, String top, int min, int max, List<T> source, List<T> dest, CardView ref) {
            // -1 = «quantas quiseres» (scry: as que vão para o fundo; vigiar: as que vão para o cemitério)
            if (min < 0 || max < 0) { min = 0; max = source == null ? 0 : source.size(); }
            if (source == null || source.isEmpty()) return new ArrayList<>();
            JsonObject p = new JsonObject(); p.addProperty("msg", top != null && !top.isEmpty() ? title + " — " + top : title); p.addProperty("min", min); p.addProperty("max", max);
            p.add("options", options(source, null));
            List<T> out = new ArrayList<>();
            for (int i : idx(ask("choose", p))) if (i >= 0 && i < source.size()) out.add(source.get(i));
            return out;
        }
        @Override public <T> IGuiGame.OrderResult<T> order(String title, String top, int remMin, int remMax, List<T> source, List<T> dest, CardView ref, boolean sideboarding, boolean remember) {
            // ordenar (cartas no topo da biblioteca, gatilhos ao mesmo tempo…): o browser devolve os índices pela ordem
            if (source == null || source.size() <= 1) return new IGuiGame.OrderResult<>(source == null ? new ArrayList<>() : new ArrayList<>(source), false);
            JsonObject p = new JsonObject(); p.addProperty("msg", title); if (top != null) p.addProperty("first", top);
            p.add("options", options(source, null));
            List<Integer> r = idx(ask("order", p));
            List<T> out = new ArrayList<>();
            for (int i : r) if (i >= 0 && i < source.size() && !out.contains(source.get(i))) out.add(source.get(i));
            for (T x : source) if (!out.contains(x)) out.add(x);  // o que ficou por escolher mantém a ordem do Forge
            return new IGuiGame.OrderResult<>(out, false);
        }
        @Override public <T> List<T> insertInList(String title, T item, List<T> list) { List<T> out = new ArrayList<>(list); out.add(0, item); return out; }
        @Override public List<PaperCard> sideboard(CardPool sb, CardPool main, String msg) { return null; }
        // escolher depois de revelar (Vendilion Clique, Thoughtseize pelo motor, tutores com «reveal»): a mão/as cartas
        // reveladas todas vão com o pedido; as opções são só as que se podem escolher
        static void reveal(JsonObject p, DelayedReveal dr) {
            if (dr == null || dr.getCards() == null) return;
            JsonArray a = new JsonArray();
            for (CardView c : dr.getCards()) { JsonObject o = new JsonObject(); o.addProperty("name", label(c)); o.addProperty("id", c.getId()); a.add(o); }
            p.add("reveal", a);
            if (dr.getMessagePrefix() != null) p.addProperty("revealTitle", dr.getMessagePrefix());
        }
        void revealOnly(DelayedReveal dr) {  // nada a escolher (só terrenos na mão revelada…): mostra-se na mesma
            if (dr == null) return;
            JsonObject o = new JsonObject(); reveal(o, dr);
            if (!o.has("reveal")) return;
            JsonArray l = new JsonArray(); for (JsonElement c : o.getAsJsonArray("reveal")) l.add(c.getAsJsonObject().get("name"));
            JsonObject m = new JsonObject(); m.addProperty("t", "msg"); m.addProperty("title", o.has("revealTitle") ? o.get("revealTitle").getAsString() : "Revealed");
            m.add("list", l); m.add("cards", o.get("reveal")); send(m);
        }
        @Override public GameEntityView chooseSingleEntityForEffect(String title, List<? extends GameEntityView> opts, DelayedReveal dr, boolean optional) {
            if (opts == null || opts.isEmpty()) { revealOnly(dr); return null; }
            if (!optional && opts.size() == 1) { revealOnly(dr); return opts.get(0); }
            JsonObject p = new JsonObject(); p.addProperty("msg", title); p.addProperty("min", optional ? 0 : 1); p.addProperty("max", 1);
            p.add("options", options(new ArrayList<GameEntityView>(opts), null)); reveal(p, dr);
            List<Integer> r = idx(ask("choose", p));
            return r.isEmpty() || r.get(0) < 0 || r.get(0) >= opts.size() ? (optional ? null : opts.get(0)) : opts.get(r.get(0));
        }
        @Override public List<GameEntityView> chooseEntitiesForEffect(String title, List<? extends GameEntityView> opts, int min, int max, DelayedReveal dr) {
            if (opts == null || opts.isEmpty()) { revealOnly(dr); return new ArrayList<>(); }
            JsonObject p = new JsonObject(); p.addProperty("msg", title); p.addProperty("min", min); p.addProperty("max", max);
            p.add("options", options(new ArrayList<GameEntityView>(opts), null)); reveal(p, dr);
            List<GameEntityView> out = new ArrayList<>();
            for (int i : idx(ask("choose", p))) if (i >= 0 && i < opts.size()) out.add(opts.get(i));
            return out;
        }
        @Override public List<CardView> manipulateCardList(String title, Iterable<CardView> cards, Iterable<CardView> manipulable, boolean top, boolean bottom, boolean anywhere) {
            List<CardView> out = new ArrayList<>(); for (CardView c : cards) out.add(c); return out;
        }
        @Override public SpellAbilityView getAbilityToPlay(CardView card, List<SpellAbilityView> abilities, ITriggerEvent ev) {
            if (abilities == null || abilities.isEmpty()) return null;
            if (wantAb != null) for (SpellAbilityView a : abilities) if (wantAb.equals(a.getDescription())) return a;
            if (abilities.size() == 1) return abilities.get(0);
            JsonObject p = new JsonObject(); p.addProperty("msg", card.getCurrentState().getName()); p.addProperty("min", 0); p.addProperty("max", 1);
            p.addProperty("card", card.getId()); p.addProperty("cardName", card.getCurrentState().getName()); p.addProperty("ability", true);  // jogar o terreno ou ciclar, as formas de lançar…
            JsonArray os = options(abilities, null);
            try { ways(card, abilities, os); } catch (Exception e) { System.err.println("ways: " + e); }
            p.add("options", os);
            List<Integer> r = idx(ask("choose", p));
            return r.isEmpty() || r.get(0) < 0 || r.get(0) >= abilities.size() ? null : abilities.get(r.get(0));
        }
        // as formas de lançar/usar uma carta (normal, bestow, aventura, flashback, evoke, dash, face de trás, jogar como
        // terreno…): a vista só traz a descrição (às vezes vazia, às vezes com o texto todo); a habilidade a sério (pelo id,
        // ou pela descrição nas de custo alternativo, que o Forge refaz a cada pedido) dá o custo, o tipo e a face —
        // o browser desenha cada forma como uma linha igual às outras: custo em símbolos, nome curto, texto
        void ways(CardView card, List<SpellAbilityView> abilities, JsonArray os) {
            forge.game.Game g = HM == null ? null : HM.getGame();
            if (g == null) return;
            forge.game.card.Card host = null;
            for (forge.game.zone.ZoneType z : new forge.game.zone.ZoneType[]{ZoneType.Hand, ZoneType.Battlefield, ZoneType.Graveyard, ZoneType.Exile, ZoneType.Command, ZoneType.Library, ZoneType.Stack})
                for (forge.game.card.Card x : new ArrayList<>(g.getCardsIn(z))) if (x.getId() == card.getId()) host = x;
            if (host == null) return;
            forge.game.player.Player me = host.getController();
            List<forge.game.spellability.SpellAbility> pool = new ArrayList<>(host.getAllPossibleAbilities(me, false));
            pool.addAll(host.getSpellAbilities());
            Set<forge.game.spellability.SpellAbility> used = new HashSet<>();
            for (int i = 0; i < abilities.size() && i < os.size(); i++) {
                SpellAbilityView v = abilities.get(i);
                forge.game.spellability.SpellAbility sa = null;
                for (forge.game.spellability.SpellAbility x : pool) if (x.getId() == v.getId()) { sa = x; break; }
                if (sa == null) for (forge.game.spellability.SpellAbility x : pool) if (!used.contains(x) && Objects.equals(x.toUnsuppressedString(), v.getDescription())) { sa = x; break; }
                if (sa == null) continue;
                used.add(sa);
                JsonObject w = new JsonObject();
                if (sa.getAlternativeCost() != null) w.addProperty("alt", sa.getAlternativeCost().name());
                if (sa.isLandAbility()) w.addProperty("land", true);
                if (sa.isSpell()) w.addProperty("spell", true);
                if (sa.isAdventure()) w.addProperty("adventure", true);
                if (sa.isFlashback()) w.addProperty("flashback", true);
                forge.game.cost.Cost pc = sa.getPayCosts();
                if (pc != null) {
                    w.addProperty("cost", pc.toSimpleString());
                    try { w.addProperty("mana", pc.getTotalMana().toString()); } catch (Exception e) { /* sem mana */ }
                }
                try {
                    forge.game.card.CardState cs = sa.getCardState();
                    if (cs != null) { w.addProperty("face", cs.getName()); w.addProperty("type", cs.getType().toString()); }
                } catch (Exception e) { /* sem face */ }
                String d = sa.getDescription();
                if (d != null && !d.isEmpty()) w.addProperty("desc", d.replace("CARDNAME", host.getName()));
                os.get(i).getAsJsonObject().add("way", w);
            }
        }
        @Override public Map<CardView, Integer> assignCombatDamage(CardView attacker, List<CardView> blockers, int damage, GameEntityView defender, boolean overrideOrder, boolean maySkip) {
            // por agora: letal a cada bloqueador pela ordem, o resto ao último (ou ao defensor com atropelar)
            Map<CardView, Integer> out = new LinkedHashMap<>();
            int left = damage;
            for (int i = 0; i < blockers.size(); i++) {
                CardView b = blockers.get(i);
                int lethal = Math.max(0, b.getCurrentState().getToughness() - b.getDamage());
                int d = i == blockers.size() - 1 && defender == null ? left : Math.min(left, lethal);
                out.put(b, d);
                left -= d;
            }
            // o que sobra com atropelar vai para o defensor: no Forge é a chave null (jogador, planeswalker ou batalha);
            // antes ia para o último bloqueador quando o defensor era um jogador e o dano perdia-se
            if (left > 0 && defender != null) out.put(null, left);
            else if (left > 0 && !blockers.isEmpty()) out.merge(blockers.get(blockers.size() - 1), left, Integer::sum);
            return out;
        }
        @Override public Map<Object, Integer> assignGenericAmount(CardView source, Map<Object, Integer> targets, int amount, boolean atLeastOne, String label) {
            Map<Object, Integer> out = new LinkedHashMap<>();
            List<Object> ks = new ArrayList<>(targets.keySet());
            int left = amount;
            for (int i = 0; i < ks.size(); i++) { int d = i == ks.size() - 1 ? left : (atLeastOne ? 1 : 0); out.put(ks.get(i), d); left -= d; }
            return out;
        }
        @Override public void updateZones(Iterable<forge.player.PlayerZoneUpdate> u) { dirty = true; }
        @Override public void updateCards(Iterable<CardView> cs) { dirty = true; }
        @Override public void updateLives(Iterable<PlayerView> ps) { dirty = true; }
        @Override public void updateManaPool(Iterable<PlayerView> ps) { dirty = true; }
        @Override public void updatePhase(boolean save) { dirty = true; }
        @Override public void updateTurn(PlayerView p) { dirty = true; }
        @Override public void updateStack() { dirty = true; }
        @Override public void updateRevealedCards(TrackableCollection<CardView> cs) { dirty = true; }
        @Override public void handleGameEvent(forge.game.event.GameEvent ev) { dirty = true; }
    }
}
