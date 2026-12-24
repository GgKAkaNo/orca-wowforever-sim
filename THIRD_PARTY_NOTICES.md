# Third-Party Notices

This project is MIT-licensed (see [LICENSE](LICENSE)). The notices below cover
upstream projects and game data referenced by, derived from, or required to
build and run it.

## wowsims/forever (MIT)

<https://github.com/wowsims/forever>

The following committed artifacts are derived from the `wowsims/forever`
project (its `assets/database/db.json`, `assets/database/tooltips.json` and
`sim/siml/names.json` data, generated SIML reference documentation and the
Retribution Paladin simulation fixture):

- `data/items-index.json` — the compact equippable-item and enchant index.
- `data/item-tooltips.json` — extra tooltip metadata (weapon damage/speed,
  bind type, item effects, set membership, source detail, mob-type bonuses).
- `skills/wowforever-sim/references/siml-reference.md` — generated with
  `wowsimcli siml llm`.
- `tests/fixtures/retribution-paladin.siml` — a level-60 Retribution Paladin
  setup fixture.

The engine binary (`wowsimcli.exe`, downloaded at setup time into the
gitignored `bin/` directory) is distributed by the `wowsims/forever` project
under the same MIT license and is not committed to this repository.

```text
MIT License

Copyright (c) 2022 wowsims team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Runtime and build dependencies (npm)

Installed from the public npm registry (`registry.npmjs.org`) and not vendored
in this repository. See each package's own `LICENSE` file for the full text.

| Package | Version | License | Used for |
|---|---|---|---|
| `@modelcontextprotocol/sdk` | 1.32.3 | MIT | MCP server transport and tool registration |
| `zod` | 4.6.7 | MIT | MCP tool input/output schema validation |
| `typescript` (dev) | 7.1.2 | Apache-2.0 | Compiling `src/` to `dist/` |
| `@types/node` (dev) | 26.6.12 | MIT | Node.js type definitions |

No third-party localization pack is bundled or read: the Simplified Chinese
item/enchant dictionary in `data/zh-cn-overrides.json` contains original
translations, and official item names come from Blizzard DB2 name tables where
available.

## Blizzard Entertainment / World of Warcraft

World of Warcraft, Warcraft, Blizzard Entertainment and all related names,
items, spells, artwork, game data and trademarks are the property of Blizzard
Entertainment, Inc. This project is an **unofficial fan-made tool** and is not
affiliated with, endorsed by, or sponsored by Blizzard Entertainment.

The MIT license in [LICENSE](LICENSE) applies only to the original code,
scripts and documentation in this repository. It does **not** grant any rights
to Blizzard-owned game data, names, spell text or trademarks, which remain the
property of Blizzard Entertainment and are referenced here only for
interoperability and identification.
