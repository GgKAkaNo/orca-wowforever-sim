# wowforever-sim — WoW Forever (魔兽世界无限服) DPS simulation MCP + Skill plugin

English | [简体中文](README.zh-CN.md)

Local Orca / Antigravity / Codex plugin that wraps the open-source
[`wowsims/forever`](https://github.com/wowsims/forever) `wowsimcli` engine so an
AI assistant can run DPS simulations, decode share links, and compare weapons /
gear sets directly from chat.

## What is here

```text
wowforever-sim/
├── plugin.json                  # Antigravity / Orca customization plugin manifest
├── mcp_config.example.json      # portable MCP server config template (copy to mcp_config.json)
├── LICENSE                      # MIT license for this project
├── THIRD_PARTY_NOTICES.md       # wowsims/forever MIT notice + dependencies + Blizzard disclaimer
├── package.json                 # Node / TypeScript MCP server
├── tsconfig.json
├── src/
│   ├── index.ts                 # MCP server entry point (stdio transport)
│   ├── cli-runner.ts            # locate / spawn wowsimcli, timeouts, CLI wrappers
│   ├── result-summary.ts        # concise DPS + spell breakdown from engine results
│   ├── compare.ts               # gear variant edits + sorted comparison table
│   ├── sim-service.ts           # temp files, overrides, single runs, comparisons
│   ├── validation.ts            # input validation helpers + SIML checks
│   ├── gear-slots.ts            # 17 gear slots, labels, EquipmentSpec indexes
│   ├── siml-edit.ts             # SIML text edits (sim/encounter/buffs/gear/fields)
│   ├── share-link.ts            # decodelink + spec detection + SIML printing
│   ├── catalog.ts               # item/enchant catalog search + Chinese aliases
│   ├── stats-summary.ts         # gear-derived stats + 8% melee hit cap
│   ├── panel-state.ts           # shared sidebar state (atomic file + sync helpers)
│   ├── zh-cn-locale.ts          # zhCN names: specs, races, spells/procs, actions, stats
│   └── tools/                   # one file per MCP tool (8 tools)
├── scripts/
│   ├── ensure-wowsimcli.ps1     # download wowsimcli.exe + generate SIML reference
│   └── build-catalog.mjs        # build items-index.json + item-tooltips.json from wowsims/forever
├── data/
│   ├── items-index.json         # compact item + enchant catalog with nameZh (~2.1 MB)
│   ├── item-tooltips.json       # extra WoW tooltip metadata keyed by item id (~900 KB)
│   └── zh-cn-overrides.json     # committed zhCN dictionary (custom items + all 263 enchants)
├── orca-panel/                  # native Orca sidebar UI plugin (trusted-worker)
│   ├── orca-plugin.json         # manifest: panel "无限服模拟" + worker main
│   ├── src/{protocol,worker}.ts # typed panel <-> worker contract + handlers
│   ├── src/worker.test.ts       # mountWorker tests (orca/testing)
│   ├── panel/{index.html,styles.css,app.js}
│   └── assets/swords.svg
├── skills/
│   └── wowforever-sim/
│       ├── SKILL.md             # when / how to use the tools (+ Ret Paladin tips)
│       └── references/
│           └── siml-reference.md  # `wowsimcli siml llm` output (on-demand lookup)
├── docs/
│   └── retribution-weapon-comparison.md  # real 25k-iteration weapon results
├── tests/
│   └── fixtures/retribution-paladin.siml # full-setup level-60 Ret Paladin fixture
└── bin/                         # downloaded wowsimcli.exe (gitignored)
```

## Requirements

- Node.js >= 20 (built and tested on v24)
- Windows PowerShell 5.1+ (the bootstrap script is ASCII-only and works there)
- `gh` CLI (optional; the script falls back to HTTPS) and a proxy if GitHub is
  not directly reachable (`127.0.0.1:7897` is auto-detected when listening)

## Setup

```powershell
npm install
npm run ensure-engine     # downloads bin/wowsimcli.exe and regenerates the SIML reference
npm run build             # compiles src/ -> dist/
npm test                  # build + unit tests + real MCP stdio simulations
```

`scripts/ensure-wowsimcli.ps1` (also runnable directly with
`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ensure-wowsimcli.ps1`):

- reuses a working `WOWSIMCLI_PATH` or `bin/wowsimcli.exe`; pass `-Force` to
  re-download;
- fetches `wowsimcli_windows_amd64.zip` from the latest `wowsims/forever`
  release via `gh release download` or HTTPS (`-Proxy` / `WOW_SIM_PROXY` /
  `HTTP(S)_PROXY` / auto-detected `127.0.0.1:7897`), verifies the asset's
  SHA256 against `checksums.txt` when available, and extracts `wowsimcli.exe`
  into `bin/`;
- regenerates `skills/wowforever-sim/references/siml-reference.md` with
  `wowsimcli siml llm -o ...` (skip with `-SkipReference`).

Environment variables:

| Variable | Meaning |
|---|---|
| `WOWSIMCLI_PATH` | Path to an existing `wowsimcli.exe` (takes priority over `bin/`). |
| `WOWSIMCLI_TIMEOUT_MS` | Default simulation timeout in ms (default 300000). |
| `WOW_SIM_PROXY` | Proxy URL used by the bootstrap script (default: env proxy or `127.0.0.1:7897`). |
| `WOWSIM_STATE_FILE` | Shared sidebar state file (default `~/.wowforever-sim/workspace-state.json`). |
| `WOWSIMS_SRC` | `wowsims/forever` checkout used by `scripts/build-catalog.mjs` (default `.cache/forever-src`). |
| `WOWSIM_CACHE_DIR` | Optional override for the `.cache` directory holding the zhCN `.lua` name caches. |

## MCP tools

The server is stdio-only (`node dist/index.js`); stdout is the JSON-RPC channel
and diagnostics go to stderr. Every tool returns a JSON text block plus
`structuredContent`, and flags failures with `isError: true` and
`error.type` = `validation` / `engine` / `sim` / `internal`.

| Tool | What it does |
|---|---|
| `wowsim_status` | Engine installed?, version, path, supported commands (`sim`, `siml`, `decodelink`), SIML reference location. Call first. |
| `wowsim_decode_link` | `wowsimcli decodelink <url>` — decode a `wowsims.com/forever` share URL to `IndividualSimSettings` / `RaidSimSettings`. `include_siml: true` also prints individual links as SIML (pass `spec` if an older link has no spec field). |
| `wowsim_run_siml` | Run SIML. Full setup (`x.siml`) → `wowsimcli sim --infile setup.siml`; bare rotation (`.apl.siml`) + `settings` → `wowsimcli siml sim` (stdin JSON). Returns DPS mean/stdev/min/max, iterations, duration, players, optional per-spell breakdown (`spells[].dps`, `sharePct`, `castsPerIteration`, `critPct`). |
| `wowsim_run_json` | Run a `RaidSimRequest` protojson via `wowsimcli sim --infile request.json`; same concise summary. `iterations` / `seed` override `simOptions`. |
| `wowsim_compare_gear` | Run candidate variants against a base SIML setup or JSON request and return a DPS-sorted table with `dps`, `deltaDps`, `deltaPct` relative to the base. Variants: SIML `slot` + `item` name string, JSON `slot` + item id (+ `enchant`), literal `replace` edits, or a whole alternative `siml` / `json`. |
| `wowsim_search_items` | Search `data/items-index.json` by `slot` and/or `query` (English name, SIML name, item id, Chinese aliases: 横扫重锤 / 雷霆之蹄战锤 / 斩魔者 / 血色碎骨者 / 木喉外套 / 黎明护甲 / 光铸 / 魂铸 / 正义之手 / 命运 / 风剑 …; 旧称 渗柳木 仍可搜索). Returns items and matching enchants. |
| `wowsim_get_panel_state` | Read the shared sidebar state: active profile, all 17 equipped slots, candidate comparison pool (dps/delta), environment, `lastSim` and gear-derived stats. |
| `wowsim_set_panel_state` | Write to the shared sidebar from chat: `equip` slot(s), `import_siml` / `import_share_link`, profile switch/create/rename/delete, `add_candidates` / `replace_candidates` / `clear_candidates` / `remove_candidate`, `set_environment`, and optional `run_sim` / `run_compare` to populate DPS right away. |

Notes on the real CLI (v1.0.129), confirmed by running `--help`:

- `wowsimcli decodelink <link>` (no hyphen — the MCP tool name keeps the
  underscore form), `wowsimcli sim --infile <file>`, `wowsimcli siml sim`
  (JSON request on stdin), `wowsimcli siml llm -o <file>`,
  `wowsimcli version` (e.g. `v1.0.129`).
- `wowsimcli sim` also accepts an `x.siml` setup directly and prints a
  `RaidSimResult`; the server summarizes it instead of returning raw combat
  logs (the raw result is ~0.4 MB for one ret paladin).
- `siml sim` needs an `.apl.siml` rotation text plus a character (`settingsFile`);
  the MCP tool writes both to a temp directory for you.

## Using as an Orca / Antigravity plugin

The repository root is a customization plugin: `plugin.json` +
`mcp_config.example.json` + `skills/wowforever-sim/SKILL.md`. Copy the
template to a local (gitignored) `mcp_config.json` and replace
`<PATH_TO_REPO>` with the absolute path of this repository:

```powershell
Copy-Item mcp_config.example.json mcp_config.json
```

`mcp_config.json` then launches `node <PATH_TO_REPO>/dist/index.js` with
`WOWSIMCLI_PATH=<PATH_TO_REPO>/bin/wowsimcli.exe`.

- Antigravity: put this directory under a customization root's `plugins/`
  (e.g. `.agents/plugins/wowforever-sim/`) or a `~/.gemini/config/plugins/`
  location, then enable it in the plugin list.
- Orca / Codex: use the same `mcp_config.json` server entry, or point the
  plugin loader at the repo root (it also has `skills/`).
- If the folder moves, update the paths in `mcp_config.json` (the server itself
  falls back to `bin/wowsimcli.exe` relative to `dist/`).

### Security note (Orca panel plugin)

`orca-panel/orca-plugin.json` runs as an Orca `trusted-worker` plugin. That
execution mode is needed because the worker must spawn the local
`wowsimcli.exe` (simulation runs) and watch the shared state file under
`~/.wowforever-sim/workspace-state.json` to push live `state.updated` events
into the sidebar. Its only declared capability is `storage:own` (the plugin's
own storage directory); the panel HTML talks to the worker exclusively through
the typed `sim.*` request handlers in `orca-panel/src/protocol.ts`. Loading or
updating the plugin requires Orca approval, and the manifest keeps
`execution` / `capabilities` minimal so those grants stay explicit.

## Shared sidebar state & item catalog

The MCP server and the Orca sidebar worker share one state file:
`WOWSIM_STATE_FILE` or `~/.wowforever-sim/workspace-state.json` (written
atomically: temp file + rename). Shape (version 1):

- `updatedAt` / `updatedBy` (`chat` | `panel` | `init`), `activeProfileId`
- `profiles[]`: `id`, `name`, `spec` (default `retribution_paladin`), `race`,
  `talents`, `setupSiml` (full setup text), `gear` (17 slots →
  `{ item, itemId?, enchant?, label? }`), `environment`
  (`iterations`, `seed`, `fightDuration`, `buffMode: solo|raid`), `candidates`
  (`id`, `label`, `slot`, `item`, `itemId?`, `enchant?`, `source?`, `notes?`,
  `dps?`, `stdev?`, `deltaDps?`, `deltaPct?`), `lastSim` optional
  (`mean`, `stdev`, `duration`, `updatedAt`, `spells[]`, `stats?`).

With no state file, the default profile is seeded from
`tests/fixtures/retribution-paladin.siml` (level-60 Human Retribution Paladin,
Unsealed Wrath pre-BiS) with the four tested weapons as initial candidates
(斩魔者 Demonshear, 横扫重锤 Seeping Willow, 血色碎骨者 Scarlet Bonebreaker,
雷霆之蹄战锤 Hammer of Thundering Hooves) and the 25k/seed-1 baseline in
`lastSim`. Editing a gear slot rewrites the matching `gear:` row in
`setupSiml`; importing SIML or a share link rebuilds `gear` from the SIML.

`data/items-index.json` (~2.1 MB, one record per line) is built from
wowsims/forever's `assets/database/db.json` + `sim/siml/names.json` by
`node scripts/build-catalog.mjs` (needs `.cache/forever-src` or `WOWSIMS_SRC`;
`--check` verifies the committed file). It holds the 7,884 equippable items
(`id`, `name`, `nameZh`, `simlName`, `slot`, `slots?`, `ilvl`, `quality`, `statsSummary`,
`source`, `stats?`) and 263 enchants (`id`, `name`, `nameZh`, `simlName`, `slots`,
`statsSummary`, `stats?`).

`data/item-tooltips.json` (~900 KB, keyed by string item id) holds the extra
metadata for WoW-style hover tooltips: `reqLvl`, `bindType`, `armorType`,
`weaponType`, `handType`, `rangedWeaponType`, weapon `weaponSpeed` / `dmgMin` /
`dmgMax` / `dps`, `setId` / `setName` / `setTotal`, `effects[]` (`buffId`,
`buffName`, `durationMs`, `proc`, `ppm`, `chancePct`, `onUse` cooldown),
`mobTypeStats[]` (bonus AP/SP against creature types) and `sourceDetail`
(resolved from `db.sources[]` + `npcs` + `zones`, e.g. `Blackrock Spire · The Beast`,
`Hyjal Summit · Ancient of Decay`, `商人 · Mokvar`, `制造`, `任务`). Both files
are written by `node scripts/build-catalog.mjs`; `--check` validates them
against the source database, or against each other (offline check) when
`.cache/forever-src` is absent. `src/item-tooltip.ts` turns this plus
`items-index.json`, the enchant table and the active profile's gear into a
localized `ItemTooltip` (weapon damage/speed/DPS, armor, white base stats,
green `装备：` / `使用：` / `击中时可能：` lines, enchant line, set count such as
`魂铸护甲 (6/8)`, `需要等级`, muted source).

### 简体中文 (zhCN) localization

Every catalog item and enchant carries a Simplified Chinese `nameZh` while the
English `name` / `simlName` stay untouched for SIML and `wowsimcli`.
`build-catalog.mjs` resolves `nameZh` in this order:

1. `data/zh-cn-overrides.json` — committed dictionary: 2,755 original /
   machine-assisted Simplified Chinese names for WoW Forever custom
   items (e.g. 横扫重锤, 雷霆之蹄战锤, 血色碎骨者, 斩魔者, 腐裂者维兰多, 木喉外套,
   奥纹披风, 自适应战斗助手) and all 263 enchants (e.g. `武器 - 十字军`,
   `胸甲 - 强效属性`, `护腕 - 强效法术能量`, `手套 - 神圣能量`, `靴子 - 强效敏捷`,
   `披风 - 敏捷`, `项链 - 法术能量`, `急速秘药`). Enchant keys are `simlName`.
2. `.cache/zhCN-ItemNames.lua` + `.cache/enUS-ItemNames.lua` — official DB2 zhCN
   names (matched by item id, then English name).
3. Previous `data/items-index.json` `nameZh` (keeps `--check` working on a
   fresh checkout without `.cache`).

No third-party community localization packs are ingested: the catalog is built
only from the official DB2 name tables and the MIT-clean dictionary in
`data/zh-cn-overrides.json`.

`src/zh-cn-locale.ts` adds the rest of the zhCN UI locale: all specs
(惩戒圣骑士 / 神圣圣骑士 / 防护圣骑士 …), races (人类 / 兽人 / 暗夜精灵 …),
actions (`OtherActionAttack` → 近战平砍), combat spells / procs (命令圣印,
正义圣印, 命令审判, 神圣打击, 奉献, 愤怒之锤, 风怒图腾, 潜行者的邪恶攻击 …,
共 1,494 个 spell id → 中文), consumable item actions (284868 奥特兰克神圣手榴弹 …)
and stat labels. `result-summary.ts` adds `nameZh` to every spell breakdown row,
and `panel-state.ts` hydrates existing `workspace-state.json` files in place
(gear `nameZh` / `enchantZh`, candidate `nameZh` / `enchantZh`, profile
`specNameZh` / `raceNameZh`, `lastSim.spells[].nameZh`) so a state file saved
before localization immediately renders in Chinese.

## Orca sidebar panel (`orca-panel/`)

A native Orca trusted-worker plugin that puts the whole simulation loop in the
right sidebar (title 无限服模拟, swords path icon):

1. 角色方案 bar + share-link import; sync chip (`就绪` / `AI 刚更新于 HH:MM`).
2. 秒伤 card: mean ± stdev (种子 / 秒战斗), 1000/25000 iteration toggle, `开始模拟`, spell share bars with Chinese names (近战平砍, 命令圣印 …).
3. AI 候选对比池: Chinese candidate names (斩魔者 / 横扫重锤 …) with `+DPS / +%` badge, `一键跑对比`, `试穿`, `移除`.
4. 17 部位配装编辑器: clickable rows showing `nameZh` + `enchantZh` (命运 + 武器 - 十字军) → inline catalog search with Chinese enchant selector.
5. 属性面板 (gear-derived AP / 法伤 / 命中 vs 8% cap / 暴击 / 急速 / 力敏智耐 等) +
   模拟环境 (Solo/Raid buff, fight duration, iterations, seed).
6. WoW 物品悬浮提示: hover / keyboard-focus any of the 17 gear rows, candidate
   cards or gear picker results to see an authentic dark obsidian tooltip
   (quality-colored title, ilvl, bind type, slot / subclass, weapon damage /
   speed / DPS, armor, white stats, enchant, `装备：` / `击中时可能：` effects,
   gold set line with equipped count, required level, source). The tooltip is
   cached per item + enchant + gear signature, clamps inside the sidebar
   viewport and dismisses on leave / blur / scroll / Escape / click.

Worker handlers: `sim.loadState`, `sim.importLink`, `sim.searchCatalog`,
`sim.getItemTooltip`, `sim.equipItem`, `sim.updateEnvironment`, `sim.manageProfile`,
`sim.manageCandidate`, `sim.runSim`, `sim.runCompare`. The worker imports the
compiled shared library from `../dist/` (run `npm run build` first), spawns
`bin/wowsimcli.exe` (or `WOWSIMCLI_PATH`), and watches the state directory with
`fs.watch` (debounced) to push `state.updated` to the panel when chat writes.

```powershell
orca plugin types ./orca-panel
orca plugin validate ./orca-panel --json
orca plugin test ./orca-panel --json
orca plugin check ./orca-panel --json
npx tsc -p orca-panel          # type-check the worker (Orca transpiles without checking)
```

Loading it (`orca plugin dev load ./orca-panel`) asks for approval: the plugin
runs a trusted worker with your user account and declares `storage:own`.
`orca-panel/.gitignore` excludes `.orca/types`, `.orca/shots` and `node_modules`.

## Tests

`npm test` runs `tsc` and then `node --test "dist/**/*.test.js"` — 89 tests:

- unit tests for link/SIML/request validation, result summarization (DPS,
  share scaling, crit%, sorting, caps, pets), gear-slot editing (SIML rows and
  JSON `equipment.items`), literal replacements, comparison sorting / deltas,
  and `sim:` override editing;
- an end-to-end MCP stdio test that spawns `node dist/index.js`, checks
  `tools/list` (8 tools), and runs real `wowsimcli` simulations: a level-60
  Retribution Paladin full setup, a `RaidSimRequest` built from it, a
  two-weapon `wowsim_compare_gear` run, a real share-link decode, and the
  sidebar tools (search, get/set panel state incl. a real `run_sim`);
- catalog, SIML-editing, panel-state (equip/candidates/profiles/import) tests,
  plus zhCN checks: every item/enchant has a Chinese `nameZh`, documented custom
  names and enchant names match, Chinese search/resolve works, spell/proc/spec/
  race localization and `SPELL_ID_ZH` ids (25713 → 正义圣印), and a
  pre-localization state file is hydrated in place by `loadState`;
- item tooltip tests: weapon damage/speed/DPS (12969 横扫重锤), two-hand axe
  stats + mob-type bonus (278217 腐裂者维兰多), plate armor/stat/set count
  (226973 魂铸胸甲 5/8 & 6/8), shield / ranged / on-use trinket lines,
  localized proc PPM, name/id resolution, unknown-item fallback, and full
  coverage of `data/item-tooltips.json`.

Engine-dependent tests are skipped automatically when `wowsimcli` is missing.
`orca plugin test ./orca-panel` adds 7 worker tests (loadState, searchCatalog,
`getItemTooltip` with live set counts, equipItem + validation errors,
environment/profile/candidate edits, and the fs.watch `state.updated` push).

## Real verification output

`wowsim_compare_gear` on a level-60 Human Retribution Paladin (Unsealed Wrath
talents, pre-BiS gear, 25 000 iterations, fixed seed 1, each weapon with
`+ weapon_crusader`) — full details in
[docs/retribution-weapon-comparison.md](docs/retribution-weapon-comparison.md):

| Rank | Main hand | DPS | Δ DPS | Δ % |
|---:|---|---:|---:|---:|
| 1 | Destiny (pre-BiS base) | 928.99 | 0.00 | 0.00% |
| 2 | Demonshear (斩魔者) | 912.65 | −16.34 | −1.76% |
| 3 | Seeping Willow (横扫重锤) | 898.00 | −30.99 | −3.34% |
| 4 | Scarlet Bonebreaker (血色碎骨者) | 877.10 | −51.89 | −5.59% |
| 5 | Hammer of Thundering Hooves (雷霆之蹄战锤) | 873.76 | −55.23 | −5.95% |

Reproduce with the setup in `tests/fixtures/retribution-paladin.siml` and the
`wowsim_compare_gear` call shown in the doc.

## Design notes

- `DESIGN.md` holds the original task / acceptance criteria.
- The engine download and `node_modules`/`dist` are gitignored; no binaries are
  committed.
- `mcp_config.json` (local machine paths) is gitignored; commit only the
  portable `mcp_config.example.json` template.
- `wowsims/forever` presets live under `ui/specs/<class>/<spec>/`
  (`defaults.siml`, `builds/*.siml`, `gear_sets/*.gear.siml`, `apls/*.apl.siml`).
  A preset *build* needs that checkout on disk, so the MCP tools take a
  self-contained full setup (`tests/fixtures/retribution-paladin.siml` is one).

## License & third-party notices

This project is released under the [MIT License](LICENSE)
(`Copyright (c) 2026 wowforever-sim contributors`).

- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) includes the full MIT notice
  for [`wowsims/forever`](https://github.com/wowsims/forever)
  (`Copyright (c) 2022 wowsims team`), lists the derived artifacts
  (`data/items-index.json`, `data/item-tooltips.json`,
  `skills/wowforever-sim/references/siml-reference.md`,
  `tests/fixtures/retribution-paladin.siml`), summarises the npm dependencies
  (`@modelcontextprotocol/sdk`, `zod`, …) and carries the Blizzard
  Entertainment fan-project disclaimer.
- The MIT license applies only to this repository's original code and
  scripts. World of Warcraft, its item/spell names, game data and trademarks
  belong to Blizzard Entertainment; this project is unofficial and unaffiliated.
