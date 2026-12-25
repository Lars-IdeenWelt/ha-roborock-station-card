// Rendert die Karte mit Beispieldaten (kein echtes Gerät)
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const mdi = require(process.argv[2]);
const src = fs.readFileSync(path.join(__dirname, "../roborock-station-card.js"), "utf8");
const icons = {}; for (const m of src.matchAll(/mdi:([a-z-]+)/g)) { const k = "mdi" + m[1].split("-").map(x => x[0].toUpperCase() + x.slice(1)).join(""); if (!mdi[k]) console.log("Icon fehlt:", m[1]); icons["mdi:" + m[1]] = mdi[k]; }
const png = (n) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, n)).toString("base64");
const DE = { vac_and_mop: "Saugen und Wischen", vacuum: "Nur saugen", mop: "Nur wischen", balanced: "Ausgewogen", turbo: "Turbo", max: "Max", quiet: "Leise", medium: "Mittel", low: "Niedrig", high: "Hoch", standard: "Standard", deep: "Gründlich", fast: "Schnell", waste_water_tank_full: "Schmutzwassertank voll", living: "Wohnzimmer" };
const base = { v: "docked", status: "charging_complete", bat: 100, job: "off", dry: "off" };
const shots = [
  ["1-reinigt", { v: "cleaning", status: "segment_cleaning", bat: 74, job: "on", clean: 1 }, "clean", 0],
  ["2-raeume-dunkel", {}, "clean", 1, [16, 18, 20]],
  ["6-raeume-hell", {}, "clean", 0, []],
  ["3-station-trocknet", { dry: "on" }, "dock", 0],
  ["4-pflege-dunkel", {}, "care", 1],
  ["5-stoerung", { err: "waste_water_tank_full", full: "on", bat: 88, status: "charging" }, "dock", 0],
];
(async () => {
  const b = await chromium.launch(); let fail = 0;
  const run = async (list, file, w, scale) => {
    const p = await b.newPage({ viewport: { width: w, height: 100 }, deviceScaleFactor: scale });
    p.on("pageerror", e => { fail++; console.log("FEHLER", e.message); }); p.on("console", m => m.type() === "error" && console.log(m.text()));
    await p.setContent(`<style>body{margin:0;font-family:Roboto,"Noto Sans","DejaVu Sans",sans-serif;display:flex;align-items:stretch}
    .w{padding:20px;width:${list.length > 1 ? 440 : w}px;box-sizing:border-box;background:#f2f4f5}.d{background:#111315;--primary-text-color:#e6e8ea;--secondary-text-color:#a4abb1;--card-background-color:#1d2023;--primary-color:#22a7d0}
    ha-card{}</style>`);
    await p.evaluate(({ icons }) => {
      customElements.define("ha-icon", class extends HTMLElement { connectedCallback() { this.innerHTML = `<svg viewBox="0 0 24 24" style="width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px);fill:currentColor"><path d="${icons[this.getAttribute("icon")]}"/></svg>`; } });
      customElements.define("ha-card", class extends HTMLElement { connectedCallback() { this.style.cssText = "display:block;background:var(--card-background-color,#fff);border-radius:12px;border:1px solid color-mix(in srgb,var(--primary-text-color,#222) 12%,transparent)"; } });
    }, { icons });
    await p.addScriptTag({ content: src });
    const calls = await p.evaluate(async ({ list, base, DE, maps }) => {
      window.calls = [];
      for (const [, over, tab, dark, sel = []] of list) {
        const o = { ...base, ...over }, V = "vacuum.qrevo_s_pro", states = {}, entities = {};
        const add = (id, tk, state, attributes = {}, dev = "bot") => { states[id] = { entity_id: id, state: String(state), attributes }; entities[id] = { entity_id: id, translation_key: tk, device_id: dev, platform: "roborock" }; };
        add(V, "roborock", o.v, { friendly_name: "Qrevo S Pro", fan_speed: "balanced", fan_speed_list: ["quiet", "balanced", "turbo", "max"] });
        add("sensor.b", undefined, o.bat, { device_class: "battery", unit_of_measurement: "%" }); add("sensor.st", "status", o.status);
        add("binary_sensor.ic", "in_cleaning", o.job); add("binary_sensor.md", "mop_drying_status", o.dry, {}, "dock");
        if (o.dry === "on") add("sensor.mr", "mop_drying_remaining_time", 2.4, { unit_of_measurement: "h" }, "dock");
        add("binary_sensor.ce", "clean_box_empty", "off", {}, "dock"); add("binary_sensor.df", "dirty_box_full", o.full || "off", {}, "dock");
        add("sensor.de", "dock_error", o.err || "ok", {}, "dock"); add("sensor.ve", "vacuum_error", "none");
        if (o.clean) { add("sensor.cr", "current_room", "living"); add("sensor.cp", "clean_percent", 58, { unit_of_measurement: "%" }); }
        add("sensor.ca", "cleaning_area", 31, { unit_of_measurement: "m²" }); add("sensor.ct", "cleaning_time", 34, { unit_of_measurement: "min" });
        add("select.cm", "cleaning_mode", "vac_and_mop", { options: ["vac_and_mop", "vacuum", "mop"] });
        add("select.mi", "mop_intensity", "medium", { options: ["low", "medium", "high"] }); add("select.mm", "mop_mode", "standard", { options: ["fast", "standard", "deep"] });
        add("select.map", "selected_map", "Wohnung"); add("image.m", undefined, "x", { friendly_name: "Qrevo S Pro Wohnung", entity_picture: maps[o.clean ? 1 : 0] });
        [["main_brush_time_left", 212], ["side_brush_time_left", 118], ["filter_time_left", 12], ["sensor_time_left", 19]].forEach(([k, h]) => add("sensor." + k, k, h, { unit_of_measurement: "h" }));
        [["cleaning_brush_time_left", 241], ["strainer_time_left", 96]].forEach(([k, h]) => add("sensor." + k, k, h, { unit_of_measurement: "h" }, "dock"));
        add("sensor.tc", "total_cleaning_count", 148); add("sensor.ta", "total_cleaning_area", "6.214", { unit_of_measurement: "m²" });
        const hass = { themes: { darkMode: !!dark }, states, entities, devices: { bot: { id: "bot" }, dock: { id: "dock", via_device_id: "bot" } },
          formatEntityState: (s, x) => { const v = x ?? s.state; return (DE[v] || v) + (s.attributes.unit_of_measurement ? " " + s.attributes.unit_of_measurement : ""); },
          formatEntityAttributeValue: (s, a, v) => DE[v] || v,
          callService: async (d, s, data, target) => { calls.push([d, s, data, target]); return s === "get_maps" ? { response: { [V]: { maps: [{ flag: 0, name: "Wohnung", rooms: { 16: "Schlafzimmer", 17: "Bad", 18: "Küche", 19: "Flur", 20: "Wohnzimmer", 21: "Büro" } }] } } } : {}; } };
        const w = document.createElement("div"); w.className = "w" + (dark ? " d" : ""); document.body.append(w);
        const c = document.createElement("roborock-station-card"); c.setConfig({ entity: V }); w.append(c); c.hass = hass;
        await new Promise(r => setTimeout(r, 400));
        c.shadowRoot.querySelector(`[data-tab=${tab}]`).click(); sel.forEach(i => c.shadowRoot.querySelector(`[data-room="${i}"]`).click());
        window.last = c;
      }
    }, { list, base, DE, maps: [png("karte-0.png"), png("karte-1.png")] });
    await p.waitForTimeout(900);
    if (file) await p.screenshot({ path: path.join(__dirname, "../bilder", file), fullPage: true });
    return p;
  };
  await run([shots[2], shots[1]], "raeume-antippen.png", 880, 2);
  await run([shots[0]], "reinigt.png", 440, 2);
  await run(shots.slice(3, 5), "station-und-pflege.png", 880, 2);
  await run([shots[5]], "stoerung.png", 440, 2);
  const n = await run([shots[1]], null, 320, 1);
  console.log("Überlauf bei 320px:", await n.evaluate(() => { const c = last.shadowRoot.querySelector("ha-card"); return c.scrollWidth > c.clientWidth || document.documentElement.scrollWidth > 320; }));
  // Echte Mausklicks auf die Karte: Rasterpunkte je Raum gegen die Parserdaten prüfen
  const soll = JSON.parse(fs.readFileSync(path.join(__dirname, "karte.json")));
  for (const [w, shot] of [[320, shots[2]], [440, shots[2]]]) {
    const t = await run([shot], null, w, 1); await t.setViewportSize({ width: w, height: 900 }); let ok = 0, bad = 0;
    for (const [id, x, y] of soll) {
      const at = await t.evaluate(([x, y]) => { const p = last._plan, b = last.shadowRoot.querySelector(".plan").getBoundingClientRect(); last._sel.clear(); last._update(); return [b.left + (x + .5 - p.x0) / p.cw * b.width, b.top + (y + .5 - p.y0) / p.ch * b.height]; }, [x, y]);
      await t.mouse.click(...at);
      const got = await t.evaluate(() => [...last._sel]); got.length === 1 && got[0] === id ? ok++ : (bad++, console.log("falsch", id, x, y, got));
    }
    console.log(`Klicktest ${w}px: ${ok} richtig, ${bad} falsch`);
  }
  // Zwei Räume mit gleicher Farbe (18 und 28) dürfen nicht geraten werden
  console.log("Gleiche Farbe:", JSON.stringify(await n.evaluate(async () => { const c = last; c._maps = [{ name: "Wohnung", rooms: { 16: "Schlafzimmer", 18: "Küche", 28: "Lager" } }]; c._sel.clear(); c._update(); await new Promise(r => setTimeout(r, 300)); const r = [[...c._plan.spots.keys()], [...c.shadowRoot.querySelectorAll(".room")].map(x => x.textContent.trim())]; c._maps = [{ name: "Wohnung", rooms: { 16: "a", 18: "b", 20: "c" } }]; c._update(); await new Promise(r => setTimeout(r, 300)); [16,18,20].forEach(i => c._toggle(i)); return r; })));
  // Bedienung prüfen
  await n.evaluate(async () => { const q = s => last.shadowRoot.querySelector(s), t = () => new Promise(r => setTimeout(r, 20));
    q("[data-act=repeat]").click(); q("[data-act=rooms]").click(); await t(); q("[data-act=start]").click(); q("[data-act=locate]").click();
    q("[data-act=empty]").click(); q("[data-act=wash]").click(); q("[data-act=dry]").click();
    for (const [k, v] of [["fan", "max"], ["select.mop_intensity", "high"]]) { const e = q(`[data-set="${k}"]`); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); } await t(); });
  for (const c of await n.evaluate(() => calls)) console.log(JSON.stringify(c));
  console.log("Seitenfehler:", fail); await b.close();
})();
