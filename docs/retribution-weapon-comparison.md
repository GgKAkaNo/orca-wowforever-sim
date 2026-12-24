# WoW Forever Retribution Paladin — two-handed weapon comparison

Real `wowsimcli` simulation of a level-60 Human Retribution Paladin (Unsealed
Wrath build, pre-BiS gear) swapping only the main-hand weapon. All weapons use
`+ weapon_crusader`; everything else (talents, gear, consumables, raid buffs,
encounter) is identical.

- Engine: `wowsimcli v1.0.129` (`wowsims/forever` release), run on 2026-12-23.
- Setup fixture: `tests/fixtures/retribution-paladin.siml`
  (Unsealed Wrath talents `050050002-503-05233011201301351`, pre-BiS gear set,
  human, 180 s ± 5 s single-target raid target, 25 000 iterations, fixed RNG
  seed 1).
- Tool call: `wowsim_compare_gear` with `iterations: 25000`, `seed: 1`, base =
  the fixture, variants = `slot: "main_hand"` + the item name below.

## Results (25 000 iterations, fixed seed 1)

| Rank | Main hand | Item ID | DPS | ± stdev | Δ DPS vs base | Δ % |
|---:|---|---:|---:|---:|---:|---:|
| 1 | Destiny (pre-BiS base) | 647 | 928.99 | 54.55 | 0.00 | 0.00% |
| 2 | Demonshear (斩魔者) | 13348 | 912.65 | 51.37 | −16.34 | −1.76% |
| 3 | Seeping Willow (横扫重锤) | 12969 | 898.00 | 48.49 | −30.99 | −3.34% |
| 4 | Scarlet Bonebreaker (血色碎骨者) | 276403 | 877.10 | 47.81 | −51.89 | −5.59% |
| 5 | Hammer of Thundering Hooves (雷霆之蹄战锤) | 280018 | 873.76 | 46.10 | −55.23 | −5.95% |

Average iteration duration: 179.97 s. Single-player raid (the paladin is the
only player, with the preset's raid buffs/debuffs).

### Weapon reference (wowsims/forever `assets/database/db.json`)

| Item | Type / speed | Item level | Weapon damage | Notable stats / proc |
|---|---|---:|---|---|
| Destiny | 2H sword, 3.6 s | 57 | 155–233 (53.95 DPS) | +10 Strength |
| Demonshear | 2H sword, 3.8 s | 63 | 163–246 (53.95 DPS) | 1.1 PPM: Shadow Bolt (150 dmg + 34 every 2 s for 6 s) |
| Seeping Willow | 2H mace, 3.6 s | 63 | 155–233 (53.95 DPS) | 2.1 PPM: 51 Nature damage every 2 s to enemies within 8 yd for 10 s |
| Scarlet Bonebreaker | 2H mace, 3.6 s | 60 | 148–222 (51.42 DPS) | +23 Stamina, +15 Spirit, +22 Attack Power, +22 Crit Rating, +21 AP vs Undead |
| Hammer of Thundering Hooves | 2H mace, 3.3 s | 63 | 142–214 (53.95 DPS) | +24 Strength, +17 Stamina, +14 Crit Rating |

## Takeaway

In this Unsealed Wrath pre-BiS setup (Seal twisting with Seal of Command / Seal
of Righteousness, Judgement, Holy Strike, Consecration, Exorcism), none of the
four candidate two-handers beats the pre-BiS base weapon **Destiny** (+10
Strength, 3.6 s swing). **Demonshear** is the best of the four (−1.76 %), then
**Seeping Willow** (−3.34 %); **Scarlet Bonebreaker** (−5.59 %) and **Hammer of
Thundering Hooves** (−5.95 %) trail further back. The gaps are larger than the
reported standard error, so the ordering is meaningful.

The weapon ranking is build-dependent: Seal of Command / Seal of Righteousness
and the 2H swing timer value weapon damage and Strength differently than a
Holy Shock (spell power) build would. Re-run the comparison with the actual
character's gear, buffs and build before making a purchase decision — the
absolute numbers are from this pre-BiS setup only.

## Reproduce

`wowsim_compare_gear` arguments (MCP):

```json
{
  "base": "<contents of tests/fixtures/retribution-paladin.siml>",
  "base_label": "Destiny (pre-BiS base)",
  "iterations": 25000,
  "seed": 1,
  "variants": [
    { "label": "Seeping Willow (横扫重锤)", "slot": "main_hand", "item": "seeping_willow + weapon_crusader" },
    { "label": "Hammer of Thundering Hooves (雷霆之蹄战锤)", "slot": "main_hand", "item": "hammer_of_thundering_hooves + weapon_crusader" },
    { "label": "Scarlet Bonebreaker (血色碎骨者)", "slot": "main_hand", "item": "scarlet_bonebreaker + weapon_crusader" },
    { "label": "Demonshear (斩魔者)", "slot": "main_hand", "item": "demonshear + weapon_crusader" }
  ]
}
```

Or from a shell, the equivalent `wowsimcli` setup file replaces the
`main_hand  destiny + weapon_crusader` line in the fixture and runs:

```powershell
bin\wowsimcli.exe sim --infile <setup-with-chosen-weapon>.siml
```
