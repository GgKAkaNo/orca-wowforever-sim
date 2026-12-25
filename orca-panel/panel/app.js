(() => {
  "use strict";

  const SLOTS = [
    "head",
    "neck",
    "shoulder",
    "back",
    "chest",
    "wrist",
    "hands",
    "waist",
    "legs",
    "feet",
    "finger1",
    "finger2",
    "trinket1",
    "trinket2",
    "main_hand",
    "off_hand",
    "ranged",
  ];

  const SLOT_LABELS = {
    head: "头部",
    neck: "颈部",
    shoulder: "肩部",
    back: "背部",
    chest: "胸部",
    wrist: "手腕",
    hands: "手部",
    waist: "腰部",
    legs: "腿部",
    feet: "脚部",
    finger1: "戒指 1",
    finger2: "戒指 2",
    trinket1: "饰品 1",
    trinket2: "饰品 2",
    main_hand: "主手",
    off_hand: "副手",
    ranged: "远程",
  };

  const POLL_MS = 5000;
  const DEFAULT_TIMEOUT = 60000;
  const RUN_TIMEOUT = 120000;
  const UI_THEMES = ["classic", "rpg", "tactical", "parchment", "bento"];
  const UI_THEME_STORAGE_KEY = "wowforever-sim.uiTheme";
  const HIT_RING_CIRCUMFERENCE = 94.25;

  const els = {
    statusDot: byId("status-dot"),
    syncText: byId("sync-text"),
    themeSelect: byId("theme-select"),
    notice: byId("notice"),
    noticeText: byId("notice-text"),
    noticeClose: byId("notice-close"),
    profileNew: byId("profile-new"),
    profileRename: byId("profile-rename"),
    profileDelete: byId("profile-delete"),
    profileSelect: byId("profile-select"),
    profileMeta: byId("profile-meta"),
    inlineEdit: byId("inline-edit"),
    inlineEditInput: byId("inline-edit-input"),
    inlineEditOk: byId("inline-edit-ok"),
    inlineEditCancel: byId("inline-edit-cancel"),
    linkForm: byId("link-form"),
    linkInput: byId("link-input"),
    linkImportBtn: byId("link-import-btn"),
    iterToggle: byId("iter-toggle"),
    dpsValue: byId("dps-value"),
    dpsStdev: byId("dps-stdev"),
    dpsMeta: byId("dps-meta"),
    kpiDps: byId("kpi-dps"),
    kpiDpsSub: byId("kpi-dps-sub"),
    kpiHit: byId("kpi-hit"),
    kpiCrit: byId("kpi-crit"),
    kpiSp: byId("kpi-sp"),
    runSimBtn: byId("run-sim-btn"),
    spellList: byId("spell-list"),
    spellEmpty: byId("spell-empty"),
    runCompareBtn: byId("run-compare-btn"),
    candidateList: byId("candidate-list"),
    candidateEmpty: byId("candidate-empty"),
    gearHint: byId("gear-hint"),
    gearList: byId("gear-list"),
    picker: byId("picker"),
    pickerTitle: byId("picker-title"),
    pickerClose: byId("picker-close"),
    pickerSearch: byId("picker-search"),
    pickerEnchantWrap: byId("picker-enchant-wrap"),
    pickerEnchant: byId("picker-enchant"),
    pickerResults: byId("picker-results"),
    specialCount: byId("special-count"),
    specialMode: byId("special-mode"),
    specialTypeSelect: byId("special-type-select"),
    specialSlotGroup: byId("special-slot-group"),
    specialQuery: byId("special-query"),
    specialIncludeEffects: byId("special-include-effects"),
    specialHideFaction: byId("special-hide-faction"),
    specialResults: byId("special-results"),
    specialEmpty: byId("special-empty"),
    statGrid: byId("stat-grid"),
    hitCap: byId("hit-cap"),
    hitCapText: byId("hit-cap-text"),
    hitCapFill: byId("hit-cap-fill"),
    hitRingFill: byId("hit-ring-fill"),
    hitRingValue: byId("hit-ring-value"),
    hitRingSub: byId("hit-ring-sub"),
    buffMode: byId("buff-mode"),
    fightDuration: byId("fight-duration"),
    iterInput: byId("iter-input"),
    seedInput: byId("seed-input"),
    footerState: byId("footer-state"),
    footerBusy: byId("footer-busy"),
    itemTooltip: byId("item-tooltip"),
  };

  let state = null;
  let activeProfile = null;
  let stats = null;
  let stateFile = "";
  let busy = null;
  let picker = null;
  let inlineMode = null;
  let deleteArmedTimer = null;
  let noticeTimer = null;
  let lastSignature = "";
  let lastStatsSignature = "";
  let pickerSearchTimer = null;
  const tooltipCache = new Map();
  let tooltipToken = 0;
  let tooltipTarget = null;
  let tooltipGearSig = "";
  const special = {
    mode: "area",
    areaType: 1,
    mobType: 8,
    slotGroup: "all",
    includeEffectMatches: true,
    hideWrongFaction: false,
    query: "",
    result: null,
    error: "",
    token: 0,
    timer: null,
    started: false,
    race: "",
  };

  function byId(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing panel element: ${id}`);
    return node;
  }

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function frameApi() {
    return typeof window !== "undefined" ? window.orca : undefined;
  }

  async function request(name, input, options) {
    const api = frameApi();
    if (!api || !api.plugin || typeof api.plugin.request !== "function") {
      throw new Error("Orca 面板接口不可用，请从 Orca 中打开此插件。");
    }
    return api.plugin.request(name, input || {}, {
      timeoutMs: options && options.timeoutMs ? options.timeoutMs : DEFAULT_TIMEOUT,
    });
  }

  function fmt(value, digits) {
    if (value === undefined || value === null || Number.isNaN(Number(value))) return "—";
    return Number(value).toLocaleString("en-US", {
      minimumFractionDigits: digits === undefined ? 2 : digits,
      maximumFractionDigits: digits === undefined ? 2 : digits,
    });
  }

  function clock(iso) {
    if (!iso) return "--:--";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "--:--";
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }

  function signatureOf(nextState) {
    if (!nextState) return "";
    try {
      return JSON.stringify(nextState);
    } catch {
      return `${nextState.updatedAt || ""}|${nextState.updatedBy || ""}`;
    }
  }

  function showNotice(message, tone) {
    if (noticeTimer) window.clearTimeout(noticeTimer);
    els.noticeText.textContent = message;
    els.notice.classList.toggle("is-error", tone === "error");
    els.notice.hidden = false;
    noticeTimer = window.setTimeout(() => {
      els.notice.hidden = true;
      noticeTimer = null;
    }, tone === "error" ? 12000 : 5000);
  }

  function clearNotice() {
    if (noticeTimer) window.clearTimeout(noticeTimer);
    noticeTimer = null;
    els.notice.hidden = true;
    els.noticeText.textContent = "";
  }

  // ---------- UI themes (classic / rpg / tactical / parchment / bento) ----------

  function readStoredTheme() {
    try {
      const stored = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
      if (typeof stored === "string" && UI_THEMES.includes(stored)) return stored;
    } catch {
      // localStorage may be unavailable in some isolated frames; fall back to classic.
    }
    return "classic";
  }

  function applyTheme(theme, persist) {
    const next = UI_THEMES.includes(theme) ? theme : "classic";
    document.documentElement.dataset.uiTheme = next;
    if (els.themeSelect && els.themeSelect.value !== next) els.themeSelect.value = next;
    if (persist) {
      try {
        window.localStorage.setItem(UI_THEME_STORAGE_KEY, next);
      } catch {
        // Theme preference is optional; the panel still works without storage.
      }
    }
    return next;
  }

  function applyPayload(payload) {
    if (!payload || !payload.state) throw new Error("侧栏状态格式无法识别（缺少 state）。");
    state = payload.state;
    activeProfile =
      payload.activeProfile ||
      state.profiles.find((profile) => profile.id === state.activeProfileId) ||
      state.profiles[0];
    stats = payload.stats || null;
    stateFile = payload.stateFile || "";
    lastSignature = signatureOf(state);
    lastStatsSignature = signatureOf(stats);
    renderAll();
  }

  async function reload(showError) {
    try {
      const payload = await request("sim.loadState", {});
      if (!payload || !payload.state) return false;
      // Skip full DOM rebuild when nothing changed so background polls/focus
      // never tear out a button between mousedown and mouseup.
      if (
        state &&
        signatureOf(payload.state) === lastSignature &&
        signatureOf(payload.stats || null) === lastStatsSignature
      ) {
        return true;
      }
      applyPayload(payload);
      return true;
    } catch (error) {
      if (showError) showNotice(errorText(error), "error");
      return false;
    }
  }

  function errorText(error) {
    if (!error) return "未知错误";
    if (typeof error === "string") return error;
    return error.message || String(error);
  }

  function renderAll() {
    if (!state || !activeProfile) return;
    hideTooltip();
    renderHeader();
    renderProfiles();
    renderDps();
    renderCandidates();
    renderGear();
    renderSpecial();
    renderStats();
    renderKpi();
    renderEnv();
    renderFooter();
    if (picker) renderPickerEnchant();
  }

  // ---------- rendering ----------

  function renderHeader() {
    els.statusDot.className = "status-dot";
    if (busy) {
      els.statusDot.classList.add("is-busy");
      els.syncText.textContent =
        busy === "compare" ? "对比模拟中…" : busy === "candidate" ? "更新候选中…" : busy === "equip" ? "换装中…" : "模拟中…";
      return;
    }
    if (state.updatedBy === "chat") {
      els.statusDot.classList.add("is-chat");
      els.syncText.textContent = `AI 刚更新于 ${clock(state.updatedAt)}`;
    } else if (state.updatedBy === "init") {
      els.statusDot.classList.add("is-ready");
      els.syncText.textContent = "就绪 · 初始配置";
    } else {
      els.statusDot.classList.add("is-ready");
      els.syncText.textContent = `就绪 · ${clock(state.updatedAt)} 更新`;
    }
  }

  function renderProfiles() {
    els.profileSelect.textContent = "";
    for (const profile of state.profiles) {
      const option = h("option", null, profile.name);
      option.value = profile.id;
      els.profileSelect.appendChild(option);
    }
    els.profileSelect.value = state.activeProfileId;
    const spec = activeProfile.specNameZh || activeProfile.spec || "未知专精";
    const race = activeProfile.raceNameZh || activeProfile.race || "?";
    els.profileMeta.textContent = `${spec} · ${race}`;
    els.profileMeta.title = `专精 ${spec} · 种族 ${race} · 天赋 ${activeProfile.talents || "—"}`;
  }

  function spellLabel(spell) {
    if (spell.nameZh) return spell.nameZh;
    if (spell.name) return spell.name;
    if (spell.spellId) return `法术 #${spell.spellId}`;
    if (spell.itemId) return `物品 #${spell.itemId}`;
    if (spell.otherId) return spell.otherId;
    return "未知来源";
  }

  function renderDps() {
    const sim = activeProfile.lastSim;
    const env = activeProfile.environment;

    els.dpsValue.textContent = sim ? fmt(sim.mean) : "—";
    els.dpsStdev.textContent = sim ? `± ${fmt(sim.stdev)}` : "";

    els.dpsMeta.textContent = "";
    if (sim) {
      for (const part of [
        `${env.iterations} 次`,
        `${fmt(sim.duration)} 秒战斗`,
        `种子 ${env.seed}`,
        `更新 ${clock(sim.updatedAt)}`,
      ]) {
        els.dpsMeta.appendChild(h("span", null, part));
      }
    } else {
      els.dpsMeta.appendChild(h("span", null, "尚未模拟"));
    }

    for (const button of els.iterToggle.querySelectorAll("button")) {
      const active = Number(button.dataset.iter) === Number(env.iterations);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }

    els.spellList.textContent = "";
    const spells = (sim && Array.isArray(sim.spells) ? sim.spells : []).slice(0, 12);
    els.spellEmpty.hidden = spells.length > 0;
    els.spellList.hidden = spells.length === 0;
    for (const spell of spells) {
      const row = h("div", "spell-row");
      const label = spellLabel(spell);
      row.dataset.label = label;
      if (spell.name) row.dataset.name = spell.name;
      if (spell.spellId !== undefined) row.dataset.spellId = String(spell.spellId);
      if (spell.itemId !== undefined) row.dataset.itemId = String(spell.itemId);
      row.appendChild(h("span", "spell-name", label));
      row.appendChild(h("span", "spell-value", `${fmt(spell.dps)} 秒伤 · ${fmt(spell.sharePct, 1)}%`));
      const bar = h("span", "spell-bar");
      const fill = h("span");
      fill.style.width = `${Math.max(2, Math.min(100, Number(spell.sharePct) || 0))}%`;
      bar.appendChild(fill);
      row.appendChild(bar);
      const sub = [];
      if (spell.critPct !== undefined) sub.push(`暴击 ${fmt(spell.critPct, 1)}%`);
      if (spell.castsPerIteration !== undefined) sub.push(`每轮 ${fmt(spell.castsPerIteration, 1)} 次`);
      if (sub.length > 0) row.appendChild(h("span", "spell-sub", sub.join(" · ")));
      els.spellList.appendChild(row);
    }
  }

  function deltaBadge(candidate) {
    if (candidate.error) return h("span", "delta-badge is-down", "失败");
    if (candidate.deltaDps === undefined || candidate.deltaDps === null) {
      return h("span", "delta-badge is-neutral", "待跑");
    }
    const delta = Number(candidate.deltaDps);
    const pct = Number(candidate.deltaPct || 0);
    const sign = delta > 0 ? "+" : "";
    const tone = delta > 0 ? "is-up" : delta < 0 ? "is-down" : "is-neutral";
    return h("span", `delta-badge ${tone}`, `${sign}${fmt(delta)} · ${sign}${fmt(pct, 1)}%`);
  }

  function renderCandidates() {
    const candidates = activeProfile.candidates || [];
    els.candidateList.textContent = "";
    els.candidateEmpty.hidden = candidates.length > 0;
    for (const candidate of candidates) {
      const item = h("li", `candidate-item${candidate.error ? " is-error" : ""}`);
      const displayName = candidate.nameZh || candidate.label || candidate.item || "";
      item.dataset.label = displayName;
      item.dataset.name = candidate.item || candidate.label || displayName;
      item.dataset.item = candidate.item || "";
      if (candidate.itemId !== undefined && candidate.itemId !== null) {
        item.dataset.itemId = String(candidate.itemId);
      }
      if (candidate.enchant) item.dataset.enchant = candidate.enchant;
      if (candidate.slot) item.dataset.slot = candidate.slot;
      if (typeof candidate.quality === "number") item.dataset.quality = String(candidate.quality);
      item.tabIndex = 0;
      const top = h("div", "candidate-top");
      top.appendChild(h("span", "candidate-label", displayName));
      top.appendChild(deltaBadge(candidate));
      item.appendChild(top);

      const meta = [];
      if (candidate.dps !== undefined) meta.push(`${fmt(candidate.dps)} 秒伤`);
      if (candidate.error) meta.push(candidate.error);
      if (candidate.notes) meta.push(candidate.notes);
      if (candidate.source) meta.push(candidate.source);
      item.appendChild(
        h(
          "div",
          "candidate-meta",
          meta.join(" · ") || `${SLOT_LABELS[candidate.slot] || candidate.slot} · ${candidate.nameZh || candidate.item}`
        )
      );

      const actions = h("div", "candidate-actions");
      const apply = h("button", "ghost-btn accent", "试穿");
      apply.type = "button";
      apply.dataset.candidateAction = "apply";
      apply.dataset.id = candidate.id;
      apply.dataset.label = candidate.nameZh || candidate.label;
      const remove = h("button", "ghost-btn", "移除");
      remove.type = "button";
      remove.dataset.candidateAction = "remove";
      remove.dataset.id = candidate.id;
      remove.dataset.label = candidate.nameZh || candidate.label;
      actions.appendChild(apply);
      actions.appendChild(remove);
      item.appendChild(actions);
      els.candidateList.appendChild(item);
    }
  }

  function renderGear() {
    els.gearList.textContent = "";
    let filled = 0;
    for (const slot of SLOTS) {
      const entry = (activeProfile.gear && activeProfile.gear[slot]) || { item: "" };
      if (entry.item) filled += 1;
      const row = h("button", "gear-row");
      row.type = "button";
      row.dataset.slot = slot;
      row.dataset.label = entry.nameZh || entry.label || entry.item || "";
      row.dataset.name = entry.item || "";
      row.dataset.item = entry.item || "";
      if (entry.itemId !== undefined && entry.itemId !== null) row.dataset.itemId = String(entry.itemId);
      if (entry.enchant) row.dataset.enchant = entry.enchant;
      if (typeof entry.quality === "number") row.dataset.quality = String(entry.quality);
      row.title = entry.item
        ? `${SLOT_LABELS[slot]}：${entry.nameZh || entry.label || entry.item} — 点击更换`
        : `${SLOT_LABELS[slot]}：空 — 点击选择`;
      row.appendChild(h("span", "gear-slot", SLOT_LABELS[slot]));
      row.appendChild(
        h("span", `gear-item${entry.item ? "" : " is-empty"}`, entry.nameZh || entry.label || entry.item || "— 空 —")
      );
      row.appendChild(
        h("span", `gear-enchant${entry.enchant ? "" : " is-empty"}`, entry.enchantZh || entry.enchant || "—")
      );
      els.gearList.appendChild(row);
    }
    els.gearHint.textContent = `${filled}/17 件`;
  }

  function renderStats() {
    els.statGrid.textContent = "";
    if (!stats) {
      els.hitRingFill.style.strokeDashoffset = String(HIT_RING_CIRCUMFERENCE);
      els.hitRingValue.textContent = "—";
      els.hitRingSub.textContent = "近战命中";
      return;
    }
    const talentHit = Number(stats.talentMeleeHitPct) || 0;
    const gearHit = Number(stats.meleeHitPct) || 0;
    const totalHit =
      stats.totalMeleeHitPct !== undefined ? Number(stats.totalMeleeHitPct) : gearHit + talentHit;
    const hitSmall = talentHit > 0 ? `${fmt(gearHit, 1)}%+天赋${fmt(talentHit, 0)}%` : `${fmt(gearHit, 1)}%`;
    const expertisePct =
      stats.expertisePct !== undefined
        ? Number(stats.expertisePct)
        : (Number(stats.expertiseRating) || 0) / 10;
    const tiles = [
      ["攻击强度", fmt(stats.attackPower, 0), ""],
      ["法术伤害", fmt(stats.spellDamage, 0), stats.holyDamage ? `神圣 ${fmt(stats.holyDamage, 0)}` : ""],
      ["近战命中等级", fmt(stats.hitRating, 0), hitSmall],
      ["暴击等级", fmt(stats.critRating, 0), `${fmt(stats.meleeCritPct, 1)}%`],
      ["急速等级", fmt(stats.hasteRating, 0), `${fmt(stats.meleeHastePct, 1)}%`],
      ["精准等级", fmt(stats.expertiseRating, 0), `${fmt(expertisePct, 1)}%`],
      ["力量", fmt(stats.strength, 0), ""],
      ["敏捷", fmt(stats.agility, 0), ""],
      ["智力", fmt(stats.intellect, 0), ""],
      ["耐力", fmt(stats.stamina, 0), ""],
      ["五秒回蓝", fmt(stats.mp5, 0), ""],
      ["护甲", fmt(stats.armor, 0), ""],
    ];
    for (const [label, value, small] of tiles) {
      const tile = h("div", "stat-tile");
      tile.appendChild(h("span", "stat-tile-label", label));
      const val = h("span", "stat-tile-value", value);
      if (small) val.appendChild(h("small", null, small));
      tile.appendChild(val);
      els.statGrid.appendChild(tile);
    }

    const cap = Number(stats.meleeHitCapPct) || 8;
    const capped = totalHit >= cap;
    els.hitCap.classList.toggle("is-capped", capped);
    els.hitCapFill.style.width = `${Math.max(2, Math.min(100, (totalHit / cap) * 100))}%`;
    const ratio = cap > 0 ? Math.min(1, Math.max(0, totalHit / cap)) : 0;
    els.hitRingFill.style.strokeDashoffset = String(Number((HIT_RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2)));
    els.hitRingValue.textContent = `${fmt(totalHit, 1)}%`;
    els.hitRingSub.textContent = capped
      ? `命中阈值 ${fmt(cap, 1)}% · 已达标${totalHit - cap > 0.01 ? ` · 溢${fmt(totalHit - cap, 1)}%` : ""}`
      : `命中阈值 ${fmt(cap, 1)}% · 差${fmt(cap - totalHit, 1)}%`;
    const sourceDetail =
      talentHit > 0
        ? `（装备${fmt(gearHit, 1)}%+${stats.talentHitLabel || "天赋"}+${fmt(talentHit, 0)}%）`
        : "";
    if (capped) {
      const over = totalHit - cap;
      const overText = over > 0.01 ? `，溢${fmt(over, 1)}%` : "";
      els.hitCapText.textContent = `达标 ${fmt(totalHit, 1)}%/${fmt(cap, 1)}% ${sourceDetail}${overText}`;
    } else {
      const missingPct = cap - totalHit;
      const missingRating = Math.ceil(missingPct * 10);
      els.hitCapText.textContent = `${fmt(totalHit, 1)}%/${fmt(cap, 1)}% ${sourceDetail} · 差${fmt(missingPct, 1)}%（${missingRating}等级）`;
    }
  }

  /** Tactical theme's 4-cell KPI strip (hidden in the other themes via CSS). */
  function renderKpi() {
    const sim = activeProfile ? activeProfile.lastSim : null;
    els.kpiDps.textContent = sim ? fmt(sim.mean) : "—";
    els.kpiDpsSub.textContent = sim ? `± ${fmt(sim.stdev)}` : "";
    if (!stats) {
      els.kpiHit.textContent = "—";
      els.kpiCrit.textContent = "—";
      els.kpiSp.textContent = "—";
      return;
    }
    const talentHit = Number(stats.talentMeleeHitPct) || 0;
    const gearHit = Number(stats.meleeHitPct) || 0;
    const totalHit =
      stats.totalMeleeHitPct !== undefined ? Number(stats.totalMeleeHitPct) : gearHit + talentHit;
    els.kpiHit.textContent = `${fmt(totalHit, 1)}%`;
    els.kpiCrit.textContent = `${fmt(stats.meleeCritPct, 1)}%`;
    els.kpiSp.textContent = fmt(stats.spellDamage, 0);
  }

  function renderEnv() {
    const env = activeProfile.environment;
    for (const button of els.buffMode.querySelectorAll("button")) {
      const active = button.dataset.buff === env.buffMode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    for (const button of els.fightDuration.querySelectorAll("button")) {
      const active = Number(button.dataset.duration) === Number(env.fightDuration);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    if (document.activeElement !== els.iterInput) els.iterInput.value = String(env.iterations);
    if (document.activeElement !== els.seedInput) els.seedInput.value = String(env.seed);
  }

  function renderFooter() {
    els.footerState.textContent = `配置 ${state.profiles.length} · 候选 ${(activeProfile.candidates || []).length}`;
    els.footerBusy.textContent = busy ? "处理中…" : `同步 ${clock(state.updatedAt)}`;
  }

  // ---------- busy wrapper ----------

  function setControlsDisabled(disabled) {
    for (const control of [
      els.runSimBtn,
      els.runCompareBtn,
      els.linkImportBtn,
      els.profileNew,
      els.profileRename,
      els.profileDelete,
      ...els.candidateList.querySelectorAll("button[data-candidate-action]"),
      ...els.specialResults.querySelectorAll("button[data-special-action]"),
    ]) {
      control.disabled = disabled;
    }
  }

  async function withBusy(kind, task) {
    if (busy) return;
    busy = kind;
    clearNotice();
    setControlsDisabled(true);
    els.runSimBtn.classList.toggle("is-loading", kind === "sim");
    renderHeader();
    renderFooter();
    try {
      const payload = await task();
      if (payload && payload.state) applyPayload(payload);
      else await reload(false);
    } catch (error) {
      showNotice(errorText(error), "error");
      await reload(false);
    } finally {
      busy = null;
      setControlsDisabled(false);
      els.runSimBtn.classList.remove("is-loading");
      if (state && activeProfile) {
        renderHeader();
        renderFooter();
      }
    }
  }

  // ---------- picker ----------

  function openPicker(slot) {
    const entry = (activeProfile.gear && activeProfile.gear[slot]) || { item: "" };
    picker = {
      slot,
      query: "",
      enchant: entry.enchant || "",
      enchants: [],
      items: [],
      token: 0,
    };
    els.picker.hidden = false;
    els.pickerTitle.textContent = `更换 · ${SLOT_LABELS[slot] || slot}`;
    els.pickerSearch.value = "";
    els.pickerEnchantWrap.hidden = true;
    els.pickerResults.textContent = "";
    els.pickerSearch.focus();
    void loadPickerEnchants();
    void loadPickerItems();
  }

  function closePicker() {
    picker = null;
    els.picker.hidden = true;
    if (pickerSearchTimer) window.clearTimeout(pickerSearchTimer);
    pickerSearchTimer = null;
  }

  async function loadPickerEnchants() {
    if (!picker) return;
    const token = picker.token;
    try {
      const result = await request("sim.searchCatalog", {
        slot: picker.slot,
        kind: "enchants",
        limit: 60,
      });
      if (!picker || picker.token !== token) return;
      picker.enchants = result && Array.isArray(result.enchants) ? result.enchants : [];
      renderPickerEnchant();
    } catch (error) {
      showNotice(errorText(error), "error");
    }
  }

  function renderPickerEnchant() {
    if (!picker) return;
    els.pickerEnchant.textContent = "";
    const none = h("option", null, "无附魔");
    none.value = "";
    els.pickerEnchant.appendChild(none);
    let found = false;
    for (const enchant of picker.enchants) {
      const option = h("option", null, enchant.nameZh || enchant.name);
      option.value = enchant.simlName;
      if (enchant.simlName === picker.enchant) found = true;
      els.pickerEnchant.appendChild(option);
    }
    els.pickerEnchant.value = found ? picker.enchant : "";
    els.pickerEnchantWrap.hidden = picker.enchants.length === 0;
  }

  async function loadPickerItems() {
    if (!picker) return;
    picker.token += 1;
    const token = picker.token;
    const hasQuery = Boolean(picker.query);
    els.pickerResults.textContent = "";
    els.pickerResults.appendChild(h("li", "empty", hasQuery ? "搜索中…" : "加载推荐装备…"));
    try {
      const result = hasQuery
        ? await request("sim.searchCatalog", {
            slot: picker.slot,
            query: picker.query,
            kind: "items",
            limit: 30,
          })
        : await request("sim.recommendSlotItems", {
            slot: picker.slot,
            limit: 12,
          });
      if (!picker || picker.token !== token) return;
      picker.mode = hasQuery ? "search" : "recommended";
      picker.heading = !hasQuery && result && result.heading ? result.heading : "";
      picker.items = result && Array.isArray(result.items) ? result.items : [];
      renderPickerResults();
    } catch (error) {
      if (!picker || picker.token !== token) return;
      els.pickerResults.textContent = "";
      els.pickerResults.appendChild(h("li", "empty", errorText(error)));
    }
  }

  function renderPickerResults() {
    if (!picker) return;
    els.pickerResults.textContent = "";
    if (picker.items.length === 0) {
      els.pickerResults.appendChild(h("li", "empty", "没有匹配物品，试试英文名、物品 ID 或中文别名。"));
      return;
    }
    if (picker.mode === "recommended" && picker.heading) {
      els.pickerResults.appendChild(h("li", "picker-section-label", picker.heading));
    }
    picker.items.forEach((item, index) => {
      const li = h("li");
      const button = h("button", "picker-result");
      button.type = "button";
      button.dataset.index = String(index);
      button.dataset.itemId = String(item.id);
      button.dataset.item = item.simlName || item.name || "";
      if (typeof item.quality === "number") button.dataset.quality = String(item.quality);
      if (picker.slot) button.dataset.slot = picker.slot;
      if (picker.enchant) button.dataset.enchant = picker.enchant;
      const name = h("span", "picker-result-name");
      const left = h("span", "picker-result-title");
      left.appendChild(h("span", null, item.nameZh || item.name));
      if (item.tag) {
        const tagClass = item.isCurrent ? "picker-tag is-current" : item.tag === "推荐" ? "picker-tag is-top" : "picker-tag";
        left.appendChild(h("em", tagClass, item.tag));
      }
      name.appendChild(left);
      name.appendChild(h("small", null, `ilvl ${item.ilvl}`));
      button.appendChild(name);
      const detail = [item.statsSummary, item.sourceDetail || item.source].filter(Boolean).join(" · ");
      button.appendChild(h("span", "picker-result-summary", detail || item.name || item.simlName || ""));
      li.appendChild(button);
      els.pickerResults.appendChild(li);
    });
  }

  // ---------- WoW item hover tooltip ----------

  const TOOLTIP_TARGET_SELECTOR =
    ".gear-row[data-item], .candidate-item[data-item], .picker-result[data-item], .special-item[data-item]";

  function gearSignature() {
    if (!activeProfile || !activeProfile.gear) return "";
    return Object.keys(activeProfile.gear)
      .sort()
      .map((slot) => {
        const entry = activeProfile.gear[slot] || {};
        return `${slot}:${entry.itemId !== undefined ? entry.itemId : (entry.item || "")}`;
      })
      .join(",");
  }

  function hideTooltip() {
    tooltipToken += 1;
    tooltipTarget = null;
    if (els.itemTooltip) els.itemTooltip.hidden = true;
  }

  function tooltipInputFor(el) {
    const input = {};
    if (el.dataset.itemId) {
      const id = Number(el.dataset.itemId);
      if (Number.isFinite(id) && id > 0) input.itemId = id;
    }
    if (el.dataset.item) input.item = el.dataset.item;
    if (el.dataset.enchant) input.enchant = el.dataset.enchant;
    if (el.dataset.slot) input.slot = el.dataset.slot;
    if (input.itemId === undefined && !input.item) return null;
    return input;
  }

  function renderTooltip(data) {
    const root = els.itemTooltip;
    root.textContent = "";
    const quality = Number(data.quality) || 0;
    root.dataset.quality = String(quality);

    const head = h("div", "wt-head");
    const titleRow = h("div", "wt-title-row");
    const name = h("span", "wt-name", data.nameZh || data.name || "物品");
    name.dataset.quality = String(quality);
    titleRow.appendChild(name);
    if (data.ilvl) titleRow.appendChild(h("span", "wt-ilvl", `ilvl ${data.ilvl}`));
    head.appendChild(titleRow);
    if (data.name && data.name !== (data.nameZh || data.name)) {
      head.appendChild(h("div", "wt-subname", data.name));
    }
    root.appendChild(head);

    const section = () => {
      const node = h("div", "wt-section");
      root.appendChild(node);
      return node;
    };
    const line = (parent, text, cls) => {
      const node = h("div", cls ? `wt-line ${cls}` : "wt-line", text);
      parent.appendChild(node);
      return node;
    };
    const twoCol = (parent, left, right, cls) => {
      const node = h("div", cls ? `wt-line wt-two-col ${cls}` : "wt-line wt-two-col");
      node.appendChild(h("span", null, left));
      if (right) node.appendChild(h("span", null, right));
      parent.appendChild(node);
      return node;
    };

    const hasMeta = Boolean(data.bindZh || data.slotZh || data.subclassZh || data.weapon || data.armor);
    if (hasMeta) {
      const s = section();
      if (data.bindZh) line(s, data.bindZh, "wt-white");
      if (data.slotZh || data.subclassZh) twoCol(s, data.slotZh || "", data.subclassZh || "", "wt-white");
      if (data.weapon) {
        const w = data.weapon;
        twoCol(s, `${w.dmgMin} - ${w.dmgMax} 伤害`, `速度 ${Number(w.speed).toFixed(2)}`, "wt-white");
        line(s, `（每秒伤害 ${Number(w.dps).toFixed(1)}）`, "wt-white wt-dps");
      }
      if (data.armor) line(s, `${data.armor} 点护甲`, "wt-white");
    }
    if (Array.isArray(data.baseStats) && data.baseStats.length > 0) {
      const s = section();
      for (const text of data.baseStats) line(s, text, "wt-white");
    }
    if (data.enchantZh) {
      const s = section();
      line(s, data.enchantZh, "wt-enchant");
    }
    if (Array.isArray(data.equipLines) && data.equipLines.length > 0) {
      const s = section();
      for (const text of data.equipLines) line(s, text, "wt-green");
    }
    if (Array.isArray(data.areaLines) && data.areaLines.length > 0) {
      const s = section();
      for (const text of data.areaLines) line(s, text, "wt-area");
    }
    if (Array.isArray(data.effectDetails) && data.effectDetails.length > 0) {
      const s = section();
      for (const text of data.effectDetails) line(s, text, "wt-effect-desc");
    }
    if (data.setLine) {
      const s = section();
      line(s, data.setLine, "wt-set");
    }
    if (data.reqLvl || data.classesZh) {
      const s = section();
      if (data.classesZh) line(s, data.classesZh, "wt-white");
      if (data.reqLvl) line(s, `需要等级 ${data.reqLvl}`, "wt-white");
    }
    if (Array.isArray(data.sourceLines) && data.sourceLines.length > 0) {
      const s = section();
      for (const text of data.sourceLines) line(s, text, "wt-source");
    } else if (data.sourceText) {
      const s = section();
      line(s, data.sourceText, "wt-source");
    }
  }

  function positionTooltip(el) {
    const tip = els.itemTooltip;
    const margin = 8;
    const gap = 6;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.innerHeight || document.documentElement.clientHeight || 600;
    const tw = tip.offsetWidth || 0;
    const th = tip.offsetHeight || 0;

    // Prefer below the hovered row; flip above when there is not enough room.
    let top = rect.bottom + gap;
    if (top + th > vh - margin) {
      const above = rect.top - gap - th;
      top = above >= margin ? above : Math.max(margin, vh - margin - th);
    }
    // Align with the row's left edge, then clamp strictly inside the viewport.
    let left = rect.left;
    if (left + tw > vw - margin) left = vw - margin - tw;
    if (left < margin) left = margin;
    if (top < margin) top = margin;
    if (top + th > vh - margin) top = Math.max(margin, vh - margin - th);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  async function showTooltipFor(el) {
    const input = tooltipInputFor(el);
    if (!input) {
      hideTooltip();
      return;
    }
    const sig = gearSignature();
    if (sig !== tooltipGearSig) {
      tooltipCache.clear();
      tooltipGearSig = sig;
    }
    const key = `${input.itemId || ""}|${input.item || ""}|${input.enchant || ""}|${sig}`;
    tooltipTarget = el;
    tooltipToken += 1;
    const token = tooltipToken;

    let data = tooltipCache.get(key);
    if (data === undefined) {
      try {
        data = await request("sim.getItemTooltip", input, { timeoutMs: 15000 });
      } catch {
        data = undefined;
      }
      if (data) tooltipCache.set(key, data);
    }
    // Drop stale async responses: fast pointer moves must never show a previous item's tooltip.
    if (token !== tooltipToken || tooltipTarget !== el) return;
    if (!data) {
      hideTooltip();
      return;
    }
    renderTooltip(data);
    els.itemTooltip.hidden = false;
    positionTooltip(el);
  }

  // ---------- terrain / enemy-race special filter ----------

  function specialPayload() {
    const payload = {
      mode: special.mode,
      slotGroup: special.slotGroup,
      includeEffectMatches: Boolean(special.includeEffectMatches),
      hideWrongFaction: Boolean(special.hideWrongFaction),
    };
    if (special.mode === "area") payload.areaType = Number(special.areaType) || 0;
    else payload.mobType = Number(special.mobType) || 0;
    const query = String(special.query || "").trim();
    if (query) payload.query = query;
    return payload;
  }

  async function loadSpecialFilter() {
    if (special.timer) {
      window.clearTimeout(special.timer);
      special.timer = null;
    }
    special.token += 1;
    const token = special.token;
    special.race = activeProfile && activeProfile.race ? String(activeProfile.race) : "";
    try {
      const result = await request("sim.filterSpecialItems", specialPayload(), { timeoutMs: 30000 });
      if (token !== special.token) return;
      special.result = result && Array.isArray(result.items) ? result : null;
      special.error = "";
      renderSpecialControls();
      renderSpecialOptions();
      renderSpecialResults();
    } catch (error) {
      if (token !== special.token) return;
      special.result = null;
      special.error = errorText(error);
      renderSpecialOptions();
      renderSpecialResults();
    }
  }

  function renderSpecialControls() {
    for (const button of els.specialMode.querySelectorAll("button[data-special-mode]")) {
      const active = button.dataset.specialMode === special.mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    for (const button of els.specialSlotGroup.querySelectorAll("button[data-slot-group]")) {
      const active = button.dataset.slotGroup === special.slotGroup;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    els.specialIncludeEffects.checked = Boolean(special.includeEffectMatches);
    els.specialHideFaction.checked = Boolean(special.hideWrongFaction);
  }

  function renderSpecialOptions() {
    const result = special.result;
    const options =
      special.mode === "area"
        ? result && Array.isArray(result.areaOptions)
          ? result.areaOptions
          : []
        : result && Array.isArray(result.mobOptions)
          ? result.mobOptions
          : [];
    const selected = special.mode === "area" ? Number(special.areaType) || 0 : Number(special.mobType) || 0;
    els.specialTypeSelect.textContent = "";
    const all = h("option", null, special.mode === "area" ? "全部地形" : "全部种族");
    all.value = "0";
    els.specialTypeSelect.appendChild(all);
    for (const option of options) {
      const node = h("option", null, `${option.labelZh} (${option.count})`);
      node.value = String(option.id);
      els.specialTypeSelect.appendChild(node);
    }
    els.specialTypeSelect.value = options.length > 0 ? String(selected) : "0";
  }

  function renderSpecialResults() {
    els.specialResults.textContent = "";
    const result = special.result;
    if (!result) {
      els.specialCount.textContent = "—";
      if (special.error) {
        els.specialEmpty.hidden = false;
        els.specialEmpty.textContent = special.error;
      } else {
        els.specialEmpty.hidden = true;
      }
      return;
    }
    const items = Array.isArray(result.items) ? result.items : [];
    const total = Number(result.total) || 0;
    els.specialCount.textContent = items.length < total ? `${items.length}/${total} 件` : `${total} 件`;
    els.specialEmpty.hidden = items.length > 0;
    if (items.length === 0) {
      els.specialEmpty.textContent = String(special.query || "").trim()
        ? "没有符合当前过滤条件的装备。"
        : "没有符合条件的特色装备。";
      return;
    }
    for (const item of items) {
      const li = h("li", "special-item");
      li.tabIndex = 0;
      li.dataset.itemId = String(item.id);
      li.dataset.item = item.item || "";
      li.dataset.slot = item.slot || "";
      if (typeof item.quality === "number") li.dataset.quality = String(item.quality);

      const main = h("div", "special-item-main");
      const top = h("div", "special-item-top");
      top.appendChild(h("span", "special-item-name", item.nameZh || item.name || "装备"));
      top.appendChild(
        h("span", "special-item-meta", `${item.slotLabelZh || item.slot || ""} · ilvl ${item.ilvl ?? 0}`)
      );
      main.appendChild(top);

      const badgeRow = h("div", "special-item-badges");
      for (const badge of Array.isArray(item.badges) ? item.badges : []) {
        badgeRow.appendChild(h("span", badge === "特效" ? "special-badge is-effect" : "special-badge", badge));
      }
      if (item.factionTag) {
        badgeRow.appendChild(h("span", "special-badge is-faction", item.factionTag));
      }
      if (badgeRow.childNodes.length > 0) main.appendChild(badgeRow);
      if (item.summary) main.appendChild(h("div", "special-item-summary", item.summary));
      if (item.sourceDetail) main.appendChild(h("div", "special-item-source", `来源：${item.sourceDetail}`));
      li.appendChild(main);

      const actions = h("div", "special-item-actions");
      const equip = h("button", "ghost-btn accent", "试穿");
      equip.type = "button";
      equip.dataset.specialAction = "equip";
      equip.dataset.id = String(item.id);
      const candidate = h("button", "ghost-btn", "加入候选");
      candidate.type = "button";
      candidate.dataset.specialAction = "candidate";
      candidate.dataset.id = String(item.id);
      actions.appendChild(equip);
      actions.appendChild(candidate);
      li.appendChild(actions);
      els.specialResults.appendChild(li);
    }
  }

  function renderSpecial() {
    renderSpecialControls();
    const race = activeProfile && activeProfile.race ? String(activeProfile.race) : "";
    if (!special.started || special.race !== race) {
      special.started = true;
      special.race = race;
      void loadSpecialFilter();
      return;
    }
    renderSpecialOptions();
    renderSpecialResults();
  }

  function concreteSlotFor(specialSlot) {
    const gear = (activeProfile && activeProfile.gear) || {};
    const occupied = (slot) => Boolean(gear[slot] && gear[slot].item);
    const slot = String(specialSlot || "");
    if (slot === "trinket1" || slot === "trinket2") return slot;
    if (slot === "trinket") return occupied("trinket1") ? "trinket2" : "trinket1";
    if (slot === "finger1" || slot === "finger2") return slot;
    if (slot === "finger") return occupied("finger1") ? "finger2" : "finger1";
    if (slot === "weapon" || slot === "unknown" || slot === "") {
      return occupied("main_hand") ? "off_hand" : "main_hand";
    }
    return slot;
  }

  function specialItemById(id) {
    const key = String(id || "");
    if (!key || !special.result || !Array.isArray(special.result.items)) return null;
    return special.result.items.find((item) => String(item.id) === key) || null;
  }

  function onSpecialAction(action, item, button) {
    const slot = concreteSlotFor(item.slot);
    const label = item.nameZh || item.name || "装备";
    const gear = (activeProfile && activeProfile.gear) || {};
    const existing = gear[slot] || {};
    if (action === "equip") {
      button.textContent = "试穿中…";
      void withBusy("equip", async () => {
        const payload = await request("sim.equipItem", {
          slot,
          item: item.item,
          itemId: item.id,
          enchant: existing.enchant || null,
        });
        showNotice(`已试穿：${label} → ${SLOT_LABELS[slot] || slot}`);
        return payload;
      }).finally(() => {
        if (special.result) renderSpecialResults();
      });
    } else if (action === "candidate") {
      button.textContent = "添加中…";
      void withBusy("candidate", async () => {
        const candidate = { label, slot, item: item.item, itemId: item.id, source: "特色筛选" };
        if (existing.enchant) candidate.enchant = existing.enchant;
        const payload = await request("sim.manageCandidate", { op: "add", candidate });
        showNotice(`已加入候选：${label}（${SLOT_LABELS[slot] || slot}）`);
        return payload;
      }).finally(() => {
        if (special.result) renderSpecialResults();
      });
    }
  }

  // ---------- actions ----------

  function openInlineEdit(mode, value) {
    inlineMode = mode;
    els.inlineEdit.hidden = false;
    els.inlineEditInput.value = value || "";
    els.inlineEditInput.focus();
    els.inlineEditInput.select();
  }

  function closeInlineEdit() {
    inlineMode = null;
    els.inlineEdit.hidden = true;
  }

  async function commitInlineEdit() {
    const name = els.inlineEditInput.value.trim();
    if (!name) {
      showNotice("配置名称不能为空。", "error");
      return;
    }
    const mode = inlineMode;
    closeInlineEdit();
    await withBusy("profile", async () => {
      if (mode === "create") return request("sim.manageProfile", { op: "create", name });
      return request("sim.manageProfile", { op: "rename", profileId: state.activeProfileId, name });
    });
  }

  function resetDeleteArm() {
    if (deleteArmedTimer) window.clearTimeout(deleteArmedTimer);
    deleteArmedTimer = null;
    els.profileDelete.textContent = "删除";
    els.profileDelete.classList.remove("accent");
  }

  async function onDeleteClick() {
    if (!deleteArmedTimer) {
      els.profileDelete.textContent = "确认删除？";
      els.profileDelete.classList.add("accent");
      deleteArmedTimer = window.setTimeout(resetDeleteArm, 3500);
      return;
    }
    resetDeleteArm();
    await withBusy("profile", () =>
      request("sim.manageProfile", { op: "delete", profileId: state.activeProfileId })
    );
  }

  async function onEquipPicked(index) {
    if (!picker) return;
    const item = picker.items[index];
    if (!item) return;
    const slot = picker.slot;
    const enchant = picker.enchant || null;
    closePicker();
    await withBusy("equip", () =>
      request("sim.equipItem", {
        slot,
        item: item.simlName || item.name,
        itemId: item.id,
        enchant,
      })
    );
  }

  // ---------- events ----------

  function bindEvents() {
    const api = frameApi();
    if (api && typeof api.on === "function") {
      api.on("theme", (theme) => {
        const dark = theme && theme.colorScheme === "dark";
        document.documentElement.classList.toggle("dark", dark);
        document.documentElement.classList.toggle("light", !dark);
      });
    }
    if (api && api.plugin && typeof api.plugin.on === "function") {
      api.plugin.on("state.updated", (nextState) => {
        if (!nextState) return;
        if (signatureOf(nextState) === lastSignature) return;
        void reload(false);
      });
    }

    els.noticeClose.addEventListener("click", clearNotice);
    els.themeSelect.addEventListener("change", () => applyTheme(els.themeSelect.value, true));

    els.profileSelect.addEventListener("change", () => {
      const profileId = els.profileSelect.value;
      if (profileId && profileId !== state.activeProfileId) {
        void withBusy("profile", () => request("sim.manageProfile", { op: "switch", profileId }));
      }
    });
    els.profileNew.addEventListener("click", () => openInlineEdit("create", `新配置 ${state.profiles.length + 1}`));
    els.profileRename.addEventListener("click", () => openInlineEdit("rename", activeProfile.name));
    els.profileDelete.addEventListener("click", () => void onDeleteClick());
    els.inlineEditOk.addEventListener("click", () => void commitInlineEdit());
    els.inlineEditCancel.addEventListener("click", closeInlineEdit);
    els.inlineEditInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void commitInlineEdit();
      } else if (event.key === "Escape") {
        closeInlineEdit();
      }
    });

    els.linkForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const link = els.linkInput.value.trim();
      if (!link) {
        showNotice("请先粘贴 wowsims.com/forever 分享链接（含 #…）。", "error");
        return;
      }
      void withBusy("import", async () => {
        const payload = await request("sim.importLink", { link }, { timeoutMs: 120000 });
        els.linkInput.value = "";
        return payload;
      });
    });

    els.iterToggle.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-iter]");
      if (!button) return;
      const iterations = Number(button.dataset.iter);
      if (!Number.isFinite(iterations) || iterations <= 0) return;
      if (iterations === Number(activeProfile.environment.iterations)) return;
      void withBusy("env", () => request("sim.updateEnvironment", { iterations }));
    });

    els.runSimBtn.addEventListener("click", () => {
      void withBusy("sim", () => request("sim.runSim", {}, { timeoutMs: RUN_TIMEOUT }));
    });

    els.runCompareBtn.addEventListener("click", () => {
      if (!activeProfile.candidates || activeProfile.candidates.length === 0) {
        showNotice("候选池为空：先让 AI 添加候选装备，或替换候选列表。", "error");
        return;
      }
      void withBusy("compare", () => request("sim.runCompare", {}, { timeoutMs: RUN_TIMEOUT }));
    });

    els.candidateList.addEventListener("click", (event) => {
      if (busy) return;
      const target = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
      if (!target) return;
      const button = target.closest("button[data-candidate-action]");
      if (!button) return;
      const candidateId = button.dataset.id;
      const action = button.dataset.candidateAction;
      const label = button.dataset.label || "候选装备";
      if (!candidateId) return;
      if (action === "apply") {
        button.textContent = "试穿中…";
        void withBusy("candidate", async () => {
          const payload = await request("sim.manageCandidate", { op: "apply", candidateId });
          showNotice(`已试穿：${label}`);
          return payload;
        });
      } else if (action === "remove") {
        button.textContent = "移除中…";
        void withBusy("candidate", async () => {
          const payload = await request("sim.manageCandidate", { op: "remove", candidateId });
          showNotice(`已移除候选：${label}`);
          return payload;
        });
      }
    });

    els.gearList.addEventListener("click", (event) => {
      const row = event.target.closest("button[data-slot]");
      if (!row) return;
      openPicker(row.dataset.slot);
    });

    els.pickerClose.addEventListener("click", closePicker);
    els.pickerSearch.addEventListener("input", () => {
      if (!picker) return;
      picker.query = els.pickerSearch.value.trim();
      if (pickerSearchTimer) window.clearTimeout(pickerSearchTimer);
      pickerSearchTimer = window.setTimeout(() => void loadPickerItems(), 220);
    });
    els.pickerEnchant.addEventListener("change", () => {
      if (picker) picker.enchant = els.pickerEnchant.value;
    });
    els.pickerResults.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-index]");
      if (!button) return;
      void onEquipPicked(Number(button.dataset.index));
    });

    els.specialMode.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-special-mode]");
      if (!button) return;
      const mode = button.dataset.specialMode;
      if ((mode !== "area" && mode !== "mob") || mode === special.mode) return;
      special.mode = mode;
      if (mode === "area") special.areaType = 1;
      else special.mobType = 8;
      renderSpecialControls();
      void loadSpecialFilter();
    });

    els.specialTypeSelect.addEventListener("change", () => {
      const raw = Number(els.specialTypeSelect.value);
      const id = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
      if (special.mode === "area") special.areaType = id;
      else special.mobType = id;
      void loadSpecialFilter();
    });

    els.specialSlotGroup.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-slot-group]");
      if (!button) return;
      const group = button.dataset.slotGroup || "all";
      if (group === special.slotGroup) return;
      special.slotGroup = group;
      renderSpecialControls();
      void loadSpecialFilter();
    });

    els.specialQuery.addEventListener("input", () => {
      special.query = els.specialQuery.value;
      if (special.timer) window.clearTimeout(special.timer);
      special.timer = window.setTimeout(() => {
        special.timer = null;
        void loadSpecialFilter();
      }, 220);
    });

    els.specialIncludeEffects.addEventListener("change", () => {
      special.includeEffectMatches = Boolean(els.specialIncludeEffects.checked);
      void loadSpecialFilter();
    });

    els.specialHideFaction.addEventListener("change", () => {
      special.hideWrongFaction = Boolean(els.specialHideFaction.checked);
      void loadSpecialFilter();
    });

    els.specialResults.addEventListener("click", (event) => {
      if (busy) return;
      const button = event.target.closest("button[data-special-action]");
      if (!button) return;
      const item = specialItemById(button.dataset.id);
      if (!item) return;
      onSpecialAction(button.dataset.specialAction || "", item, button);
    });

    els.buffMode.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-buff]");
      if (!button) return;
      const buffMode = button.dataset.buff;
      if (buffMode === activeProfile.environment.buffMode) return;
      void withBusy("env", () => request("sim.updateEnvironment", { buffMode }));
    });

    els.fightDuration.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-duration]");
      if (!button) return;
      const fightDuration = Number(button.dataset.duration);
      if (fightDuration === Number(activeProfile.environment.fightDuration)) return;
      void withBusy("env", () => request("sim.updateEnvironment", { fightDuration }));
    });

    els.iterInput.addEventListener("change", () => {
      const iterations = Math.floor(Number(els.iterInput.value));
      if (!Number.isFinite(iterations) || iterations <= 0) {
        els.iterInput.value = String(activeProfile.environment.iterations);
        return;
      }
      if (iterations === Number(activeProfile.environment.iterations)) return;
      void withBusy("env", () => request("sim.updateEnvironment", { iterations }));
    });

    els.seedInput.addEventListener("change", () => {
      const seed = Math.floor(Number(els.seedInput.value));
      if (!Number.isFinite(seed) || seed < 0) {
        els.seedInput.value = String(activeProfile.environment.seed);
        return;
      }
      if (seed === Number(activeProfile.environment.seed)) return;
      void withBusy("env", () => request("sim.updateEnvironment", { seed }));
    });

    // WoW item tooltips: hover or keyboard-focus gear rows, candidate cards and picker results.
    const tipFromEvent = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      return target ? target.closest(TOOLTIP_TARGET_SELECTOR) : null;
    };
    document.addEventListener("pointerover", (event) => {
      const hit = tipFromEvent(event);
      if (!hit) {
        if (tooltipTarget) hideTooltip();
        return;
      }
      if (hit === tooltipTarget) return;
      void showTooltipFor(hit);
    });
    document.addEventListener("pointerout", (event) => {
      if (!tooltipTarget) return;
      const from = tipFromEvent(event);
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest(TOOLTIP_TARGET_SELECTOR) : null;
      if (from && from === tooltipTarget && to !== tooltipTarget) hideTooltip();
    });
    document.addEventListener("focusin", (event) => {
      const hit = tipFromEvent(event);
      if (!hit) {
        hideTooltip();
        return;
      }
      if (hit !== tooltipTarget) void showTooltipFor(hit);
    });
    document.addEventListener("focusout", (event) => {
      const to = event.relatedTarget instanceof Element ? event.relatedTarget.closest(TOOLTIP_TARGET_SELECTOR) : null;
      if (!to) hideTooltip();
    });
    document.addEventListener("click", hideTooltip, true);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") hideTooltip();
    });
    window.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("resize", hideTooltip);
    window.addEventListener("blur", hideTooltip);

    window.addEventListener("focus", () => {
      if (!busy && state) void reload(false);
    });
  }

  // Light fallback poll: the worker's fs.watch posts state.updated, but the
  // worker can be idle-stopped, so refresh when the panel is visible.
  function startPolling() {
    window.setInterval(() => {
      if (busy) return;
      if (typeof document.visibilityState === "string" && document.visibilityState !== "visible") return;
      void reload(false);
    }, POLL_MS);
  }

  async function boot() {
    applyTheme(readStoredTheme(), false);
    bindEvents();
    await reload(true);
    startPolling();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void boot());
  } else {
    void boot();
  }
})();
