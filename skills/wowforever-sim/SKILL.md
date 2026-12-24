---
name: wowforever-sim
description: Simulate WoW Forever (魔兽世界无限服 / wowsims/forever) DPS with the local wowsimcli MCP tools. Use when the user asks about gear or weapon comparisons, talent choices, set bonuses, an exported share link, rotation changes, or any "how much DPS" question for WoW Forever, instead of estimating DPS by hand.
---

# WoW Forever Sim (wowsimcli)

Use the `wowforever-sim` MCP tools to run real DPS simulations with the local
`wowsimcli` engine (wowsims/forever). Do not guess DPS numbers — simulate them.

## When to use this Skill

- The user compares weapons, gear sets (e.g. T0.5 4pc vs 6pc, 木喉外套), enchants,
  talents or rotations in WoW Forever / 无限服.
- The user pastes a `wowsims.com/forever` share link and wants it decoded or edited.
- The user asks for a DPS number, a ranking, or the gain/loss of a change.
- The user asks which build is better: Unsealed Wrath (解封之怒) vs Holy Shock
  (神圣震击), Seal of Command twisting, spell power vs attack power, etc.
- The user mentions the sidebar panel (无限服模拟), their current gear shown there,
  or wants recommended gear/candidates pushed into the panel.

## Tools (in the usual order)

1. `wowsim_status` — call first. Reports `installed`, `version`, `path` and which
   commands (`sim`, `siml`, `decodelink`) the engine supports. If `installed` is
   false, tell the user to run
   `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/ensure-wowsimcli.ps1`
   (or set `WOWSIMCLI_PATH`).
2. `wowsim_decode_link` — decode a wowsims.com/forever share URL (needs the full
   URL including `#...`). Pass `include_siml: true` to get ready-to-edit SIML for
   individual links (older links without a spec field need `spec`, e.g.
   `retribution_paladin`). Decoded configs are `IndividualSimSettings` (or
   `RaidSimSettings` for `/raid/` links).
3. `wowsim_run_siml` — run SIML text:
   - a full setup (`siml 1`, `spec <name>`, `talents`, `settings:`, `gear:`,
     `sim:`, `priority:`/`apl:` ...) -> `wowsimcli sim --infile setup.siml`;
   - a bare rotation (`.apl.siml`) plus `settings` (full-setup SIML text or
     IndividualSimSettings JSON) -> `wowsimcli siml sim` on stdin.
   Use `iterations` (e.g. 1000 for quick checks, 25000 for decisions) and a fixed
   `seed` so comparisons are fair. `include_breakdown` (default true) returns
   per-spell DPS share, casts per iteration and crit%; `include_timeline: true`
   adds the first-iteration APL timeline for rotation debugging.
4. `wowsim_run_json` — run a `RaidSimRequest` protojson (`raid`, `encounter`,
   `simOptions`). `iterations` overrides `simOptions.iterations` and `seed`
   overrides `simOptions.randomSeed`. Returns the same concise summary.
5. `wowsim_compare_gear` — run several candidates against a base setup and get a
   DPS-sorted table with `dps`, `deltaDps` and `deltaPct` relative to the base.
   Variants can use:
   - SIML: `slot: "main_hand"`, `item: "seeping_willow + weapon_crusader"`
     (edits the `gear:` row; a missing slot row is inserted);
   - JSON: `slot: "main_hand"`, `item: 12969` (item id, optional `enchant`);
   - `replace: [{ find, replace }]` literal edits, or a whole `siml` / `json`.

   Always pass the same `iterations` and `seed` for every candidate.
6. `wowsim_search_items` — search the compact catalog (`data/items-index.json`)
   by `slot` and/or `query`. `query` accepts English names, SIML names
   (`seeping_willow`), item ids and Chinese aliases (横扫重锤, 雷霆之蹄战锤, 斩魔者,
   血色碎骨者, 木喉外套, 黎明护甲, 光铸, 魂铸, 正义之手, 命运, 风剑 …). Returns
   items (`id`, `name`, **`nameZh`**, `simlName`, `slot`, `slots`, `ilvl`,
   `quality`, `statsSummary`, `source`, `stats`) and matching enchants
   (`id`, `name`, **`nameZh`**, `simlName`, `slots`, `statsSummary`). Use the
   Chinese `nameZh` (e.g. 横扫重锤 / 武器 - 十字军 / 胸甲 - 强效属性) in answers;
   keep `simlName` (e.g. `seeping_willow`) for SIML. Use it to confirm item ids /
   enchants before recommending or equipping anything.
   (The older community name 渗柳木 is kept as a secondary alias for 横扫重锤,
   so legacy lookups still match.)
7. `wowsim_get_panel_state` — read the shared sidebar state (the active profile,
   all 17 equipped slots with item id + enchant, the candidate comparison pool
   with latest dps/delta, the environment, `lastSim`, and gear-derived stats).
   Call this before recommending gear so suggestions match what the user
   actually has equipped in the sidebar.
8. `wowsim_set_panel_state` — write to the shared sidebar from chat
   (`updatedBy: "chat"`; the panel's worker watches the state file and refreshes
   in real time). `action`:
   - `equip` — `slot` + `item` (+ `enchant`), or `slots: [{slot, item, enchant}]`;
   - `import_siml` / `import_share_link` — replace the active profile's setup
     (share links are decoded + printed to SIML);
   - `switch_profile` / `save_profile` (create, or rename with `profile_id`) /
     `delete_profile`;
   - `add_candidates` / `replace_candidates` / `clear_candidates` /
     `remove_candidate` — manage the candidate comparison pool
     (`{ label?, slot, item, enchant?, source?, notes? }`);
   - `set_environment` — `iterations`, `seed`, `fight_duration`, `buff_mode`
     (`raid` / `solo`).
   Optional `run_sim: true` / `run_compare: true` runs wowsimcli right away so
   DPS numbers appear in the sidebar; `iterations` / `seed` passed with them are
   persisted to the environment first. Returns the updated state + snapshot.

## Sidebar sync workflow (chat <-> panel)

- Shared state file: `WOWSIM_STATE_FILE` or `~/.wowforever-sim/workspace-state.json`
  (version 1: `activeProfileId`, `profiles[]` with `setupSiml`, `gear` (17 slots),
  `environment`, `candidates`, `lastSim`). The MCP server and the Orca panel
  worker both read/write this file atomically; every write stamps `updatedBy`
  (`chat` / `panel` / `init`).
- The sidebar worker watches the file with `fs.watch` and pushes
  `state.updated` to the panel, so a change from `wowsim_set_panel_state` shows
  up immediately (the sync chip reads "AI 刚更新于 HH:MM"). Changes made in the
  panel are visible to `wowsim_get_panel_state` right away.
- Recommended loop: `wowsim_get_panel_state` → `wowsim_search_items` →
  `wowsim_set_panel_state` (`add_candidates`, or `equip` when the user asks) →
  `run_compare: true` → report `dps` / `deltaDps` / `deltaPct`.
- Editing gear keeps `setupSiml` in sync (`gear:` rows), and importing SIML /
  a share link rebuilds the 17-slot `gear` map from the SIML text.
- The state is localized for the Chinese sidebar: gear entries carry `nameZh` /
  `enchantZh`, candidates `nameZh` / `enchantZh`, profiles `specNameZh` /
  `raceNameZh`, and `lastSim.spells[]` / spell breakdowns carry `nameZh`
  (e.g. 近战平砍, 命令圣印, 正义圣印, 奉献, 愤怒之锤). Older state files are
  hydrated automatically.

## Interpreting results

- Quote `dps.mean` (and `stdev` when comparing close options). Small gaps inside
  roughly 1 standard error are noise — raise `iterations` before concluding.
- Use `deltaDps` / `deltaPct` from `wowsim_compare_gear` against the base row.
- `spells[].sharePct` explains where the DPS comes from; `critPct` and
  `castsPerIteration` help spot rotation problems.
- Mention the context you simulated: spec, race, talents, gear set, fight
  length, consumables/buffs, iterations and seed.
- Never invent item ids or spell names: take them from the decoded config, the
  SIML reference, or the simulation output.

## SIML quick reference

For full SIML syntax (setup sections, `priority:` actions, values, accessors,
names) read `references/siml-reference.md` next to this Skill on demand. It is
generated by `wowsimcli siml llm -o skills/wowforever-sim/references/siml-reference.md`.
Key facts:

- First lines: `siml 1` then `spec retribution_paladin` (or `holy_paladin`,
  `protection_paladin`, hunter, shaman, warlock, warrior, druid, priest specs).
- Setup sections: `settings:` (race, professions, `reaction_time`),
  `consumables:`, `buffs:` / `party_buffs:` / `raid_buffs:` / `debuffs:`,
  `encounter:`, `sim:` (`iterations`, `fixed_rng_seed`), `gear:` (slot rows),
  `apl:` (`var ${Name} = ...`, `type`), `prepull:`, `priority:`, `group "Name":`.
- Gear row: `main_hand  seeping_willow + weapon_crusader` (item name, optional
  suffix, `+ enchant`). Slots: head neck shoulder back chest wrist hands waist
  legs feet finger1 finger2 trinket1 trinket2 main_hand off_hand ranged.
- Names are snake_case game names, e.g. `holy_strike`, `judgement`,
  `seal_of_command`, `consecration`, `exorcism`, `hammer_of_wrath`.
  A spell-like name may need an `_rankN` / `_tagN` suffix
  (`seal_of_command_20920`).
- `iterations 25000` + `fixed_rng_seed 1` in `sim:` make a setup reproducible.
  The tool's `iterations` / `seed` args override these for you.

## Retribution Paladin (WoW Forever) tips

- The engine ships two Retribution presets in wowsims/forever:
  - **Unsealed Wrath** (解封之怒): talents `050050002-503-05233011201301351`,
    pre-BiS set `default.gear.siml`, P1 BiS `p1_unsealed_wrath.gear.siml`
    (main hand `wyrraendor_the_rotcleaver`), default APL `apls/default.apl.siml`.
  - **Holy Shock** (神圣震击): talents `05025210221001--0523330110130035`,
    `holy_shock.gear.siml`, `apls/holy_shock.apl.siml`, with the Manual Crowd
    Pummeler item swap (`holy_shock_item_swap.gear.siml`).
- A full (self-contained) setup can be assembled from those preset files; the
  `tests/fixtures/retribution-paladin.siml` fixture is a complete Unsealed
  Wrath level-60 example (human, pre-BiS gear, 180s encounter, 25k iterations).
- Common two-handed weapon ids / SIML names (wowsims/forever):
  `destiny` 647, `wyrraendor_the_rotcleaver` 278217, `seeping_willow` 12969
  (横扫重锤), `hammer_of_thundering_hooves` 280018 (雷霆之蹄战锤),
  `scarlet_bonebreaker` 276403 (血色碎骨者), `demonshear` 13348 (斩魔者).
  `wowsim_decode_link` + `siml print` or `wowsim_run_json` can confirm ids in a
  given build; do not guess an id you have not seen.
- Keep one variable at a time (e.g. only `main_hand`), keep the same enchant and
  consumables, and report both absolute DPS and delta vs the base.
- For raid-wide buffs/debuffs use `raid_buffs:` / `debuffs:` (the `buffs.siml`
  preset is the typical melee group setup); for solo numbers drop them.
- `siml sim` (rotation mode) is for comparing rotations on the same character;
  it needs `settings`. Full-setup mode (`wowsim_run_siml` with gear/settings) is
  the right choice for gear comparisons.

## Notes

- The real CLI subcommand is `decodelink` (no hyphen); the MCP tool name is
  `wowsim_decode_link`.
- Raw combat logs are never returned; ask for `include_breakdown` /
  `max_spells` when you need the per-ability damage share.
- All tool output is JSON; on failure look at `error.type`
  (`validation` / `engine` / `sim`) and `error.message`.
