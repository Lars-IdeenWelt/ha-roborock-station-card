/* Roborock Station Card – Dashboard-Karte für Home Assistant (offizielle Roborock-Integration) */
const VERSION = "1.1.0";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const BAD = ["unavailable", "unknown", "", undefined, null];

const STATUS = {
  starting: "Startet", idle: "Bereit", charging: "Lädt", charging_complete: "Voll geladen",
  cleaning: "Reinigt", segment_cleaning: "Reinigt Räume", zoned_cleaning: "Reinigt Zone",
  spot_cleaning: "Punktreinigung", returning_home: "Fährt zur Station", docking: "Dockt an",
  paused: "Pausiert", washing_the_mop: "Wäscht die Mopps", going_to_wash_the_mop: "Fährt zur Moppwäsche",
  emptying_the_bin: "Leert den Staubbehälter", error: "Fehler", device_offline: "Offline",
  charging_problem: "Ladeproblem", updating: "Aktualisiert", mapping: "Erstellt Karte",
  docked: "In der Station", returning: "Fährt zur Station", unavailable: "Nicht erreichbar",
  air_drying_stopping: "Beendet Trocknung", charger_disconnected: "Nicht in der Station",
  going_to_target: "Fährt zum Ziel", sleeping: "Schläft", locked: "Gesperrt",
};

// Nennlaufzeiten in Stunden, daraus wird der Balken berechnet
const CARE = [
  ["main_brush_time_left", "Hauptbürste", "mdi:broom", 300],
  ["side_brush_time_left", "Seitenbürste", "mdi:fan", 200],
  ["filter_time_left", "Filter", "mdi:air-filter", 150],
  ["sensor_time_left", "Sensoren", "mdi:eye-outline", 30],
  ["cleaning_brush_time_left", "Bürste der Station", "mdi:brush", 300],
  ["strainer_time_left", "Sieb der Station", "mdi:filter-outline", 150],
];

const ROOM_ICONS = [
  [/küche|kitchen/i, "mdi:silverware-fork-knife"], [/wohn|living/i, "mdi:sofa"],
  [/schlaf|bedroom/i, "mdi:bed"], [/bad|wc|bath|toilet/i, "mdi:shower"],
  [/flur|diele|hall|corridor/i, "mdi:coat-rack"], [/büro|arbeit|office|study/i, "mdi:desk"],
  [/kind|child|kid/i, "mdi:teddy-bear"], [/ess|dining/i, "mdi:table-chair"],
  [/balkon|terrasse/i, "mdi:balcony"],
];

// Feste Raumfarben des Roborock-Kartenparsers: Index 0 = Raum-ID 1 … Index 31 = Raum-ID 32
const PALETTE = [[240,178,122],[133,193,233],[217,136,128],[52,152,219],[205,97,85],[243,156,18],[88,214,141],[245,176,65],
  [252,212,81],[72,201,176],[84,153,199],[133,193,233],[245,176,65],[82,190,128],[72,201,176],[165,105,189]];
const roomColor = (id) => PALETTE[(((id - 1) % 16) + 16) % 16];
const near = (d, i, c) => Math.abs(d[i] - c[0]) < 5 && Math.abs(d[i + 1] - c[1]) < 5 && Math.abs(d[i + 2] - c[2]) < 5;
// Wände, unbekannte Fläche, Scan und Hintergrund: hier wird kein Raum ergänzt
const SOLID = [[100,196,254],[93,109,126],[32,115,185],[223,223,223],[19,87,148]];
const OUTSIDE = [19,87,148];

/* Liest aus dem Kartenbild, welches Pixel zu welchem Raum gehört.
   Ergebnis: Raster mit Raum-ID je Zelle, Ausschnitt und Beschriftungspunkt je Raum. */
function analyseMap(img, ids) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(img, 0, 0);
  const px = cx.getImageData(0, 0, W, H).data;
  const step = Math.max(1, W % 4 || H % 4 ? 2 : 4), w = Math.floor(W / step), h = Math.floor(H / step);
  const byColor = new Map();
  for (const id of ids) { const k = roomColor(id).join(); byColor.set(k, [...(byColor.get(k) || []), id]); }
  // Gleiche Farbe für mehrere Räume: nicht raten, diese Räume bleiben Knöpfe unter der Karte
  const colors = [...byColor].map(([k, l]) => [k.split(",").map(Number), l.length === 1 ? l[0] : -1]);
  let grid = new Int16Array(w * h);
  const open = [];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y * step + (step >> 1)) * W + x * step + (step >> 1)) * 4;
    if (px[i + 3] < 40 || near(px, i, OUTSIDE)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    const hit = colors.find(([c]) => near(px, i, c));
    if (hit) grid[y * w + x] = hit[1];
    else if (!SOLID.some((c) => near(px, i, c))) open.push(y * w + x);
  }
  if (x1 < 0) return null;
  // Fahrweg, Roboter und Teppichmuster überdecken Räume: Lücken aus den Nachbarzellen füllen
  let todo = open;
  for (let n = 0; n < 9 && todo.length; n++) {
    const set = [], rest = [];
    for (const c of todo) {
      const x = c % w;
      const v = (x && grid[c - 1]) || (x < w - 1 && grid[c + 1]) || grid[c - w] || grid[c + w];
      v ? set.push([c, v]) : rest.push(c);
    }
    if (!set.length) break;
    for (const [c, v] of set) grid[c] = v;
    todo = rest;
  }
  // Freie Strecke in alle vier Richtungen; kleine Störungen (bis 2 Zellen) werden überbrückt
  const reach = (start, d, len) => {
    const out = new Uint16Array(w * h);
    for (const s of start) {
      let run = 0, gap = 0, id = 0;
      for (let n = 0, c = s; n < len; n++, c += d) {
        const g = grid[c];
        if (g > 0 && g === id) { run += gap + 1; gap = 0; }
        else if (g > 0) { id = g; run = 1; gap = 0; }
        else if (id && ++gap > 2) { id = 0; run = 0; gap = 0; }
        if (g > 0) out[c] = run;
      }
    }
    return out;
  };
  const rowsL = Array.from({ length: h }, (_, y) => y * w), cols = Array.from({ length: w }, (_, x) => x);
  const L = reach(rowsL, 1, w), R = reach(rowsL.map((c) => c + w - 1), -1, w);
  const T = reach(cols, w, h), B = reach(cols.map((x) => x + (h - 1) * w), -w, h);
  const spots = new Map();
  for (let c = 0; c < grid.length; c++) {
    const id = grid[c];
    if (id <= 0) continue;
    const half = Math.min(L[c], R[c]), v = Math.min(T[c], B[c]), score = Math.min(half / 2.5, v) + Math.min(half, v) / 1000;
    const o = spots.get(id) || { score: -1, n: 0 };
    o.n++;
    if (score > o.score) Object.assign(o, { score, x: c % w, y: Math.floor(c / w), half });
    spots.set(id, o);
  }
  for (const [id, o] of spots) if (o.n < 12) spots.delete(id);
  x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(w - 1, x1 + 2); y1 = Math.min(h - 1, y1 + 2);
  return { src: cv, step, w, h, grid, spots, x0, y0, cw: x1 - x0 + 1, ch: y1 - y0 + 1 };
}

const CSS = `
:host{display:block;--a:var(--rsc-accent,var(--primary-color,#009ac7));--a-strong:color-mix(in srgb,var(--a) 78%,#000);
 --warn:var(--warning-color,#e08a00);--err:var(--error-color,#db4437);
 --t1:var(--primary-text-color,#1c1c1c);--t2:var(--secondary-text-color,#5e5e5e);
 --soft:color-mix(in srgb,var(--t1) 6%,transparent);--line:color-mix(in srgb,var(--t1) 13%,transparent)}
ha-card{overflow:hidden;color:var(--t1);container-type:inline-size}
*{box-sizing:border-box}
button,select{font:inherit;color:inherit}
button{border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
button:disabled{opacity:.45;cursor:default}
:focus-visible{outline:2px solid var(--a);outline-offset:2px}
ha-icon{--mdc-icon-size:20px;display:inline-flex}
.head{display:flex;align-items:center;gap:16px;padding:18px 18px 14px}
.bot{width:84px;height:84px;flex:none;padding:0;border-radius:50%}
.bot svg{width:100%;height:100%;display:block;overflow:visible}
.ttl{min-width:0;flex:1}
.name{font-size:14px;color:var(--t2)}
.state{font-size:23px;line-height:1.2;font-weight:600;letter-spacing:-.01em;margin:1px 0 4px;overflow-wrap:anywhere}
.sub{font-size:14px;color:var(--t2);font-variant-numeric:tabular-nums}
.alert{display:flex;gap:10px;align-items:center;margin:0 18px 14px;padding:10px 12px;border-radius:10px;font-size:14px;
 background:color-mix(in srgb,var(--err) 14%,transparent)}
.alert ha-icon{color:var(--err);flex:none}
.tabs{display:flex;margin:0 18px;border-bottom:1px solid var(--line)}
.tabs button{flex:1;min-height:44px;font-size:15px;color:var(--t2);border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs [aria-selected=true]{color:var(--t1);font-weight:600;border-color:var(--a)}
.body{padding:14px 18px 4px}
.map{display:block;width:100%;padding:8px;border-radius:12px;background:var(--soft)}
.plan{position:relative;margin:0 auto;-webkit-tap-highlight-color:transparent}
.plan.on{cursor:pointer}
.plan canvas{position:absolute;inset:0;width:100%;height:100%}
.tag{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;gap:4px;height:26px;padding:0 9px;border-radius:13px;
 background:rgba(255,255,255,.86);color:#1b1f23;font-size:14px;font-weight:500;line-height:1;white-space:nowrap}
.tag ha-icon{--mdc-icon-size:16px}
.tag.ico{padding:0;width:26px;justify-content:center}
.tag[aria-pressed=true]{background:var(--a-strong);color:#fff}
.tag:disabled{opacity:1;pointer-events:none}
.cap{display:flex;align-items:center;gap:8px;min-height:36px;margin:10px 0 0;font-size:14px;color:var(--t2)}
.cap span{flex:1;min-width:0}
.cap .rep{flex:none;min-height:36px}
.cap .has{color:var(--t1)}
.map img{display:block;width:100%;height:250px;object-fit:contain}
.empty{padding:28px 12px;text-align:center;color:var(--t2);font-size:14px;background:var(--soft);border-radius:12px}
.bar{height:6px;border-radius:3px;background:var(--line);overflow:hidden}
.bar i{display:block;height:100%;border-radius:3px;background:var(--a);transition:width .6s}
.prog{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:14px;font-variant-numeric:tabular-nums}
.prog .bar{flex:1}
.rep{min-height:32px;padding:0 10px;border-radius:8px;background:var(--soft);color:var(--t1);font-size:14px}
.rooms:not(:empty){margin-top:10px}
.rooms{display:flex;flex-wrap:wrap;gap:8px}
.room{display:flex;align-items:center;gap:7px;min-height:44px;padding:0 14px 0 11px;border-radius:10px;background:var(--soft);font-size:15px}
.room ha-icon{color:var(--t2)}
.room[aria-pressed=true]{background:color-mix(in srgb,var(--a) 20%,transparent);box-shadow:inset 0 0 0 1.5px var(--a)}
.room[aria-pressed=true] ha-icon{color:var(--t1)}
.sets{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-top:14px}
.set{position:relative;padding:8px 12px;border-radius:10px;background:var(--soft);min-width:0}
.set span{display:block;font-size:13px;color:var(--t2)}
.set b{display:block;font-size:15px;font-weight:500;line-height:1.25;overflow-wrap:anywhere;padding-right:18px}
.set ha-icon{position:absolute;right:8px;bottom:9px;--mdc-icon-size:18px;color:var(--t2)}
.set select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.set select option{color:#111;background:#fff}
.set:focus-within{outline:2px solid var(--a)}
.dock{display:flex;justify-content:center;border-radius:12px;background:var(--soft);padding:16px 0 0}
.dock svg{height:220px;display:block}
.rows{margin:8px 0 0;padding:0}
.row{display:flex;align-items:center;gap:12px;width:100%;min-height:46px;padding:6px 0;text-align:left;font-size:15px;border-top:1px solid var(--line)}
.row:first-child{border:0}
.row>ha-icon{color:var(--t2);flex:none}
.row .g{flex:1;min-width:0}
.row .v{color:var(--t2);font-variant-numeric:tabular-nums}
.row .bar{margin-top:7px}
.low .bar i{background:var(--warn)} .low>ha-icon{color:var(--warn)} .low .v{color:var(--t1);font-weight:600}
.bad .v{color:var(--t1);font-weight:600} .bad>ha-icon{color:var(--err)}
.trio{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.trio button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:64px;padding:6px;border-radius:10px;background:var(--soft);font-size:14px}
.acts{display:flex;gap:8px;padding:14px 18px 18px}
.go{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;border-radius:12px;background:var(--a-strong);color:#fff;font-size:16px;font-weight:600}
.sq{width:50px;min-height:50px;border-radius:12px;background:var(--soft);display:grid;place-items:center;padding:0}
@media(hover:hover){.room:hover,.sq:hover,.trio button:hover:not(:disabled),.rep:hover{background-color:color-mix(in srgb,var(--t1) 11%,transparent)}.go:hover:not(:disabled){filter:brightness(1.08)}}
@container (max-width:340px){.bot{width:68px;height:68px}.state{font-size:20px}}
.spin{transform-box:fill-box;transform-origin:center;animation:sp 1.1s linear infinite}
.lidar{transform-box:fill-box;transform-origin:center;animation:sp 2.4s linear infinite}
.air{animation:air 1.8s ease-in-out infinite}.air:nth-child(2){animation-delay:.3s}.air:nth-child(3){animation-delay:.6s}
.drop{animation:drop 1.2s ease-in infinite}.drop:nth-child(2){animation-delay:.4s}.drop:nth-child(3){animation-delay:.8s}
.dust{animation:dust 1s linear infinite}.dust:nth-child(2){animation-delay:.33s}.dust:nth-child(3){animation-delay:.66s}
@keyframes sp{to{transform:rotate(360deg)}}
@keyframes air{0%,100%{opacity:.25;transform:translateY(3px)}50%{opacity:1;transform:translateY(-3px)}}
@keyframes drop{0%{opacity:0;transform:translateY(-6px)}40%{opacity:1}100%{opacity:0;transform:translateY(12px)}}
@keyframes dust{0%{opacity:0;transform:translateY(20px)}40%{opacity:1}100%{opacity:0;transform:translateY(-26px)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

class RoborockStationCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._tab = "clean";
    this._sel = new Set();
    this._repeat = 1;
    this._maps = null;
    this._html = {};
  }

  static getStubConfig(hass) {
    const all = Object.keys(hass?.states || {}).filter((e) => e.startsWith("vacuum."));
    const rr = all.find((e) => hass.entities?.[e]?.platform === "roborock");
    return { entity: rr || all[0] || "vacuum.qrevo_s_pro" };
  }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "vacuum" } } },
        { name: "name", selector: { text: {} } },
        { name: "map", selector: { entity: { domain: ["image", "camera"] } } },
        { name: "accent", selector: { text: {} } },
      ],
      computeLabel: (s) => ({ entity: "Saugroboter", name: "Name", map: "Kartenbild (optional)", accent: "Akzentfarbe, z. B. #0f8b8d (optional)" })[s.name],
    };
  }

  setConfig(config) {
    if (!config?.entity?.startsWith("vacuum.")) throw new Error("Bitte unter 'entity' einen Saugroboter (vacuum.…) angeben.");
    if (this._config?.entity !== config.entity) { this._maps = null; this._sel.clear(); }
    this._config = config;
    if (config.accent) this.style.setProperty("--rsc-accent", config.accent);
    else this.style.removeProperty("--rsc-accent");
    if (!this._root) this._build();
    if (this._hass) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._maps && !this._loading && !this._config.rooms) this._loadRooms();
    this._update();
  }

  getCardSize() { return 11; }
  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  /* ---------- Daten ---------- */

  // Alle Entitäten von Roboter und Station (Station hängt per via_device am Roboter)
  _find() {
    const { entities = {}, devices = {} } = this._hass;
    const dev = entities[this._config.entity]?.device_id;
    const ids = new Set(dev ? [dev] : []);
    for (const d of Object.values(devices)) if (dev && d.via_device_id === dev) ids.add(d.id);
    this._map = {};
    this._images = [];
    for (const e of Object.values(entities)) {
      if (!ids.has(e.device_id)) continue;
      const domain = e.entity_id.split(".")[0];
      if (domain === "image") this._images.push(e.entity_id);
      if (e.translation_key) this._map[`${domain}.${e.translation_key}`] = e.entity_id;
      if (domain === "sensor" && this._hass.states[e.entity_id]?.attributes.device_class === "battery") this._map["sensor.battery"] = e.entity_id;
    }
  }

  _id(key) { return this._config.entities?.[key] || this._map[key]; }
  _st(key) { const s = this._hass.states[this._id(key)]; return s && !BAD.includes(s.state) ? s : undefined; }
  _val(key) { return this._st(key)?.state; }
  _fmt(key) { const s = this._st(key); return s ? this._hass.formatEntityState?.(s) ?? `${s.state} ${s.attributes.unit_of_measurement || ""}`.trim() : ""; }

  _seconds(key) {
    const s = this._st(key), n = Number(s?.state);
    if (!s || !Number.isFinite(n)) return undefined;
    return n * ({ s: 1, min: 60, h: 3600, d: 86400 }[s.attributes.unit_of_measurement] ?? 1);
  }

  async _loadRooms() {
    if (BAD.includes(this._hass.states[this._config.entity]?.state)) return;
    if (this._retryAt && Date.now() < this._retryAt) return;
    this._loading = true;
    const entity = this._config.entity;
    try {
      const r = await this._hass.callService("roborock", "get_maps", {}, { entity_id: entity }, false, true);
      if (entity === this._config.entity) {
        const maps = r?.response?.[entity]?.maps;
        if (maps?.length) this._maps = maps;
        else this._retryAt = Date.now() + 60000;
      }
    } catch (err) {
      this._retryAt = Date.now() + 60000;
      console.warn("roborock-station-card: Räume konnten nicht geladen werden", err);
    }
    this._loading = false;
    this._update();
  }

  _rooms() {
    if (this._config.rooms) return this._config.rooms.map((r) => ({ id: Number(r.id), name: r.name, icon: r.icon }));
    const cur = this._val("select.selected_map");
    const m = this._maps?.find((x) => x.name === cur) || this._maps?.[0];
    return Object.entries(m?.rooms || {}).map(([id, name]) => ({ id: Number(id), name: name || `Raum ${id}` }));
  }

  _mapEntity() {
    if (this._config.map) return this._config.map;
    const cur = this._val("select.selected_map");
    return (cur && this._images.find((i) => (this._hass.states[i]?.attributes.friendly_name || "").endsWith(cur))) || this._images[0];
  }

  _snapshot() {
    const v = this._hass.states[this._config.entity];
    const status = this._val("sensor.status");
    const act = v?.state || "unavailable";
    const offline = BAD.includes(act);
    const paused = act === "paused";
    const job = this._val("binary_sensor.in_cleaning") === "on";
    const drying = this._val("binary_sensor.mop_drying_status") === "on";
    const parked = act === "docked";
    const code = offline ? "unavailable" : status || act;
    const battery = Number(this._val("sensor.battery") ?? v?.attributes.battery_level);
    return {
      v, act, offline, paused, job, drying, parked, code,
      battery: Number.isFinite(battery) ? battery : undefined,
      running: !offline && !paused && (act === "cleaning" || act === "returning" || (job && act !== "error")),
      washing: code === "washing_the_mop", emptying: code === "emptying_the_bin",
      label: drying && parked && !job && !["washing_the_mop", "emptying_the_bin"].includes(code) ? "Trocknet die Mopps"
        : STATUS[code] || (status ? this._fmt("sensor.status") : code),
    };
  }

  /* ---------- Zeichnungen ---------- */

  _robot(s) {
    const b = s.battery ?? 0, c = 2 * Math.PI * 46;
    const col = s.act === "error" ? "var(--err)" : b <= 20 ? "var(--warn)" : "var(--a)";
    const on = s.act === "cleaning";
    return `<svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46" fill="none" stroke="var(--line)" stroke-width="5"/>
      <circle cx="50" cy="50" r="46" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${(c * b) / 100} ${c}" transform="rotate(-90 50 50)"/>
      <g class="${on ? "spin" : ""}" stroke="#8b9197" stroke-width="2" stroke-linecap="round"><path d="M73 27l9-5M73 27l1 10M73 27l-9-5"/></g>
      <circle cx="50" cy="50" r="35" fill="#f4f5f6" stroke="#c3c8cc"/>
      <path d="M18 41a35 35 0 0 1 64 0z" fill="#e2e5e8"/>
      <circle cx="50" cy="48" r="13" fill="#d3d7db" stroke="#b4babf"/>
      <g class="${on ? "lidar" : ""}"><circle cx="50" cy="48" r="9" fill="#3a4046"/><path d="M50 48V40" stroke="${on ? "var(--a)" : "#7d858c"}" stroke-width="2.5" stroke-linecap="round"/></g>
      <rect x="42" y="69" width="16" height="6" rx="3" fill="#c3c8cc"/>
    </svg>`;
  }

  _dockSvg(s) {
    const home = s.parked;
    const err = this._dockError();
    const full = this._val("binary_sensor.dirty_box_full") === "on" || err === "waste_water_tank_full";
    const dry = this._val("binary_sensor.clean_box_empty") === "on" || err === "water_empty";
    const fx = s.washing ? [0, 1, 2].map((i) => `<path class="drop" d="M${94 + i * 26} 158c-4 6-5 8-5 10a5 5 0 0 0 10 0c0-2-1-4-5-10z" fill="#4aa8d8"/>`).join("")
      : s.emptying ? [0, 1, 2].map((i) => `<circle class="dust" cx="${108 + i * 12}" cy="150" r="3.5" fill="#a08c72"/>`).join("")
      : s.drying ? [0, 1, 2].map((i) => `<path class="air" d="M${94 + i * 26} 170c-6-7 6-11 0-19" fill="none" stroke="var(--warn)" stroke-width="3.5" stroke-linecap="round"/>`).join("") : "";
    return `<svg viewBox="0 0 240 220" role="img" aria-label="Station: ${esc(s.label)}">
      <path d="M46 206h148l10 10H36z" fill="#b9bfc4"/>
      <rect x="48" y="14" width="144" height="194" rx="16" fill="#f4f5f6" stroke="#c3c8cc"/>
      <g stroke="#c3c8cc">
        <rect x="58" y="24" width="58" height="66" rx="8" fill="#e6eaed"/><rect x="124" y="24" width="58" height="66" rx="8" fill="#e6eaed"/></g>
      <rect x="61" y="${dry ? 82 : 42}" width="52" height="${dry ? 5 : 45}" rx="5" fill="#8fcbe8"/>
      <rect x="127" y="${full ? 32 : 66}" width="52" height="${full ? 55 : 21}" rx="5" fill="#a9a294"/>
      <path d="M79 24v-4h16v4M145 24v-4h16v4" fill="none" stroke="#8b9197" stroke-width="3"/>
      <rect x="58" y="98" width="124" height="30" rx="8" fill="#e6eaed" stroke="#c3c8cc"/>
      <circle cx="120" cy="113" r="4" fill="${err ? "var(--err)" : s.offline ? "#8b9197" : "var(--a)"}"/>
      <path d="M62 208v-54a14 14 0 0 1 14-14h88a14 14 0 0 1 14 14v54z" fill="#3a4046"/>
      ${fx}
      ${home ? `<rect x="66" y="180" width="108" height="25" rx="9" fill="#f4f5f6" stroke="#c3c8cc"/><rect x="102" y="172" width="36" height="9" rx="4" fill="#d3d7db"/><path d="M78 193h84" stroke="#c3c8cc" stroke-width="3" stroke-linecap="round"/>` : ""}
    </svg>`;
  }

  /* ---------- Ansichten ---------- */

  _dockError() { const e = this._val("sensor.dock_error"); return e && !["ok", "none"].includes(e) ? e : undefined; }

  _head(s) {
    const bits = [];
    if (s.battery !== undefined) bits.push(`${Math.round(s.battery)} % Akku`);
    if (s.running || s.paused) {
      const r = this._val("sensor.current_room"); if (r) bits.push(this._fmt("sensor.current_room"));
    } else if (s.drying) {
      const t = this._seconds("sensor.mop_drying_remaining_time"); if (t) bits.push(`noch ${this._dur(t)}`);
    }
    return `<button class="bot" data-more="${esc(this._config.entity)}" data-k="bot" aria-label="Details öffnen">${this._robot(s)}</button>
      <div class="ttl"><div class="name">${esc(this._config.name || s.v?.attributes.friendly_name || "Roborock")}</div>
      <div class="state">${esc(s.label)}</div><div class="sub">${esc(bits.join(", "))}</div></div>`;
  }

  _dur(sec) {
    const m = Math.round(sec / 60), h = Math.floor(m / 60);
    return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
  }

  _alert() {
    const msgs = [];
    const e = this._val("sensor.vacuum_error");
    if (e && !["none", "ok"].includes(e)) msgs.push(this._fmt("sensor.vacuum_error"));
    if (this._dockError()) msgs.push(`Station: ${this._fmt("sensor.dock_error")}`);
    return msgs.length ? `<div class="alert" role="alert"><ha-icon icon="mdi:alert-circle"></ha-icon><span>${esc(msgs.join(" / "))}</span></div>` : "";
  }

  _mapUrl() {
    const st = this._hass.states[this._mapEntity()], pic = st?.attributes.entity_picture;
    if (!pic || /^(data|blob):/.test(pic)) return pic;
    const url = `${pic}${pic.includes("?") ? "&" : "?"}state=${encodeURIComponent(st.state)}`;
    return this._hass.hassUrl ? this._hass.hassUrl(url) : url;
  }

  // Lädt ein neues Kartenbild im Hintergrund; bis dahin bleibt das alte stehen
  _loadPlan() {
    const url = this._mapUrl(), ids = this._rooms().map((r) => r.id), key = `${url}|${ids}`;
    if (key === this._planKey) return;
    this._planKey = key;
    if (!url || !ids.length) { this._plan = null; return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    const done = (plan) => {
      if (key !== this._planKey) return;
      this._plan = plan?.spots.size ? plan : null;
      for (const id of [...this._sel]) if (!ids.includes(id)) this._sel.delete(id);
      this._update();
    };
    img.onload = () => {
      try { done(analyseMap(img, ids)); }
      catch (err) { console.warn("roborock-station-card: Karte nicht auswertbar", err); done(null); }
    };
    img.onerror = () => done(null);
    img.src = url;
  }

  _mapView(s) {
    const url = this._mapUrl();
    if (!url) return `<div class="empty">Kein Kartenbild gefunden. Du kannst es im Karteneditor auswählen.</div>`;
    const p = this._plan;
    if (!p) return `<button class="map" data-more="${esc(this._mapEntity())}" data-k="map" aria-label="Karte vergrößern"><img src="${esc(url)}" alt="Aktuelle Reinigungskarte"></button>`;
    const lock = s.running || s.paused || s.offline;
    const width = Math.min(this._mapWidth || 340, (340 * p.cw) / p.ch), cell = width / p.cw;
    const tags = this._rooms().filter((r) => p.spots.has(r.id)).map((r) => {
      const o = p.spots.get(r.id), on = this._sel.has(r.id);
      const fits = o.half * 2 * cell >= r.name.length * 7.8 + 14;
      return `<button class="tag ${fits ? "" : "ico"}" data-room="${r.id}" data-k="r${r.id}" aria-pressed="${on}" aria-label="${esc(r.name)}" title="${esc(r.name)}" ${lock ? "disabled" : ""}
        style="left:${(((o.x + 0.5 - p.x0) / p.cw) * 100).toFixed(2)}%;top:${(((o.y + 0.5 - p.y0) / p.ch) * 100).toFixed(2)}%">${fits ? esc(r.name) : `<ha-icon icon="${esc(this._icon(r))}"></ha-icon>`}</button>`;
    }).join("");
    return `<div class="map"><div class="plan ${lock ? "" : "on"}" style="width:${width.toFixed(1)}px;max-width:100%;aspect-ratio:${p.cw}/${p.ch}">
      <canvas class="base" role="img" aria-label="Aktuelle Reinigungskarte"></canvas><canvas class="veil" aria-hidden="true"></canvas>${tags}</div></div>`;
  }

  // Kartenausschnitt zeichnen und nicht gewählte Räume abblenden
  _paint() {
    const p = this._plan, box = this._root.querySelector(".plan");
    if (!p || !box) return;
    const base = box.querySelector(".base"), veil = box.querySelector(".veil");
    if (base._plan !== p) {
      base._plan = p;
      base.width = p.cw * p.step; base.height = p.ch * p.step;
      base.getContext("2d").drawImage(p.src, -p.x0 * p.step, -p.y0 * p.step);
    }
    const sel = [...this._sel].filter((id) => p.spots.has(id)), dark = this._hass.themes?.darkMode;
    const key = `${sel}|${dark}`;
    if (veil._plan === p && veil._key === key) return;
    veil._plan = p; veil._key = key;
    veil.width = p.cw; veil.height = p.ch;
    if (!sel.length) return;
    const cx = veil.getContext("2d"), im = cx.createImageData(p.cw, p.ch), shade = dark ? 30 : 255;
    for (let y = 0; y < p.ch; y++) for (let x = 0; x < p.cw; x++) {
      const g = p.grid[(y + p.y0) * p.w + x + p.x0];
      if (g && !this._sel.has(g)) { const i = (y * p.cw + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = shade; im.data[i + 3] = 165; }
    }
    cx.putImageData(im, 0, 0);
  }

  // Raum an der angetippten Stelle; Wände und Lücken zählen zum nächsten Raum
  _roomAt(e, box) {
    const p = this._plan, b = box.getBoundingClientRect();
    const x = Math.floor(((e.clientX - b.left) / b.width) * p.cw) + p.x0, y = Math.floor(((e.clientY - b.top) / b.height) * p.ch) + p.y0;
    let best, dist = 26;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      const X = x + dx, Y = y + dy, d = dx * dx + dy * dy;
      if (d >= dist || X < 0 || Y < 0 || X >= p.w || Y >= p.h) continue;
      const g = p.grid[Y * p.w + X];
      if (g) { best = g; dist = d; }
    }
    return best;
  }

  _statsView(s) {
    if (!s.running && !s.paused) return "";
    const p = Number(this._val("sensor.clean_percent"));
    const t = this._seconds("sensor.cleaning_time");
    const txt = [this._fmt("sensor.cleaning_area"), t !== undefined ? this._dur(t) : ""].filter(Boolean).join(", ");
    const has = Number.isFinite(p) && p > 0;
    if (!has && !txt) return "";
    return `<div class="prog">${has ? `<b>${Math.round(p)} %</b><div class="bar"><i style="width:${Math.min(100, p)}%"></i></div>` : ""}<span>${esc(txt)}</span></div>`;
  }

  _icon(r) { return r.icon || ROOM_ICONS.find(([re]) => re.test(r.name))?.[1] || "mdi:floor-plan"; }

  _roomsView(s) {
    const rooms = this._rooms(), p = this._plan;
    if (!rooms.length || s.running || s.paused) return "";
    const lock = s.offline ? "disabled" : "";
    const names = rooms.filter((r) => this._sel.has(r.id)).map((r) => r.name).join(", ");
    const chips = rooms.filter((r) => !p?.spots.has(r.id)); // nur Räume, die auf der Karte nicht erkennbar sind
    return `<div class="cap"><span class="${names ? "has" : ""}" aria-live="polite">${esc(names || (p ? "Räume auf der Karte antippen" : "Räume auswählen"))}</span>
      <button class="rep" data-act="repeat" data-k="repeat" ${lock} aria-label="Durchgänge: ${this._repeat}">${this._repeat}× reinigen</button>
      ${p ? `<button class="rep" data-more="${esc(this._mapEntity())}" data-k="zoom" aria-label="Karte vergrößern" title="Karte vergrößern"><ha-icon icon="mdi:arrow-expand"></ha-icon></button>` : ""}</div>
      <div class="rooms">${chips.map((r) => `<button class="room" data-room="${r.id}" data-k="r${r.id}" aria-pressed="${this._sel.has(r.id)}" ${lock}><ha-icon icon="${esc(this._icon(r))}"></ha-icon>${esc(r.name)}</button>`).join("")}</div>`;
  }

  _select(label, key, options, value, fmt) {
    if (!options?.length) return "";
    return `<label class="set"><span>${label}</span><b>${esc(value ? fmt(value) : "–")}</b><ha-icon icon="mdi:chevron-down"></ha-icon>
      <select data-set="${esc(key)}" data-k="s${esc(key)}" aria-label="${label}">${value ? "" : "<option selected disabled>–</option>"}${options.map((o) => `<option value="${esc(o)}" ${o === value ? "selected" : ""}>${esc(fmt(o))}</option>`).join("")}</select></label>`;
  }

  _setsView(s) {
    const h = this._hass, a = s.v?.attributes || {};
    let out = "";
    const sel = (label, key) => {
      const st = this._st(key);
      out += st ? this._select(label, key, st.attributes.options, st.state, (o) => h.formatEntityState?.(st, o) ?? o) : "";
    };
    sel("Modus", "select.cleaning_mode");
    out += this._select("Saugkraft", "fan", a.fan_speed_list, a.fan_speed, (o) => h.formatEntityAttributeValue?.(s.v, "fan_speed", o) ?? o);
    sel("Wassermenge", "select.mop_intensity");
    sel("Route", "select.mop_mode");
    return out && `<div class="sets">${out}</div>`;
  }

  _dockRows() {
    const err = this._dockError();
    const bin = (key, label, icon, ok, bad, badOn = "on") => {
      const v = this._val(key);
      return v === undefined ? "" : this._row(this._id(key), icon, label, v === badOn ? bad : ok, v === badOn ? "bad" : "");
    };
    const t = this._seconds("sensor.mop_drying_remaining_time");
    const on = this._val("binary_sensor.mop_drying_status");
    return `<div class="rows">
      ${bin("binary_sensor.clean_box_empty", "Frischwasser", "mdi:water", "In Ordnung", "Bitte auffüllen")}
      ${bin("binary_sensor.dirty_box_full", "Schmutzwasser", "mdi:water-off", "In Ordnung", "Bitte leeren")}
      ${on ? this._row(this._id("binary_sensor.mop_drying_status"), "mdi:weather-windy", "Mopptrocknung", on === "on" ? (t ? `noch ${this._dur(t)}` : "Läuft") : "Aus") : ""}
      ${this._id("sensor.dock_error") ? this._row(this._id("sensor.dock_error"), "mdi:home-lightning-bolt-outline", "Station", err ? this._fmt("sensor.dock_error") : "In Ordnung", err ? "bad" : "") : ""}
    </div>`;
  }

  _row(id, icon, label, value, cls = "", bar) {
    return `<button class="row ${cls}" data-more="${esc(id)}" data-k="${esc(id)}"><ha-icon icon="${icon}"></ha-icon><span class="g">${label}${bar === undefined ? "" : `<div class="bar"><i style="width:${bar}%"></i></div>`}</span><span class="v">${esc(value)}</span></button>`;
  }

  _dockActs(s) {
    const d = !s.parked || s.job ? "disabled" : "";
    return `<div class="trio">
      <button data-act="empty" data-k="empty" ${d}><ha-icon icon="mdi:delete-empty-outline"></ha-icon>Absaugen</button>
      <button data-act="wash" data-k="wash" ${d}><ha-icon icon="mdi:water-sync"></ha-icon>Mopps waschen</button>
      <button data-act="dry" data-k="dry" ${d}><ha-icon icon="mdi:weather-windy"></ha-icon>${s.drying ? "Trocknen aus" : "Trocknen"}</button></div>`;
  }

  _careView() {
    const rows = CARE.map(([k, label, icon, max]) => {
      const key = `sensor.${k}`, sec = this._seconds(key);
      if (sec === undefined) return "";
      const h = sec / 3600, pct = Math.max(0, Math.min(100, (h / max) * 100));
      return this._row(this._id(key), icon, label, h <= 0 ? "Fällig" : `noch ${Math.round(h)} h`, pct <= 10 ? "low" : "", pct);
    }).join("");
    const tot = [["sensor.total_cleaning_count", "Reinigungen"], ["sensor.total_cleaning_area", "Fläche gesamt"], ["sensor.total_cleaning_time", "Laufzeit gesamt"]]
      .filter(([k]) => this._st(k)).map(([k, l]) => this._row(this._id(k), "mdi:counter", l, this._fmt(k))).join("");
    return rows || tot ? `<div class="rows">${rows}${tot}</div>` : `<div class="empty">Keine Wartungssensoren gefunden.</div>`;
  }

  _acts(s) {
    const n = this._sel.size;
    const [act, icon, txt] = s.running ? ["pause", "mdi:pause", "Pause"]
      : s.paused ? ["start", "mdi:play", "Fortsetzen"]
      : n ? ["rooms", "mdi:play", n === 1 ? "1 Raum reinigen" : `${n} Räume reinigen`]
      : ["start", "mdi:play", "Alles reinigen"];
    const off = s.offline ? "disabled" : "";
    return `<button class="go" data-act="${act}" data-k="go" ${off}><ha-icon icon="${icon}"></ha-icon>${txt}</button>
      ${s.running || s.paused ? `<button class="sq" data-act="stop" data-k="stop" ${off} aria-label="Stopp" title="Stopp"><ha-icon icon="mdi:stop"></ha-icon></button>` : ""}
      <button class="sq" data-act="home" data-k="home" ${s.offline || s.parked ? "disabled" : ""} aria-label="Zur Station" title="Zur Station"><ha-icon icon="mdi:home-import-outline"></ha-icon></button>
      <button class="sq" data-act="locate" data-k="locate" ${off} aria-label="Roboter suchen" title="Roboter suchen"><ha-icon icon="mdi:map-marker-radius-outline"></ha-icon></button>`;
  }

  /* ---------- Aufbau und Aktualisierung ---------- */

  _build() {
    const p = (n, c = "") => `<div data-part="${n}" class="${c}"></div>`;
    this.shadowRoot.innerHTML = `<style>${CSS}</style><ha-card>${p("head", "head")}${p("alert")}
      <div class="tabs" role="tablist">${[["clean", "Reinigen"], ["dock", "Station"], ["care", "Pflege"]].map(([k, l]) => `<button role="tab" data-tab="${k}">${l}</button>`).join("")}</div>
      <div class="body" role="tabpanel">
        <div data-pane="clean">${p("map")}${p("stats")}${p("rooms")}${p("sets")}</div>
        <div data-pane="dock">${p("dock", "dock")}${p("dockacts")}${p("dockrows")}</div>
        <div data-pane="care">${p("care")}</div>
      </div>${p("acts", "acts")}</ha-card>`;
    this._root = this.shadowRoot;
    this._html = {};
    // Beschriftung an die tatsächliche Breite anpassen
    this._ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width) - 16;
      if (w > 0 && w !== this._mapWidth) { this._mapWidth = w; this._update(); }
    });
    this._ro.observe(this._root.querySelector('[data-part="map"]'));
    this._root.addEventListener("click", (e) => this._click(e));
    this._root.addEventListener("change", (e) => this._change(e));
  }

  // Nur geänderte Teile neu zeichnen, damit Animationen und Auswahlfelder nicht springen
  _put(name, html) {
    if (this._html[name] === html) return;
    this._html[name] = html;
    const el = this._root.querySelector(`[data-part="${name}"]`);
    const k = this._root.activeElement && el.contains(this._root.activeElement) ? this._root.activeElement.dataset.k : null;
    el.innerHTML = html;
    if (k) [...el.querySelectorAll("[data-k]")].find((x) => x.dataset.k === k)?.focus({ preventScroll: true });
  }

  _update() {
    if (!this._hass || !this._root) return;
    this._find();
    const s = this._snapshot();
    this._put("head", this._head(s));
    this._put("alert", this._alert());
    for (const t of this._root.querySelectorAll("[data-tab]")) t.setAttribute("aria-selected", t.dataset.tab === this._tab);
    for (const x of this._root.querySelectorAll("[data-pane]")) x.hidden = x.dataset.pane !== this._tab;
    this._loadPlan();
    this._put("map", this._mapView(s));
    this._paint();
    this._put("stats", this._statsView(s));
    this._put("rooms", this._roomsView(s));
    this._put("sets", this._setsView(s));
    this._put("dock", this._dockSvg(s));
    this._put("dockacts", this._dockActs(s));
    this._put("dockrows", this._dockRows());
    this._put("care", this._careView());
    this._put("acts", this._acts(s));
  }

  _vac(service, data = {}) { return this._hass.callService("vacuum", service, data, { entity_id: this._config.entity }); }
  _cmd(command, params) { return this._vac("send_command", params === undefined ? { command } : { command, params }); }

  _toggle(id) { this._sel.has(id) ? this._sel.delete(id) : this._sel.add(id); this._update(); }
  _more(entityId) { this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } })); }

  async _click(e) {
    const b = e.target.closest("button");
    const box = !b && e.target.closest(".plan");
    if (box) {
      if (!box.classList.contains("on")) return this._more(this._mapEntity());
      const id = this._roomAt(e, box);
      if (id > 0) this._toggle(id);
      return;
    }
    if (!b || b.disabled) return;
    const { tab, room, more, act } = b.dataset;
    if (tab) { this._tab = tab; return this._update(); }
    if (room) return this._toggle(Number(room));
    if (more) return this._more(more);
    if (act === "repeat") { this._repeat = this._repeat === 1 ? 2 : 1; return this._update(); }
    try {
      if (act === "start") await this._vac("start");
      if (act === "pause") await this._vac("pause");
      if (act === "stop") await this._vac("stop");
      if (act === "home") await this._vac("return_to_base");
      if (act === "locate") await this._vac("locate");
      if (act === "empty") await this._cmd("app_start_collect_dust");
      if (act === "wash") await this._cmd("app_start_wash");
      if (act === "dry") await this._cmd("app_set_dryer_status", { status: this._snapshot().drying ? 0 : 1 });
      if (act === "rooms") {
        await this._cmd("app_segment_clean", [{ segments: [...this._sel], repeat: this._repeat }]);
        this._sel.clear();
        this._update();
      }
    } catch (err) { console.error("roborock-station-card:", err); } // Fehlermeldung zeigt Home Assistant selbst an
  }

  async _change(e) {
    const key = e.target.dataset.set;
    if (!key) return;
    try {
      if (key === "fan") await this._vac("set_fan_speed", { fan_speed: e.target.value });
      else await this._hass.callService("select", "select_option", { option: e.target.value }, { entity_id: this._id(key) });
    } catch (err) { console.error("roborock-station-card:", err); }
  }
}

if (!customElements.get("roborock-station-card")) {
  customElements.define("roborock-station-card", RoborockStationCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: "roborock-station-card", name: "Roborock Station Card", description: "Karte, Räume, Station und Pflege für Roborock-Saugroboter", preview: true });
  console.info(`roborock-station-card ${VERSION}`);
}
