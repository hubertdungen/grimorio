[English](README.md) · **Português** · [Español](README.es.md) · [Deutsch](README.de.md) · [简体中文](README.zh-CN.md)

<p align="center"><img src="web/public/logo.svg" width="112" alt="Grimório"></p>

<h1 align="center">Grimório</h1>

<p align="center"><a href="AI-DECLARATION.md"><img src="https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2" alt="AI-DECLARATION: copilot"></a></p>

**Constrói, testa e põe à prova os teus decks de Magic: The Gathering — com sugestões explicadas, jogos reais IA contra IA e jogos em que jogas tu contra o Forge.**

O Grimório é um construtor de decks gratuito para todos os formatos (Commander, Modern, Pauper, Standard, Legacy, …)
que corre no teu próprio computador. Cruza o texto das cartas, decks reais de torneio, dados do EDHREC e combos do
Commander Spellbook para sugerir cartas *e explicar porquê*, e joga o teu deck contra outros decks com o motor de regras
de código aberto [Forge](https://github.com/Card-Forge/forge), para poderes ver os jogos, ler um relatório e melhorar a lista.

E podes sentar-te tu à mesa: jogar contra o Forge na mesa do próprio Grimório ou contra os teus amigos com todas as
regras, fazer torneios, ligas e campeonatos com ranking, e abrir salas online e uma Taverna para os amigos — no PC, no
tablet ou no telemóvel.

A interface está disponível em **English** (predefinição), **Português**, **Español**, **Deutsch** e **简体中文**
(Definições › Língua).

## Capturas de ecrã

<table>
<tr><td width="50%"><a href="docs/img/home.jpg"><img src="docs/img/home.jpg" alt="Página inicial"></a><br><sub>Página inicial</sub></td><td width="50%"><a href="docs/img/build.jpg"><img src="docs/img/build.jpg" alt="Construir: pesquisa por palavras em qualquer língua, lista e sugestões"></a><br><sub>Construir: pesquisa por palavras em qualquer língua, lista e sugestões</sub></td></tr>
<tr><td width="50%"><a href="docs/img/suggestions.jpg"><img src="docs/img/suggestions.jpg" alt="Sugestões por função, combos e decks reais"></a><br><sub>Sugestões por função, combos e decks reais</sub></td><td width="50%"><a href="docs/img/analysis.jpg"><img src="docs/img/analysis.jpg" alt="Análise: curva, cores, probabilidades da mão inicial e como o deck ganha"></a><br><sub>Análise: curva, cores, probabilidades da mão inicial e como o deck ganha</sub></td></tr>
<tr><td width="50%"><a href="docs/img/universe.jpg"><img src="docs/img/universe.jpg" alt="Universo: o mapa 3D de todas as cartas"></a><br><sub>Universo: o mapa 3D de todas as cartas</sub></td><td width="50%"><a href="docs/img/library.jpg"><img src="docs/img/library.jpg" alt="Biblioteca com capas, estrelas, troféus e comparação"></a><br><sub>Biblioteca com capas, estrelas, troféus e comparação</sub></td></tr>
<tr><td width="50%"><a href="docs/img/sideboard.jpg"><img src="docs/img/sideboard.jpg" alt="Sideboard: respostas ao que te vence nos testes"></a><br><sub>Sideboard: respostas ao que te vence nos testes</sub></td><td width="50%"><a href="docs/img/ratings.jpg"><img src="docs/img/ratings.jpg" alt="Ratings: estrelas por deck e a Arena automática"></a><br><sub>Ratings: estrelas por deck e a Arena automática</sub></td></tr>
<tr><td width="50%"><a href="docs/img/game.jpg"><img src="docs/img/game.jpg" alt="Coliseu: vê o Forge jogar o teu deck, com a pilha ao vivo"></a><br><sub>Coliseu: vê o Forge jogar o teu deck, com a pilha ao vivo</sub></td><td width="50%"><a href="docs/img/forgeplay.jpg"><img src="docs/img/forgeplay.jpg" alt="Joga tu contra o Forge: combate com bloqueios numerados"></a><br><sub>Joga tu contra o Forge: combate com bloqueios numerados</sub></td></tr>
<tr><td width="50%"><a href="docs/img/stack.jpg"><img src="docs/img/stack.jpg" alt="Pedidos claros: o alvo do Oblivion Ring, «tua» / «dele» e a pilha numerada"></a><br><sub>Pedidos claros: o alvo do Oblivion Ring, «tua» / «dele» e a pilha numerada</sub></td><td width="50%"><a href="docs/img/multiplayer.jpg"><img src="docs/img/multiplayer.jpg" alt="Two-Headed Giant contra o Forge: gavetas dos jogadores e a esfera da equipa"></a><br><sub>Two-Headed Giant contra o Forge: gavetas dos jogadores e a esfera da equipa</sub></td></tr>
<tr><td width="50%"><a href="docs/img/orb.jpg"><img src="docs/img/orb.jpg" alt="Esfera da vida: cores do deck, a levar dano, veneno e a esfera da equipa no Two-Headed Giant"></a><br><sub>Esfera da vida: cores do deck, a levar dano, veneno e a esfera da equipa no Two-Headed Giant</sub></td><td width="50%"><a href="docs/img/orbstats.jpg"><img src="docs/img/orbstats.jpg" alt="«A esfera por dentro»: o rato parado em cima abre a ficha secreta com os gráficos"></a><br><sub>«A esfera por dentro»: o rato parado em cima abre a ficha secreta com os gráficos</sub></td></tr>
<tr><td width="50%"><a href="docs/img/draft.jpg"><img src="docs/img/draft.jpg" alt="Draft e Selado: packs reais, bots do Forge e um torneio no fim"></a><br><sub>Draft e Selado: packs reais, bots do Forge e um torneio no fim</sub></td><td width="50%"><a href="docs/img/tournament.jpg"><img src="docs/img/tournament.jpg" alt="Torneios: pódio, quadro e a origem de cada deck"></a><br><sub>Torneios: pódio, quadro e a origem de cada deck</sub></td></tr>
<tr><td width="50%"><a href="docs/img/live.jpg"><img src="docs/img/live.jpg" alt="Torneio ao vivo: progresso, jogos a decorrer e os últimos resultados"></a><br><sub>Torneio ao vivo: progresso, jogos a decorrer e os últimos resultados</sub></td><td width="50%"><a href="docs/img/history.jpg"><img src="docs/img/history.jpg" alt="Registo de torneios em galeria (grelha ou lista) e o Hall da fama"></a><br><sub>Registo de torneios em galeria (grelha ou lista) e o Hall da fama</sub></td></tr>
<tr><td width="50%"><a href="docs/img/teams.jpg"><img src="docs/img/teams.jpg" alt="Torneios de equipas: pódio e classificação por equipas"></a><br><sub>Torneios de equipas: pódio e classificação por equipas</sub></td><td width="50%"><a href="docs/img/online.jpg"><img src="docs/img/online.jpg" alt="Online: criar sala — mesa livre ou estrita, 2 a 4 jogadores, o teu deck"></a><br><sub>Online: criar sala — mesa livre ou estrita, 2 a 4 jogadores, o teu deck</sub></td></tr>
<tr><td width="50%"><a href="docs/img/freetable.jpg"><img src="docs/img/freetable.jpg" alt="Mesa livre online: perspetiva, dados, conversa com cartas mencionadas"></a><br><sub>Mesa livre online: perspetiva, dados, conversa com cartas mencionadas</sub></td><td width="50%"><a href="docs/img/taverna.jpg"><img src="docs/img/taverna.jpg" alt="A Taverna: amigos ligados, conversa com @menções e decks partilhados"></a><br><sub>A Taverna: amigos ligados, conversa com @menções e decks partilhados</sub></td></tr>
<tr><td width="50%"><a href="docs/img/halloffame.jpg"><img src="docs/img/halloffame.jpg" alt="Hall da Fama da Taverna: pódio, destaques e classificação entre amigos"></a><br><sub>Hall da Fama da Taverna: pódio, destaques e classificação entre amigos</sub></td><td width="50%"><a href="docs/img/table.jpg"><img src="docs/img/table.jpg" alt="À mesa: contador de vida, dados 3D e leitor de cartas"></a><br><sub>À mesa: contador de vida, dados 3D e leitor de cartas</sub></td></tr>
<tr><td colspan="2"><a href="docs/img/mobile.jpg"><img src="docs/img/mobile.jpg" alt="No telemóvel: a mesa compacta do Forge Play, a Taverna e um torneio ao vivo"></a><br><sub>No telemóvel: a mesa compacta do Forge Play, a Taverna e um torneio ao vivo</sub></td></tr>
</table>

## Instalar

**Windows e Linux:** descarrega o pacote em [Releases](https://github.com/hubertdungen/grimorio/releases),
extrai-o e abre o `Grimorio.exe` (Windows) ou o `./grimorio` (Linux). No Windows o Grimório abre na sua própria janela
de aplicação; no Linux abre no navegador. Guia passo a passo para toda a gente: **[docs/INSTALL.pt.md](docs/INSTALL.pt.md)**.

**Atualizações:** os pacotes atualizam-se sozinhos. A versão nova descarrega-se em segundo plano (confirmada pela soma
sha256) e começa da próxima vez que abrires o Grimório; Definições › Atualizações desliga isto. Os teus decks, jogos,
torneios e ratings ficam fora da pasta da aplicação e passam para todas as versões novas, e antes de uma versão nova
abrir a base de dados fica uma cópia em `backups/`.

No primeiro arranque, o Grimório pergunta *quem vai jogar*: cada pessoa cria um perfil com o seu nome, e os seus decks,
testes, torneios e ratings ficam separados. Várias pessoas podem partilhar a mesma instalação.

Para o pôr a correr num servidor em casa para vários dispositivos, ou para o desenvolver: vê
[Configuração para programadores](#configuração-para-programadores).

## No teu servidor Linux (Docker)

O caminho mais rápido é a imagem oficial, com o Forge e o Java lá dentro: qualquer Linux com Docker (um mini PC, um
portátil antigo, um NAS como Synology, QNAP, Unraid ou TrueNAS), x86-64 ou ARM64, com ~4 GB de RAM livre para os jogos.

```bash
mkdir grimorio && cd grimorio
curl -LO https://raw.githubusercontent.com/hubertdungen/grimorio/main/docker-compose.yml
docker compose up -d
```

Depois abre `http://IP-DO-SERVIDOR:8107`. No primeiro arranque o contentor descarrega os dados das cartas (~11 MB) para
o volume `grimorio`, onde ficam também os teus decks, perfis e jogos. Sem o Compose:
`docker run -d --name grimorio -p 8107:8107 -v grimorio:/data --restart unless-stopped ghcr.io/hubertdungen/grimorio`.

- **Definições**, num ficheiro `.env` ao lado do `docker-compose.yml`: `GRIMORIO_OWNER=onome` para um só utilizador
  (sem perfis); `GRIMORIO_PORT=8200` para outra porta; `GRIMORIO_BIND=127.0.0.1` atrás de um proxy com login, para que
  só o proxy chegue à app e o cabeçalho `Remote-User` que ele envia dê a cada login os seus decks;
  `GRIMORIO_TAG=1.13.110` para ficar numa versão.
- **Atualizar:** `docker compose pull && docker compose up -d`. Antes de uma versão nova abrir a base de dados, vai uma
  cópia para `backups/` no volume.
- **Compilar tu mesmo:** clona este repositório e corre `docker compose up -d --build`.
- O Coliseu, os torneios, a Arena e o Forge Play correm o Forge dentro do contentor. A janela clássica do Forge no
  browser (noVNC) precisa da instalação a partir do código, abaixo.

### A partir do código (sem a imagem)

Põe o Grimório num servidor em casa (um mini PC, um portátil antigo, um NAS com Linux) e abre-o em todos os
telemóveis, tablets e computadores da casa. O Coliseu corre o Forge em **Docker** e o *Jogar contra o Forge* funciona no
browser. Feito em Ubuntu 24.04 (outros Debian/Ubuntu recentes devem
servir); precisa de ~4 GB de RAM livre para os jogos e ~3 GB de disco.

```bash
# 1. Git, Python, Node.js 22 and Docker
sudo apt update && sudo apt install -y git python3 bzip2 curl unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER   # depois sai da sessão e volta a entrar

# 2. Grimório
git clone https://github.com/hubertdungen/grimorio.git && cd grimorio
D=~/.local/share/grimorio && mkdir -p $D/forge

# 3. Forge 2.0.15 (o motor de regras)
curl -L https://github.com/Card-Forge/forge/releases/download/forge-2.0.15/forge-installer-2.0.15.tar.bz2 | tar -xj -C $D/forge

# 4. Dados das cartas, já feitos, da última versão (ou constrói-os com build/build.sh, ~45 min)
curl -L -o /tmp/grimorio-data.zip https://github.com/hubertdungen/grimorio/releases/latest/download/grimorio-data.zip
unzip -o /tmp/grimorio-data.zip -d $D

# 5. Compila a app web e instala-a em ~/.local/share/grimorio/app
(cd web && npm ci) && ./deploy.sh

# 6. Arranca e abre http://IP-DO-SERVIDOR:8107 em qualquer aparelho da casa
python3 $D/app/server.py --host 0.0.0.0 --port 8107
```

**Arrancar com o servidor** (serviço systemd do utilizador):

```ini
# ~/.config/systemd/user/grimorio.service
[Unit]
Description=Grimório
After=network-online.target

[Service]
ExecStart=/usr/bin/python3 %h/.local/share/grimorio/app/server.py --host 0.0.0.0 --port 8107
Restart=on-failure

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload && systemctl --user enable --now grimorio
sudo loginctl enable-linger $USER   # continua a correr depois de saíres da sessão
```

- **Quem joga:** por omissão cada pessoa escolhe ou cria um perfil («Quem está a jogar?»). Para um só utilizador,
  acrescenta `--owner oteunome`.
- **Fora de casa:** nunca abras a porta 8107 à internet assim. Põe-na atrás de um login (um proxy como Caddy +
  Authelia, Cloudflare Tunnel com Access, ou Tailscale); o utilizador do login chega no cabeçalho `Remote-User` e cada
  pessoa tem os seus decks.
- **Atualizar:** `cd grimorio && git pull && ./deploy.sh` e depois `systemctl --user restart grimorio`.
- **Cópias:** vê a secção seguinte.

## Cópias e sincronização na nuvem

Tudo o que crias fica na tua própria instalação (`grimorio.db` na pasta de dados). Há duas formas opcionais de o
guardar, ambas grátis e ambas em **Definições › Dados e cópias**:

- **Exportar tudo** descarrega um ficheiro `.grimorio` (decks, perfis, testes, torneios, apostas, ratings e as capas
  dos decks). **Importar** repõe-no: por omissão *junta* (não se perde nada, ganha a versão mais recente de cada deck)
  ou *substitui* tudo; antes disso guarda sempre os dados atuais ao lado (`grimorio.db.before-import-…`).
- **Sincronizar com uma pasta na nuvem** mantém vários computadores iguais através de qualquer app grátis que sincronize
  uma pasta. O Grimório trabalha sempre na cópia local, por isso funciona sem rede (num avião, p.ex.): a app leva e traz
  as alterações quando a rede voltar. Cada computador escreve só o seu ficheiro nessa pasta e junta os dos outros.

| App grátis | Espaço grátis | Conta | Windows / macOS / Linux / Android |
|---|---|---|---|
| Google Drive para computador | 15 GB (partilhados com o Gmail) | Google | ✓ / ✓ / — (usa Syncthing ou Nextcloud) / app |
| OneDrive | 5 GB | Microsoft | ✓ (já vem no Windows) / ✓ / cliente não oficial / app |
| Dropbox | 2 GB | Dropbox | ✓ / ✓ / ✓ / app |
| Syncthing | sem limite (sem nuvem: os teus aparelhos sincronizam diretamente) | nenhuma | ✓ / ✓ / ✓ / Syncthing-Fork |
| Nextcloud | depende do fornecedor, ou o teu próprio servidor | Nextcloud | ✓ / ✓ / ✓ / app |
| iCloud Drive | 5 GB | Apple | iCloud para Windows / ✓ / — / — |

**Google Drive em 3 passos.** 1) Instala o *Google Drive para computador* e entra na conta (no Windows aparece o disco
`G:` com *O meu disco*). 2) No Grimório: Definições › Dados e cópias › marca *Sincronizar com uma pasta na nuvem*,
escolhe a sugestão *Google Drive* (`G:\O meu disco\Grimorio`) e carrega em *Usar esta pasta*. 3) No outro computador, a
mesma conta Google e a mesma pasta. Pronto.

**Syncthing em 3 passos** (sem conta, nada na nuvem de ninguém). 1) Instala o Syncthing nos dois aparelhos
([syncthing.net](https://syncthing.net); no Android: *Syncthing-Fork*). 2) Junta cada aparelho ao outro e partilha uma
pasta, p.ex. `~/Sync/Grimorio`. 3) Escolhe essa pasta no Grimório nos dois. Os aparelhos sincronizam quando estão ambos
ligados.

Se o mesmo deck mudou em dois computadores entre duas sincronizações, ganha o mais recente e o outro fica como
*«nome (conflito)»*: nunca se perde uma versão. Um torneio ainda a decorrer chega em pausa ao outro computador (só um o
joga de cada vez). Num servidor com login, cada pessoa exporta e importa só os seus dados; a pasta na nuvem é para
computadores e servidores de um só dono.

## Funcionalidades

- **Construção de decks para todos os formatos** — legalidade, objetivos próprios de cada formato, conselhos para a base de mana, curva, orçamento, brackets.
- **Sugestões inteligentes e explicadas** — embeddings de texto + EDHREC + decks reais + combos + o teu próprio gosto; em tempo real enquanto constróis.
  Seguem o plano do teu deck (tribos, encantamentos, artefactos, marcadores, fichas…) e cada uma diz que cartas tuas
  alimenta, que lacuna preenche ou que combo completa.
- **Começa à tua maneira** — escolhe 3–10 cartas (ou um comandante) e deixa-o completar o deck, constrói à mão, importa, ou descreve uma ideia.
- **Importar** do TappedOut, Moxfield, Archidekt, MTGGoldfish, Deckstats, MTGTop8 e Scryfall — perfis inteiros (como
  decks teus, da comunidade ou de um amigo), ilustrações de carta e capas personalizadas, sideboard e maybeboard.
  Pesquisa decks públicos do Archidekt com filtros. *Exportar / Importar decks*, na Biblioteca, leva todos os teus decks
  ou uma seleção (um ficheiro do Grimório com capas, ilustrações, sideboard e notas, ou listas .txt) e traz vários
  ficheiros de uma vez (.txt, .dek, .csv, .zip ou listas coladas), com uma pré-visualização antes de guardar.
- **Pesquisa por palavras, em qualquer língua** — «criaturas lendárias humano com marcadores +1/+1», «terrenos que
  compram cartas», «lands draw», «抽牌的地» ou a sintaxe do Scryfall (`t:`, `o:`, `mv<=`); com ou sem acentos; mais de
  35 funções das cartas (remoção, compra, mill, dano direto, blink, stax…) para filtrar.
- **Pesquisa pelas respostas ao que te vence** — «sideboard contra mill», «anti encantamentos», «bom contra
  planeswalkers», «ódio a cemitério», «contra voadores» em qualquer das 5 línguas: 15 ameaças (encantamentos,
  artefactos, planeswalkers, cemitério, mill, fichas, voadores, combo, controlo, aggro, dano direto, descarte, ganhar
  vida, ramp, hexproof), as melhores respostas primeiro, cada carta com o porquê, e junta-se à cor, tipo, custo e
  formato («… brancos até 2 em modern»).
- **Painel de análise** — números principais, curva de mana por criaturas e o resto, queijinhos de cores (o que os
  custos pedem vs. o que os terrenos dão), probabilidades da mão inicial, como o deck ganha e como perde, se o
  sideboard cobre o que o venceu, as cartas que ganham ou ficam presas na mão nos jogos, e um ⓘ a explicar cada número.
- **Universo 3D de cartas** — regiões por função que mostram o que falta ao teu deck, o desempenho de cada carta nos
  jogos com trocas sugeridas, constelações dos arquétipos do meta e um laço para achar as melhores cartas de qualquer zona.
- **Combos e pacotes de sinergia**, comparação de decks (com o porquê de um deck parecido ter melhor rating: interação,
  curva, terrenos, staples, objetivo) e deteção de duplicados.
- **Mesa do Forge Play estável e viva** — tamanho fixo escalado ao ecrã (deitada no PC e tablet, ao alto no telemóvel):
  as zonas não saltam com cartas novas nem com a barra do browser e as filas cheias dividem-se em mais linhas (até 4 por
  lado) com o tamanho de carta que escolheste. As cartas deslizam
  entre jogadas, largar uma aura, remoção ou equipamento em cima de uma criatura escolhe-a como alvo, scry e vigiar em dois
  montes, procurar na biblioteca numa grelha com filtro e o veneno a subir no ☠.
- **Mesa livre online, a solo e em torneio** — jogos entre amigos em que cada um mexe nas suas cartas como numa mesa a
  sério (arrastar, virar, marcadores, fichas e cópias em ficha de qualquer carta, notas nas cartas, vida, veneno, energia,
  dano de comandante, monarca, dia/noite). Fases do turno com desvirar e comprar automáticos, feitiços com alvos numa
  pilha partilhada (arrasta um Counterspell para cima do feitiço), bloqueios arrastados para os atacantes, ataques a
  planeswalkers e battles, poder/resistência reais com equipamentos, auras e anthems, procurar na biblioteca e espreitar
  em segredo a mão de outro jogador. Perspetiva, dados 3D que se pegam e atiram (o amigo vê o mesmo lançamento do lado
  dele), caneta que brilha e cujo rasto desaparece, o cursor de cada jogador como uma pequena mão da cor dele, e conversa
  com @cartas e #regras. Mãos e grimórios escondidos no servidor. Antes do jogo, um lobby 3D com as caixas dos decks de
  todos e a moeda ao ar; sideboard entre os jogos de uma série; Two-Headed Giant a quatro. Amigos sem decks sentam-se com
  um deck emprestado, do meta ou colado. Mesa a solo para testar decks e torneios de mesa livre.
- **Mesa estrita entre pessoas** — abre uma sala como *Estrita* e o Forge faz cumprir todas as regras (mana, pilha,
  combate, alvos) enquanto cada jogador vê a mesa no seu próprio ecrã, como em Jogar contra o Forge: 1 contra 1, todos
  contra todos a 3–4 jogadores ou Two-Headed Giant, nas salas, na Taverna e nos torneios (marcados com ⚖). Quem ganha a
  moeda escolhe se começa a jogar ou a comprar, e quem deixa uma decisão pendente 5 minutos perde o jogo, para as mesas
  nunca ficarem paradas.
- **Mecânicas à vista em todas as mesas** — veneno e energia, lealdade dos planeswalkers a subir e a descer, battles,
  sagas, cartas de duas faces e MDFC, cartas flip, viradas para baixo, cópias, emblemas, auras e equipamentos presos,
  monarca, iniciativa, dia/noite, phasing, mutate e cartas que voltam do cemitério com animação.
- **Torneios de equipas a sério** — 2 contra 2 à mesma mesa ou Two-Headed Giant (vida partilhada), equipas equilibradas
  por formato e por rating, gerador mais justo. Os jogos contra o Forge contam para os ratings.
- **Assistente de IA com memória** — cada deck guarda o que pediste, o que a IA disse e o que aplicaste, e a IA recebe
  esse histórico; corta exatamente o excesso acima de 60 (ou 100 em Commander).
- **Torneio misto** — bots do Forge e pessoas no mesmo quadro: cada deck «joga o dono» ou «joga o bot»; bot contra bot
  vai ao simulador, pessoa contra bot ao Forge Play (convidados também) e pessoa contra pessoa à mesa livre ou à mesa
  estrita.
- **Two-Headed Giant mais fiel às regras** — vida partilhada (30), veneno da equipa a perder aos 15, a equipa que começa
  não compra no 1.º turno, e na réplica os turnos contam-se por equipa («Turno 9 — C», «Turno 9 — D»).
- **Cartas do tamanho que quiseres** — em Definições › Mesa, na réplica e no Forge Play: automático ou 48–128 px, com os
  terrenos ao mesmo tamanho; nada sai do lado do jogador — quando não cabe, empilha (terrenos iguais num monte ×N).
- **Forge Play claro e certeiro** — cada pedido diz por palavras simples o que fazer («Escolhe a criatura que o Rancor
  vai encantar») e mostra a carta que pede, com moldura vermelha quando o efeito prejudica a carta escolhida e verde
  quando a ajuda; uma pilha numerada (1 resolve a seguir) mostra o alvo de cada item e quem o controla; escolher uma carta
  tua para um efeito prejudicial pergunta «Esta carta é tua — exilar mesmo assim?». Alvos debaixo da pilha, «Ativar?»
  antes de uma habilidade, pagar sozinho só quando é óbvio, Cancelar em todo o lado, bloquear a sério; largar uma carta
  numa criatura ou na esfera de um jogador escolhe-a como alvo, e largar um atacante num planeswalker ou battle ataca-o.
  Jogar do topo da biblioteca (Courser of Kruphix, Future Sight…), nomear cartas com uma caixa de pesquisa, cartas
  reveladas em imagem e sideboard entre jogos num ecrã com as imagens das cartas. Uma moeda 3D com a cara de cada jogador
  decide quem começa e, a partir do 2.º jogo de uma série, escolhe quem perdeu o anterior; um relógio de torneio opcional
  dá-te uns segundos para responder (S para mais tempo). Se o Forge falhar a meio, o jogo acaba sem contar e a partida
  volta a esperar; o «voltar» do telemóvel fica dentro da app.
- **Ciclos infinitos de uma vez** — Heliod + Spike Feeder e afins usam o atalho das regras (vida ∞) e o adversário sem
  outra via desiste; Blood Moon mostra que os terrenos não básicos são Montanhas; moer com exílio diz de onde vem.
- **Estrelas brancas por desempenho e galeria de troféus** — até 4★ pelos pontos e 2★ pelo desempenho nos pódios; taças
  em 3 linhas e a vista do deck com todos os troféus. No Construir, categorias que abrem e fecham e «+ Maybeboard».
- **Mesa mais viva** — dano que se lê (⚔ causado, ✕ sofrido, ↠ atropelar), golpes que voam da origem até ao alvo no
  estilo do atacante (garras, fogo, relâmpagos…) e fazem tremer a mesa, cartas que racham e se estilhaçam, se desfazem
  no exílio ou são puxadas para a permanente que as guarda, mana a voar do terreno para o feitiço, entradas próprias para
  terrenos especiais (fetch, shock, lendários, de qualquer cor…) e keywords em ação (ímpeto, alcance, toque mortífero,
  enjoo de invocação). Sons com volume para cada tipo; em combate a mesa avermelha e cada atacante bloqueado e os seus
  bloqueadores têm o mesmo número e cor (⚔ 1 / 🛡 1) com uma linha entre eles; padrões de tapete para o teu lado (10,
  escolhidos a meio do jogo), que os outros jogadores veem online.
- **A esfera da vida** — a tua vida é uma esfera de vidro em 3D com um fluido de partículas lá dentro, com as cores do
  deck e da mana do teu campo de batalha; o nível segue a tua vida, o veneno aparece ao lado, e o dano, as auras, o
  cemitério, o exílio e uma biblioteca a acabar mudam o que está lá dentro. Reage com física: os golpes abanam-na e
  deixam a cor do atacante, podes pegar nela e atirá-la (online todos a veem) e parte-se conforme a forma como perdeste.
  As equipas e o Two-Headed Giant partilham uma esfera da equipa, maior. Em Definições › Mesa escolhes o estilo, a
  animação, o tamanho e a qualidade, e os aspetos anteriores ficam como opção (esfera plana, líquido simples, partículas
  estilizadas). Deixa o rato em cima dela uns segundos (no ecrã tátil, toca e mantém) para abrir a ficha secreta
  *A esfera por dentro*, com gráficos do que pesa nela.
- **Atualizações e app** — os pacotes para Windows e Linux atualizam-se sozinhos, com um aviso no ecrã; a app Android
  avisa quando há um .apk mais novo; as atualizações do servidor esperam pelos jogos do Forge Play e mantêm as páginas
  abertas a funcionar.
- **Assistente de IA (opcional)** — chaves de vários fornecedores, modelos mais recentes detetados sozinhos; muda o
  deck diretamente (trocas, quantidades, substitutos para qualquer carta) com um clique.
- **Coliseu (IA do Forge)** — IA contra IA com regras reais (Bo1/Bo3, sideboard inteligente, aprendizagem), todos contra
  todos a 3–4 jogadores e mesas de Commander, um tabuleiro animado com a pilha ao vivo, relatórios e melhorias sugeridas.
- **Joga tu contra o Forge** — a mesa do próprio Grimório: um clique levanta a carta e arrastá-la para a mesa joga-a
  (ou duplo clique; só acende o que podes pagar), ao passar por cima da mão as outras abrem espaço, T vira (tap) a carta
  debaixo do rato e F vira-a ao contrário; séries Bo3/Bo5 com sideboard entre jogos e torneios em que jogas tu os jogos do
  teu deck; arrastas criaturas para atacar e bloquear, arrumas o teu lado à vontade, a pilha, as escolhas, scry e procurar
  na biblioteca na própria página, Enter para passar e Shift+Enter (ou Shift+Espaço) para acabar o turno. Nos ecrãs
  táteis, tocar numa carta abre «Jogar» e o relógio de resposta fica em pausa enquanto escolhes. Funciona num servidor e
  nos pacotes para computador (sem Docker); o Commander usa a janela clássica do Forge (servidor com Docker).
- **Réplicas de todos os jogos** — os jogos de torneio que as pessoas jogam (no Forge Play, na mesa estrita ou na mesa
  livre) podem ver-se outra vez com ▶, e **Os meus jogos** guarda os teus últimos 60 jogos contra o Forge e os jogos de
  mesa livre das tuas salas, com vitórias e derrotas vistas do teu lugar. A mão do adversário fica escondida.
- **Torneios, ligas e campeonatos** — eliminação simples e dupla, suíço, liga, mesas, gauntlet, rei da colina, grupos +
  eliminação e equipas; casual com ou sem formatos misturados; gerador de torneios, árvore ao vivo, pódio e histórico, liga dos campeões e dos pódios, troféus
  de ouro, prata, bronze e platina nos decks que ganham, ranked ou casual; apostas com moedas a fingir (nada se compra,
  sem dinheiro a sério). Criar um torneio leva três passos (formato e sistema, decks, resumo); a vista ao vivo mostra o
  progresso, o que se está a jogar, quando é a tua vez, os últimos resultados com réplicas e o caminho do teu deck na
  árvore; o registo é uma galeria com pesquisa, filtros e vista em grelha ou em lista.
- **Regras de partida à tua escolha:** um tempo limite por jogo e o que acontece quando acaba. Se uma partida ficar
  empatada, escolhes como se decide: empate normal, por pontos (a mesma conta das estrelas vermelhas), por vida,
  contra-relógio, tudo junto, prolongamento ou melhor seed. Os torneios casuais podem mudar a vida inicial (20 a 50) e o
  rei da colina leva até 40 decks e 1 a 3 voltas. As estrelas pesam tudo isto: uma vida inicial mudada, um jogo que acaba
  pelo relógio e uma partida decidida no desempate contam de forma diferente de uma vitória limpa.
- **Um fim de jogo claro:** quem venceu, o lugar de cada um, a vida final e quando saiu, com uma pedra a cair na mesa de
  cada jogador. Dourada para quem venceu e preta para quem perdeu a dois, números romanos nas mesas.
- **Ratings e ranking** — 0–6 estrelas por deck (Elo por formato, mais um rating casual à parte), estrelas brancas e
  número de troféus, filtros meus / amigos / comunidade / meta, hall da fama e galeria de troféus, alimentados por testes, torneios e uma Arena automática opcional.
- **Online e amigos** — o separador Online tem **＋ Criar sala** (com amigos, com bots do Forge ou a solo; mesa livre ou
  estrita, 2–4 jogadores, Two-Headed Giant) e **🔗 Entrar com um link**. Cada sala tem um bloco de convite com o link,
  Copiar, Partilhar e um código QR, e o painel Partilhar abre o Grimório à internet com um túnel gratuito da Cloudflare
  num clique (ou um endereço teu). Quem abre o link entra com um deck seu, sem conta, no browser ou na sua própria app do
  Grimório (Windows, Linux, Android) com os seus decks e definições; as páginas de convite abrem na língua de quem as
  visita. Qualquer instalação pode alojar, também os pacotes para computador. Convites de amigos com link e QR, os decks
  dos amigos como fonte nos torneios e na Arena, e etiquetas com a origem de cada deck (meta, meu, amigo, comunidade).
- **A Taverna** — um sítio para os teus amigos em Coliseu › Taverna, alojado no teu próprio Grimório: os membros entram
  com um link de convite ou QR e veem quem está online ou a jogar, numa conversa com @menções, cartões de #deck que se
  abrem e copiam, reações, respostas, mensagens afixadas e «Propor um jogo». Os membros abrem ali mesas livres ou
  estritas e quem aloja faz torneios entre eles; a Prateleira guarda decks para ver, copiar ou defrontar, dispostos numa
  mesa 3D; o Hall da Fama guarda o pódio, a classificação e os resultados recentes, e conta sozinho os jogos feitos nas
  salas da Taverna (os jogos em papel juntam-se à mão). Quem aloja pode fechá-la (fica só para ler) ou apagá-la.
- **📖 Biblioteca de regras** — keywords, regras ou nomes de cartas em qualquer língua (também pela câmara):
  Comprehensive Rules, rulings oficiais e uma explicação opcional da IA. Em qualquer ecrã, uma mecânica a negrito mostra a
  regra com o rato por cima e abre as Regras numa janela; os símbolos de mana aparecem como símbolos, não como {T}. As
  Regras têm também o **Guia do Grimório**, interativo: cada área e a sua barra de ferramentas explicadas, os gestos da
  mesa com as tuas teclas, o que a esfera da vida mostra e seis guias passo a passo. No Forge Play, «📖 Regras rápidas»
  responde enquanto escreves.
- **Proxies** — lista com as edições para sites de proxies, ZIP com as imagens, ou um PDF pronto como as gráficas
  pedem: papel, margens, tamanho da carta, espaço entre cartas, bleed (preto, uma cor ou a margem da carta esticada),
  guias de corte por carta, marca de água e frente e verso. Também entram os tokens que o deck cria (detetados, com quantos de cada) e as sugestões do Grimório para testar.
- **À mesa** — contador de vida (até 6 jogadores), dados em 3D e leitor de cartas pela câmara com moldura de mira (no
  telemóvel e no tablet abre a câmara em ecrã inteiro).
- **Bots predefinidos** — o perfil da IA do Forge para o teu deck e para os adversários no Laboratório, nos torneios e
  na Arena; uma barra mostra o que está a decorrer e leva ao visualizador em direto.
- **Draft e Selado** — abre packs reais de qualquer um de 160 sets (os boosters do próprio Forge): faz o draft numa
  mesa de 8 com bots do Forge, vê 8 bots a fazê-lo, ou abre 6 packs para selado. Os bots montam os decks de 40, o teu
  pool vira um deck Limitado no Construir e segue-se um torneio suíço — o Forge joga os teus jogos ou jogas tu no Forge Play.
- **Contra o que perdes** — as sugestões de sideboard leem os teus testes: os tipos de cartas que te vencem
  (criaturas, cemitério, artefactos…) e respostas nas tuas cores que a IA sabe lançar, primeiro as que os sideboards
  do meta levam. As cartas que a IA do Forge nunca lança ficam assinaladas.
- **Ratings do deck na Análise** — estrelas normal, todos os jogos, objetivo e casual, com Elo e jogos, as estrelas
  dos troféus e cada troféu ganho (abre o torneio).
- **IA do Forge mais esperta** — o Grimório corrige o Forge onde jogava mal decks reais: terrenos pela cor que a mão
  precisa (fetchlands incluídos), Urza's Saga, o combo Heliod + Spike Feeder, Food na altura certa, vitória pelo Maze's
  End, decks de storm (Wish, Manamorphose), Wrath of the Skies, alvos do Path to Exile e auras empilhadas. O sideboard
  automático nunca mete cartas que a IA não lança nem tira um 4-of.
- **Torneio ao vivo** — salta para o jogo seguinte da mesma partida (ou espera por ele), o deck em que apostaste fica
  do teu lado da mesa e os outros torneios a decorrer aparecem ao lado das apostas, a um clique.
- **Uma mesa para telemóvel e tablet** — num jogo a mesa ocupa o ecrã todo nas duas orientações, com cartas maiores: o
  cabeçalho e a coluna lateral vão para gavetas e uma só barra junta o pedido, a mana, OK / Acabar o turno e o relógio. No
  modo tátil, manter premido faz o que o botão direito ou passar o rato fazem no computador, e as Definições e o guia
  mostram os gestos de toque. As mesas de 3–4 jogadores usam gavetas: tu e um adversário em tamanho inteiro, um botão
  por adversário com vida, mão e ⚔ quando te ataca, uma vista que muda sozinha quando te atacam ou tens de escolher um
  alvo, e ⊞ para ver todos (também no PC, se quiseres).
- **Perfis** — uma instalação, vários jogadores, cada um com os seus decks.
- **Instalável** como PWA em telemóveis e tablets; pensado para ecrãs táteis. No telemóvel a mesa ao vivo tem zoom
  (− / + / ajustar), o ecrã não se apaga com o Grimório aberto (Definições › Ecrã) e o ecrã inteiro fica ao alto. Se uma rede bloquear scryfall.io (trabalho, escola), as imagens das cartas passam pelo teu servidor (automático, ou Definições › Imagens das cartas); as imagens próprias de decks importados (TappedOut, Archidekt) também.

### Como o Grimório aprende

As sugestões melhoram quanto mais deixares os bots jogar os teus decks no Coliseu (testes, torneios e a Arena
automática). Cada jogo regista que cartas foram compradas, lançadas ou ficaram presas na mão, quanto cada carta
contribuiu para a verdadeira condição de vitória do deck (dano, moer, veneno, combo, controlo…), o que venceu o deck,
e a classificação do deck (estrelas). Com isso, o Grimório:

- sugere cartas que respondem ao que te vence;
- propõe trocas inteligentes — *«troca X por Y»* com o motivo, com base na contribuição para a vitória, na utilização,
  na eficiência de mana, no papel em combos/sinergias e no preço;
- ajusta o plano de sideboard entre jogos;
- atualiza o rating de cada deck.

> **Dica:** antes de confiares nas sugestões, faz algumas séries Bo3 contra decks do meta (ou deixa a Arena ligada
> durante a noite) — 10 ou mais jogos por deck é um bom começo.

## Configuração para programadores

Linux (testado em Ubuntu 24.04), **Python 3.10+**, **Node.js 20+**, ~4 GB de RAM livre para os jogos, ~2 GB de disco.
O Forge corre em **Docker** quando está instalado (a predefinição num servidor Linux) ou num **Java 17** local
(`GRIMORIO_RUNTIME=local`, `GRIMORIO_JAVA=/path/to/java`). A construção dos dados corre em Docker.

```bash
git clone https://github.com/hubertdungen/grimorio.git && cd grimorio

# 1. Forge 2.0.15 (rules engine): download "forge-installer-2.0.15.tar.bz2" from
#    https://github.com/Card-Forge/forge/releases/tag/forge-2.0.15 and extract it to ~/.local/share/grimorio/forge
mkdir -p ~/.local/share/grimorio/forge && tar -xjf forge-installer-2.0.15.tar.bz2 -C ~/.local/share/grimorio/forge

# 2. Card data (Scryfall + Commander Spellbook, embeddings, 3D map). Takes ~45 min the first time.
build/build.sh
python3 build/meta_mtgtop8.py --max-decks 400      # optional: recent tournament decks for the meta

# 3. Build the web app, compile the Forge launcher and install to ~/.local/share/grimorio/app
(cd web && npm ci) && ./deploy.sh

# 4. Run it and open http://localhost:8107
python3 ~/.local/share/grimorio/app/server.py --port 8107
```

Em resumo: 1. descarrega o Forge 2.0.15 (o motor de regras) e extrai-o para `~/.local/share/grimorio/forge`;
2. constrói os dados das cartas (cerca de 45 min da primeira vez; o meta do MTGTop8 é opcional); 3. constrói a app web,
compila o lançador do Forge e instala tudo em `~/.local/share/grimorio/app`; 4. arranca o servidor e abre
http://localhost:8107.

Opções: `--host`, `--port`, `--data-dir` (ou `GRIMORIO_DATA_DIR`), `--owner` (ou `GRIMORIO_OWNER`: um único
utilizador fixo). Sem `--owner`, o servidor funciona em modo de perfis; atrás de um proxy com login, o utilizador vem do
cabeçalho `Remote-User`.

Ambiente de execução do Forge: `GRIMORIO_RUNTIME=docker|local` (predefinição: docker quando o comando `docker` existe,
exceto no Windows), `GRIMORIO_JAVA` (executável do java), `GRIMORIO_FORGE_DIR` (predefinição `<data>/forge`). O modo
local precisa dos perfis de IA e dos scripts de cartas do Grimório (`forge-ext/ai`, `forge-ext/cardsfolder`) copiados
para a pasta do Forge; os pacotes fazem isto por ti. Pacotes para computador: `packaging/build.py` e
`.github/workflows/release.yml`.

## Estrutura do projeto

| Caminho | O quê |
|---|---|
| `server.py` | servidor HTTP só com a biblioteca padrão: API, decks (SQLite), perfis, importações, proxies |
| `backup.py` | exportar/importar cópias `.grimorio` e a sincronização opcional por pasta na nuvem (regras da junção, ratings refeitos) |
| `sim.py`, `build/forge/` | executor do Forge (Docker ou Java local) e o lançador `GrimorioSim` (eventos exatos do jogo, ajustes à IA, dicas de IA por carta) |
| `tournament.py`, `ratings.py` | torneios e ratings / Arena |
| `guests.py`, `rooms.py`, `share.py` | amigos e online: links de convite e modo convidado, salas online (jogos e torneios), o túnel público num clique |
| `playnet.py`, `build/forge/GrimorioNet.java` | Forge Play: a ponte com o Forge para os teus jogos na mesa do Grimório (estado, pedidos e escolhas em JSON) |
| `rules.py`, `artfolder.py` | pesquisa nas Comprehensive Rules; artes próprias de uma pasta (Drive, GitHub) |
| `deck_import.py`, `ia.py`, `play.py` | importadores de sites, fornecedores de IA opcionais, jogar contra o Forge (noVNC, só com Docker) |
| `build/` | pipeline de dados (Scryfall, embeddings, UMAP, combos, fichas, meta) |
| `web/` | front end em React + Vite |
| `packaging/` | pacotes para computador Windows/Linux: lançador (janela da aplicação, atualizações automáticas, cópias da base de dados), pacote e construtor de dados |

## Próximos passos

- App para Android (APK) — vê [docs/ROADMAP.md](docs/ROADMAP.md) (em inglês).
- Duas edições: **Grimório Full** (com o Forge Play e o jogo online) e **Grimório Lite** (o resto, um download mais leve).
- Um interruptor «abrir à rede de casa» na aplicação para computador.

## Créditos e aspetos legais

Dados e imagens das cartas: [Scryfall](https://scryfall.com) · combos: [Commander Spellbook](https://commanderspellbook.com)
· meta: [EDHREC](https://edhrec.com) e [MTGTop8](https://www.mtgtop8.com) · motor de regras: [Forge](https://github.com/Card-Forge/forge) (GPL-3.0).

Grimório is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved/endorsed
by Wizards. Portions of the materials used are property of Wizards of the Coast. © Wizards of the Coast LLC.

*O Grimório é Conteúdo de Fãs não oficial, permitido ao abrigo da Política de Conteúdo de Fãs da Wizards of the Coast.
Não é aprovado/apoiado pela Wizards. Partes dos materiais utilizados são propriedade da Wizards of the Coast.
© Wizards of the Coast LLC.*

## Licença

Licença dupla. O código do próprio Grimório está sob a [PolyForm Noncommercial License 1.0.0](LICENSE): podes usá-lo, estudá-lo, alterá-lo e partilhá-lo de graça para qualquer fim não comercial (uso pessoal, projetos de hobby, clubes, escolas, associações). Vendê-lo ou usá-lo para ganhar dinheiro precisa de autorização escrita. As partes do Forge em [`build/forge/`](build/forge) e [`build/play/`](build/play) continuam sob a [GPL-3.0](build/forge/LICENSE), como o próprio Forge. As versões até à 1.13.115 saíram sob a GPL-3.0 e mantêm essa licença. Pormenores no [NOTICE](NOTICE).


<p align="center"><a href="https://dlforge.dungenlabs.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/branding/dlforge-logo-negative.svg"><img src="docs/branding/dlforge-logo.svg" alt="DL Forge" width="120"></picture></a></p>
