# 无限服模拟 — Orca sidebar panel

Native Orca `trusted-worker` plugin for wowforever-sim. The sidebar panel shows
the shared workspace state, edits the 17 gear slots against the item catalog,
runs `wowsimcli` simulations and compares the candidate pool — and stays in
sync with the chat MCP tools through the same state file.

## Develop / verify

```powershell
# from the repository root — the worker imports the compiled shared library
npm run build
orca plugin types ./orca-panel
orca plugin validate ./orca-panel --json
orca plugin test ./orca-panel --json
orca plugin check ./orca-panel --json
npx tsc -p orca-panel
```

`orca plugin dev load ./orca-panel` needs approval: the plugin runs a trusted
worker with your user account (`storage:own`). Do not approve on the user's
behalf.

## Layout

- `orca-plugin.json` — manifest (panel `wowforever-sim` / 无限服模拟, icon is an
  inline SVG swords path; requires Orca >= 1.4.274 for path icons).
- `src/protocol.ts` — `declare module 'orca'` types for the `sim.*` requests and
  `state.updated` panel event.
- `src/worker.ts` — `activate(orca)`: registers the `sim.*` handlers, watches
  the shared state directory (`fs.watch`, debounced) and posts `state.updated`.
- `src/worker.test.ts` — `orca/testing` `mountWorker` tests (uses a temp
  `WOWSIM_STATE_FILE`).
- `panel/index.html`, `panel/styles.css`, `panel/app.js` — the HTML panel
  (no build step; light/dark via `window.orca.on('theme', ...)`; min-width
  280px).
- `assets/swords.svg` — logo mark.

## Shared state

`WOWSIM_STATE_FILE` or `~/.wowforever-sim/workspace-state.json`. The MCP server
(`wowsim_get_panel_state` / `wowsim_set_panel_state`) and this worker both use
`../dist/panel-state.js`; see the root README for the shape.
