# wowforever-sim — 魔兽世界无限服 DPS 模拟 MCP + Skill 插件

简体中文 | [English](README.md)

本地 Orca / Antigravity / Codex 插件，封装开源引擎
[`wowsims/forever`](https://github.com/wowsims/forever) 的 `wowsimcli`，
让 AI 助手可以直接在聊天中运行 DPS 模拟、解析分享链接，以及对比武器 / 配装。

## 仓库内容

```text
wowforever-sim/
├── plugin.json                  # Antigravity / Orca 自定义插件清单
├── mcp_config.example.json      # 可移植的 MCP 服务器配置模板（复制为 mcp_config.json）
├── LICENSE                      # 本项目 MIT 许可证
├── THIRD_PARTY_NOTICES.md       # wowsims/forever MIT 声明 + 依赖 + 暴雪免责声明
├── package.json                 # Node / TypeScript MCP 服务器
├── tsconfig.json
├── src/
│   ├── index.ts                 # MCP 服务器入口（stdio 传输）
│   ├── cli-runner.ts            # 定位 / 启动 wowsimcli，超时控制与 CLI 封装
│   ├── result-summary.ts        # 将引擎结果压缩为简明 DPS + 技能伤害拆分
│   ├── compare.ts               # 配装变体编辑 + 排序后的对比表
│   ├── sim-service.ts           # 临时文件、参数覆盖、单次模拟与批量对比
│   ├── validation.ts            # 输入校验辅助函数 + SIML 检查
│   ├── gear-slots.ts            # 17 个装备部位、中文标签、EquipmentSpec 索引
│   ├── siml-edit.ts             # SIML 文本编辑（sim / encounter / buffs / gear / 字段）
│   ├── share-link.ts            # decodelink + 专精识别 + SIML 打印
│   ├── catalog.ts               # 物品 / 附魔目录搜索 + 中文别名
│   ├── stats-summary.ts         # 装备属性统计 + 8% 近战命中上限
│   ├── panel-state.ts           # 侧栏共享状态（原子写文件 + 同步辅助函数）
│   ├── zh-cn-locale.ts          # 简体中文名称：专精、种族、法术 / 触发效果、动作、属性
│   └── tools/                   # 每个 MCP 工具一个文件（共 8 个工具）
├── scripts/
│   ├── ensure-wowsimcli.ps1     # 下载 wowsimcli.exe + 生成 SIML 参考文档
│   └── build-catalog.mjs        # 由 wowsims/forever 生成 items-index.json + item-tooltips.json
├── data/
│   ├── items-index.json         # 带 nameZh 的紧凑物品 + 附魔目录（约 2.1 MB）
│   ├── item-tooltips.json       # 以物品 id 为键的额外 WoW 提示框元数据（约 900 KB）
│   └── zh-cn-overrides.json     # 已提交的中文字典（WoW Forever 自定义物品 + 全部 263 个附魔）
├── orca-panel/                  # 原生 Orca 侧栏 UI 插件（trusted-worker）
│   ├── orca-plugin.json         # 清单：面板「无限服模拟」+ worker 入口
│   ├── src/{protocol,worker}.ts # 带类型的面板 <-> worker 协议与处理器
│   ├── src/worker.test.ts       # mountWorker 测试（orca/testing）
│   ├── panel/{index.html,styles.css,app.js}
│   └── assets/swords.svg
├── skills/
│   └── wowforever-sim/
│       ├── SKILL.md             # 何时 / 如何使用这些工具（+ 惩戒骑提示）
│       └── references/
│           └── siml-reference.md  # `wowsimcli siml llm` 输出（按需查阅）
├── docs/
│   └── retribution-weapon-comparison.md  # 真实 25k 次迭代武器对比结果
├── tests/
│   └── fixtures/retribution-paladin.siml # 60 级惩戒骑完整配装夹具
└── bin/                         # 下载的 wowsimcli.exe（已 gitignore）
```

## 环境要求

- Node.js >= 20（在 v24 上构建并测试）
- Windows PowerShell 5.1+（引导脚本为纯 ASCII，可直接运行）
- `gh` CLI（可选；脚本会回退到 HTTPS）以及代理（如果 GitHub 无法直连；
  当 `127.0.0.1:7897` 在监听时会自动探测）

## 安装

```powershell
npm install
npm run ensure-engine     # 下载 bin/wowsimcli.exe 并重新生成 SIML 参考文档
npm run build             # 编译 src/ -> dist/
npm test                  # 构建 + 单元测试 + 真实 MCP stdio 模拟
```

`scripts/ensure-wowsimcli.ps1`（也可直接运行
`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ensure-wowsimcli.ps1`）：

- 复用可用的 `WOWSIMCLI_PATH` 或 `bin/wowsimcli.exe`；传 `-Force` 可强制重新下载；
- 通过 `gh release download` 或 HTTPS（`-Proxy` / `WOW_SIM_PROXY` /
  `HTTP(S)_PROXY` / 自动探测 `127.0.0.1:7897`）从最新的 `wowsims/forever`
  release 获取 `wowsimcli_windows_amd64.zip`，并在 `checksums.txt` 可用时校验
  该资源的 SHA256（**不匹配即失败并删除未校验的压缩包**），然后解压
  `wowsimcli.exe` 到 `bin/`；
- 用 `wowsimcli siml llm -o ...` 重新生成
  `skills/wowforever-sim/references/siml-reference.md`（可用 `-SkipReference` 跳过）。

环境变量：

| 变量 | 说明 |
|---|---|
| `WOWSIMCLI_PATH` | 已存在的 `wowsimcli.exe` 路径（优先于 `bin/`）。 |
| `WOWSIMCLI_TIMEOUT_MS` | 默认模拟超时（毫秒，默认 300000）。 |
| `WOW_SIM_PROXY` | 引导脚本使用的代理 URL（默认：环境变量代理或 `127.0.0.1:7897`）。 |
| `WOWSIM_STATE_FILE` | 侧栏共享状态文件（默认 `~/.wowforever-sim/workspace-state.json`）。 |
| `WOWSIMS_SRC` | `scripts/build-catalog.mjs` 使用的 `wowsims/forever` 检出目录（默认 `.cache/forever-src`）。 |
| `WOWSIM_CACHE_DIR` | 可选，覆盖存放中文 `.lua` 名称缓存的 `.cache` 目录。 |

## MCP 工具

服务器仅使用 stdio（`node dist/index.js`）；stdout 是 JSON-RPC 通道，
诊断信息输出到 stderr。每个工具返回一个 JSON 文本块和
`structuredContent`，出错时以 `isError: true` 和
`error.type`（`validation` / `engine` / `sim` / `internal`）标记。

| 工具 | 作用 |
|---|---|
| `wowsim_status` | 引擎是否已安装、版本、路径、支持的命令（`sim`、`siml`、`decodelink`）、SIML 参考文档位置。建议先调用。 |
| `wowsim_decode_link` | `wowsimcli decodelink <url>` —— 将 `wowsims.com/forever` 分享链接解码为 `IndividualSimSettings` / `RaidSimSettings`。`include_siml: true` 还会把单人链接打印为 SIML（旧链接缺少 spec 字段时可传 `spec`）。 |
| `wowsim_run_siml` | 运行 SIML。完整配置（`x.siml`）→ `wowsimcli sim --infile setup.siml`；裸循环（`.apl.siml`）+ `settings` → `wowsimcli siml sim`（stdin JSON）。返回 DPS 均值 / 标准差 / 最小 / 最大、迭代次数、时长、玩家数，以及可选的逐技能拆分（`spells[].dps`、`sharePct`、`castsPerIteration`、`critPct`）。 |
| `wowsim_run_json` | 通过 `wowsimcli sim --infile request.json` 运行 `RaidSimRequest` protojson；返回同样精简的摘要。`iterations` / `seed` 会覆盖 `simOptions`。 |
| `wowsim_compare_gear` | 针对基准 SIML 或 JSON 请求运行多个候选变体，返回按 DPS 排序的表格（含 `dps`、`deltaDps`、`deltaPct`，相对基准计算）。变体可以是：SIML 的 `slot` + 物品名、JSON 的 `slot` + 物品 id（+ `enchant`）、`replace` 文本替换，或整段替代的 `siml` / `json`。 |
| `wowsim_search_items` | 在 `data/items-index.json` 中按 `slot` 和 / 或 `query` 搜索（英文名、SIML 名、物品 id、中文别名：横扫重锤 / 雷霆之蹄战锤 / 斩魔者 / 血色碎骨者 / 木喉外套 / 黎明护甲 / 光铸 / 魂铸 / 正义之手 / 命运 / 风剑 …；旧称 渗柳木 仍可搜索）。返回物品以及匹配的附魔。 |
| `wowsim_get_panel_state` | 读取侧栏共享状态：当前配置、17 个已装备部位、候选对比池（dps / 差值）、模拟环境、`lastSim` 以及由装备推导的属性。 |
| `wowsim_set_panel_state` | 从聊天写入侧栏共享状态：`equip` 部位、`import_siml` / `import_share_link`、配置的切换 / 新建 / 改名 / 删除、`add_candidates` / `replace_candidates` / `clear_candidates` / `remove_candidate`、`set_environment`，以及可选的 `run_sim` / `run_compare` 立即填充 DPS 结果。 |

关于真实 CLI（v1.0.129）的说明（已通过运行 `--help` 确认）：

- `wowsimcli decodelink <link>`（没有连字符 —— MCP 工具名保持下划线形式）、
  `wowsimcli sim --infile <file>`、`wowsimcli siml sim`（stdin 传入 JSON 请求）、
  `wowsimcli siml llm -o <file>`、`wowsimcli version`（例如 `v1.0.129`）。
- `wowsimcli sim` 也可以直接接受 `x.siml` 配置并输出 `RaidSimResult`；
  服务器会对其做摘要，而不是返回原始战斗日志（单个惩戒骑的原始结果约 0.4 MB）。
- `siml sim` 需要 `.apl.siml` 循环文本加一个角色配置（`settingsFile`）；
  MCP 工具会帮你把两者写入临时目录。

## 作为 Orca / Antigravity 插件使用

仓库根目录本身就是一个自定义插件：`plugin.json` +
`mcp_config.example.json` + `skills/wowforever-sim/SKILL.md`。将模板复制为
本地（已 gitignore）的 `mcp_config.json`，并把 `<PATH_TO_REPO>` 替换为本仓库的绝对路径：

```powershell
Copy-Item mcp_config.example.json mcp_config.json
```

之后 `mcp_config.json` 会用 `node <PATH_TO_REPO>/dist/index.js` 启动，并设置
`WOWSIMCLI_PATH=<PATH_TO_REPO>/bin/wowsimcli.exe`。

- Antigravity：把本目录放到自定义根目录的 `plugins/` 下
  （例如 `.agents/plugins/wowforever-sim/`）或 `~/.gemini/config/plugins/`，
  然后在插件列表中启用。
- Orca / Codex：使用同一个 `mcp_config.json` 服务器条目，或让插件加载器指向仓库根目录
  （它同样带有 `skills/`）。
- 如果目录移动，请更新 `mcp_config.json` 中的路径（服务器自身会回退到相对
  `dist/` 的 `bin/wowsimcli.exe`）。

### 安全说明（Orca 面板插件）

`orca-panel/orca-plugin.json` 以 Orca 的 `trusted-worker` 模式运行。需要这种执行模式，
是因为 worker 必须启动本地 `wowsimcli.exe`（执行模拟）并监听
`~/.wowforever-sim/workspace-state.json` 共享状态文件，以便把实时的 `state.updated`
事件推送到侧栏。它声明的唯一能力是 `storage:own`（插件自有的存储目录）；
面板 HTML 只通过 `orca-panel/src/protocol.ts` 中带类型的 `sim.*` 请求处理器与 worker 通信。
加载或更新该插件需要 Orca 批准，清单中 `execution` / `capabilities` 保持最小化，
以确保这些授权始终明确可见。

## 侧栏共享状态与物品目录

MCP 服务器与 Orca 侧栏 worker 共用同一个状态文件：
`WOWSIM_STATE_FILE` 或 `~/.wowforever-sim/workspace-state.json`（原子写入：临时文件 + 重命名）。
结构（version 1）：

- `updatedAt` / `updatedBy`（`chat` | `panel` | `init`）、`activeProfileId`
- `profiles[]`：`id`、`name`、`spec`（默认 `retribution_paladin`）、`race`、
  `talents`、`setupSiml`（完整配置文本）、`gear`（17 个部位 →
  `{ item, itemId?, enchant?, label? }`）、`environment`
  （`iterations`、`seed`、`fightDuration`、`buffMode: solo|raid`）、`candidates`
  （`id`、`label`、`slot`、`item`、`itemId?`、`enchant?`、`source?`、`notes?`、
  `dps?`、`stdev?`、`deltaDps?`、`deltaPct?`）、可选的 `lastSim`
  （`mean`、`stdev`、`duration`、`updatedAt`、`spells[]`、`stats?`）。

没有状态文件时，默认配置由 `tests/fixtures/retribution-paladin.siml` 初始化
（60 级人类惩戒圣骑士，Unsealed Wrath 预团本配装），初始候选为四把测试武器
（斩魔者 Demonshear、横扫重锤 Seeping Willow、血色碎骨者 Scarlet Bonebreaker、
雷霆之蹄战锤 Hammer of Thundering Hooves），并在 `lastSim` 中带有 25k / seed 1 的基准结果。
编辑装备部位会改写 `setupSiml` 中对应的 `gear:` 行；导入 SIML 或分享链接会从 SIML
重建 `gear`。

`data/items-index.json`（约 2.1 MB，每行一条记录）由 `node scripts/build-catalog.mjs`
从 wowsims/forever 的 `assets/database/db.json` + `sim/siml/names.json` 生成
（需要 `.cache/forever-src` 或 `WOWSIMS_SRC`；`--check` 校验已提交的文件）。
它包含 7,884 件可装备物品（`id`、`name`、`nameZh`、`simlName`、`slot`、`slots?`、`ilvl`、`quality`、
`statsSummary`、`source`、`stats?`）和 263 个附魔（`id`、`name`、`nameZh`、`simlName`、`slots`、
`statsSummary`、`stats?`）。

`data/item-tooltips.json`（约 900 KB，以字符串物品 id 为键）保存 WoW 风格悬浮提示所需的额外元数据：
`reqLvl`、`bindType`、`armorType`、`weaponType`、`handType`、`rangedWeaponType`、
武器 `weaponSpeed` / `dmgMin` / `dmgMax` / `dps`、`setId` / `setName` / `setTotal`、
`effects[]`（`buffId`、`buffName`、`durationMs`、`proc`、`ppm`、`chancePct`、`onUse` 冷却）、
`mobTypeStats[]`（对特定生物类型的攻强 / 法伤加成）以及 `sourceDetail`
（由 `db.sources[]` + `npcs` + `zones` 解析得到，例如 `黑石塔 · 比斯巨兽`、
`海加尔山峰 · 腐烂古树`、`商人 · 莫克瓦尔`、`制造`、`任务`）。两个文件都由
`node scripts/build-catalog.mjs` 写出；`--check` 会对照源数据库校验它们，
当 `.cache/forever-src` 不存在时则互相校验（离线检查）。`src/item-tooltip.ts`
把上述数据、`items-index.json`、附魔表和当前配置的装备组合成中文本地化的
`ItemTooltip`（武器伤害 / 速度 / DPS、护甲、白色基础属性、绿色 `装备：` / `使用：` /
`击中时可能：` 行、附魔行、`魂铸护甲 (6/8)` 这样的套装计数、`需要等级`、灰色来源）。

### 简体中文本地化（zhCN）

目录中每件物品和每个附魔都带有简体中文 `nameZh`，而英文 `name` / `simlName`
保持不变，供 SIML 与 `wowsimcli` 使用。`build-catalog.mjs` 按以下顺序解析 `nameZh`：

1. `data/zh-cn-overrides.json` —— 已提交字典：2,755 条为 WoW Forever 自定义物品
   原创 / 机器辅助翻译的简体中文名（例如 横扫重锤、雷霆之蹄战锤、血色碎骨者、斩魔者、
   腐裂者维兰多、木喉外套、奥纹披风、自适应战斗助手）以及全部 263 个附魔
   （例如 `武器 - 十字军`、`胸甲 - 强效属性`、`护腕 - 强效法术能量`、`手套 - 神圣能量`、
   `靴子 - 强效敏捷`、`披风 - 敏捷`、`项链 - 法术能量`、`急速秘药`）。附魔的键为 `simlName`。
2. `.cache/zhCN-ItemNames.lua` + `.cache/enUS-ItemNames.lua` —— 官方 DB2 中文名
   （先按物品 id 匹配，再按英文名匹配）。
3. 上一版 `data/items-index.json` 的 `nameZh`（让没有 `.cache` 的全新检出也能通过 `--check`）。

不引入任何第三方社区汉化包：目录只来自官方 DB2 名称表以及
`data/zh-cn-overrides.json` 中 MIT 合规的字典。

物品来源（区域、阵营、NPC、任务）的中文名保存在 `data/zh-cn-sources.json`
（区域 87、阵营 12、NPC 673、任务 706 条），`build-catalog.mjs` 会用它们本地化
`sourceDetail` / `sourceLines`（未知的新实体回退为英文原名）。

`src/zh-cn-locale.ts` 提供其余中文 UI 文案：全部专精（惩戒圣骑士 / 神圣圣骑士 /
防护圣骑士 …）、种族（人类 / 兽人 / 暗夜精灵 …）、动作（`OtherActionAttack` → 近战平砍）、
战斗法术 / 触发效果（命令圣印、正义圣印、命令审判、神圣打击、奉献、愤怒之锤、风怒图腾、
潜行者的邪恶攻击 …，共 1,494 个 spell id → 中文）、消耗品动作
（284868 奥特兰克神圣手榴弹 …）以及属性标签。`result-summary.ts` 为每条技能拆分行
添加 `nameZh`；`panel-state.ts` 会原地补全已有的 `workspace-state.json`
（装备 `nameZh` / `enchantZh`、候选 `nameZh` / `enchantZh`、配置 `specNameZh` / `raceNameZh`、
`lastSim.spells[].nameZh`），因此本地化之前保存的状态文件加载后也会立即显示中文。

## Orca 侧栏面板（`orca-panel/`）

原生 Orca trusted-worker 插件，把整个模拟流程搬进右侧边栏
（标题「无限服模拟」，剑形图标）：

1. 角色方案栏 + 分享链接导入；同步状态（`就绪` / `AI 刚更新于 HH:MM`）。
2. 秒伤卡片：均值 ± 标准差（种子 / 秒战斗）、1000 / 25000 次切换、`开始模拟`、带中文名的技能占比条（近战平砍、命令圣印 …）。
3. AI 候选对比池：中文候选名（斩魔者 / 横扫重锤 …），带 `+DPS / +%` 徽标、`一键跑对比`、`试穿`、`移除`。
4. 17 部位配装编辑器：可点击的行显示 `nameZh` + `enchantZh`（命运 + 武器 - 十字军）→ 内联目录搜索与中文附魔选择器。
5. 属性面板（由装备推导的 AP / 法伤 / 命中对 8% 上限 / 暴击 / 急速 / 力敏智耐 等）+
   模拟环境（Solo/Raid Buff、战斗时长、迭代次数、随机种子）。
6. WoW 物品悬浮提示：把鼠标悬停或键盘聚焦到 17 个装备行、候选卡片或配装选择结果上，
   即可看到原汁原味的暗色黑曜石提示框（品质颜色标题、ilvl、绑定类型、部位 / 子类别、
   武器伤害 / 速度 / DPS、护甲、白色属性、附魔、`装备：` / `击中时可能：` 效果、
   带已装备件数的金色套装行、需要等级、来源）。提示框按物品 + 附魔 + 装备签名缓存，
   严格限制在侧栏视口内，并在移出 / 失焦 / 滚动 / Esc / 点击时自动关闭。

Worker 处理器：`sim.loadState`、`sim.importLink`、`sim.searchCatalog`、
`sim.getItemTooltip`、`sim.equipItem`、`sim.updateEnvironment`、`sim.manageProfile`、
`sim.manageCandidate`、`sim.runSim`、`sim.runCompare`。worker 从 `../dist/` 导入已编译的共享库
（先运行 `npm run build`），启动 `bin/wowsimcli.exe`（或 `WOWSIMCLI_PATH`），并用
`fs.watch`（防抖）监听状态目录，在聊天侧写入时向面板推送 `state.updated`。

```powershell
orca plugin types ./orca-panel
orca plugin validate ./orca-panel --json
orca plugin test ./orca-panel --json
orca plugin check ./orca-panel --json
npx tsc -p orca-panel          # 对 worker 做类型检查（Orca 只转译不做类型检查）
```

加载插件（`orca plugin dev load ./orca-panel`）时 Orca 会请求批准：该插件以你的用户账户运行
受信任的 worker，并声明 `storage:own`。`orca-panel/.gitignore` 排除了 `.orca/types`、
`.orca/shots` 与 `node_modules`。

## 测试

`npm test` 会先运行 `tsc`，再执行 `node --test "dist/**/*.test.js"` —— 共 89 个测试：

- 针对链接 / SIML / 请求校验、结果摘要（DPS、占比缩放、暴击%、排序、上限、宠物）、
  装备部位编辑（SIML 行与 JSON `equipment.items`）、字面量替换、对比排序 / 差值，
  以及 `sim:` 覆盖编辑的单元测试；
- 一个端到端 MCP stdio 测试：启动 `node dist/index.js`，检查 `tools/list`（8 个工具），
  并运行真实的 `wowsimcli` 模拟：60 级惩戒骑完整配置、由其构建的 `RaidSimRequest`、
  两把武器的 `wowsim_compare_gear` 对比、真实分享链接解码，以及侧栏工具
  （搜索、读取 / 写入面板状态，含真实 `run_sim`）；
- 目录、SIML 编辑、面板状态（装备 / 候选 / 配置 / 导入）测试，以及中文检查：
  每件物品 / 附魔都有中文 `nameZh`、文档中提到的自定义名与附魔名匹配、中文搜索 / 解析可用、
  法术 / 触发 / 专精 / 种族本地化与 `SPELL_ID_ZH` id（25713 → 正义圣印），
  且本地化之前的状态文件会被 `loadState` 原地补全；
- 物品提示框测试：武器伤害 / 速度 / DPS（12969 横扫重锤）、双手斧属性 + 生物类型加成
  （278217 腐裂者维兰多）、板甲属性 / 套装计数（226973 魂铸胸甲 5/8 与 6/8）、
  盾牌 / 远程 / 主动使用的饰品文本、中文触发 PPM、名称 / id 解析、未知物品回退，
  以及对 `data/item-tooltips.json` 的完整覆盖。

缺少 `wowsimcli` 时，依赖引擎的测试会自动跳过。
`orca plugin test ./orca-panel` 另含 7 个 worker 测试（loadState、searchCatalog、
带实时套装计数的 `getItemTooltip`、equipItem 与校验错误、环境 / 配置 / 候选编辑，
以及 `fs.watch` 的 `state.updated` 推送）。

## 真实验证输出

对 60 级人类惩戒骑（Unsealed Wrath 天赋、预团本配装、25,000 次迭代、固定种子 1，
每把武器均附 `+ weapon_crusader`）运行 `wowsim_compare_gear` 的结果 ——
完整细节见 [docs/retribution-weapon-comparison.md](docs/retribution-weapon-comparison.md)：

| 排名 | 主手武器 | DPS | Δ DPS | Δ % |
|---:|---|---:|---:|---:|
| 1 | 命运（预团本基准） | 928.99 | 0.00 | 0.00% |
| 2 | 斩魔者 Demonshear | 912.65 | −16.34 | −1.76% |
| 3 | 横扫重锤 Seeping Willow | 898.00 | −30.99 | −3.34% |
| 4 | 血色碎骨者 Scarlet Bonebreaker | 877.10 | −51.89 | −5.59% |
| 5 | 雷霆之蹄战锤 Hammer of Thundering Hooves | 873.76 | −55.23 | −5.95% |

可使用 `tests/fixtures/retribution-paladin.siml` 中的配置以及文档中的
`wowsim_compare_gear` 调用复现。

## 设计说明

- `DESIGN.md` 保存原始任务 / 验收标准。
- 引擎下载内容以及 `node_modules` / `dist` 已被 gitignore；不提交任何二进制文件。
- 含本机路径的 `mcp_config.json` 已被 gitignore；只提交可移植的 `mcp_config.example.json` 模板。
- `wowsims/forever` 的预设位于 `ui/specs/<class>/<spec>/`
  （`defaults.siml`、`builds/*.siml`、`gear_sets/*.gear.siml`、`apls/*.apl.siml`）。
  预设 *build* 需要磁盘上有那份检出目录，因此 MCP 工具接受自包含的完整配置
  （`tests/fixtures/retribution-paladin.siml` 就是一份）。

## 许可证与第三方声明

本项目基于 [MIT 许可证](LICENSE) 发布
（`Copyright (c) 2026 wowforever-sim contributors`）。

- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 包含
  [`wowsims/forever`](https://github.com/wowsims/forever) 的完整 MIT 声明
  （`Copyright (c) 2022 wowsims team`），列出派生文件
  （`data/items-index.json`、`data/item-tooltips.json`、
  `skills/wowforever-sim/references/siml-reference.md`、
  `tests/fixtures/retribution-paladin.siml`），概述 npm 依赖
  （`@modelcontextprotocol/sdk`、`zod` …），并附有暴雪娱乐的同人项目免责声明。
- MIT 许可证只适用于本仓库的原创代码与脚本。魔兽世界及其物品 / 法术名称、游戏数据和商标
  归暴雪娱乐所有；本项目是非官方、无关联的项目。
