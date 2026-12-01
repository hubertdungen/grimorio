[English](README.md) · [Português](README.pt.md) · [Español](README.es.md) · [Deutsch](README.de.md) · **简体中文**

<p align="center"><img src="web/public/logo.svg" width="112" alt="Grimório"></p>

<h1 align="center">Grimório</h1>

<p align="center"><a href="AI-DECLARATION.md"><img src="https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2" alt="AI-DECLARATION: copilot"></a></p>

**构筑、测试你的万智牌（Magic: The Gathering）套牌，再让它们上场一较高下——建议都附带理由，有真正的 AI 对 AI 对局，你也可以亲自和 Forge 对战。**

Grimório 是一款免费的套牌构筑工具，支持所有赛制（指挥官 Commander、摩登 Modern、纯铁 Pauper、标准 Standard、薪传 Legacy……），直接在你自己的电脑上运行。
它综合牌张文字、真实赛事套牌、EDHREC 数据和 Commander Spellbook 的组合技来推荐卡牌，*并告诉你为什么推荐*；
它还会用开源的 [Forge](https://github.com/Card-Forge/forge) 规则引擎让你的套牌和其他套牌对战，
你可以观看对局、阅读报告，然后把套牌调得更好。

你也可以亲自上桌：在 Grimório 自己的牌桌上和 Forge 对战，或在完整规则下和好友对战，举办带排名的赛事、联赛和锦标赛，还能为好友开设在线房间和酒馆——电脑、平板、手机都能用。

界面支持 **English**（默认）、**Português**、**Español**、**Deutsch** 和 **简体中文**（设置 › 语言）。

## 截图

<table>
<tr><td width="50%"><a href="docs/img/home.jpg"><img src="docs/img/home.jpg" alt="首页"></a><br><sub>首页</sub></td><td width="50%"><a href="docs/img/build.jpg"><img src="docs/img/build.jpg" alt="构筑：任意语言的自然搜索、牌表与建议"></a><br><sub>构筑：任意语言的自然搜索、牌表与建议</sub></td></tr>
<tr><td width="50%"><a href="docs/img/suggestions.jpg"><img src="docs/img/suggestions.jpg" alt="按作用分类的建议、组合技与真实套牌"></a><br><sub>按作用分类的建议、组合技与真实套牌</sub></td><td width="50%"><a href="docs/img/analysis.jpg"><img src="docs/img/analysis.jpg" alt="分析：法术力曲线、颜色、起手概率与套牌如何获胜"></a><br><sub>分析：法术力曲线、颜色、起手概率与套牌如何获胜</sub></td></tr>
<tr><td width="50%"><a href="docs/img/universe.jpg"><img src="docs/img/universe.jpg" alt="宇宙：所有卡牌的 3D 地图"></a><br><sub>宇宙：所有卡牌的 3D 地图</sub></td><td width="50%"><a href="docs/img/library.jpg"><img src="docs/img/library.jpg" alt="牌库：封面、星级、奖杯与对比"></a><br><sub>牌库：封面、星级、奖杯与对比</sub></td></tr>
<tr><td width="50%"><a href="docs/img/sideboard.jpg"><img src="docs/img/sideboard.jpg" alt="备牌：针对测试中输给的对象的应对牌"></a><br><sub>备牌：针对测试中输给的对象的应对牌</sub></td><td width="50%"><a href="docs/img/ratings.jpg"><img src="docs/img/ratings.jpg" alt="评分：每副套牌的星级与自动 Arena"></a><br><sub>评分：每副套牌的星级与自动 Arena</sub></td></tr>
<tr><td width="50%"><a href="docs/img/game.jpg"><img src="docs/img/game.jpg" alt="竞技场：观看 Forge 用你的套牌对战，堆叠实时显示"></a><br><sub>竞技场：观看 Forge 用你的套牌对战，堆叠实时显示</sub></td><td width="50%"><a href="docs/img/forgeplay.jpg"><img src="docs/img/forgeplay.jpg" alt="亲自对战 Forge：带编号阻挡的战斗"></a><br><sub>亲自对战 Forge：带编号阻挡的战斗</sub></td></tr>
<tr><td width="50%"><a href="docs/img/stack.jpg"><img src="docs/img/stack.jpg" alt="清晰的请求：Oblivion Ring 的目标、「你的」/「对手的」标签与编号堆叠"></a><br><sub>清晰的请求：Oblivion Ring 的目标、「你的」/「对手的」标签与编号堆叠</sub></td><td width="50%"><a href="docs/img/multiplayer.jpg"><img src="docs/img/multiplayer.jpg" alt="对战 Forge 的双头巨人：玩家抽屉与队伍法球"></a><br><sub>对战 Forge 的双头巨人：玩家抽屉与队伍法球</sub></td></tr>
<tr><td width="50%"><a href="docs/img/orb.jpg"><img src="docs/img/orb.jpg" alt="生命球：套牌颜色、受到伤害、中毒与双头巨人的团队球"></a><br><sub>生命球：套牌颜色、受到伤害、中毒与双头巨人的团队球</sub></td><td width="50%"><a href="docs/img/orbstats.jpg"><img src="docs/img/orbstats.jpg" alt="「宝珠内部」：鼠标在球上停留即可打开带图表的隐藏卡片"></a><br><sub>「宝珠内部」：鼠标在球上停留即可打开带图表的隐藏卡片</sub></td></tr>
<tr><td width="50%"><a href="docs/img/draft.jpg"><img src="docs/img/draft.jpg" alt="轮抽与现开：真实补充包、Forge 机器人，最后打一场锦标赛"></a><br><sub>轮抽与现开：真实补充包、Forge 机器人，最后打一场锦标赛</sub></td><td width="50%"><a href="docs/img/tournament.jpg"><img src="docs/img/tournament.jpg" alt="赛事：领奖台、对阵图与套牌来源标签"></a><br><sub>赛事：领奖台、对阵图与套牌来源标签</sub></td></tr>
<tr><td width="50%"><a href="docs/img/live.jpg"><img src="docs/img/live.jpg" alt="赛事实况：进度、进行中的对局与最新结果"></a><br><sub>赛事实况：进度、进行中的对局与最新结果</sub></td><td width="50%"><a href="docs/img/history.jpg"><img src="docs/img/history.jpg" alt="赛事记录画廊（网格或列表）与名人堂"></a><br><sub>赛事记录画廊（网格或列表）与名人堂</sub></td></tr>
<tr><td width="50%"><a href="docs/img/teams.jpg"><img src="docs/img/teams.jpg" alt="团队锦标赛：团队领奖台与排名"></a><br><sub>团队锦标赛：团队领奖台与排名</sub></td><td width="50%"><a href="docs/img/online.jpg"><img src="docs/img/online.jpg" alt="在线：创建房间——自由或严格牌桌、2–4 名玩家、你的套牌"></a><br><sub>在线：创建房间——自由或严格牌桌、2–4 名玩家、你的套牌</sub></td></tr>
<tr><td width="50%"><a href="docs/img/freetable.jpg"><img src="docs/img/freetable.jpg" alt="在线自由牌桌：透视、骰子、可提及卡牌的聊天"></a><br><sub>在线自由牌桌：透视、骰子、可提及卡牌的聊天</sub></td><td width="50%"><a href="docs/img/taverna.jpg"><img src="docs/img/taverna.jpg" alt="酒馆：在线好友、带 @提及 与共享套牌的聊天"></a><br><sub>酒馆：在线好友、带 @提及 与共享套牌的聊天</sub></td></tr>
<tr><td width="50%"><a href="docs/img/halloffame.jpg"><img src="docs/img/halloffame.jpg" alt="酒馆名人堂：好友之间的领奖台、亮点与排名"></a><br><sub>酒馆名人堂：好友之间的领奖台、亮点与排名</sub></td><td width="50%"><a href="docs/img/table.jpg"><img src="docs/img/table.jpg" alt="牌桌工具：生命计数器、3D 骰子与识卡扫描"></a><br><sub>牌桌工具：生命计数器、3D 骰子与识卡扫描</sub></td></tr>
<tr><td colspan="2"><a href="docs/img/mobile.jpg"><img src="docs/img/mobile.jpg" alt="手机上：紧凑的 Forge Play 牌桌、酒馆与实时赛事"></a><br><sub>手机上：紧凑的 Forge Play 牌桌、酒馆与实时赛事</sub></td></tr>
</table>

## 安装

**Windows 和 Linux：** 从 [Releases](https://github.com/hubertdungen/grimorio/releases) 下载安装包，
解压后运行 `Grimorio.exe`（Windows）或 `./grimorio`（Linux）。在 Windows 上，Grimório 会在自己的应用窗口中打开；
在 Linux 上则在浏览器中打开。面向所有人的分步指南：**[docs/INSTALL.zh-CN.md](docs/INSTALL.zh-CN.md)**。

**更新：** 安装包会自动更新。新版本在后台下载（并用 sha256 校验），下次打开 Grimório 时启用；在设置 › 更新中可以关闭。
你的套牌、对局、赛事和评分保存在应用文件夹之外，每个新版本都会沿用；新版本打开数据库之前，会先把一份副本存到 `backups/`。

第一次启动时，Grimório 会问你“谁来玩？”：每个人用自己的名字创建一个档案，各自的套牌、测试、赛事和评分互不干扰。
一台电脑上的同一份安装可以多人共用。

想把它部署在家用服务器上供多台设备使用，或者参与开发：请看[开发者部署](#开发者部署)。

## 部署在你自己的 Linux 服务器上（Docker）

最快的方式是使用官方镜像，内含 Forge 和 Java：任何装有 Docker 的 Linux（迷你主机、旧笔记本，或 Synology、QNAP、Unraid、
TrueNAS 等 NAS），x86-64 或 ARM64 均可，对局需要约 4 GB 空闲内存。

```bash
mkdir grimorio && cd grimorio
curl -LO https://raw.githubusercontent.com/hubertdungen/grimorio/main/docker-compose.yml
docker compose up -d
```

然后打开 `http://服务器IP:8107`。首次启动时，容器会把卡牌数据（约 11 MB）下载到 `grimorio` 卷中，你的套牌、档案和对局也保存在那里。
不用 Compose：`docker run -d --name grimorio -p 8107:8107 -v grimorio:/data --restart unless-stopped ghcr.io/hubertdungen/grimorio`。

- **设置**写在 `docker-compose.yml` 旁的 `.env` 文件中：`GRIMORIO_OWNER=你的名字` 表示只有一位用户（不用档案）；
  `GRIMORIO_PORT=8200` 换一个端口；放在带登录的反向代理后面时设 `GRIMORIO_BIND=127.0.0.1`，这样只有代理能访问应用，
  它发送的 `Remote-User` 请求头让每个登录用户拥有自己的套牌；`GRIMORIO_TAG=1.13.110` 固定某个版本。
- **更新：** `docker compose pull && docker compose up -d`。新版本首次打开数据库之前，会在卷内的 `backups/` 中保存一份副本。
- **自己构建：** 克隆本仓库后运行 `docker compose up -d --build`。
- 竞技场、锦标赛、Arena 和 Forge Play 都在容器内运行 Forge。浏览器中的 Forge 经典窗口（noVNC）需要下面的源码安装方式。

### 从源码安装（不用镜像）

把 Grimório 装在家里的服务器上（迷你主机、旧笔记本、装 Linux 的 NAS），家里所有手机、平板和电脑都能打开。
竞技场在 **Docker** 中运行 Forge，*与 Forge 对战* 可直接在浏览器中进行。在 Ubuntu 24.04 上开发（其他较新的 Debian/Ubuntu 应该也可以）；
对局需要约 4 GB 可用内存和约 3 GB 磁盘。

```bash
# 1. Git, Python, Node.js 22 and Docker
sudo apt update && sudo apt install -y git python3 bzip2 curl unzip
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
curl -fsSL https://get.docker.com | sh && sudo usermod -aG docker $USER   # 然后注销并重新登录

# 2. Grimório
git clone https://github.com/hubertdungen/grimorio.git && cd grimorio
D=~/.local/share/grimorio && mkdir -p $D/forge

# 3. Forge 2.0.15 (规则引擎)
curl -L https://github.com/Card-Forge/forge/releases/download/forge-2.0.15/forge-installer-2.0.15.tar.bz2 | tar -xj -C $D/forge

# 4. 卡牌数据：直接使用最新版本中做好的（或用 build/build.sh 自己构建，约 45 分钟）
curl -L -o /tmp/grimorio-data.zip https://github.com/hubertdungen/grimorio/releases/latest/download/grimorio-data.zip
unzip -o /tmp/grimorio-data.zip -d $D

# 5. 构建网页应用并安装到 ~/.local/share/grimorio/app
(cd web && npm ci) && ./deploy.sh

# 6. 启动后，在家里任意设备上打开 http://服务器IP:8107
python3 $D/app/server.py --host 0.0.0.0 --port 8107
```

**随服务器启动**（systemd 用户服务）：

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
sudo loginctl enable-linger $USER   # 注销后仍保持运行
```

- **谁在玩：** 默认每个人选择或创建一个档案（“谁在玩？”）。只有一个用户时，加上 `--owner 你的名字`。
- **在外面访问：** 不要直接把 8107 端口开放到互联网。请放在登录之后（如 Caddy + Authelia 反向代理、带 Access 的
  Cloudflare Tunnel 或 Tailscale）；登录用户通过 `Remote-User` 头传入，每个人都有自己的套牌。
- **更新：** `cd grimorio && git pull && ./deploy.sh`，然后 `systemctl --user restart grimorio`。
- **备份：** 见下一节。

## 备份与云同步

你创建的一切都保存在自己的安装中（数据文件夹里的 `grimorio.db`）。有两种可选、免费的保存方式，都在
**设置 › 数据与备份**：

- **全部导出**：下载一个 `.grimorio` 文件（套牌、档案、测试、赛事、投注、评分以及你的套牌封面）。**导入**可以恢复：
  默认*合并*（不会丢失任何内容，每副套牌保留最新版本），也可以*全部替换*；导入前总会先把当前数据另存一份
  （`grimorio.db.before-import-…`）。
- **与云端文件夹同步**：借助任何能同步文件夹的免费应用，让多台电脑保持一致。Grimório 始终使用本地副本，因此离线也能
  用（比如在飞机上）：联网后由同步应用上传和下载更改。每台电脑只在该文件夹里写自己的文件，并合并其他电脑的文件。

| 免费应用 | 免费空间 | 账号 | Windows / macOS / Linux / Android |
|---|---|---|---|
| Google 云端硬盘电脑版 | 15 GB（与 Gmail 共用） | Google | ✓ / ✓ / —（请用 Syncthing 或 Nextcloud） / 应用 |
| OneDrive | 5 GB | Microsoft | ✓（系统自带） / ✓ / 非官方客户端 / 应用 |
| Dropbox | 2 GB | Dropbox | ✓ / ✓ / ✓ / 应用 |
| Syncthing | 不限（无云端：设备之间直接同步） | 无需 | ✓ / ✓ / ✓ / Syncthing-Fork |
| Nextcloud | 取决于服务商，或使用你自己的服务器 | Nextcloud | ✓ / ✓ / ✓ / 应用 |
| iCloud 云盘 | 5 GB | Apple | Windows 版 iCloud / ✓ / — / — |

**Google 云端硬盘 3 步。** 1）安装 *Google 云端硬盘电脑版* 并登录（Windows 上会出现 `G:` 盘和 *My Drive*）。
2）在 Grimório 中：设置 › 数据与备份 › 勾选 *与云端文件夹同步*，选择建议的 *Google Drive*（`G:\My Drive\Grimorio`），
点击 *使用此文件夹*。3）在另一台电脑上使用同一个 Google 账号和同一个文件夹。完成。

**Syncthing 3 步**（无需账号，数据不经过任何云）。1）在两台设备上安装 Syncthing（[syncthing.net](https://syncthing.net)；
Android：*Syncthing-Fork*）。2）互相添加设备并共享一个文件夹，例如 `~/Sync/Grimorio`。3）在两边的 Grimório 中选择这个
文件夹。两台设备同时开机时就会同步。

如果同一副套牌在两次同步之间被两台电脑修改，保留最新的版本，另一个会另存为 *「名称 (conflito)」*，任何版本都不会
丢失。进行中的赛事到达另一台电脑时会处于暂停状态（同一时间只由一台电脑进行）。在需要登录的服务器上，每个人只导出和
导入自己的数据；云端文件夹同步适用于个人电脑和单一所有者的服务器。

## 功能

- **全赛制套牌构筑**——合法性检查、各赛制专属目标、法术力基础建议、法术力曲线、预算、分级（bracket）。
- **聪明且有理由的建议**——文本向量（embedding）+ EDHREC + 真实套牌 + 组合技 + 你自己的偏好；边构筑边实时给出。建议会顺着套牌的思路（部族、结界、神器、指示物、衍生物……），并说明每张牌能配合你的哪些牌、补上哪个缺口或凑齐哪个组合技。
- **想怎么开始都行**——选 3–10 张牌（或一个指挥官）让它补完整副套牌，也可以手动构筑、导入，或者描述一个思路。
- **导入**：支持 TappedOut、Moxfield、Archidekt、MTGGoldfish、Deckstats、MTGTop8 和 Scryfall——可导入整个用户主页的套牌
  （作为你的套牌、社区套牌或好友套牌）、自定义卡图和封面、备牌和候选区。还能带筛选条件搜索 Archidekt 上的公开套牌。
  牌库中的 *导出 / 导入套牌* 可导出全部或选中的套牌（含封面、卡图、备牌和笔记的 Grimório 文件，或 .txt 列表），也能一次导入多个文件（.txt、.dek、.csv、.zip 或粘贴的列表），保存前先预览。
- **用任意语言自然搜索**——“带 +1/+1 指示物的传奇人类生物”“抽牌的地”“lands that draw cards”“terrenos que compram cartas”，
  或 Scryfall 语法（`t:`、`o:`、`mv<=`）；重音符号可有可无；35 种以上卡牌作用（移除、抽牌、磨牌、直伤、闪烁、stax…）可供筛选。
- **搜索克制对手的牌**——“对抗磨牌的备牌”“反附魔”“对抗旅法师”“坟场仇恨”“对抗飞行生物”，5 种语言皆可：15 种威胁（附魔、神器、
  旅法师、坟场、磨牌、衍生物、飞行、组合技、控制、快攻、直伤、弃牌、获得生命、加速、辟邪），最佳应对排在最前，每张牌都说明原因，
  还可与颜色、类别、费用和赛制组合（“… 白色 费用≤2 modern”）。
- **分析面板**——关键数字、按生物与其他牌拆分的法术力曲线、颜色饼图（费用需要 vs. 地产出）、起手概率、套牌如何获胜与如何
  落败、备牌能否应对击败你的牌、实战中带来胜利或卡手的牌，每个数字都有 ⓘ 说明。
- **3D 卡牌宇宙**——按作用划分的区域显示你的套牌缺什么，每张牌在实战中的表现及替换建议，环境原型星座，
  以及用套索圈出任意区域找出其中最好的牌。
- **组合技与协同组件**、套牌对比（并解释相似套牌为何评分更高：互动、费用曲线、地、主力卡、目标）和重复检测。
- **稳定又生动的 Forge Play 牌桌**——固定尺寸并整体缩放到屏幕（电脑和平板横屏、手机竖屏）：新卡上场或浏览器地址栏伸缩时区域不会跳动，满排时会按你选的卡牌大小分成更多行（每侧最多 4 行）。卡牌在每步之间滑动，把灵气、移除或装备拖到生物上即以它为目标，占卜和刺探分成两堆，搜寻牌库用带筛选的网格，毒性指示物在 ☠ 上增长。
- **在线、单人和锦标赛的自由牌桌**——朋友之间对战，每人像在真实牌桌上一样操作自己的牌（拖动、横置、指示物、衍生物以及任意牌的衍生物复制品、牌上的笔记、生命、毒性、能量、指挥官伤害、君主、昼/夜）。回合阶段可自动重置和抓牌，带目标的咒语进入共享堆叠（把 Counterspell 拖到咒语上即可回应），把生物拖到攻击者上来阻挡，可攻击鹏洛客和战役，装备、灵气和全体增益会算出真实的力量/防御力，还能搜寻牌库、偷看其他玩家的手牌。带透视、可以抓起投掷的 3D 骰子（朋友从自己那一侧看到同一次投掷）、拖尾会渐隐的发光画笔、每位玩家以其颜色的小手显示的光标，以及可用 @卡牌 和 #规则 的聊天。手牌和牌库在服务器端隐藏。开局前有摆着每人套牌盒的 3D 大厅和掷硬币；系列赛局间可换备牌；四人可玩双头巨人。没有套牌的朋友可用借来的、环境的或粘贴的套牌入座。单人牌桌用于测试套牌，还有自由牌桌锦标赛。
- **玩家之间的严格牌桌**——开房间时选 *严格*，由 Forge 执行全部规则（法术力、堆叠、战斗、目标），每位玩家在自己的屏幕上看牌桌，就像对战 Forge 一样：1 对 1、3–4 人混战或双头巨人，可在房间、酒馆和锦标赛中使用（标有 ⚖）。掷硬币获胜者选择先手或后手；有待决定的操作超过 5 分钟未处理者判负，牌桌始终能继续进行。
- **所有牌桌都能看到各种机制**——毒性和能量、鹏洛客忠诚的升降、战役、传奇、双面牌和 MDFC、翻转牌、面朝下的牌、复制品、徽记、结附的灵气和装备、君主、先攻、昼/夜、相位、突变，以及从坟墓场返回的牌，全部带动画。
- **真正的团队锦标赛**——同桌 2 对 2 或双头巨人（共享生命），按赛制和评分平衡队伍，更公平的生成器。与 Forge 的对局计入评分。
- **有记忆的 AI 助手**——每副套牌都会记住你问过什么、AI 说过什么、你应用了什么，并把这些历史交给 AI；超过 60 张（指挥官为 100 张）时会精确删去多余的牌。
- **混合锦标赛**——Forge 机器人和真人在同一个对阵表：每副套牌由「主人亲自打」或「机器人打」；机器人对机器人进模拟器，真人对机器人进 Forge Play（访客也可以），真人对真人进自由牌桌或严格牌桌。
- **更贴近规则的双头巨人**——共享生命（30），队伍中毒 15 个落败，先手队伍第一回合不抓牌，回放按队伍计回合（「第 9 回合 — C」「第 9 回合 — D」）。
- **卡牌大小随你定**——在 设置 › 牌桌、回放和 Forge Play 中：自动或 48–128 像素，地与其他牌同样大小；任何牌都不会超出玩家区域——放不下就叠放（相同的地叠成 ×N 一堆）。
- **清晰又精准的 Forge Play**——每个请求都用平白的话说明该做什么（「选择 Rancor 要结附的生物」），并显示发出请求的牌：效果对所选的牌不利时为红框，有利时为绿框；带编号的堆叠（1 为下一个结算）显示每一项的目标和操控者；为不利效果选中你自己的牌时会问「这张牌是你的——仍要放逐吗？」。可指定堆叠下方的目标、使用异能前先问「启动？」、只有显而易见时才自动支付、处处可取消、真正的阻挡；把牌拖到生物或玩家的生命球上即以其为目标，把攻击者拖到鹏洛客或战役上即攻击它。可从牌库顶使用卡牌（Courser of Kruphix、Future Sight…），用搜索框为牌命名，被展示的牌以图片显示，局间在带卡图的界面中换备牌。两面各代表一位玩家的 3D 硬币决定谁先开始，系列赛从第 2 局起由上一局的输家选择；可选的赛事计时器给你几秒钟回应（按 S 获得更多时间）。Forge 中途出错时，本局不计结果，对决重新等待；手机的返回键留在应用内。
- **无限循环一次完成**——Heliod + Spike Feeder 等使用规则的捷径（∞ 生命），没有其他胜利途径的对手认输；血月会显示非基本地都是山脉；放逐式磨牌会说明卡牌来自哪里。
- **按表现的白星和奖杯陈列**——积分最多 4★，领奖台表现最多 2★；奖杯排成 3 行，套牌视图列出全部奖杯。构筑中分类可折叠，并有「+ 备选区」。
- **更生动的牌桌**——看得懂的伤害标记（⚔ 造成、✕ 受到、↠ 践踏），按攻击者风格（爪击、火焰、闪电……）从来源飞向目标并震动牌桌的打击，会碎裂、在放逐中消散或被吸入扣留它的永久物的卡牌，从地飞向咒语的法术力，特殊地（fetch 地、shock 地、传奇地、任意色地……）专属的进场动画，以及动起来的关键词（敏捷、延势、死触、召唤失调）。每类音效可单独调节音量；战斗时牌桌变红，每个被阻挡的攻击者与其阻挡者使用相同的编号和颜色（⚔ 1 / 🛡 1），并以连线相连；你这一侧的桌垫图案（10 种，可在对局中更换），在线时其他玩家也能看到。
- **生命球**——你的生命是一个 3D 玻璃球，里面装着粒子流体，颜色来自你的套牌和战场上的法术力；液面随生命升降，毒性显示在旁边，伤害、灵气、坟墓场、放逐区以及快见底的牌库都会改变球内的样子。它带有物理效果：受到打击会摇晃并留下攻击者的颜色，可以抓起来投掷（在线时所有人都能看到），落败方式不同，球的碎法也不同。团队和双头巨人共用一个更大的团队球。在 设置 › 牌桌 中可选择样式、动画、大小和画质，旧的外观仍作为选项保留（平面球、简单液体、风格化粒子）。把鼠标在球上停留几秒（触屏上长按）即可打开隐藏的 *宝珠内部* 卡片，用图表展示是什么在影响它。
- **更新与应用**——Windows 和 Linux 安装包会自动更新，并在屏幕上提示；Android 应用会提示有更新的 .apk；服务器更新会等待 Forge Play 对局结束，已打开的页面照常可用。
- **AI 助手（可选）**——支持多家服务商的密钥，自动识别最新模型；一键直接修改你的套牌（换牌、调整数量、任意卡牌的替代品）。
- **竞技场（Forge AI）**——按真实规则进行 AI 对 AI 对局（Bo1/Bo3、局间智能换备牌、会学习），3–4 人混战和指挥官牌桌，
  实时显示堆叠的动画牌桌，对局报告和改进建议。
- **亲自对战 Forge**——Grimório 自己的牌桌：单击拿起一张牌，拖到牌桌上即可使用（或双击；只有付得起的牌会亮起），
  鼠标划过手牌时其他牌会让出位置，T 横置（tap）鼠标下的牌，F 将其翻面；Bo3/Bo5 系列赛，局间可换备牌，还有由你亲自打
  自己套牌对局的赛事；拖动生物来攻击和阻挡，自由摆放你这一侧，堆叠、选择、占卜和牌库搜寻都直接在页面中完成，Enter 让过、Shift+Enter（或 Shift+空格）结束回合。
  在触屏上点一下牌就会出现「出牌」，你选择期间回应计时会暂停。
  可在服务器和桌面安装包中使用（无需 Docker）；指挥官使用经典的 Forge 窗口（需要用 Docker 的服务器）。
- **每局都有回放**——真人打的赛事对局（Forge Play、严格牌桌或自由牌桌）都能用 ▶ 重看；**我的对局** 保存你最近 60 局与 Forge 的对局以及你房间里的自由牌桌对局，胜负按你的座位显示。对手的手牌始终隐藏。
- **赛事、联赛和锦标赛**——单淘汰、双败淘汰、瑞士轮、联赛、牌桌、挑战赛（gauntlet）、擂台赛（king of the hill）、
  小组赛 + 淘汰赛以及团队赛；休闲赛可混合或不混合赛制；赛事生成器、实时对阵图、领奖台和历史记录，冠军联赛和领奖台联赛，获胜套牌可得金/银/铜和白金奖杯，
  可选排名或休闲；用游戏金币投注（无需购买，不涉及真钱）。创建赛事分三步（赛制与系统、套牌、汇总）；直播视图显示进度、正在进行的对局、何时轮到你、带回放的最新结果，以及你的套牌在对阵图中的晋级路线；赛事记录是一个可搜索、可筛选、可切换网格或列表视图的陈列馆。
- **自定义比赛规则：** 每局时间上限以及时间到时如何处理。若比赛打平，可选择决胜方式：普通平局、按分数（与红星算法相同）、按生命、竞速、综合、加时或较高种子。
  休闲赛可设置起始生命（20–50），擂台赛最多 40 副套牌、1 至 3 轮。星级会综合计算这些因素：改变的起始生命、因超时结束的对局以及靠决胜规则决定的比赛，权重与正常获胜不同。
- **清晰的终局：** 显示谁获胜、每位玩家的名次、最终生命和出局回合，并有石板砸落在各自的桌面上。双人对局胜者为金色、负者为黑色，多人桌使用罗马数字。
- **评分与排名**——每副套牌 0–6 星（每个赛制单独计算 Elo，另有独立的休闲评分），白星和奖杯数量，我的 / 好友 / 社区 / 环境 筛选，名人堂和奖杯陈列馆，数据来自测试、赛事和
  可选的自动 Arena。
- **在线与好友**——“在线”标签页有 **＋ 创建房间**（与好友、与 Forge 机器人或单人；自由或严格牌桌，2–4 人，双头巨人）和 **🔗 通过链接加入**。
  每个房间都有邀请区，含链接、复制、分享和二维码；“分享”面板可一键用免费的 Cloudflare 隧道把 Grimório 开放到互联网（或使用你自己的地址）。
  打开链接的人带上自己的套牌即可加入，无需账号，可在浏览器中，也可在自己的 Grimório 应用（Windows、Linux、Android）中带着自己的套牌和设置加入；邀请页面会以访客的语言显示。
  任何安装都能当主机，桌面安装包也可以。好友邀请可用链接和二维码，好友套牌可作为赛事和 Arena 的来源，并用标签标明每副套牌的来源
  （环境、我的、好友、社区）。
- **酒馆**——竞技场 › 酒馆 是属于你和好友的地方，托管在你自己的 Grimório 上：成员通过邀请链接或二维码加入，能看到谁在线、谁在对局；聊天支持 @提及、可打开和复制的 #套牌 卡片、表情回应、回复、置顶消息和「提议一局」。
  成员可以直接在这里开自由或严格牌桌，主机可在成员之间举办赛事；书架上放着可查看、复制或与之对战的套牌，摆在一张 3D 桌上；名人堂记录领奖台、排名和最近结果，酒馆房间里的对局会自动计入（线下纸牌对局可手动登记）。主机可以关闭酒馆（变为只读）或删除它。
- **📖 规则库**——任意语言的关键词、规则或卡名（也可用相机）：完整规则、官方裁定和可选的 AI 解释。
  在任何界面中，加粗的机制名称在鼠标悬停时显示规则，并可在窗口中打开规则库；法术力符号显示为符号，而不是 {T}。
  规则中还有交互式的 **Grimório 指南**：讲解每个区域及其真实的工具栏、使用你自己按键的牌桌手势、生命球显示的内容，以及六个分步教程。在 Forge Play 中，「📖 快速规则」会随着你的输入给出答案。
- **代理卡**——带版本的列表（用于代理卡网站）、图片 ZIP，或按印刷厂要求的可打印 PDF：纸张、边距、卡牌尺寸、间距、出血
  （黑色、指定颜色或延伸卡牌边框）、逐张裁切线、水印和双面。也可以加入套牌会产生的衍生物（自动识别，可设数量）以及 Grimório 推荐的测试牌。
- **牌桌工具**——生命计数器（最多 6 人）、3D 骰子，以及带瞄准框的识卡扫描（相机；在手机和平板上以全屏打开相机）。
- **默认机器人**——为你的套牌和对手分别选择实验室、赛事和 Arena 中的 Forge AI 配置；顶部栏显示正在进行的内容并可跳转到直播。
- **轮抽与现开**——拆开 160 个系列中任意一个的真实补充包（Forge 自带的补充包）：与 Forge 机器人坐满 8 人一桌轮抽，
  或观看 8 个机器人轮抽，或拆 6 包打现开。机器人各自组好 40 张套牌，你的卡池会变成「构筑」中的限制赛套牌，随后进行
  瑞士轮锦标赛——由 Forge 替你打，或你在 Forge Play 中亲自打。
- **你输给什么**——备牌建议会读取你的测试对局：你总是输给的牌类（生物、坟场、神器……），以及你颜色中 AI 会施放的
  应对牌，环境备牌中常见的排在前面。Forge AI 从不施放的牌会被标出。
- **分析中的套牌评分**——常规、全部对局、目标和休闲星级，附 Elo 和对局数，以及奖杯星级和获得的每个奖杯（点击打开对应赛事）。
- **更聪明的 Forge AI**——Grimório 修正了 Forge 在真实套牌上的失误：按手牌所需颜色出地（包括 fetch 地）、Urza's Saga、
  Heliod + Spike Feeder 组合技、在合适时机使用食物、Maze's End 取胜、风暴套牌（Wish、Manamorphose）、Wrath of the
  Skies、Path to Exile 的目标以及叠加灵气。自动换备牌不会放入 AI 不会施放的牌，也不会换掉 4 张的核心牌。
- **锦标赛直播**——跳到同一对决的下一局（或等待它），你下注的套牌会坐在你这一侧，其他正在进行的赛事显示在投注旁边，一键即达。
- **为手机和平板设计的牌桌**——对局中牌桌在横竖屏下都占满屏幕，卡牌更大：页头和侧栏收进抽屉，一条操作栏集中显示提示、法术力、OK / 结束回合和计时器。触控模式下，长按相当于电脑上的右键或鼠标悬停，设置和指南中列出了触控手势。3–4 人牌桌使用抽屉：你和一名对手以完整大小显示，每名对手一个标签，显示生命、手牌数，对你发起攻击时显示 ⚔；你被攻击或需要选择目标时视图会自动切换，⊞ 可同时查看所有人（如有需要，电脑上也可使用）。
- **档案**——一份安装，多名玩家，每人有自己的套牌。
- **可安装**为手机和平板上的 PWA；触屏友好。手机上的直播牌桌可缩放（− / + / 适配），打开 Grimório 时屏幕常亮
  （设置 › 屏幕），全屏保持竖屏。如果网络屏蔽 scryfall.io（单位、学校），卡图会改经你自己的服务器获取（自动，或 设置 › 卡牌图片）；导入套牌（TappedOut, Archidekt）自带的图片也同样如此。

### Grimório 如何学习

你越多地让机器人在竞技场里用你的套牌打牌（测试、赛事和自动 Arena），建议就越准。
每一局都会记录：哪些牌被抓到、被施放，哪些一直卡在手里；每张牌对这副套牌实际致胜手段（伤害、磨牌、中毒、组合技、控制……）
贡献了多少；是什么击败了这副套牌；以及这副套牌的排名（星级）。有了这些，Grimório 会：

- 针对打败你的那些套牌和牌，推荐能应对它们的牌；
- 给出聪明的替换方案——*「把 X 换成 Y」*并附上理由，依据是致胜贡献、使用情况、法术力效率、组合技/协同作用和价格；
- 在局与局之间调整换备牌计划；
- 更新每副套牌的评分。

> **小贴士：** 在相信这些建议之前，先和环境（meta）套牌打几轮 Bo3（或者让自动 Arena 挂一整晚）——
> 每副套牌打 10 局以上是个不错的起点。

## 开发者部署

Linux（已在 Ubuntu 24.04 上测试）、**Python 3.10+**、**Node.js 20+**，对局需要约 4 GB 空闲内存，约 2 GB 磁盘空间。
已安装 **Docker** 时，Forge 在 Docker 中运行（Linux 服务器上的默认方式）；也可以用本地的 **Java 17**
（`GRIMORIO_RUNTIME=local`、`GRIMORIO_JAVA=/path/to/java`）。数据构建在 Docker 中进行。

```bash
git clone https://github.com/hubertdungen/grimorio.git && cd grimorio

# 1. Forge 2.0.15（规则引擎）：从 https://github.com/Card-Forge/forge/releases/tag/forge-2.0.15
#    下载 "forge-installer-2.0.15.tar.bz2"，解压到 ~/.local/share/grimorio/forge
mkdir -p ~/.local/share/grimorio/forge && tar -xjf forge-installer-2.0.15.tar.bz2 -C ~/.local/share/grimorio/forge

# 2. 卡牌数据（Scryfall + Commander Spellbook、向量、3D 地图）。第一次大约需要 45 分钟。
build/build.sh
python3 build/meta_mtgtop8.py --max-decks 400      # 可选：获取近期赛事套牌作为环境数据

# 3. 构建网页应用、编译 Forge 启动器，并安装到 ~/.local/share/grimorio/app
(cd web && npm ci) && ./deploy.sh

# 4. 运行，然后打开 http://localhost:8107
python3 ~/.local/share/grimorio/app/server.py --port 8107
```

选项：`--host`、`--port`、`--data-dir`（或 `GRIMORIO_DATA_DIR`）、`--owner`（或 `GRIMORIO_OWNER`：固定的单一用户）。
不加 `--owner` 时，服务器以档案模式运行；放在登录代理后面时，用户名取自 `Remote-User` 请求头。

Forge 运行方式：`GRIMORIO_RUNTIME=docker|local`（默认：只要有 `docker` 命令就用 docker，Windows 除外）、
`GRIMORIO_JAVA`（java 可执行文件）、`GRIMORIO_FORGE_DIR`（默认 `<data>/forge`）。本地运行方式要求把 Grimório 的
AI 配置和卡牌脚本（`forge-ext/ai`、`forge-ext/cardsfolder`）复制到 Forge 文件夹里；安装包会自动完成这一步。
桌面安装包：`packaging/build.py` 和 `.github/workflows/release.yml`。

## 项目结构

| 路径 | 内容 |
|---|---|
| `server.py` | 基于标准库的 HTTP 服务器：API、套牌（SQLite）、档案、导入、代理 |
| `backup.py` | 导出/导入 `.grimorio` 备份，以及可选的云端文件夹同步（合并规则、评分重算） |
| `sim.py`、`build/forge/` | Forge 运行器（Docker 或本地 Java）和 `GrimorioSim` 启动器（精确的对局事件、AI 调整、卡牌 AI 提示） |
| `tournament.py`、`ratings.py` | 赛事和评分 / Arena |
| `guests.py`、`rooms.py`、`share.py` | 好友与在线：邀请链接与访客模式、在线房间（对局和赛事）、一键公共隧道 |
| `playnet.py`、`build/forge/GrimorioNet.java` | Forge Play：在 Grimório 牌桌上进行你自己的对局所用的 Forge 桥接（状态、提示和选择以 JSON 传递） |
| `rules.py`、`artfolder.py` | 完整规则搜索；来自文件夹（Drive、GitHub）的自定义卡图 |
| `deck_import.py`、`ia.py`、`play.py` | 各网站导入器、可选的 AI 服务商、对战 Forge（noVNC，仅限 Docker） |
| `build/` | 数据流水线（Scryfall、向量、UMAP、组合技、衍生物、环境） |
| `web/` | React + Vite 前端 |
| `packaging/` | Windows/Linux 桌面安装包：启动器（应用窗口、自动更新、数据库备份）、打包和数据构建工具 |

## 路线图

- Android 应用（APK）——见 [docs/ROADMAP.md](docs/ROADMAP.md)（英文）。
- 两个版本：**Grimório Full**（含 Forge Play 和在线对战）和 **Grimório Lite**（其余全部功能，下载更小）。
- 桌面应用中的“向家庭网络开放”开关。

## 致谢与法律声明

卡牌数据和图片：[Scryfall](https://scryfall.com) · 组合技：[Commander Spellbook](https://commanderspellbook.com)
· 环境数据：[EDHREC](https://edhrec.com) 和 [MTGTop8](https://www.mtgtop8.com) · 规则引擎：[Forge](https://github.com/Card-Forge/forge)（GPL-3.0）。

Grimório is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved/endorsed
by Wizards. Portions of the materials used are property of Wizards of the Coast. © Wizards of the Coast LLC.

*Grimório 是依据威世智（Wizards of the Coast）粉丝内容政策（Fan Content Policy）许可的非官方粉丝内容，未经威世智批准或认可。所用素材的部分内容归威世智所有。© Wizards of the Coast LLC。*

## 许可证

双重许可。Grimório 自身的代码采用 [PolyForm Noncommercial License 1.0.0](LICENSE)：可以为任何非商业目的免费使用、研究、修改和分享（个人使用、兴趣项目、俱乐部、学校、非营利组织）。出售或用它赚钱需要书面许可。[`build/forge/`](build/forge) 和 [`build/play/`](build/play) 中的 Forge 部分与 Forge 本身一样继续采用 [GPL-3.0](build/forge/LICENSE)。1.13.115 及之前的版本以 GPL-3.0 发布并保留该许可。详见 [NOTICE](NOTICE)。


<p align="center"><a href="https://dlforge.dungenlabs.com"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/branding/dlforge-logo-negative.svg"><img src="docs/branding/dlforge-logo.svg" alt="DL Forge" width="120"></picture></a></p>
