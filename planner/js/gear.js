(function () {
  "use strict";

  const KP = window.KP;
  const app = KP.app;
  const state = app.state;
  const rules = KP.classes.rules;

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  const SLOTS = [
    { key: "head", name: "Head", inv: [1] },
    { key: "neck", name: "Neck", inv: [2] },
    { key: "shoulder", name: "Shoulders", inv: [3] },
    { key: "back", name: "Back", inv: [16] },
    { key: "chest", name: "Chest", inv: [5, 20] },
    { key: "wrist", name: "Wrists", inv: [9] },
    { key: "hands", name: "Hands", inv: [10] },
    { key: "waist", name: "Waist", inv: [6] },
    { key: "legs", name: "Legs", inv: [7] },
    { key: "feet", name: "Feet", inv: [8] },
    { key: "finger1", name: "Ring", inv: [11] },
    { key: "finger2", name: "Ring", inv: [11] },
    { key: "trinket1", name: "Trinket", inv: [12] },
    { key: "trinket2", name: "Trinket", inv: [12] },
    { key: "mainHand", name: "Main Hand", inv: [13, 17, 21] },
    { key: "offHand", name: "Off Hand", inv: [13, 14, 22, 23] },
    { key: "ranged", name: "Ranged / Relic", inv: [15, 25, 26, 28] },
  ];

  const { WEAPONS, DUAL_WIELD, ARMOR_AT_40, WEAPON_LEVEL, WEAPON_NAMES, ARMOR_NAMES, INV_NAMES, QUALITY, STAT_TEXT,
    TRIGGER, SCHOOLS, SOURCE_NAMES, wowheadUrl } = KP.itemInfo;
  const RATING = { hit: "meleeHit", crit: "meleeCrit", haste: "meleeHaste", dodge: "dodge", parry: "parry",
    block: "block", defense: "defense", expertise: "expertise" };
  const SHORT = { strength: "Str", agility: "Agi", stamina: "Sta", intellect: "Int", spirit: "Spi", hit: "Hit",
    crit: "Crit", attackPower: "AP", spellPower: "SP", spellDamage: "Spell Dmg", healing: "Heal", defense: "Def",
    dodge: "Dodge", parry: "Parry", block: "Block", blockValue: "Block Value", rangedAttackPower: "RAP",
    manaRegen: "Mp5", haste: "Haste" };

  const HAND_NAMES = { 13: "One-Hand", 21: "Main Hand", 22: "Off Hand", 17: "Two-Hand", 14: "Shield", 23: "Held in off hand" };
  const FILTERS = [
    { id: "hand", label: "Hand", slots: ["mainHand", "offHand"],
      order: ["One-Hand", "Main Hand", "Off Hand", "Two-Hand", "Shield", "Held in off hand"],
      value: (it) => HAND_NAMES[it.inv] },
    { id: "type", label: "Type", slots: ["mainHand", "offHand", "ranged"],
      order: ["Axe", "Mace", "Sword", "Dagger", "Fist Weapon", "Staff", "Polearm", "Bow", "Gun", "Crossbow", "Thrown",
        "Wand", "Miscellaneous", "Libram", "Idol", "Totem"],
      value: (it) => (it.class === 2 ? WEAPON_NAMES[it.subclass] : it.inv === 28 ? ARMOR_NAMES[it.subclass] : null) },
    { id: "armor", label: "Armor", shared: true, slots: ["head", "shoulder", "chest", "wrist", "hands", "waist", "legs", "feet"],
      order: ["Cloth", "Leather", "Mail", "Plate", "Other"],
      value: (it) => (it.class === 4 ? (it.subclass >= 1 && it.subclass <= 4 ? ARMOR_NAMES[it.subclass] : "Other") : null) },
    { id: "source", label: "Source", shared: true, order: Object.values(SOURCE_NAMES), value: (it) => SOURCE_NAMES[it.src] },
  ];

  const gear = {};
  let items = null;
  let loading = false;
  let view = "talents";
  let pickSlot = null;
  let usable = [];
  let score = null;
  let gainCache = null;
  let gainBase = 0;
  const chosen = {};
  const hayCache = new Map();

  const slotByKey = Object.fromEntries(SLOTS.map((s) => [s.key, s]));

  function loadItems(then) {
    if (items) return then && then();
    if (loading) return;
    loading = true;
    const s = document.createElement("script");
    s.src = "data/items.js";
    s.onload = () => {
      items = new Map(KP.items.items.map((i) => [i.id, i]));
      then && then();
      if (app.renderPanel) app.renderPanel();
      if (app.renderPriority) app.renderPriority();
      if (app.renderAbilities) app.renderAbilities();
      if (app.renderStats) app.renderStats();
    };
    s.onerror = () => app.toast("Couldn't load the item list.");
    document.head.append(s);
  }

  function armorAllowed(it) {
    const cls = state.cls;
    if (it.subclass === 0) return true;
    if (!(cls.armorMask & (1 << it.subclass))) return false;
    const late = ARMOR_AT_40[cls.token];
    if (late && it.subclass === late && state.level < 40) return false;
    return true;
  }

  const myFaction = () => (KP.classes.races.find((r) => r.id === state.race) || {}).faction;

  function whyNot(it, slotKey, mh) {
    const slot = slotByKey[slotKey];
    const cls = state.cls;
    if (!slot.inv.includes(it.inv)) return "Wrong slot.";
    if (it.faction && myFaction() && it.faction !== myFaction()) return `${it.faction} only.`;
    if (it.classMask && !(it.classMask & (1 << (cls.id - 1)))) return `${cls.name}s can't use this.`;
    if (it.class === 2 && !(WEAPONS[cls.token] || []).includes(it.subclass)) return `${cls.name}s can't use ${WEAPON_NAMES[it.subclass] || "this weapon"}s.`;
    const wl = it.class === 2 && (WEAPON_LEVEL[cls.token] || {})[it.subclass];
    if (wl && state.level < wl) return `${cls.name}s learn ${WEAPON_NAMES[it.subclass]}s at level ${wl}.`;
    if (it.class === 4 && !armorAllowed(it)) {
      const late = ARMOR_AT_40[cls.token];
      return late === it.subclass ? `${cls.name}s learn ${ARMOR_NAMES[late]} at level 40.` : `${cls.name}s can't wear this.`;
    }
    if (slotKey === "offHand") {
      if ([13, 22].includes(it.inv)) {
        const dw = DUAL_WIELD[cls.token];
        if (!dw) return `${cls.name}s can't dual wield.`;
        if (state.level < dw) return `${cls.name}s learn Dual Wield at level ${dw}.`;
      }
      const main = mh !== undefined ? mh : items && items.get(gear.mainHand);
      if (main && main.inv === 17) return "Your main hand is a two-handed weapon.";
    }
    if (it.req > state.level) return `Requires level ${it.req}.`;
    return null;
  }

  function equipped() {
    const out = [];
    if (!items) return out;
    for (const s of SLOTS) {
      const it = items.get(gear[s.key]);
      if (it && !whyNot(it, s.key)) out.push({ slot: s.key, item: it });
    }
    return out;
  }

  app.encoders.push(() => {
    const ids = SLOTS.map((s) => (gear[s.key] ? gear[s.key].toString(36) : ""));
    while (ids.length && !ids[ids.length - 1]) ids.pop();
    return (ids.length ? "&g=" + ids.join(".") : "") + (view !== "talents" ? "&v=" + view : "");
  });

  function readHash() {
    const p = new URLSearchParams(location.hash.replace(/^#/, ""));
    for (const s of SLOTS) delete gear[s.key];
    (p.get("g") || "").split(".").forEach((v, i) => {
      const id = parseInt(v, 36);
      if (SLOTS[i] && id > 0) gear[SLOTS[i].key] = id;
    });
    return { view: ["gear", "stats", "priority", "abilities", "builds"].includes(p.get("v")) ? p.get("v") : "talents", hasGear: !!p.get("g") };
  }

  function iconStyle(node, fileId, size) {
    const n = KP.items.icons[String(fileId)];
    if (n == null) return;
    const cols = KP.items.iconCols;
    node.style.backgroundImage = "url(img/item-icons.jpg)";
    node.style.backgroundSize = `${cols * size}px auto`;
    node.style.backgroundPosition = `${-(n % cols) * size}px ${-Math.floor(n / cols) * size}px`;
  }

  const pct = (v) => (Math.round(v * 100) / 100).toString();

  function ratingPct(stat, amount) {
    const key = RATING[stat];
    if (!key) return null;
    const per = rules.ratings[key][Math.max(0, state.level - 1)];
    return per ? amount / per : null;
  }

  function typeLine(it) {
    if (it.class === 2) return WEAPON_NAMES[it.subclass] || "Weapon";
    if (it.class === 4 && ARMOR_NAMES[it.subclass] && it.inv !== 16) return ARMOR_NAMES[it.subclass];
    return "";
  }

  function itemTooltip(it, slotKey) {
    const box = el("div", "itip");
    box.append(el("h4", "q-" + QUALITY[it.quality], it.name));
    if (it.bop) box.append(el("div", null, "Binds when picked up"));
    else if (it.boe) box.append(el("div", null, "Binds when equipped"));
    const row = el("div", "two");
    row.append(el("span", null, INV_NAMES[it.inv] || ""), el("span", null, typeLine(it)));
    box.append(row);
    if (it.weapon) {
      const w = it.weapon;
      const r2 = el("div", "two");
      r2.append(el("span", null, `${w.min} - ${w.max} ${w.school ? SCHOOLS[w.school] + " " : ""}Damage`), el("span", null, `Speed ${w.speed.toFixed(2)}`));
      box.append(r2, el("div", null, `(${((w.min + w.max) / 2 / w.speed).toFixed(1)} damage per second)`));
      if (it.damageUnverified) box.append(el("div", "warn", "Weapon damage not confirmed for this item."));
    }
    if (it.armor) box.append(el("div", null, `${it.armor} Armor`));
    const stats = it.stats || {};
    for (const k of ["strength", "agility", "stamina", "intellect", "spirit"]) {
      if (stats[k]) box.append(el("div", null, `${stats[k] > 0 ? "+" : ""}${stats[k]} ${STAT_TEXT[k]}`));
    }
    for (const [k, v] of Object.entries(stats)) {
      if (["strength", "agility", "stamina", "intellect", "spirit"].includes(k)) continue;
      const p = ratingPct(k, v);
      const text = `Equip: +${v} ${STAT_TEXT[k] || k}` + (p != null && k !== "defense" ? ` (${pct(p)}%)` : "");
      box.append(el("div", "green", text));
    }
    for (const e of it.effects || []) {
      if (e.text) box.append(el("div", "green", `${TRIGGER[e.trigger] || "Equip"}: ${e.text}`));
    }
    if (it.req > 1) box.append(el("div", it.req > state.level ? "warn" : null, `Requires Level ${it.req}`));
    if (it.prof) box.append(el("div", null, `Requires ${it.prof.replace(/ (\d+)$/, " ($1)")}`));
    if (it.faction) box.append(el("div", it.faction !== myFaction() ? "warn" : "muted", `${it.faction} only`));
    box.append(el("div", "muted", `Item Level ${it.ilvl}` + (it.forever ? " · New in Forever" : "") +
      (it.src ? ` · Source: ${SOURCE_NAMES[it.src]}` : "")));
    if (it.set && KP.items.sets[it.set]) {
      const set = KP.items.sets[it.set];
      const have = new Set(equipped().map((e) => e.item.id));
      const count = set.items.filter((id) => have.has(id)).length;
      box.append(el("div", "setname", `${set.name} (${count}/${set.items.length})`));
      if (set.cls && set.cls !== state.cls.token) {
        const owner = (KP.classes.classes.find((c) => c.token === set.cls) || {}).name || set.cls;
        box.append(el("div", "warn", `A ${owner} set: its bonuses are for ${owner} abilities, and its pieces come from ${owner} tokens.`));
      }
      for (const b of set.bonuses) {
        box.append(el("div", count >= b.pieces ? "green" : "muted", `(${b.pieces}) Set: ${b.text || "?"}`));
      }
    }
    const why = slotKey ? whyNot(it, slotKey) : null;
    if (why) box.append(el("div", "warn", why));
    return box;
  }

  let tipFor = null;
  function showItemTip(it, anchor, slotKey) {
    const tip = $("tooltip");
    tip.textContent = "";
    tip.classList.remove("sticky");
    tip.append(itemTooltip(it, slotKey));
    tip.hidden = false;
    tipFor = anchor;
    const r = anchor.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = r.right + 12;
    if (x + w > innerWidth - 8) x = r.left - w - 12;
    if (x < 8) x = 8;
    tip.style.left = x + "px";
    tip.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) + "px";
  }
  function hideItemTip(anchor) {
    if (tipFor === anchor) { $("tooltip").hidden = true; tipFor = null; }
  }
  function hookTip(node, it, slotKey) {
    node.addEventListener("mouseenter", (e) => { if (e.pointerType !== "touch") showItemTip(it, node, slotKey); });
    node.addEventListener("mouseleave", () => hideItemTip(node));
    node.addEventListener("focus", () => showItemTip(it, node, slotKey));
    node.addEventListener("blur", () => hideItemTip(node));
  }

  function statSummary(it) {
    const parts = [];
    if (it.weapon) parts.push(`${((it.weapon.min + it.weapon.max) / 2 / it.weapon.speed).toFixed(1)} dps, ${it.weapon.speed.toFixed(1)} speed`);
    for (const [k, v] of Object.entries(it.stats || {})) {
      const p = ratingPct(k, v);
      parts.push(p != null && k !== "defense" ? `+${pct(p)}% ${SHORT[k] || k}` : `+${v} ${SHORT[k] || STAT_TEXT[k] || k}`);
    }
    if (it.effects && it.effects.some((e) => e.text)) parts.push("+ effect");
    return parts.join(", ");
  }

  function renderSlots() {
    const box = $("slots");
    box.textContent = "";
    for (const s of SLOTS) {
      const it = items && items.get(gear[s.key]);
      const b = el("button", "slot");
      b.type = "button";
      const ic = el("span", "iicon");
      const text = el("span", "stext");
      if (it) {
        iconStyle(ic, it.icon, 40);
        ic.classList.add("q-border-" + QUALITY[it.quality]);
        text.append(el("span", "sname q-" + QUALITY[it.quality], it.name));
        const why = whyNot(it, s.key);
        text.append(el("span", why ? "ssub warn" : "ssub", why || statSummary(it)));
        hookTip(b, it, s.key);
      } else {
        ic.classList.add("empty");
        text.append(el("span", "sname muted", s.name), el("span", "ssub muted", "Empty"));
      }
      b.append(ic, text);
      b.setAttribute("aria-label", `${s.name}: ${it ? it.name : "empty"}`);
      b.addEventListener("click", () => openPicker(s.key));
      const row = el("div", "slot-row");
      row.append(b);
      if (it) row.append(wowheadLink(it));
      box.append(row);
    }
  }

  function wowheadLink(it) {
    const a = el("a", "wh", "↗");
    a.href = wowheadUrl(it);
    a.target = "_blank";
    a.rel = "noopener";
    a.title = "Where to get it: opens this item on Wowhead (who drops, sells or makes it)";
    a.setAttribute("aria-label", `${it.name} on Wowhead`);
    return a;
  }

  function openPicker(slotKey) {
    pickSlot = slotKey;
    const slot = slotByKey[slotKey];
    $("pickerTitle").textContent = slot.name;
    $("pickerSearch").value = "";
    $("pickerRemove").hidden = !gear[slotKey];
    usable = [];
    for (const it of items.values()) if (!whyNot(it, slotKey)) usable.push(it);
    usable.sort((a, b) => b.ilvl - a.ilvl || b.quality - a.quality || a.name.localeCompare(b.name));
    gainCache = new Map();
    score = app.scorer ? app.scorer() : null;
    gainBase = score ? score(slotKey, items.get(gear[slotKey]) || null) : 0;
    renderPicker();
    $("picker").showModal();
    $("tooltip").hidden = true;
    if (matchMedia("(pointer: fine)").matches) $("pickerSearch").focus();
  }

  function hay(it) {
    let h = hayCache.get(it.id);
    if (h == null) {
      h = (it.name + " " + Object.keys(it.stats || {}).map((k) => STAT_TEXT[k] || k).join(" ") + " " + typeLine(it) +
        " " + (SOURCE_NAMES[it.src] || "") + " " + (it.effects || []).map((e) => e.text || "").join(" ")).toLowerCase();
      hayCache.set(it.id, h);
    }
    return h;
  }

  function gainOf(it) {
    let g = gainCache.get(it.id);
    if (g == null) { g = score(pickSlot, it) - gainBase; gainCache.set(it.id, g); }
    return g;
  }

  function filterRows() {
    const rows = [];
    for (const f of FILTERS) {
      if (f.slots && !f.slots.includes(pickSlot)) continue;
      const present = new Set();
      let untagged = false;
      for (const it of usable) { const v = f.value(it); if (v) present.add(v); else untagged = true; }
      const options = f.order.filter((v) => present.has(v));
      if (options.length < 2 && !(options.length === 1 && untagged)) continue;
      const key = f.shared ? f.id : f.id + ":" + pickSlot;
      const on = new Set([...(chosen[key] || [])].filter((v) => present.has(v)));
      rows.push({ f, key, options, on });
    }
    return rows;
  }

  function renderFilters(rows, matches, passes) {
    const box = $("pickerFilters");
    const focusKey = box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    box.textContent = "";
    box.hidden = !rows.length;
    for (const row of rows) {
      const line = el("div", "fgroup");
      line.setAttribute("role", "group");
      line.setAttribute("aria-label", row.f.label);
      const chips = el("div", "fchips");
      line.append(el("span", "flabel", row.f.label), chips);
      const counts = {};
      for (const it of matches) if (passes(it, row)) { const v = row.f.value(it); if (v) counts[v] = (counts[v] || 0) + 1; }
      for (const v of row.options) {
        const on = row.on.has(v);
        const b = el("button", "btn small chip" + (on ? " primary" : ""), v + " ");
        b.type = "button";
        b.dataset.k = row.key + "|" + v;
        b.setAttribute("aria-pressed", String(on));
        b.append(el("span", "n", String(counts[v] || 0)));
        b.addEventListener("click", () => {
          const set = chosen[row.key] || (chosen[row.key] = new Set());
          if (set.has(v)) set.delete(v); else set.add(v);
          renderPicker();
        });
        chips.append(b);
      }
      box.append(line);
    }
    if (rows.some((r) => r.on.size)) {
      const clear = el("button", "btn small clear", "Clear filters");
      clear.type = "button";
      clear.dataset.k = "clear";
      clear.addEventListener("click", () => {
        for (const r of rows) delete chosen[r.key];
        renderPicker();
        $("pickerSearch").focus();
      });
      box.append(clear);
    }
    if (focusKey) {
      const again = [...box.querySelectorAll("button")].find((b) => b.dataset.k === focusKey);
      if (again) again.focus();
    }
  }

  function renderPicker() {
    const words = $("pickerSearch").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = words.length ? usable.filter((it) => words.every((w) => hay(it).includes(w))) : usable;
    const rows = filterRows();
    const passes = (it, skip) => rows.every((r) => r === skip || !r.on.size || r.on.has(r.f.value(it)));
    const list = matches.filter((it) => passes(it));
    renderFilters(rows, matches, passes);
    const filtered = words.length || rows.some((r) => r.on.size);
    const byGain = $("pickerSortBy").value === "gain" && score;
    const pool = byGain ? list.slice(0, 600) : list.slice(0, 200);
    if (byGain) pool.sort((a, b) => gainOf(b) - gainOf(a));
    const ul = $("pickerList");
    ul.textContent = "";
    const shown = pool.slice(0, 200);
    for (const it of shown) {
      const li = el("li");
      const b = el("button", "pick");
      b.type = "button";
      const ic = el("span", "iicon q-border-" + QUALITY[it.quality]);
      iconStyle(ic, it.icon, 40);
      const text = el("span", "stext");
      text.append(el("span", "sname q-" + QUALITY[it.quality], it.name),
        el("span", "ssub", `${typeLine(it) ? typeLine(it) + " · " : ""}ilvl ${it.ilvl}${it.req > 1 ? " · Req " + it.req : ""}` +
          `${it.src ? " · " + SOURCE_NAMES[it.src] : ""}${it.forever ? " · Forever" : ""}`),
        el("span", "ssub", statSummary(it)));
      b.append(ic, text);
      if (score) {
        const g = gainOf(it);
        const cls = Math.abs(g) < 0.05 ? "same" : g > 0 ? "up" : "down";
        const gain = el("span", "gain " + cls, (cls === "same" ? "±0" : `${g > 0 ? "+" : ""}${g.toFixed(1)} dps`) +
          (it.damageUnverified ? " ?" : ""));
        gain.title = "Change in estimated damage per second if you wear this instead" +
          (it.damageUnverified ? ". This weapon's damage isn't confirmed yet, so treat this one with care." : "");
        b.append(gain);
      }
      if (gear[pickSlot] === it.id) b.classList.add("current");
      b.addEventListener("click", () => equip(it.id));
      hookTip(b, it, pickSlot);
      li.append(b, wowheadLink(it));
      ul.append(li);
    }
    const s = (n) => (n === 1 ? "" : "s");
    $("pickerCount").textContent = list.length > shown.length
      ? `Showing the top ${shown.length} of ${list.length} items${byGain ? " by damage gain (among the 600 highest item levels)" : " by item level"}. ` +
        "Type or use the filters to narrow it down."
      : filtered
        ? (list.length ? `${list.length} of the ${usable.length} item${s(usable.length)} you can use at level ${state.level} match.`
          : `None of the ${usable.length} item${s(usable.length)} you can use at level ${state.level} match. Try fewer filters or words.`)
        : `${list.length} item${s(list.length)} you can use at level ${state.level}.`;
  }

  function equip(id) {
    const it = items.get(id);
    const twin = { finger1: "finger2", finger2: "finger1", trinket1: "trinket2", trinket2: "trinket1" }[pickSlot];
    if (twin && gear[twin] === id) delete gear[twin];
    const hand = { mainHand: "offHand", offHand: "mainHand" }[pickSlot];
    if (hand && gear[hand] === id && !KP.calc.wearableTogether(it, it)) delete gear[hand];
    gear[pickSlot] = id;
    if (pickSlot === "mainHand" && it.inv === 17) delete gear.offHand;
    $("picker").close();
    $("tooltip").hidden = true;
    app.changed();
  }

  const BIS_SLOTS = ["head", "neck", "shoulder", "back", "chest", "wrist", "hands", "waist", "legs", "feet",
    "finger1", "finger2", "trinket1", "trinket2", "ranged"];
  const TWIN = { finger1: "finger2", finger2: "finger1", trinket1: "trinket2", trinket2: "trinket1" };
  const ROLE_NAMES = { dps: "Damage", heal: "Healing", tank: "Tanking" };
  const CAN_HEAL = ["PALADIN", "PRIEST", "DRUID", "SHAMAN"], CAN_TANK = ["WARRIOR", "PALADIN", "DRUID"];
  let bisFor = "auto";
  let bisNote = null;
  const PRE_RAID_ILVL = 63;
  let bisPreRaid = false;

  function autoRole() {
    if (app.prioTank && app.prioTank()) return "tank";
    if (app.prioRole && app.prioRole() === "heal") return "heal";
    return "dps";
  }
  const bisRole = () => (bisFor !== "auto" && (bisFor === "dps" || (bisFor === "heal" ? CAN_HEAL : CAN_TANK).includes(state.cls.token))
    ? bisFor : autoRole());

  let bisCtx = null;
  const withCtx = (extra, fn) => { const prev = bisCtx; bisCtx = extra; try { return fn(); } finally { bisCtx = prev; } };

  function gearCtx(g, role) {
    const c = app.ctx();
    c.worn = Object.entries(g).filter(([, it]) => it).map(([slot, item]) => ({ slot, item }));
    if (role === "tank") c.tank = true;
    if (bisCtx) Object.assign(c, bisCtx);
    return c;
  }
  const withFightOf = (g, role, fn) => {
    const R = KP.calc.compute(gearCtx(g, role));
    return withCtx({ ...(bisCtx || {}), fightSec: R.fightSec, ...KP.calc.keptDemon(R) }, fn);
  };

  const FLOOR_COST = 0.05, FLOOR_FIRM = 1;
  let floorCost = FLOOR_COST;
  function bisEval(g, role) {
    const c = gearCtx(g, role);
    const R = KP.calc.compute(c);
    const dps = (R.rotation && R.rotation.dps) || 0;
    const e = KP.calc.ehp(R, state.level);
    const short = role === "tank" ? KP.calc.tankFloorShort(c, R.S) : 0;
    const v = role === "heal" ? (R.healing ? R.healing.hps : 0) : role === "tank" ? KP.calc.tankScore(e, dps) - floorCost * short : dps;
    return { v, e, dps, short };
  }
  const better = (a, b) => !b || a.v > b.v + 1e-9 * Math.max(1, Math.abs(b.v)) ||
    (Math.abs(a.v - b.v) <= 1e-9 * Math.max(1, Math.abs(b.v)) && a.e > b.e + 1e-6);

  function bisWeights(g, role, keys) {
    const base = bisEval(g, role);
    const w = { v: {}, e: {}, d: {} };
    for (const k of keys) {
      const { amount: amt, item: probe } = KP.calc.statProbe(k);
      const r = bisEval({ ...g, probe }, role);
      w.v[k] = (r.v - base.v) / amt;
      w.e[k] = (r.e - base.e) / amt;
      w.d[k] = (r.dps - base.dps) / amt;
    }
    return w;
  }
  const linear = (it, w) => (it.armor || 0) * (w.armor || 0) + Object.entries(it.stats || {}).reduce((s, [k, v]) => s + v * (w[k] || 0), 0);
  const weaponDps = (it) => (it.weapon ? (it.weapon.min + it.weapon.max) / 2 / it.weapon.speed : 0);

  function shortlist(list, W, n, weapons) {
    const scored = list.map((it) => ({ it, a: linear(it, W.v), b: linear(it, W.e) }));
    scored.sort((x, y) => y.a - x.a || y.b - x.b || y.it.ilvl - x.it.ilvl || y.it.quality - x.it.quality);
    const pick = new Set(scored.slice(0, n).map((x) => x.it));
    if (weapons) [...list].sort((x, y) => weaponDps(y) - weaponDps(x)).slice(0, n).forEach((it) => { pick.add(it); });
    const effects = (it) => (it.effects || []).some((e) => (e.auras && e.auras.length) || (e.useAuras && e.useAuras.length));
    scored.filter((x) => x.it.set || effects(x.it)).slice(0, 10).forEach((x) => { pick.add(x.it); });
    return [...pick];
  }

  const clashes = (g, slotKey, it) => {
    const twin = TWIN[slotKey] && g[TWIN[slotKey]];
    if (twin && (twin.id === it.id || twin.name === it.name)) return true;
    return !!it.limit && Object.entries(g).some(([s, other]) => s !== slotKey && other && other.limit === it.limit);
  };

  function bestFor(g, slotKey, cands, role) {
    let best = bisEval({ ...g, [slotKey]: null }, role), pick = null;
    for (const it of cands) {
      if (clashes(g, slotKey, it)) continue;
      const r = bisEval({ ...g, [slotKey]: it }, role);
      if (better(r, best)) { best = r; pick = it; }
    }
    return pick;
  }

  const bisLevel = KP.calc.wearableFrom;
  const setClass = (it) => it.set && KP.items.sets[it.set] && KP.items.sets[it.set].cls;
  const otherClassSet = (it) => setClass(it) && setClass(it) !== state.cls.token;

  function computeBis(opts = {}) {
    const maxIlvl = opts.maxIlvl === undefined ? (bisPreRaid ? PRE_RAID_ILVL : 0) : opts.maxIlvl;
    return withCtx(opts.ctx || null, () => bisSearch(opts.role || bisRole(), opts.skip, opts.passes || 2, opts.alternatives || 0, maxIlvl));
  }
  const bisOk = (it, slotKey, mh) => !it.prof && !it.damageUnverified && !otherClassSet(it) && bisLevel(it) <= state.level &&
    !whyNot(it, slotKey, mh);
  function bisSearch(role, skip, passes, alternatives, maxIlvl) {
    const ok = (it, slotKey, mh) => !(skip && skip.has(it.id)) && !(maxIlvl && ((it.ilvl > maxIlvl && !it.preRaid) || it.raid)) &&
      bisOk(it, slotKey, mh);
    const lists = {};
    for (const s of [...BIS_SLOTS, "mainHand"]) lists[s] = [];
    for (const it of items.values()) {
      for (const s of [...BIS_SLOTS, "mainHand"]) if (slotByKey[s].inv.includes(it.inv) && ok(it, s, null)) lists[s].push(it);
    }
    const offFor = (mh) => [...items.values()].filter((it) => slotByKey.offHand.inv.includes(it.inv) && ok(it, "offHand", mh) &&
      KP.calc.wearableTogether(mh, it));
    const keys = new Set(["armor"]);
    for (const l of Object.values(lists)) for (const it of l) for (const k of Object.keys(it.stats || {})) keys.add(k);
    const g = {};
    const andNow = (cands, pool, now) => (now && pool.includes(now) && !cands.includes(now) ? [...cands, now] : cands);
    const twoPool = lists.mainHand.filter((it) => it.inv === 17), onePool = lists.mainHand.filter((it) => it.inv !== 17);
    const pass = (n) => withFightOf(g, role, () => {
      const W = bisWeights(g, role, [...keys]);
      const rest = { ...g, mainHand: null, offHand: null };
      const two = bestFor(rest, "mainHand", andNow(shortlist(twoPool, W, n, true), twoPool, g.mainHand), role);
      let one = bestFor(rest, "mainHand", andNow(shortlist(onePool, W, n, true), onePool, g.mainHand), role);
      const offPool = one ? offFor(one) : [];
      const off = one ? bestFor({ ...rest, mainHand: one }, "offHand", andNow(shortlist(offPool, W, n, true), offPool, g.offHand), role) : null;
      if (one && off) one = bestFor({ ...rest, offHand: off }, "mainHand", andNow(shortlist(onePool, W, n, true), onePool, g.mainHand), role) || one;
      const a = two ? bisEval({ ...rest, mainHand: two }, role) : null;
      const b = one ? bisEval({ ...rest, mainHand: one, offHand: off }, role) : null;
      if (a && (!b || better(a, b))) { g.mainHand = two; g.offHand = null; } else { g.mainHand = one; g.offHand = off; }
      for (const s of BIS_SLOTS) g[s] = bestFor({ ...g, [s]: null }, s, andNow(shortlist(lists[s], W, n, s === "ranged"), lists[s], g[s]), role);
    });
    for (let p = 0; p < passes; p++) pass(p ? 8 : 12);
    if (withFightOf(g, role, () => completeSets(g, role, setPieces(lists, ok), bisWeights(g, role, [...keys])))) pass(8);
    const floored = role === "tank" && KP.calc.tankFloors(gearCtx(g, role));
    if (floored) floorCost = FLOOR_FIRM;
    try {
      if (floored) {
        withFightOf(g, role, () => reachFloors(g, role, lists));
        pass(8);
        withFightOf(g, role, () => tradeAboveFloors(g, role, lists, bisWeights(g, role, [...keys])));
      }
      const alts = alternatives
        ? withFightOf(g, role, () => rankAlternatives(g, role, lists, offFor, bisWeights(g, role, [...keys]), alternatives)) : null;
      return { g, role, alts };
    } finally {
      floorCost = FLOOR_COST;
    }
  }

  const FLOOR_PARTS = ["hit", "hitPct", "expertise"];
  const carriesFloorStat = (it) => FLOOR_PARTS.some((k) => (it.stats || {})[k]) ||
    FLOOR_PARTS.some((k) => KP.calc.auraParts((it.effects || []).flatMap((e) => (e.auras || []).map((a) => ({ ...a, needs: e.needs })))).parts[k]);
  function reachFloors(g, role, lists) {
    for (let step = 0; step < 17; step++) {
      const cur = bisEval(g, role);
      if (!cur.short) return;
      let best = null;
      for (const s of [...BIS_SLOTS, "mainHand"]) {
        for (const it of lists[s]) {
          if (g[s] === it || !carriesFloorStat(it)) continue;
          const next = placed(g, s, it);
          if (!next) continue;
          const r = bisEval(next, role);
          if (r.short < cur.short && (!best || better(r, best.r))) best = { next, r };
        }
      }
      if (!best) return;
      Object.assign(g, best.next);
    }
  }
  function tradeAboveFloors(g, role, lists, W) {
    const slots = [...BIS_SLOTS, "mainHand"];
    const carriers = slots.flatMap((s) => lists[s].filter(carriesFloorStat).map((it) => [s, it]));
    let cur = bisEval(g, role);
    for (let round = 0; round < 4; round++) {
      let changed = false;
      for (const s of slots) {
        for (const it of shortlist(lists[s], W, 8, s === "ranged" || s === "mainHand")) {
          const broke = g[s] === it ? null : placed(g, s, it);
          if (!broke) continue;
          const rb = bisEval(broke, role);
          if (rb.v + floorCost * rb.short <= cur.v) continue;
          let best = null;
          for (const [s2, it2] of carriers) {
            if (s2 === s || broke[s2] === it2) continue;
            const next = placed(broke, s2, it2);
            if (!next) continue;
            const r = bisEval(next, role);
            if (!r.short && better(r, cur) && (!best || better(r, best.r))) best = { next, r };
          }
          if (best) { Object.assign(g, best.next); cur = best.r; changed = true; }
        }
      }
      if (!changed) return;
    }
  }

  const countedSet = (id) => KP.items.sets[id] && KP.items.sets[id].bonuses.some((b) => b.auras && b.auras.length);
  function setPieces(lists, ok) {
    const bySet = {};
    const add = (it, s) => { (bySet[it.set] = bySet[it.set] || []).push({ it, s }); };
    for (const [s, list] of Object.entries(lists)) for (const it of list) if (it.set && countedSet(it.set)) add(it, s);
    for (const it of items.values()) {
      if (it.set && countedSet(it.set) && slotByKey.offHand.inv.includes(it.inv) && ok(it, "offHand", null)) add(it, "offHand");
    }
    return bySet;
  }

  function placed(g, s, it) {
    const next = { ...g, [s]: it };
    if (s === "mainHand" && it.inv === 17) next.offHand = null;
    if (s === "mainHand" && next.offHand && !KP.calc.wearableTogether(it, next.offHand)) next.offHand = null;
    if (s === "offHand" && !(next.mainHand && next.mainHand.inv !== 17 && bisOk(it, "offHand", next.mainHand) &&
      KP.calc.wearableTogether(next.mainHand, it))) return null;
    if (clashes(next, s, it)) return null;
    return next;
  }

  const HELD = ["mainHand", "offHand", "ranged"];
  function completeSets(g, role, bySet, W) {
    let cur = bisEval(g, role), changed = false;
    for (const [id, pieces] of Object.entries(bySet)) {
      const inSet = (gear) => Object.keys(gear).filter((s) => gear[s] && String(gear[s].set) === id);
      const change = (p) => (HELD.includes(p.s) ? bisEval(p.gear, role).v - cur.v : linear(p.it, W.v) - (g[p.s] ? linear(g[p.s], W.v) : 0));
      const trials = pieces.filter(({ s }) => !(g[s] && String(g[s].set) === id))
        .map((p) => ({ ...p, gear: placed(g, p.s, p.it) })).filter((p) => p.gear)
        .map((p) => ({ ...p, d: change(p) }))
        .sort((a, b) => b.d - a.d);
      const bonuses = KP.items.sets[id].bonuses;
      for (const b of bonuses) {
        const have = inSet(g).length;
        if (!(b.auras && b.auras.length) || have >= b.pieces) continue;
        const auras = bonuses.filter((o) => o.pieces > have && o.pieces <= b.pieces).flatMap((o) => o.auras || []);
        const gain = bisEval({ ...g, probe: { name: "", effects: [{ auras }] } }, role).v - cur.v;
        let next = { ...g }, cost = 0;
        const taken = new Set(inSet(g).map((s) => g[s].id));
        for (const { it, s, d } of trials) {
          if (inSet(next).length >= b.pieces) break;
          if (taken.has(it.id) || (next[s] && String(next[s].set) === id)) continue;
          const tried = placed(next, s, it);
          if (tried) { next = tried; taken.add(it.id); cost -= d; }
        }
        if (inSet(next).length < b.pieces || gain * 1.25 <= cost) continue;
        const r = bisEval(next, role);
        if (better(r, cur)) { Object.assign(g, next); cur = r; changed = true; }
      }
    }
    return changed;
  }

  function rankAlternatives(g, role, lists, offFor, W, n) {
    const out = {};
    for (const s of [...BIS_SLOTS, "mainHand", "offHand"]) {
      const pick = g[s];
      if (!pick) continue;
      const rest = { ...g, [s]: null };
      const empty = bisEval(rest, role), chosen = bisEval(g, role);
      const byV = chosen.v - empty.v > 1e-9 * Math.max(1, Math.abs(empty.v));
      const share = (r) => (byV ? (r.v - empty.v) / (chosen.v - empty.v)
        : chosen.e > empty.e ? (r.e - empty.e) / (chosen.e - empty.e) : 0);
      const pool = s === "offHand" ? offFor(g.mainHand)
        : s === "mainHand" ? lists.mainHand.filter((it) => (it.inv === 17) === (pick.inv === 17)) : lists[s];
      const others = shortlist(pool, W, 12, s === "ranged" || s === "mainHand" || s === "offHand")
        .filter((it) => it.id !== pick.id && !clashes(g, s, it))
        .map((it) => ({ id: it.id, pct: Math.round(Math.min(1, share(bisEval({ ...rest, [s]: it }, role))) * 100) }))
        .filter((a) => a.pct > 0)
        .sort((a, b) => b.pct - a.pct);
      out[s] = [{ id: pick.id, pct: 100 }, ...others.slice(0, n - 1)];
    }
    return out;
  }

  function equipBis() {
    if (!items) return;
    const t0 = performance.now();
    const before = bisEval(Object.fromEntries(equipped().map((w) => [w.slot, w.item])), bisRole());
    const { g, role } = computeBis();
    for (const s of SLOTS) { if (g[s.key]) gear[s.key] = g[s.key].id; else delete gear[s.key]; }
    const after = bisEval(g, role);
    const n = Object.values(g).filter(Boolean).length;
    const unit = role === "heal" ? "healing per second" : "damage per second";
    const shown = (r) => (role === "tank" ? null : r.v);
    const buffsOn = Object.values(state.buffs || {}).some(Boolean);
    const floors = role === "tank" ? KP.calc.tankFloors(app.ctx()) : null;
    bisNote = { role, n, ms: performance.now() - t0, before: shown(before), after: shown(after), unit, buffsOn, preRaid: bisPreRaid, floors };
    app.changed();
  }

  function roleSelect(label, then) {
    const tok = state.cls.token;
    const sel = el("select");
    sel.setAttribute("aria-label", label);
    const opts = [["auto", `Auto (${ROLE_NAMES[autoRole()]})`], ["dps", "Damage"]];
    if (CAN_HEAL.includes(tok)) opts.push(["heal", "Healing"]);
    if (CAN_TANK.includes(tok)) opts.push(["tank", "Tanking"]);
    for (const [v, text] of opts) { const o = el("option", null, text); o.value = v; sel.append(o); }
    sel.value = opts.some(([v]) => v === bisFor) ? bisFor : "auto";
    sel.addEventListener("change", () => { bisFor = sel.value; if (then) then(); });
    return sel;
  }

  function renderTools() {
    const box = $("gearTools");
    if (!box) return;
    box.textContent = "";
    const tok = state.cls.token;
    const btn = el("button", "btn primary", `Equip BiS for level ${state.level}`);
    btn.type = "button";
    btn.disabled = !items;
    btn.title = "Puts the best item you can use at this level in every slot, by the planner's own numbers. Takes a moment.";
    btn.addEventListener("click", () => {
      btn.disabled = true;
      btn.textContent = "Working…";
      setTimeout(() => {
        try { equipBis(); } catch (e) { console.error(e); app.toast("Couldn't work out the BiS gear (see the browser console)."); render(); }
      }, 30);
    });
    const lab = el("label", "pfield");
    lab.append(el("span", null, "for"), roleSelect("What BiS is best at"));
    const pre = el("label", "pfield");
    pre.title = `Only items of item level ${PRE_RAID_ILVL} and under: dungeons, quests, crafting and reputation, before raid loot. ` +
      "The game's files don't say where an item drops, so item level stands in for it; Zul'Gurub's and Ahn'Qiraj's reputation " +
      "rewards and Zul'Gurub's necklaces are left out too. Dungeon Set 2's upgraded pieces (item level 65 and 66) and three level " +
      "65 items Forever added (Howler's Furs, Cutthroat's Signet, Adaptive Combat Assistant) count as pre-raid.";
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = bisPreRaid;
    tick.addEventListener("change", () => { bisPreRaid = tick.checked; });
    pre.append(tick, el("span", null, "Pre-raid only"));
    const clear = el("button", "btn", "Empty all slots");
    clear.type = "button";
    clear.disabled = !SLOTS.some((s) => gear[s.key]);
    clear.addEventListener("click", () => {
      if (!confirm("Take off every item?")) return;
      for (const s of SLOTS) delete gear[s.key];
      bisNote = null;
      app.changed();
    });
    box.append(btn, lab, pre, clear);
    if (tok === "DRUID" && $("mcpBox")) {
      const go = el("button", "btn", "Manual Crowd Pummeler check ↓");
      go.type = "button";
      go.title = "When does another weapon beat the MCP? With your gear now and level by level.";
      go.addEventListener("click", () => { if (app.openMcp) app.openMcp(); });
      box.append(go);
    }
    if (bisNote) {
      const b = bisNote;
      const fmt1 = (v) => (Math.round(v * 10) / 10).toLocaleString("en-US");
      box.append(el("p", "muted small gear-bis-note",
        `Equipped the best ${b.n} items for ${ROLE_NAMES[b.role].toLowerCase()} (${fmt1(b.ms / 1000)} sec)` +
        (b.after != null ? `: ${fmt1(b.after)} ${b.unit}` + (b.before != null && Math.abs(b.after - b.before) > 0.05 ? ` (was ${fmt1(b.before)})` : "") : "") +
        (b.preRaid ? `, pre-raid (item level ${PRE_RAID_ILVL} and under, and Dungeon Set 2)` : "") +
        (b.floors ? `, reaching ${b.floors.hit}% hit and ${b.floors.expertise}% expertise first` : "") + (b.buffsOn ? ". Your target, buffs and talents count." : ". Your target and talents count, with no group buffs (just you): " +
          "mana weighs more alone, so for raid gear switch the buffs on in the panel first.") + " Dungeon and raid loot with no level requirement counts from 5 levels below its " +
        "item level. Left out: profession items (Engineering…), weapons whose damage isn't confirmed, other classes' tier sets " +
        "and the other faction's gear; " +
        "\"chance on hit\" procs aren't in the math, and a \"Use:\" buff counts at its average over the fight (used whenever " +
        "it's ready, like the racials). Every item is still in the picker."));
    }
  }

  app.gearKit = { PRE_RAID_ILVL, items: () => items, slotByKey, whyNot, bisOk, bisEval, bisWeights, shortlist, bestFor, better, computeBis, withCtx,
    withFightOf, equipped, bisRole, roleSelect,
    wear(mh, oh) {
      gear.mainHand = mh.id;
      if (oh) gear.offHand = oh.id; else delete gear.offHand;
      app.changed();
    } };

  app.worn = equipped;

  function renderSheet() {
    const box = $("sheet");
    box.textContent = "";
    if (!items) { box.append(el("p", "muted", "Loading items…")); return; }
    if (!KP.calc || !app.ctx) return;
    const cls = state.cls;
    const R = KP.calc.compute(app.ctx());
    const S = R.S, tal = S.tal, g = (k) => S.gear[k] || 0;
    const worn = equipped();

    const note = el("div", "sheet-note");
    note.append(el("strong", null, "Base stats: "),
      S.estimated.length
        ? "the game files don't include a character's own stats, so the planner uses estimates from Classic for your race, " +
          "class and level (shown in grey in the base stats box below). Type your real ones there once you can log in."
        : "as you entered them below, plus everything your gear and talents add.");
    box.append(note);

    const section = (title, rows) => {
      const s = el("div", "sheet-sec");
      s.append(el("h3", null, title));
      const dl = el("dl");
      for (const [label, value, hint] of rows) {
        if (value == null) continue;
        const dt = el("dt", null, label);
        const dd = el("dd", null, String(typeof value === "number" ? Math.round(value) : value));
        if (hint) dd.title = hint;
        dl.append(dt, dd);
      }
      s.append(dl);
      box.append(s);
    };
    const n = (v, d = 0) => (Math.round(v * 10 ** d) / 10 ** d).toString();
    const wline = (it) => it ? `${it.weapon.min}-${it.weapon.max} (${it.weapon.speed.toFixed(2)})` : null;

    section("Attributes", ["strength", "agility", "stamina", "intellect", "spirit"].map((k) => [
      STAT_TEXT[k], Math.round(S.attr[k]) + (tal.statPct[k] ? ` (+${tal.statPct[k]}% talents, racials)` : ""),
    ]));
    section("Melee", [
      ["Attack power", S.ap, `${S.baseAp} from your level (Classic rule), ${cls.apPerStr} per Strength` +
        (cls.apPerAgi ? `, ${cls.apPerAgi} per Agility` : "") + ", plus gear"],
      ["Hit chance", n(S.hit, 2) + "%"],
      ["Crit chance", n(S.crit, 2) + "%", "From ratings and talents. Crit from Agility isn't included yet."],
      ["Main hand", wline(S.mh)],
      ["Off hand", wline(S.oh)],
    ]);
    if (S.rg) section("Ranged", [["Ranged attack power", S.rap], ["Weapon", wline(S.rg)]]);
    if (cls.power === 0 || S.sp || S.healing) {
      const schools = Object.entries(S.school).filter(([, v]) => v)
        .map(([k, v]) => [`${k[0].toUpperCase() + k.slice(1)} damage`, S.sp + v]);
      section("Spells", [
        ["Spell damage", S.sp], ["Healing", S.healing], ...schools,
        ["Spell hit", n(S.spellHit, 2) + "%"],
        ["Spell crit", n(S.spellCrit, 2) + "%", "From ratings and talents. Crit from Intellect isn't included yet."],
        ["Mana per 5 sec", S.mp5 || null],
      ]);
    }
    section("Defense", [
      ["Armor", S.armor, "Item armor (with talents) + bonus armor + 2 per Agility"],
      ["Defense", "+" + n(S.defense)],
      ["Dodge", "+" + n(S.dodge, 2) + "%"],
      ["Parry", ["MAGE", "PRIEST", "WARLOCK"].includes(cls.token) ? null : "+" + n(S.parry, 2) + "%"],
      ["Block", S.shield ? "+" + n(S.block, 2) + "%" : null],
      ["Block value", S.blockValue || null],
    ]);
    section("Health and mana", [
      ["Health", S.health, "Base health for your class and level, plus 1 per Stamina for the first 20, then 10 per Stamina."],
      ["Mana", S.mana || null, "Base mana plus 1 per Intellect for the first 20, then 15 per Intellect."],
    ]);
    const res = ["fire", "frost", "nature", "shadow", "arcane"].filter((r) => g(r + "Resist"));
    if (res.length) section("Resistances", res.map((r) => [r[0].toUpperCase() + r.slice(1), g(r + "Resist")]));

    if (tal.racials.length) {
      const s = el("div", "sheet-sec");
      s.append(el("h3", null, `Racials (${app.ctx().race})`));
      const ul = el("ul", "plain");
      for (const r of tal.racials) {
        const li = el("li", r.off ? "muted" : null);
        li.append(el("strong", null, r.name + ": "), r.text);
        li.title = r.desc || "";
        ul.append(li);
      }
      s.append(ul);
      box.append(s);
    }

    if (tal.lines.length) {
      const s = el("div", "sheet-sec");
      s.append(el("h3", null, "Talents counted"));
      const ul = el("ul", "plain");
      for (const l of tal.lines) {
        const li = el("li", l.off ? "muted" : null);
        li.append(el("strong", null, l.name + ": "), l.text);
        ul.append(li);
      }
      s.append(ul);
      box.append(s);
    }

    const sets = {};
    for (const w of worn) if (w.item.set) sets[w.item.set] = (sets[w.item.set] || 0) + 1;
    const effects = worn.flatMap((w) => (w.item.effects || []).filter((e) => e.text).map((e) => ({ ...e, from: w.item.name })));
    if (Object.keys(sets).length || effects.length) {
      const s = el("div", "sheet-sec");
      s.append(el("h3", null, "Set bonuses and item effects"));
      s.append(el("p", "muted small", "Listed for reference; these aren't added to the numbers above yet."));
      const ul = el("ul", "plain");
      for (const [id, count] of Object.entries(sets)) {
        const set = KP.items.sets[id];
        if (!set) continue;
        for (const b of set.bonuses) {
          const li = el("li", count >= b.pieces ? "green" : "muted");
          li.append(el("strong", null, `${set.name} (${b.pieces}): `), b.text || "?");
          ul.append(li);
        }
      }
      for (const e of effects) {
        const li = el("li", "green");
        li.append(el("strong", null, `${e.from}: `), `${TRIGGER[e.trigger] || "Equip"}: ${e.text}`);
        ul.append(li);
      }
      s.append(ul);
      box.append(s);
    }
  }

  function setView(v, push) {
    view = v;
    $("talentsView").hidden = v !== "talents";
    $("gearView").hidden = v !== "gear";
    $("statsView").hidden = v !== "stats";
    $("priorityView").hidden = v !== "priority";
    $("abilitiesView").hidden = v !== "abilities";
    $("buildsView").hidden = v !== "builds";
    $("tabTalents").setAttribute("aria-selected", v === "talents");
    $("tabGear").setAttribute("aria-selected", v === "gear");
    $("tabStats").setAttribute("aria-selected", v === "stats");
    $("tabPriority").setAttribute("aria-selected", v === "priority");
    $("tabAbilities").setAttribute("aria-selected", v === "abilities");
    $("tabBuilds").setAttribute("aria-selected", v === "builds");
    $("tooltip").hidden = true;
    if (v !== "talents" && v !== "builds") loadItems(render);
    if (app.renderStats) app.renderStats();
    if (app.renderPriority) app.renderPriority();
    if (app.renderAbilities) app.renderAbilities();
    if (app.renderBuilds) app.renderBuilds();
    if (push) app.changed();
  }

  function render() {
    if (view !== "gear") return;
    renderTools();
    renderSlots();
    renderSheet();
    if (app.renderMcp) app.renderMcp();
  }

  $("tabTalents").addEventListener("click", () => setView("talents", true));
  $("tabGear").addEventListener("click", () => setView("gear", true));
  $("tabStats").addEventListener("click", () => setView("stats", true));
  $("tabPriority").addEventListener("click", () => setView("priority", true));
  $("tabAbilities").addEventListener("click", () => setView("abilities", true));
  $("tabBuilds").addEventListener("click", () => setView("builds", true));
  app.setView = setView;
  app.view = () => view;
  $("pickerClose").addEventListener("click", () => $("picker").close());
  $("pickerSearch").addEventListener("input", renderPicker);
  $("pickerSortBy").addEventListener("change", renderPicker);
  $("pickerRemove").addEventListener("click", () => {
    delete gear[pickSlot];
    $("picker").close();
    app.changed();
  });
  $("picker").addEventListener("click", (e) => { if (e.target === $("picker")) $("picker").close(); });
  $("picker").addEventListener("close", () => { $("tooltip").hidden = true; });

  app.hooks.push(render);
  addEventListener("hashchange", () => { const h = readHash(); setView(h.view, false); render(); });

  const start = readHash();
  setView(start.view, false);
  if (start.hasGear) loadItems(render);
})();
