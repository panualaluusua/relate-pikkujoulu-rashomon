// Pikkujoulu-Rashomon: a fictional office-party mystery solved by Relate
// (embedded graph database, WebAssembly, :memory:) in the browser.
// Everything the page shows comes back from db.execute(); the right-hand
// "engine" panel logs every statement, its timings, rows and stats.
import { Graph, forceAtlas2 } from "./vendor/graph.js";
import init, { RelateDb } from "./vendor/relate/relate.js";
import { build } from "./data.js";

// English by default (the judges), Finnish with ?lang=fi.
const LANG = new URLSearchParams(location.search).get("lang") === "fi" ? "fi" : "en";
const L = (fi, en) => (LANG === "en" ? en : fi);
const { STEPS, SUNDAY, QUESTIONS } = build(LANG);

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMs = (v) => { const s = v < 10 ? v.toFixed(2) : v.toFixed(1); return LANG === "fi" ? s.replace(".", ",") : s; };

let wasm = null, db = null, queries = 0, netBase = 0, loaded = false, busy = false;

// ---------- engine panel ----------
const KW = /\b(MATCH|OPTIONAL|WHERE|RETURN|WITH|UNWIND|AS|CREATE|MERGE|SET|DELETE|DETACH|ORDER|BY|DESC|ASC|LIMIT|AND|OR|NOT|IN|IS|NULL|CALL|YIELD|DISTINCT|PROFILE|EXPLAIN|all|size|range|collect|count|length|substring|toString|datetime|duration|labels|properties|type|id|nodes|relationships)\b/g;
function highlight(src) {
  const re = /('(?:[^'\\]|\\.)*')|(\$\w+)|(:[A-Za-zÅÄÖåäö_]+)|(\b[A-Za-z_]+\b)|([^'$:A-Za-z_]+|.)/g;
  let out = "", m;
  while ((m = re.exec(src))) {
    if (m[1]) out += `<span class="s">${esc(m[1])}</span>`;
    else if (m[2]) out += `<span class="p">${esc(m[2])}</span>`;
    else if (m[3]) out += `<span class="l">${esc(m[3])}</span>`;
    else if (m[4]) out += new RegExp(`^${KW.source}$`).test(m[4]) ? `<span class="k">${m[4]}</span>` : esc(m[4]);
    else out += esc(m[5]);
  }
  return out;
}

function fmtVal(v) {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) {
    if (v.length && v[0] && v[0].kind === "node" && v[1] && v[1].kind === "relationship") return fmtPath(v);
    return `[${v.map(fmtVal).join(", ")}]`;
  }
  if (typeof v === "object") {
    if (v.kind === "node") return `(:${v.labels.join(":")} ${nodeName(v)})`;
    if (v.kind === "relationship") return `[:${v.type}]`;
    return `{${Object.entries(v).map(([k, x]) => `${k}: ${fmtVal(x)}`).join(", ")}}`;
  }
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)) return v.slice(0, 16).replace("T", " ");
  return String(v);
}
function fmtPath(p) {
  let s = `(${nodeName(p[0])})`;
  for (let i = 1; i < p.length; i += 2) {
    const r = p[i], n = p[i + 1], fwd = r.start_node === p[i - 1].id;
    s += fwd ? `-[:${r.type}]->(${nodeName(n)})` : `<-[:${r.type}]-(${nodeName(n)})`;
  }
  return s;
}
const nodeName = (n) => n.properties.name ?? n.properties.id ?? n.properties.topic ?? n.id;

function summarizeParams(params) {
  if (!params) return "";
  return Object.entries(params).map(([k, v]) =>
    `<span class="p">$${esc(k)}</span> = ${Array.isArray(v) ? `[${v.length} ${L("riviä", "rows")}]` : esc(JSON.stringify(v))}`).join(" · ");
}

function statLine(r) {
  const st = r.stats || {}, bits = [];
  for (const [k, lbl] of [["nodes_created", L("solmua luotu", "nodes created")], ["relationships_created", L("suhdetta luotu", "relationships created")],
    ["nodes_deleted", L("solmua poistettu", "nodes deleted")], ["relationships_deleted", L("suhdetta poistettu", "relationships deleted")], ["properties_set", L("ominaisuutta", "properties set")]])
    if (st[k]) bits.push(`+${st[k]} ${lbl}`.replace("+", k.endsWith("deleted") ? "−" : "+"));
  return bits.join(" · ");
}

function logEntry({ label, cypher, params, r, ms, note }) {
  const log = $("#log");
  for (const old of log.querySelectorAll(".entry.new")) old.classList.remove("new");
  const el = document.createElement("div");
  el.className = "entry new" + (r && r.error ? " err" : "") + (r ? "" : " sys");
  const time = new Date().toLocaleTimeString(LANG === "fi" ? "fi-FI" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  let html = `<div class="lbl"><span>${esc(label)}</span><span class="tm">${time}</span></div>`;
  if (cypher) html += `<pre class="cy">${highlight(cypher)}</pre>`;
  if (params) html += `<div class="params">${summarizeParams(params)}</div>`;
  if (r && r.error) html += `<div class="stat bad">✗ ${esc(r.error)}</div>`;
  else if (r) {
    const w = statLine(r);
    html += `<div class="stat">✓ ${nRows(r.rows.length).replace(/^(\d+)/, "<b>$1</b>")} · <b>${fmtMs(ms)} ms</b>` +
      ` <span class="dim">(${L("jäsennys", "parse")} ${fmtMs(r.parse_ms || 0)} · ${L("suunnittelu", "plan")} ${fmtMs(r.plan_ms || 0)} · ${L("suoritus", "execute")} ${fmtMs(r.execute_ms || 0)} · plan cache: ${esc(r.plan_cache || "–")})</span>` +
      (w ? `<br><span class="w">${w}</span>` : "") + `</div>`;
    if (r.rows.length && r.columns.length) {
      const cols = r.columns, rows = r.rows.slice(0, 6);
      html += `<div class="tbl"><table><thead><tr>${cols.map((c) => `<th>${esc(c)}<small>${esc((r.columnTypes || [])[cols.indexOf(c)] || "")}</small></th>`).join("")}</tr></thead><tbody>` +
        rows.map((row) => `<tr>${cols.map((c) => `<td>${esc(fmtVal(row[c]))}</td>`).join("")}</tr>`).join("") +
        `</tbody></table>${r.rows.length > 6 ? `<div class="dim">${L(`… ja ${r.rows.length - 6} riviä lisää`, `… and ${r.rows.length - 6} more rows`)}</div>` : ""}</div>`;
    }
    if (/^\s*(MATCH|OPTIONAL)/i.test(cypher || "")) html += `<button class="linkbtn prof">${L("Näytä suoritussuunnitelma (PROFILE)", "Show execution plan (PROFILE)")}</button><div class="plan"></div>`;
  }
  if (note) html += `<div class="note2">${note}</div>`;
  el.innerHTML = html;
  const pb = el.querySelector(".prof");
  if (pb) pb.onclick = () => {
    if (!db) { el.querySelector(".plan").textContent = L("Kanta ei ole käytössä.", "The database is not available."); return; }
    const pr = run(`PROFILE ${cypher}`, params);
    el.querySelector(".plan").innerHTML = pr.plan ? `<pre>${esc(planTree(pr.plan.root))}</pre>` : esc(pr.error || L("ei suunnitelmaa", "no plan"));
    pb.remove();
  };
  log.prepend(el);
  ticker({ label, cypher, r, ms });
  while (log.children.length > 40) log.lastChild.remove();
  return el;
}

// The small always-visible strip at the bottom of the graph: the last statement Relate ran.
function ticker({ label, cypher, r, ms }) {
  const t = $("#tick");
  if (!t) return;
  const line = (cypher || label).split("\n")[0];
  t.querySelector(".tq").innerHTML = cypher ? highlight(line.length > 70 ? line.slice(0, 69) + "…" : line) : esc(label);
  t.querySelector(".tr").textContent = r ? (r.error ? L("virhe", "error") : `${nRows(r.rows.length)} · ${fmtMs(ms)} ms`) : "";
  t.classList.remove("blink"); void t.offsetWidth; t.classList.add("blink");
}

// Light snowfall behind the graph (skipped when the user prefers reduced motion).
function snow() {
  const cv = $("#snow");
  if (!cv || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = cv.getContext("2d");
  const flakes = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, v: 0.0004 + Math.random() * 0.0009, w: Math.random() * 6 }));
  const tick = (now) => {
    const w = (cv.width = cv.clientWidth), h = (cv.height = cv.clientHeight);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (const f of flakes) {
      f.y += f.v; if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      const x = f.x * w + Math.sin(now / 1400 + f.w) * 8;
      ctx.beginPath(); ctx.arc(x, f.y * h, f.r, 0, Math.PI * 2); ctx.fill();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function planTree(node, depth = 0) {
  const a = node.actual || {};
  let s = `${"  ".repeat(depth)}${depth ? "└─ " : ""}${node.operator}${node.details ? `  ${node.details}` : ""}` +
    `   rows=${a.rows ?? "?"} db_hits=${a.db_hits ?? 0} ${a.time_ms != null ? a.time_ms.toFixed(2) + " ms" : ""}\n`;
  for (const c of node.children || []) s += planTree(c, depth + 1);
  return s;
}

// The one door to the database. Every call counts; non-silent calls are logged.
function run(cypher, params) {
  queries++;
  $("#m-q").textContent = queries;
  const t0 = performance.now();
  const r = JSON.parse(db.execute(cypher, params ? JSON.stringify(params) : null));
  r._ms = performance.now() - t0;
  return r;
}
function exec(label, cypher, params, note) {
  const r = run(cypher, params);
  logEntry({ label, cypher, params, r, ms: r._ms, note });
  const st = r.stats || {};
  if (st.nodes_created || st.nodes_deleted || st.relationships_created || st.relationships_deleted || st.properties_set) sync();
  meters();
  return r;
}

function meters() {
  $("#m-mem").textContent = wasm ? `${(wasm.memory.buffer.byteLength / 1048576).toFixed(0)} ${L("Mt", "MB")}` : "–";
  const net = performance.getEntriesByType("resource").length - netBase;
  $("#m-net").textContent = net;
  $("#m-net").parentElement.classList.toggle("bad", net > 0);
  const tc = $("#tick-n"); if (tc) tc.textContent = `${$("#m-nodes").textContent} ${L("solmua", "nodes")}`;
  const tn = $("#tick-net"); if (tn) { tn.textContent = `${net} ${L("verkkopyyntöä", "network requests")}`; tn.classList.toggle("bad", net > 0); }
}
new PerformanceObserver(() => meters()).observe({ type: "resource", buffered: false });

// ---------- graph view (drawn from query results, never from data.js) ----------
// Hand-rolled SVG so every node can carry an icon, glow and animate.
const graph = new Graph({ multi: true });
const STYLE = {
  Person: { c: "#4fd1c5", r: 26 }, Place: { c: "#9f7aea", r: 21 }, Item: { c: "#ff5a5f", r: 22 },
  Evidence: { c: "#f6ad55", r: 13 }, Message: { c: "#9ae66e", r: 11 }, Claim: { c: "#cbd5e0", r: 12 },
};
// Phones: smaller discs, only people captioned until something lights up.
const PHONE = matchMedia("(max-width: 600px)").matches;
if (PHONE) for (const s of Object.values(STYLE)) s.r = Math.round(s.r * 0.68);
// Stacked layout (graph pinned on top, cards below): bring a card into view under the graph.
const reveal = (node) => { if (node && matchMedia("(max-width: 900px)").matches) requestAnimationFrame(() => node.scrollIntoView({ behavior: "smooth", block: "start" })); };
const NAMES = LANG === "fi" ? { Person: "henkilö", Place: "paikka", Item: "esine", Evidence: "todiste", Message: "viesti", Claim: "väite" }
  : { Person: "person", Place: "place", Item: "item", Evidence: "evidence", Message: "message", Claim: "claim" };
const ICON = { access_log: "🪪", fire_report: "🚒", receipt: "🧾", taxi: "🚕", photo: "📸", video: "🎥", sighting: "👀", coat_tag: "🎫", post: "📢" };
const SMALL = new Set(["Evidence", "Message", "Claim"]); // captioned only when highlighted
const SVGNS = "http://www.w3.org/2000/svg";
let hl = null, syncLogged = false, W = 900, H = 560;
const px = {}; // node key -> {x, y} in stage pixels
const el = {}; // node key -> <g>
const eel = {}; // edge key -> {path, label}

const klo = (t) => (t ? String(t).slice(11, 16) : "");
function labelFor(label, p) {
  if (label === "Evidence") return `${p.label} ${klo(p.t)}`;
  if (label === "Message") return `“${p.text.length > 24 ? p.text.slice(0, 23) + "…" : p.text}”`;
  if (label === "Claim") return L(`“lähdin ${klo(p.left_at)}”`, `“left at ${klo(p.left_at)}”`);
  if (label === "Person") return p.name;
  return p.name || p.id || label;
}
function iconFor(label, p) {
  if (p.icon) return p.icon;
  if (label === "Evidence") return ICON[p.kind] || "🔎";
  if (label === "Message") return "💬";
  if (label === "Claim") return "🗯️";
  return "•";
}
const mk = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

function sync() {
  const qn = "MATCH (n) RETURN id(n) AS id, labels(n)[0] AS label, properties(n) AS props";
  const qr = "MATCH (a)-[r]->(b) RETURN id(r) AS id, id(a) AS s, id(b) AS t, type(r) AS type";
  const ns = run(qn), rs = run(qr);
  if (!syncLogged && ns.rows.length) {
    syncLogged = true;
    logEntry({ label: L("Piirretään graafi kannasta", "Drawing the graph from the database"), cypher: `${qn};\n${qr}`, r: { ...ns, rows: [], columns: [] }, ms: ns._ms + rs._ms,
      note: L(`${ns.rows.length} solmua ja ${rs.rows.length} suhdetta haettu Relatesta. Nämä kaksi kyselyä ajetaan jokaisen kirjoituksen jälkeen.`,
        `${ns.rows.length} nodes and ${rs.rows.length} relationships read back from Relate. These two queries run after every write.`) });
  }
  $("#m-nodes").textContent = ns.rows.length;
  $("#m-rels").textContent = rs.rows.length;
  const keep = new Set(ns.rows.map((r) => `n${r.id}`));
  graph.forEachNode((k) => { if (!keep.has(k)) { graph.dropNode(k); el[k]?.remove(); delete el[k]; delete px[k]; } });
  const fresh = [];
  for (const { id, label, props } of ns.rows) {
    const k = `n${id}`;
    if (graph.hasNode(k)) { graph.mergeNodeAttributes(k, { props }); continue; }
    const a = Math.random() * Math.PI * 2;
    graph.addNode(k, { nodeType: label, props, size: STYLE[label]?.r || 10, x: Math.cos(a) * 50, y: Math.sin(a) * 50 });
    fresh.push(k);
  }
  const keepE = new Set(rs.rows.map((r) => `r${r.id}`));
  graph.forEachEdge((k) => { if (!keepE.has(k)) { graph.dropEdge(k); eel[k]?.path.remove(); eel[k]?.label.remove(); delete eel[k]; } });
  for (const { id, s, t, type } of rs.rows) {
    const k = `r${id}`;
    if (!graph.hasEdge(k) && graph.hasNode(`n${s}`) && graph.hasNode(`n${t}`)) graph.addEdgeWithKey(k, `n${s}`, `n${t}`, { relType: type });
  }
  for (const k of fresh) {
    const nb = graph.neighbors(k).find((n) => !fresh.includes(n));
    if (nb) { const c = graph.getNodeAttributes(nb); graph.mergeNodeAttributes(k, { x: c.x + (Math.random() - 0.5) * 20, y: c.y + (Math.random() - 0.5) * 20 }); }
  }
  $("#empty").hidden = graph.order > 0;
  draw(fresh);
}

function draw(fresh = []) {
  const svg = $("#stage-svg");
  const gE = $("#g-edges"), gN = $("#g-nodes"), gL = $("#g-elabels");
  for (const k of fresh) {
    const a = graph.getNodeAttributes(k), st = STYLE[a.nodeType] || { c: "#999", r: 10 };
    const g = mk("g", { class: `node t-${a.nodeType}`, "data-k": k }, gN);
    g.style.setProperty("--c", st.c);
    const inner = mk("g", { class: "pop" }, g);
    mk("circle", { class: "halo", r: st.r + 9 }, inner);
    mk("circle", { class: "disc", r: st.r }, inner);
    const ic = mk("text", { class: "ico", "font-size": Math.round(st.r * 1.05), dy: "0.36em" }, inner);
    ic.textContent = iconFor(a.nodeType, a.props);
    const lb = mk("text", { class: "lbl", y: st.r + (PHONE ? 11 : 15) }, inner);
    lb.textContent = labelFor(a.nodeType, a.props);
    g.addEventListener("click", (ev) => { ev.stopPropagation(); inspect(k); });
    g.addEventListener("mouseenter", () => tip(k));
    g.addEventListener("mouseleave", () => tip(null));
    el[k] = g;
  }
  graph.forEachEdge((k, a) => {
    if (eel[k]) return;
    const path = mk("path", { class: "edge", "data-k": k }, gE);
    const label = mk("text", { class: "elbl" }, gL);
    label.textContent = a.relType;
    eel[k] = { path, label };
  });
  svg.classList.toggle("has", graph.order > 0);
  relayout();
}

// Force layout in graph units, then fit to the stage and push overlapping discs apart.
let anim = 0;
function relayout() {
  if (!graph.order) return;
  const sv = $("#stage-svg");
  W = sv.clientWidth; H = sv.clientHeight;
  $("#stage-svg").setAttribute("viewBox", `0 0 ${W} ${H}`);
  vbAnim++; vbNow = null;
  forceAtlas2.assign(graph, { iterations: 150, settings: { gravity: 0.8, scalingRatio: 30, slowDown: 4, barnesHutOptimize: false, adjustSizes: false } });
  // Turn the layout so its long axis runs along the stage's long side; fills phone screens too.
  let mx = 0, my = 0, n = graph.order;
  graph.forEachNode((k, a) => { mx += a.x / n; my += a.y / n; });
  let sxx = 0, syy = 0, sxy = 0;
  graph.forEachNode((k, a) => { const dx = a.x - mx, dy = a.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy) - (W >= H ? 0 : Math.PI / 2), ca = Math.cos(-ang), sa = Math.sin(-ang);
  graph.forEachNode((k, a) => { const dx = a.x - mx, dy = a.y - my; graph.mergeNodeAttributes(k, { x: dx * ca - dy * sa, y: dx * sa + dy * ca }); });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  graph.forEachNode((k, a) => { x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x); y0 = Math.min(y0, a.y); y1 = Math.max(y1, a.y); });
  const wide = W > 900, padL = wide ? 400 : PHONE ? 26 : 40, padR = wide ? 130 : PHONE ? 26 : 40, padTop = wide ? 70 : PHONE ? 24 : 40, padBot = wide ? 80 : PHONE ? 24 : 40;
  const sx = (W - padL - padR) / Math.max(1, x1 - x0), sy = (H - padTop - padBot) / Math.max(1, y1 - y0);
  const target = {};
  graph.forEachNode((k, a) => (target[k] = { x: padL + (a.x - x0) * sx, y: padTop + (a.y - y0) * sy, r: STYLE[a.nodeType]?.r || 10, w: (PHONE ? a.nodeType !== "Person" : SMALL.has(a.nodeType)) ? 0 : labelFor(a.nodeType, a.props).length * (PHONE ? 6 : 7) }));
  const keys = Object.keys(target);
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = target[keys[i]], b = target[keys[j]];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, min = a.r + b.r + (PHONE ? 10 : 26);
      if (d < min) { const m = (min - d) / 2, ux = dx / d, uy = dy / d; a.x -= ux * m; a.y -= uy * m; b.x += ux * m; b.y += uy * m; }
    }
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = target[keys[i]], b = target[keys[j]];
      if (!a.w || !b.w) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dy) < 22 && Math.abs(dx) < (a.w + b.w) / 2) { const m = (22 - Math.abs(dy)) / 2, sgn = dy >= 0 ? 1 : -1; a.y -= sgn * m; b.y += sgn * m; }
    }
    for (const k of keys) { const t = target[k]; t.x = Math.max(padL - 20 + t.r, Math.min(W - t.r - 8, t.x)); t.y = Math.max(t.r + 8, Math.min(H - t.r - 24, t.y)); }
  }
  const from = {};
  for (const k of keys) from[k] = px[k] ? { ...px[k] } : { ...target[k] };
  const id = ++anim, t0 = performance.now(), D = 650;
  const step = (now) => {
    if (id !== anim) return;
    const f = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - f, 3);
    for (const k of keys) px[k] = { x: from[k].x + (target[k].x - from[k].x) * e, y: from[k].y + (target[k].y - from[k].y) * e };
    place();
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function place() {
  for (const [k, g] of Object.entries(el)) if (px[k]) g.setAttribute("transform", `translate(${px[k].x.toFixed(1)},${px[k].y.toFixed(1)})`);
  graph.forEachEdge((k, a, s, t) => {
    const E = eel[k], p = px[s], q = px[t];
    if (!E || !p || !q) return;
    const rs = STYLE[graph.getNodeAttribute(s, "nodeType")]?.r || 10, rt = STYLE[graph.getNodeAttribute(t, "nodeType")]?.r || 10;
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const bend = Math.min(40, d * 0.14), cx = (p.x + q.x) / 2 - uy * bend, cy = (p.y + q.y) / 2 + ux * bend;
    const sx = p.x + ux * (rs + 2), sy = p.y + uy * (rs + 2), ex = q.x - ux * (rt + 7), ey = q.y - uy * (rt + 7);
    E.path.setAttribute("d", `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`);
    E.label.setAttribute("x", ((p.x + q.x) / 2 - uy * bend / 2).toFixed(1));
    E.label.setAttribute("y", ((p.y + q.y) / 2 + ux * bend / 2).toFixed(1));
  });
}
addEventListener("resize", () => { clearTimeout(window.__rl); window.__rl = setTimeout(() => graph.order && relayout(), 150); });

function tip(k) {
  const t = $("#tip");
  if (!k || !px[k]) { t.hidden = true; return; }
  const a = graph.getNodeAttributes(k), p = a.props;
  const body = p.text || (p.role ? `${p.role}` : p.label || "");
  t.innerHTML = `<b>${esc(iconFor(a.nodeType, p))} ${esc(p.name || labelFor(a.nodeType, p))}</b>` +
    `<small>:${esc(a.nodeType)}${p.t ? ` · ${esc(fmtVal(p.t))}` : ""}</small>${body ? `<span>${esc(body)}</span>` : ""}`;
  t.hidden = false;
  const left = Math.min(W - 250, Math.max(8, px[k].x + 30)), top = Math.max(8, px[k].y - 30);
  t.style.left = `${left}px`; t.style.top = `${top}px`;
}

// Collect node/rel ids that came back in result rows, in the order they appear.
function idsIn(v, out = { n: new Set(), r: new Set() }) {
  if (Array.isArray(v)) v.forEach((x) => idsIn(x, out));
  else if (v && typeof v === "object") {
    if (v.kind === "node") out.n.add(`n${v.id}`);
    else if (v.kind === "relationship") out.r.add(`r${v.id}`);
    else Object.values(v).forEach((x) => idsIn(x, out));
  }
  return out;
}

// Light up the graph in stages: each stage is one step of the reasoning trail.
const STEP_MS = 1100;
function paint(colors, relIds, edgeColor = GOLD, stages = null) {
  clearPaint();
  const svg = $("#stage-svg");
  const edges = new Set([...relIds].filter((k) => eel[k]));
  graph.forEachEdge((k, a, s, t) => { if (colors.has(s) && colors.has(t)) edges.add(k); });
  const when = new Map();
  (stages || [[...colors.keys()]]).forEach((keys, i) => keys.forEach((k) => { if (!when.has(k)) when.set(k, i); }));
  const last = Math.max(0, ...when.values());
  // An edge lights with the later of its two endpoints unless a stage named it.
  for (const k of edges) if (!when.has(k)) {
    const [s, t] = graph.extremities(k);
    when.set(k, Math.max(when.get(s) ?? last, when.get(t) ?? last));
  }
  for (const k of colors.keys()) if (!when.has(k)) when.set(k, last);
  for (const [k, i] of when) {
    const delay = `${i * STEP_MS}ms`;
    if (k.startsWith("n") && el[k] && colors.has(k)) {
      const g = el[k];
      g.style.setProperty("--hc", colors.get(k));
      g.style.setProperty("--d", delay);
      g.classList.add("hl");
      g.parentNode.appendChild(g);
    } else if (k.startsWith("r") && eel[k] && edges.has(k)) {
      const [s, t] = graph.extremities(k), cs = colors.get(s), ct = colors.get(t);
      const c = cs && cs === ct ? cs : edgeColor;
      const E = eel[k];
      E.path.style.setProperty("--hc", c); E.path.style.setProperty("--d", delay);
      E.path.classList.add("hl"); E.path.setAttribute("marker-end", "url(#arrow)");
      E.label.style.setProperty("--d", delay); if (relIds.has(k)) E.label.classList.add("hl");
      E.path.parentNode.appendChild(E.path);
    }
  }
  svg.classList.add("dim");
  hl = { colors, edges };
  focusOn(colors.keys());
}

// Phones: zoom the view onto whatever the last query lit up, so labels stay readable.
let vbNow = null, vbAnim = 0;
function focusOn(keys) {
  if (!PHONE || !W) return;
  const pts = [...keys].filter((k) => k.startsWith("n") && px[k]).map((k) => px[k]);
  let to = [0, 0, W, H];
  if (pts.length) {
    const pad = 46, padX = 72, xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const bx0 = Math.min(...xs) - padX, bx1 = Math.max(...xs) + padX, by0 = Math.min(...ys) - pad, by1 = Math.max(...ys) + pad + 10;
    const s = Math.min(1, Math.max(0.5, (bx1 - bx0) / W, (by1 - by0) / H));
    const w = W * s, h = H * s, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
    to = [Math.max(0, Math.min(W - w, cx - w / 2)), Math.max(0, Math.min(H - h, cy - h / 2)), w, h];
  }
  const from = vbNow || [0, 0, W, H], id = ++vbAnim, t0 = performance.now();
  const svg = $("#stage-svg");
  const step = (now) => {
    if (id !== vbAnim) return;
    const f = Math.min(1, (now - t0) / 600), e = 1 - Math.pow(1 - f, 3);
    vbNow = from.map((v, i) => v + (to[i] - v) * e);
    svg.setAttribute("viewBox", vbNow.map((v) => v.toFixed(1)).join(" "));
    if (f < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function clearPaint() {
  if (typeof lit !== "undefined") lit.clear();
  $("#stage-svg").classList.remove("dim");
  for (const g of Object.values(el)) { g.style.setProperty("--d", "0ms"); g.classList.remove("hl"); }
  for (const E of Object.values(eel)) { E.path.style.setProperty("--d", "0ms"); E.label.style.setProperty("--d", "0ms"); E.path.classList.remove("hl"); E.path.removeAttribute("marker-end"); E.label.classList.remove("hl"); }
  hl = null;
  focusOn([]);
}

const GOLD = "#ffd166", RED = "#ff4d5e", GREEN = "#3ddc84", ORANGE = "#ff9f43";
const nk = (n) => `n${n.id}`, rk = (r) => `r${r.id}`;
const P = (n) => n.properties;
const q = (t) => `<q>${esc(t)}</q>`;
const icoE = (e) => ICON[P(e).kind] || "🔎";

const evLine = (e) => `<span class="ev">${icoE(e)} ${esc(P(e).label)}: ${q(P(e).text)}</span>`;
const evLineT = (e) => `<span class="ev">${icoE(e)} ${klo(P(e).t)} ${esc(P(e).label)}: ${q(P(e).text)}</span>`;
const nRows = (n) => `${n} ${n === 1 ? L("rivi", "row") : L("riviä", "rows")}`;
const FOG = "🥱";

// Each question returns colours for the graph and a foggy-morning "memory trail":
// one step per hop, built only from what the Relate query returned.
const SOLVERS = {
  q1(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: L("En muista mitään. Polkua ei löytynyt.", "Nothing. No path found.") }] };
    const p = row.p, ev = new Map(row.evidence.map((e) => [P(e).id, e]));
    const start = p[0];
    m.set(nk(start), GOLD);
    steps.push({ keys: [nk(start)], cls: "intro", html: `${FOG} ${L(`Okei. Huivi. Viimeksi se oli ${esc(P(start).name)}lla…`, `Okay. The scarf. Last time I saw it, ${esc(P(start).name)} had it…`)}` });
    const say = L(["Eka muistikuva:", "Sitten…", "Ai niin!", "Hetkinen…", "Ja sunnuntaina:"], ["First memory:", "Then…", "Oh right!", "Hang on…", "And on Sunday:"]);
    for (let i = 1, h = 0; i < p.length; i += 2, h++) {
      const rel = p[i], from = p[i - 1], to = p[i + 1], e = ev.get(P(rel).ev);
      r.add(rk(rel)); m.set(nk(to), i + 2 >= p.length ? RED : GOLD);
      if (e) m.set(nk(e), ORANGE);
      steps.push({ keys: [rk(rel), nk(to), ...(e ? [nk(e)] : [])], cls: "hop",
        hop: `${klo(P(rel).t)} · −[:HANDED]→`,
        html: `<b>${say[h] || say[1]}</b> ${esc(P(from).name)} → <b>${esc(P(to).name)}</b>` + (e ? evLine(e) : "") });
    }
    if (row.scarf) m.set(nk(row.scarf), RED);
    steps.push({ keys: row.scarf ? [nk(row.scarf)] : [], cls: "final",
      html: L(`💡 Huivi on nyt: <b>${esc(row.scarf_now)}</b>. ${row.hops} hyppyä, jokainen kuitilla, kuvalla tai viestillä todistettu.`,
        `💡 The scarf is now at: <b>${esc(row.scarf_now)}</b>. ${row.hops} hops, each one backed by a receipt, photo or post.`) });
    return { m, r, steps, edge: GOLD };
  },
  q2(rows) {
    const m = new Map(), steps = [{ keys: [], cls: "intro", html: `${FOG} ${L("Kuka muka lähti kotiin ajoissa… tarkistetaan jokaisen tarina kuitteja vasten.", "Who really went home early… let's check every story against the receipts.")}` }];
    for (const row of rows) {
      const ok = row.holds, c = ok ? GREEN : RED, name = esc(P(row.p).name);
      m.set(nk(row.p), c); m.set(nk(row.c), c);
      steps.push({ keys: [nk(row.p), nk(row.c)], cls: "hop", hop: "−[:CLAIMS]→",
        html: `<b>${name}</b> ${L("väittää", "claims")}: ${q(P(row.c).text)} <span class="ev">${L(`eli lähti ${esc(row.claims_left)}`, `i.e. left at ${esc(row.claims_left)}`)}</span>` });
      if (ok) steps.push({ keys: [], cls: "ok", html: L(`✅ Ei yhtään havaintoa ${name}sta yli puoli tuntia myöhemmin. Pitää paikkansa.`, `✅ No sighting of ${name} more than 30 minutes later. The story holds.`) });
      else {
        const es = row.contradictions;
        es.forEach((e) => m.set(nk(e), RED));
        steps.push({ keys: es.map(nk), cls: "bad", hop: "←[:SHOWS]−",
          html: `<b>${L("…mutta", "…but")}</b> ${es.map(evLineT).join("")}❌ ${L("Ei pidä paikkaansa.", "Doesn't hold.")}` });
      }
    }
    const liars = rows.filter((x) => !x.holds).map((x) => P(x.p).name);
    steps.push({ keys: [], cls: "final", html: liars.length
      ? L(`💡 Kotiinlähdöstä valehtelee: <b>${esc(liars.join(" ja "))}</b>.`, `💡 Not telling the truth about going home: <b>${esc(liars.join(" and "))}</b>.`)
      : L("💡 Kaikki puhuvat totta. Epäilyttävää.", "💡 Everyone is telling the truth. Suspicious.") });
    return { m, r: new Set(), steps, edge: RED };
  },
  q3(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: L("Ei hajuakaan.", "No idea.") }] };
    const p = row.p, who = row.senders || [];
    const msg = (n, i) => `${who[i] ? `<b>${esc(P(who[i]).name)}</b>` : L("Joku", "Someone")} (${esc(P(n).channel)}, ${esc(fmtVal(P(n).t))}): ${q(P(n).text)}`;
    m.set(nk(p[0]), GOLD); if (who[0]) m.set(nk(who[0]), GOLD);
    steps.push({ keys: [nk(p[0]), ...(who[0] ? [nk(who[0])] : [])], cls: "intro", html: `${FOG} ${L("Kenen idea ne jatkot oli… Muistan vain tämän:", "Whose idea was the after-party… All I remember is this:")} ${msg(p[0], 0)}` });
    const say = { REPLY_TO: L("Se oli vastaus tähän:", "That was a reply to:"), INSPIRED_BY: L("Mutta se idea tuli tästä:", "But the idea came from:") };
    for (let i = 1, j = 1; i < p.length; i += 2, j++) {
      const rel = p[i], n = p[i + 1], last = i + 2 >= p.length;
      r.add(rk(rel)); m.set(nk(n), last ? RED : GOLD); if (who[j]) m.set(nk(who[j]), last ? RED : GOLD);
      steps.push({ keys: [rk(rel), nk(n), ...(who[j] ? [nk(who[j])] : [])], cls: "hop", hop: `−[:${rel.type}]→`,
        html: `<b>${say[rel.type] || L("Ja sitä ennen:", "And before that:")}</b> ${msg(n, j)}` });
    }
    steps.push({ keys: [nk(row.who)], cls: "final",
      html: L(`💡 Juurisyy: <b>${esc(row.root_cause)}, ${esc(row.role)}</b>, ${row.hops} hyppyä taaksepäin. TJ hukkasi huivinsa omilla jatkoillaan.`,
        `💡 Root cause: <b>${esc(row.root_cause)}, ${esc(row.role)}</b>, ${row.hops} hops back. The CEO lost her scarf at her own after-party.`) });
    m.set(nk(row.who), RED);
    return { m, r, steps, edge: GOLD };
  },
  q5(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: L("Ei hälytyksiä.", "No alarms.") }] };
    m.set(nk(row.report), RED); m.set(nk(row.sauna), RED);
    steps.push({ keys: [nk(row.report), nk(row.sauna)], cls: "intro", html: `${L("Palokunta? Toimistolla??", "The fire brigade? At the office??")} ${icoE(row.report)} ${q(P(row.report).text)}` });
    row.present.forEach((x) => m.set(nk(x), GOLD));
    for (const { e, pl } of row.timeline) {
      if (e.id === row.report.id) continue;
      m.set(nk(e), ORANGE); m.set(nk(pl), GOLD);
      steps.push({ keys: [nk(e), nk(pl), ...row.present.map(nk)], cls: "hop", hop: `${klo(P(e).t)} ←[:SHOWS]− · −[:AT]→`,
        html: `<b>${esc(P(pl).name)}</b>${evLine(e)}` });
    }
    const names = row.present.map((x) => esc(P(x).name)).join(L(" ja ", " and "));
    steps.push({ keys: [], cls: "final", html: L(`💡 Jatkojen jatkot: <b>${names}</b> karaokesta toimiston saunaan, makkara kiukaalle ja palokunta paikalle. Taksi kirjattiin asiakastapaamiseksi.`,
      `💡 The after-after-party: <b>${names}</b> went from karaoke to the office sauna, put a sausage on the stove and set off the fire alarm. The taxi was expensed as a client meeting.`) });
    return { m, r, steps, edge: ORANGE };
  },
  q4(rows) {
    const row = rows[0], m = new Map(), r = new Set(), steps = [];
    if (!row) return { m, r, steps: [{ cls: "final", html: L("Ei hajuakaan.", "No idea.") }] };
    const { msg, as_person, p, h, holder } = row, [, rSent, device, rIn, coat] = p;
    const asName = esc(P(as_person).name);
    m.set(nk(msg), GOLD); m.set(nk(as_person), GOLD);
    steps.push({ keys: [nk(msg), nk(as_person)], cls: "intro", html: L(`Kuka kirjoitti tämän klo ${klo(P(msg).t)}? Lähettäjänä lukee <b>${asName}</b>:`, `Who wrote this at ${klo(P(msg).t)}? The sender says <b>${asName}</b>:`) + ` ${q(P(msg).text)}` });
    [[rSent, device, L("Viesti lähti laitteesta:", "The message was sent from:")], [rIn, coat, L("Ja se laite oli:", "And that device was in:")]].forEach(([rel, n, txt]) => {
      r.add(rk(rel)); m.set(nk(n), GOLD);
      steps.push({ keys: [rk(rel), nk(n)], cls: "hop", hop: `−[:${rel.type}]→`, html: `<b>${txt}</b> ${esc(P(n).name)}` });
    });
    r.add(rk(h)); m.set(nk(holder), RED);
    steps.push({ keys: [rk(h), nk(holder)], cls: "bad", hop: `${klo(P(h).t)} −[:HANDED]→`, html: `<b>${L("Mutta takki vaihtoi omistajaa:", "But the coat changed hands:")}</b> ${asName} → <b>${esc(P(holder).name)}</b>` });
    if (row.alibi.length) {
      row.alibi.forEach((e) => m.set(nk(e), GREEN)); m.set(nk(as_person), GREEN);
      steps.push({ keys: [...row.alibi.map(nk), nk(as_person)], cls: "ok", hop: "←[:SHOWS]−",
        html: `<b>${L(`Ja ${asName} itse?`, `And ${asName}?`)}</b> ${row.alibi.map(evLineT).join("")}` });
    }
    steps.push({ keys: [], cls: "final", html: L(`💡 Viestin kirjoitti <b>${esc(row.really)}</b> ${esc(row.sent_as)}n puhelimella, joka oli lainatun takin taskussa.`,
      `💡 <b>${esc(row.really)}</b> wrote it, on ${esc(row.sent_as)}'s phone, which was in the pocket of the borrowed coat.`) });
    return { m, r, steps, edge: GOLD };
  },
};

let trailTimer = [];
function showTrail(title, steps, r) {
  trailTimer.forEach(clearTimeout); trailTimer = [];
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>${esc(title)}</span><button class="x" aria-label="${L("Sulje", "Close")}">×</button></div><ol></ol>` +
    `<p class="proof">Relate · ${nRows(r.rows.length)} · ${fmtMs(r._ms)} ms · ${L("ajettu tässä selaimessa", "ran in this browser")} <button class="linkbtn" data-open>${L("näytä Cypher", "show Cypher")}</button></p>`;
  box.querySelector("[data-open]").onclick = openEngine;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); };
  const ol = box.querySelector("ol");
  steps.forEach((s, i) => trailTimer.push(setTimeout(() => {
    const li = document.createElement("li");
    li.className = `st ${s.cls || ""}`;
    li.innerHTML = `${s.hop ? `<code class="hop">${esc(s.hop)}</code>` : ""}<div>${s.html}</div>`;
    ol.appendChild(li);
    ol.scrollTop = ol.scrollHeight;
  }, i * STEP_MS)));
}

// ---------- tasks: remember one hop at a time ----------
// Each press of "Remember harder!" runs ONE small Cypher query that walks one
// relationship further in the graph. "Solve in one query" runs the multi-hop query.
const lit = new Map();
function light(colors, rels = []) {
  const svg = $("#stage-svg");
  svg.classList.add("dim");
  for (const [k, c] of colors) {
    lit.set(k, c);
    const g = el[k]; if (!g) continue;
    g.style.setProperty("--hc", c); g.style.setProperty("--d", "0ms");
    g.classList.remove("hl"); void g.getBBox(); g.classList.add("hl");
    g.parentNode.appendChild(g);
  }
  const want = new Set(rels);
  graph.forEachEdge((k, a, s, t) => { if (lit.has(s) && lit.has(t) && (colors.has(s) || colors.has(t))) want.add(k); });
  for (const k of want) {
    const E = eel[k]; if (!E || E.path.classList.contains("hl")) continue;
    const [s, t] = graph.extremities(k), cs = lit.get(s), ct = lit.get(t);
    E.path.style.setProperty("--hc", cs && cs === ct ? cs : GOLD); E.path.style.setProperty("--d", "0ms");
    E.path.classList.add("hl"); E.path.setAttribute("marker-end", "url(#arrow)");
    E.label.style.setProperty("--d", "0ms");
    if (rels.includes(k)) E.label.classList.add("hl");
    E.path.parentNode.appendChild(E.path);
  }  focusOn(lit.keys());
}

// A glowing "query cursor" that travels along a relationship: what Relate just walked.
function pulse(k, color = GOLD) {
  const E = eel[k];
  if (!E) return;
  const path = E.path, len = path.getTotalLength();
  const dot = mk("circle", { class: "cursor", r: 7, fill: color }, $("#g-elabels"));
  const t0 = performance.now(), D = 650;
  const f = (now) => {
    const p = Math.min(1, (now - t0) / D), pt = path.getPointAtLength(len * p);
    dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y);
    if (p < 1) requestAnimationFrame(f); else dot.remove();
  };
  requestAnimationFrame(f);
}

const GROANS = L(["Hmm…", "Hetkinen…", "Muisti… pätkii…", "Ai niin!", "Joo joo, nyt muistan…", "Ensin kahvia.", "Okei, okei…"],
  ["Hmm…", "Hang on…", "Memory… buffering…", "Oh right!", "Yes, yes, now I remember…", "Coffee first.", "Okay, okay…"]);
const groan = (i) => GROANS[i % GROANS.length];

const TASKS = [
  {
    id: "q1", title: L("Missä on TJ:n huivi?", "Where's the CEO's scarf?"), icon: "🧣",
    start: { label: L("Muistelu: kenen huivi ja mistä se lähti?", "Remembering: whose scarf, and where did it start?"),
      cypher: "MATCH (scarf:Item {key: 'scarf'})-[:OWNED_BY]->(owner:Person)\nRETURN owner, scarf, datetime('2026-11-27T00:00') AS since" },
    begin(r) {
      const { owner } = r.rows[0];
      this.s = { cur: owner.id, t: "2026-11-27T00:00", hops: 0 };
      return { colors: new Map([[nk(owner), GOLD]]), html: L(`Okei. Huivi. Viimeksi se oli ${esc(P(owner).name)}lla, alkuillasta…`, `Okay. The scarf. Early in the evening ${esc(P(owner).name)} still had it…`) };
    },
    nextQuery() {
      return { label: L(`Muistelu: huivin hyppy ${this.s.hops + 1}`, `Remembering: scarf hop ${this.s.hops + 1}`), params: { cur: this.s.cur, t: this.s.t },
        cypher: "MATCH (cur)-[h:HANDED {item: 'scarf'}]->(next)\nWHERE id(cur) = $cur AND h.t > datetime($t)\nMATCH (e:Evidence {id: h.ev})\nRETURN h, next, e ORDER BY h.t LIMIT 1" };
    },
    step(r, i) {
      if (!r.rows.length) return { done: true, cls: "final", html: L(`💡 Huivin jäljet loppuvat tähän. Se on nyt: <b>${esc(this.s.name || "?")}</b>. ${this.s.hops} hyppyä, jokainen todistettu.`,
        `💡 The trail ends here. The scarf is at: <b>${esc(this.s.name || "?")}</b>. ${this.s.hops} hops, every one backed by evidence.`) };
      const { h, next, e } = r.rows[0];
      this.s = { cur: next.id, t: P(h).t, hops: this.s.hops + 1, name: P(next).name };
      return { colors: new Map([[nk(next), GOLD], [nk(e), ORANGE]]), rels: [rk(h)], cls: "hop", hop: `${klo(P(h).t)} −[:HANDED]→`,
        html: `<b>${groan(i)}</b> → <b>${esc(P(next).name)}</b>${evLine(e)}` };
    },
  },
  {
    id: "q2", title: L("Kuka valehtelee kotiinlähdöstä?", "Who is lying about going home?"), icon: "🕚",
    start: { label: L("Muistelu: kuka väitti mitä?", "Remembering: who claimed what?"), cypher: "MATCH (p:Person)-[:CLAIMS]->(c:Claim {topic: 'went_home'})\nRETURN p, c ORDER BY p.name" },
    begin(r) {
      this.s = { list: r.rows, i: 0, phase: "claim", liars: [] };
      const names = r.rows.map((x) => esc(P(x.p).name)).join(", ");
      return { colors: new Map(), html: L(`Kolme ihmistä sanoo lähteneensä ajoissa: ${names}. Tarkistetaan yksi kerrallaan…`, `Three people say they left early: ${names}. Let's check them one at a time…`) };
    },
    nextQuery() {
      const it = this.s.list[this.s.i];
      if (!it) return null;
      const name = P(it.p).name;
      if (this.s.phase === "claim") return { label: L(`Muistelu: ${name}n väite`, `Remembering: ${name}'s claim`), params: { p: it.p.id },
        cypher: "MATCH (p:Person)-[:CLAIMS]->(c:Claim)-[:IN]->(m:Message)\nWHERE id(p) = $p\nRETURN p, c, m.text AS said" };
      return { label: L(`Muistelu: näkyykö ${name} myöhemmin?`, `Remembering: does ${name} show up later?`), params: { p: it.p.id, left: P(it.c).left_at },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(p) = $p AND e.t > datetime($left) + duration('PT30M')\nRETURN e ORDER BY e.t" };
    },
    step(r, i) {
      const it = this.s.list[this.s.i];
      if (!it) return { done: true, cls: "final", html: this.s.liars.length
        ? L(`💡 Kotiinlähdöstä valehtelee: <b>${esc(this.s.liars.join(" ja "))}</b>.`, `💡 Not telling the truth about going home: <b>${esc(this.s.liars.join(" and "))}</b>.`)
        : L("💡 Kaikki puhuvat totta. Epäilyttävää.", "💡 Everyone is telling the truth. Suspicious.") };
      const name = esc(P(it.p).name);
      if (this.s.phase === "claim") {
        this.s.phase = "check";
        return { colors: new Map([[nk(it.p), GOLD], [nk(it.c), GOLD]]), cls: "hop", hop: "−[:CLAIMS]→",
          html: `<b>${groan(i)}</b> ${name} ${L("väittää", "claims")}: ${q(r.rows[0].said)}` };
      }
      this.s.phase = "claim"; this.s.i++;
      if (!r.rows.length) return { colors: new Map([[nk(it.p), GREEN], [nk(it.c), GREEN]]), cls: "ok", hop: "←[:SHOWS]−",
        html: L(`✅ Ei yhtään kuvaa tai kuittia ${name}sta yli puoli tuntia myöhemmin. Pitää paikkansa.`, `✅ No photo or receipt of ${name} more than 30 minutes later. The story holds.`) };
      this.s.liars.push(P(it.p).name);
      const m = new Map([[nk(it.p), RED], [nk(it.c), RED]]);
      r.rows.forEach((x) => m.set(nk(x.e), RED));
      return { colors: m, cls: "bad", hop: "←[:SHOWS]−",
        html: `<b>${L("…mutta", "…but")}</b> ${r.rows.map(({ e }) => evLineT(e)).join("")}❌ ${L(`${name} ei puhu totta.`, `${name} is not telling the truth.`)}` };
    },
  },
  {
    id: "q5", title: L("Miksi palokunta kävi toimistolla?", "Why did the fire brigade come?"), icon: "🚒",
    start: { label: L("Muistelu: mikä se hälytys oli?", "Remembering: what was that alarm?"), cypher: "MATCH (report:Evidence {kind: 'fire_report'})-[:AT]->(place:Place)\nRETURN report, place" },
    begin(r) {
      const { report, place } = r.rows[0];
      this.s = { phase: 0, report: report.id, t: P(report).t };
      return { colors: new Map([[nk(report), RED], [nk(place), RED]]), html: `${L("Palokunta??", "The fire brigade??")} ${esc(P(place).name)}, ${klo(P(report).t)}: ${q(P(report).text)}` };
    },
    nextQuery() {
      const s = this.s;
      if (s.phase === 0) return { label: L("Muistelu: ketkä olivat paikalla?", "Remembering: who was there?"), params: { report: s.report }, cypher: "MATCH (report:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(report) = $report\nRETURN p" };
      if (s.phase === 1) return { label: L("Muistelu: mitä tapahtui ennen?", "Remembering: what happened before?"), params: { ids: s.ids, t: s.cur },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)\nWHERE id(p) IN $ids AND e.t < datetime($t)\nRETURN e, pl ORDER BY e.t DESC LIMIT 1" };
      if (s.phase === 2) return { label: L("Muistelu: entä hälytyksen jälkeen?", "Remembering: and after the alarm?"), params: { ids: s.ids, t: s.t },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)\nWHERE id(p) IN $ids AND e.t > datetime($t)\nRETURN e, pl ORDER BY e.t LIMIT 1" };
      return null;
    },
    step(r, i) {
      const s = this.s;
      if (s.phase === 0) {
        s.phase = 1; s.ids = r.rows.map((x) => x.p.id); s.names = r.rows.map((x) => P(x.p).name); s.cur = s.t;
        const m = new Map(); r.rows.forEach((x) => m.set(nk(x.p), GOLD));
        return { colors: m, cls: "hop", hop: "−[:SHOWS]→", html: `<b>${groan(i)}</b> ${L("Raportissa näkyvät:", "The report names:")} <b>${esc(s.names.join(L(" ja ", " and ")))}</b>` };
      }
      if (s.phase === 1 && r.rows.length) {
        const { e, pl } = r.rows[0]; s.cur = P(e).t;
        if (P(pl).key === "karaoke") s.phase = 2;
        return { colors: new Map([[nk(e), ORANGE], [nk(pl), GOLD]]), cls: "hop", hop: `${klo(P(e).t)} ←[:SHOWS]− · −[:AT]→`,
          html: `<b>${s.phase === 2 ? L("Ai niin, sitä ennen:", "Oh right, before that:") : L("Hetkinen, sitä ennen:", "Hang on, before that:")}</b> ${esc(P(pl).name)}${evLine(e)}` };
      }
      if (s.phase === 2 && r.rows.length) {
        const { e, pl } = r.rows[0]; s.phase = 3;
        return { colors: new Map([[nk(e), RED], [nk(pl), GOLD]]), cls: "bad", hop: `${klo(P(e).t)} ←[:SHOWS]−`,
          html: `<b>${L("Ja hälytyksen jälkeen:", "And after the alarm:")}</b>${evLine(e)}` };
      }
      return { done: true, cls: "final", html: L(`💡 Jatkojen jatkot: ${esc(s.names.join(" ja "))} lähtivät karaokesta toimiston saunaan, makkara kiukaalle, palokunta paikalle. Taksi kirjattiin "asiakastapaamiseksi".`,
        `💡 The after-after-party: ${esc(s.names.join(" and "))} went from karaoke to the office sauna, a sausage went on the stove, the fire brigade came. The taxi was expensed as a "client meeting".`) };
    },
  },
  {
    id: "q3", title: L("Kenen idea jatkot oikeasti oli?", "Whose after-party idea was it?"), icon: "🎤",
    start: { label: L("Muistelu: kuka huusi jatkoille?", "Remembering: who shouted 'after-party'?"), cypher: "MATCH (m:Message {id: 'M4'})-[:SENT_BY]->(who:Person)\nRETURN m, who" },
    begin(r) {
      const { m, who } = r.rows[0];
      this.s = { cur: m.id, hops: 0, who: P(who).name, whoNode: who };
      return { colors: new Map([[nk(m), GOLD], [nk(who), GOLD]]), html: L(`Kenen idea ne jatkot oli… Muistan vain, että <b>${esc(P(who).name)}</b> huusi`, `Whose idea was the after-party… All I remember is <b>${esc(P(who).name)}</b> shouting`) + ` ${q(P(m).text)}` };
    },
    nextQuery() {
      return { label: L(`Muistelu: mihin viesti ${this.s.hops + 1} vastasi?`, `Remembering: what did message ${this.s.hops + 1} answer?`), params: { cur: this.s.cur },
        cypher: "MATCH (m:Message)-[r:REPLY_TO|INSPIRED_BY]->(earlier:Message)-[:SENT_BY]->(who:Person)\nWHERE id(m) = $cur\nRETURN r, earlier, who" };
    },
    step(r, i) {
      if (!r.rows.length) {
        const n = this.s.whoNode;
        return { done: true, colors: new Map([[nk(n), RED]]), cls: "final", html: L(`💡 Ketju ei jatku pidemmälle. Juurisyy: <b>${esc(this.s.who)}, ${esc(P(n).role)}</b>, ${this.s.hops} hyppyä taaksepäin. TJ hukkasi huivinsa omilla jatkoillaan.`,
          `💡 The thread ends here. Root cause: <b>${esc(this.s.who)}, ${esc(P(n).role)}</b>, ${this.s.hops} hops back. The CEO lost her scarf at her own after-party.`) };
      }
      const { r: rel, earlier, who } = r.rows[0];
      this.s = { cur: earlier.id, hops: this.s.hops + 1, who: P(who).name, whoNode: who };
      const say = { REPLY_TO: L("Se oli vastaus tähän:", "That was a reply to:"), INSPIRED_BY: L("Mutta se idea tuli tästä:", "But the idea came from:") };
      return { colors: new Map([[nk(earlier), GOLD], [nk(who), GOLD]]), rels: [rk(rel)], cls: "hop", hop: `−[:${rel.type}]→`,
        html: `<b>${groan(i)} ${say[rel.type] || ""}</b> <b>${esc(P(who).name)}</b> (${esc(P(earlier).channel)}, ${esc(fmtVal(P(earlier).t))}): ${q(P(earlier).text)}` };
    },
  },
  {
    id: "q4", title: L("Kuka lähetti viestin Maken nimissä?", "Who posted in Make's name?"), icon: "📱",
    start: { label: L("Muistelu: mikä se yöviesti oli?", "Remembering: what was that 3 a.m. message?"), cypher: "MATCH (m:Message {id: 'Y1'})-[:SENT_BY]->(as_person:Person)\nRETURN m, as_person" },
    begin(r) {
      const { m, as_person } = r.rows[0];
      this.s = { phase: 0, m: m.id, t: P(m).t, asP: as_person };
      const nm = esc(P(as_person).name);
      return { colors: new Map([[nk(m), GOLD], [nk(as_person), GOLD]]), html: L(`Joku kirjoitti koko firmalle klo ${klo(P(m).t)}: ${q(P(m).text)} Lähettäjänä lukee ${nm}, mutta hän vannoo ettei ollut hän…`,
        `Someone posted to the whole company at ${klo(P(m).t)}: ${q(P(m).text)} The sender says ${nm}, who swears they didn't send it…`) };
    },
    nextQuery() {
      const s = this.s;
      if (s.phase === 0) return { label: L("Muistelu: mistä laitteesta?", "Remembering: from which device?"), params: { m: s.m }, cypher: "MATCH (m:Message)-[r:SENT_FROM]->(device)\nWHERE id(m) = $m\nRETURN r, device" };
      if (s.phase === 1) return { label: L("Muistelu: missä laite oli?", "Remembering: where was the device?"), params: { x: s.device }, cypher: "MATCH (device)-[r:IN]->(container)\nWHERE id(device) = $x\nRETURN r, container" };
      if (s.phase === 2) return { label: L(`Muistelu: kenellä takki oli klo ${klo(s.t)}?`, `Remembering: who had the coat at ${klo(s.t)}?`), params: { t: s.t },
        cypher: "MATCH (a:Person)-[h:HANDED {item: 'coat'}]->(holder:Person)\nWHERE h.t < datetime($t)\nMATCH (e:Evidence {id: h.ev})\nRETURN a, h, holder, e ORDER BY h.t DESC LIMIT 1" };
      if (s.phase === 3) return { label: L(`Muistelu: missä ${P(s.asP).name} itse oli?`, `Remembering: where was ${P(s.asP).name}?`), params: { p: s.asP.id, from: s.ht, t: s.t },
        cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE id(p) = $p AND e.t > datetime($from) AND e.t < datetime($t)\nRETURN e ORDER BY e.t" };
      return null;
    },
    step(r, i) {
      const s = this.s, asName = esc(P(s.asP).name);
      if (s.phase === 0) {
        const { r: rel, device } = r.rows[0]; s.phase = 1; s.device = device.id;
        return { colors: new Map([[nk(device), GOLD]]), rels: [rk(rel)], cls: "hop", hop: "−[:SENT_FROM]→", html: `<b>${groan(i)}</b> ${L("Viesti lähti laitteesta:", "It was sent from:")} <b>${esc(P(device).name)}</b>` };
      }
      if (s.phase === 1) {
        const { r: rel, container } = r.rows[0]; s.phase = 2;
        return { colors: new Map([[nk(container), GOLD]]), rels: [rk(rel)], cls: "hop", hop: "−[:IN]→", html: `<b>${groan(i)}</b> ${L("Puhelin oli:", "The phone was in:")} <b>${esc(P(container).name)}</b> (${esc(P(rel).note || "")})` };
      }
      if (s.phase === 2) {
        const { h, holder, e } = r.rows[0]; s.phase = 3; s.ht = P(h).t; s.who = P(holder).name;
        return { colors: new Map([[nk(holder), RED], [nk(e), ORANGE]]), rels: [rk(h)], cls: "bad", hop: `${klo(P(h).t)} −[:HANDED]→`,
          html: `<b>${L("Ai niin!", "Oh right!")}</b> ${L("Takki vaihtoi omistajaa ennen viestiä:", "The coat changed hands before the message:")} → <b>${esc(P(holder).name)}</b>${evLine(e)}` };
      }
      if (s.phase === 3) {
        s.phase = 4;
        const m = new Map([[nk(s.asP), GREEN]]); r.rows.forEach(({ e }) => m.set(nk(e), GREEN));
        return { colors: m, cls: "ok", hop: "←[:SHOWS]−", html: `<b>${L(`Ja ${asName} itse?`, `And ${asName}?`)}</b> ${r.rows.map(({ e }) => evLineT(e)).join("") || L("Ei havaintoja.", "No sightings.")}` };
      }
      return { done: true, cls: "final", html: L(`💡 Viestin kirjoitti <b>${esc(s.who)}</b> ${asName}n puhelimella. Puhelin oli lainatun takin sisätaskussa.`,
        `💡 <b>${esc(s.who)}</b> wrote it on ${asName}'s phone. The phone was in the inside pocket of the borrowed coat.`) };
    },
  },
];

let task = null, presses = 0;
const doneTasks = new Set();

function renderTasks() {
  $("#tasks").innerHTML = `<div class="tt">📋 ${L("Sunnuntain kysymykset", "Sunday's questions")}</div>` + TASKS.map((t) =>
    `<button class="task${task && task.id === t.id ? " on" : ""}${doneTasks.has(t.id) ? " done" : ""}" data-id="${t.id}" ${loaded ? "" : "disabled"}>` +
    `<span class="cb">${doneTasks.has(t.id) ? "✓" : ""}</span>${t.icon} ${esc(t.title)}</button>`).join("") +
    `<button class="agentbtn" id="agentbtn" ${loaded ? "" : "disabled"}>🤖 ${L("Miten agentti käyttäisi tätä muistia?", "How would an AI agent use this?")}</button>`;
  $("#agentbtn").onclick = (e) => { e.stopPropagation(); runAgent(); };
  const tk = $("#tasks");
  $("#stage").style.setProperty("--trail-top", `${tk.offsetTop + tk.offsetHeight + 10}px`);
  for (const b of document.querySelectorAll("#tasks .task")) b.onclick = (e) => { e.stopPropagation(); openTask(b.dataset.id); };
}

function addStep(s) {
  const ol = $("#trail ol");
  const li = document.createElement("li");
  li.className = `st ${s.cls || ""}`;
  li.innerHTML = `${s.hop ? `<code class="hop">${esc(s.hop)}</code>` : ""}<div>${s.html}</div>`;
  ol.appendChild(li);
  ol.scrollTop = ol.scrollHeight;
}

function openTask(id) {
  if (!db || !loaded || busy) return;
  agentRun++;
  trailTimer.forEach(clearTimeout); trailTimer = [];
  task = TASKS.find((t) => t.id === id); presses = 0;
  clearPaint(); lit.clear();
  $("#nodeinfo").hidden = true;
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>${task.icon} ${esc(task.title)}</span><button class="x" aria-label="${L("Sulje", "Close")}">×</button></div><ol></ol>` +
    `<div class="acts"><button class="btn think" id="think">🤯 ${L("Muistele kovemmin!", "Remember harder!")}</button>` +
    `<button class="linkbtn" id="solve">⚡ ${L("Anna Relaten ratkaista kerralla", "Let Relate solve it in one query")}</button></div>` +
    `<p class="proof" id="tproof">${L("Jokainen painallus ajaa yhden hypyn Cypher-kyselyn selaimen Relateen.", "Every press runs one single-hop Cypher query in the in-browser Relate.")} <button class="linkbtn" data-open>${L("näytä kyselyt", "show queries")}</button></p>`;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); lit.clear(); task = null; renderTasks(); };
  box.querySelector("[data-open]").onclick = openEngine;
  $("#think").onclick = think;
  $("#solve").onclick = () => solveAll(task);
  const r = exec(task.start.label, task.start.cypher);
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const s = task.begin(r);
  addStep({ cls: "intro", html: `${FOG} ${s.html}` });
  light(s.colors);
  renderTasks();
  reveal(box);
}

function think() {
  if (!task || !db) return;
  const nq = task.nextQuery();
  const r = nq ? exec(nq.label, nq.cypher, nq.params) : { rows: [] };
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const s = task.step(r, presses++);
  if (s.colors) light(s.colors, s.rels || []);
  (s.rels || []).forEach((k) => pulse(k, [...s.colors.values()][0]));
  if (nq) s.hop = `${s.hop || ""}${s.hop ? " · " : ""}${nRows(r.rows.length)} · ${fmtMs(r._ms)} ms`;
  addStep(s);
  if (nq) showHop(nq.cypher, r);
  const st = $("#stage");
  st.classList.remove("shake"); void st.offsetWidth; st.classList.add("shake");
  $("#tproof").innerHTML = `${L("Painallus", "Press")} ${presses}: ${nq ? `${nRows(r.rows.length)} · ${fmtMs(r._ms)} ms` : L("ei enää kysyttävää", "nothing left to ask")} · ${L("selaimen Relate", "in-browser Relate")} <button class="linkbtn" data-open>${L("näytä kyselyt", "show queries")}</button>`;
  $("#tproof [data-open]").onclick = openEngine;
  if (s.done) finish();
}

// Caption on the graph: the pattern Relate just matched for this press.
function showHop(cypher, r) {
  const m = cypher.match(/MATCH ([^\n]+)/);
  const h = $("#hopcap");
  h.innerHTML = `<span class="k">${L("Relate kävi:", "Relate walked:")}</span> <code>${highlight(m ? m[1] : cypher.split("\n")[0])}</code> <span class="dim">→ ${nRows(r.rows.length)}, ${fmtMs(r._ms)} ms</span>`;
  h.hidden = false;
  h.classList.remove("in"); void h.offsetWidth; h.classList.add("in");
}

function finish() {
  doneTasks.add(task.id);
  $("#think").disabled = true; $("#think").textContent = L("✓ Muistettu!", "✓ Remembered!");
  $("#solve").remove();
  renderTasks();
}

// One multi-hop query does what all the button mashing did.
function solveAll(t) {
  const qq = QUESTIONS.find((x) => x.id === t.id);
  const r = exec(`${L("Kerralla", "One query")}: ${qq.label}`, qq.cypher);
  if (r.error) { addStep({ cls: "bad", html: esc(r.error) }); return; }
  const sol = SOLVERS[t.id](r.rows);
  clearPaint(); lit.clear();
  paint(sol.m, sol.r, sol.edge, sol.steps.map((s) => s.keys || []));
  showTrail(`${t.icon} ${t.title} · ${L("kerralla", "one query")}`, sol.steps, r);
  doneTasks.add(t.id);
  renderTasks();
}

// ---------- agent: the same graph as memory for an AI agent ----------
// A scripted demo agent. Its tool calls are real queries against this tab's Relate;
// the wording around them is pre-written (no LLM call, no API key).
// A real agent would get the same two tools from Relate's MCP server.
const EXPENSE = L(["yrityskortilla", "kuluraportissa"], ["company card", "expense report"]);
const AGENT = [
  { think: L("Tehtävä: kirjoita HR:lle maanantain tilannekatsaus pikkujouluista. En muista mitään, joten katson ensin, mitä muistissa on.",
    "Task: write HR a Monday summary of the party. I remember nothing, so first I look at what the memory holds.") },
  { tool: "get_schema", label: L("Agentti: get_schema()", "Agent: get_schema()"), cypher: "CALL db.labels() YIELD label\nRETURN collect(label) AS labels",
    after: "CALL db.relationshipTypes() YIELD relationshipType\nRETURN collect(relationshipType) AS types",
    sum: (r, r2) => `${L("Solmut", "Nodes")}: ${r.rows[0].labels.join(", ")}. ${L("Suhteet", "Relationships")}: ${r2.rows[0].types.join(", ")}.` },
  { think: L("Ristiriidat ensin: kenen väite kotiinlähdöstä ei täsmää todisteisiin?", "Contradictions first: whose claim about going home doesn't match the evidence?") },
  { tool: "read_cypher", q: "q2", sum: (r) => L(`${r.rows.filter((x) => !x.holds).map((x) => x.who).join(" ja ")} eivät puhu totta.`, `${r.rows.filter((x) => !x.holds).map((x) => x.who).join(" and ")} are not telling the truth.`),
    paint: (r) => { const m = new Map(); r.rows.forEach((x) => { const c = x.holds ? GREEN : RED; m.set(nk(x.p), c); m.set(nk(x.c), c); x.contradictions.forEach((e) => m.set(nk(e), RED)); }); return m; } },
  { think: L("Palokunnan käynti on kiinteistöasia. Haetaan aikajana.", "The fire brigade visit is a facilities issue. Get the timeline.") },
  { tool: "read_cypher", q: "q5", sum: (r) => `${r.rows[0].present.map((x) => P(x).name).join(L(" ja ", " and "))}: ${r.rows[0].timeline.map((x) => `${klo(P(x.e).t)} ${P(x.pl).name}`).join(" → ")}.`,
    paint: (r) => { const m = new Map(); const x = r.rows[0]; m.set(nk(x.report), RED); x.present.forEach((p) => m.set(nk(p), GOLD)); x.timeline.forEach(({ e, pl }) => { m.set(nk(e), ORANGE); m.set(nk(pl), GOLD); }); return m; } },
  { think: L("Koko firmalle lähti yöllä viesti palkankorotuksista. Kuka sen oikeasti lähetti?", "A 3 a.m. message promised the whole company a pay rise. Who really sent it?") },
  { tool: "read_cypher", q: "q4", sum: (r) => L(`Lähettäjänä ${r.rows[0].sent_as}, mutta puhelin oli takissa, joka oli ${r.rows[0].really}lla.`, `Sent as ${r.rows[0].sent_as}, but the phone was in the coat ${r.rows[0].really} was wearing.`),
    paint: (r) => { const m = new Map(); const x = r.rows[0]; idsIn(x.p).n.forEach((k) => m.set(k, GOLD)); m.set(nk(x.holder), RED); m.set(nk(x.as_person), GREEN); return m; } },
  { think: L("Lopuksi rahat: mitä on maksettu yrityksen piikkiin?", "Finally the money: what was charged to the company?") },
  { tool: "read_cypher", label: L("Agentti: read_cypher(kulut)", "Agent: read_cypher(expenses)"), params: { a: EXPENSE[0], b: EXPENSE[1] },
    cypher: "MATCH (e:Evidence)-[:SHOWS]->(p:Person)\nWHERE e.text CONTAINS $a OR e.text CONTAINS $b\nRETURN p.name AS who, e.label AS doc, e.text AS note, e",
    sum: (r) => r.rows.map((x) => `${x.who}: ${x.note}`).join(" · "),
    paint: (r) => new Map(r.rows.map((x) => [nk(x.e), RED])) },
  { memo: true },
];

let agentRun = 0;
function runAgent() {
  if (!db || !loaded || busy) return;
  const id = ++agentRun;
  $("#hopcap").hidden = true;
  trailTimer.forEach(clearTimeout); trailTimer = [];
  task = null; clearPaint(); lit.clear(); renderTasks();
  $("#nodeinfo").hidden = true;
  const box = $("#trail");
  box.hidden = false;
  box.innerHTML = `<div class="th"><span>🤖 ${L("Agentti käyttää graafia muistinaan", "An agent uses the graph as its memory")}</span><button class="x" aria-label="${L("Sulje", "Close")}">×</button></div><ol></ol>` +
    `<p class="proof">${L("Käsikirjoitettu esimerkkiagentti: työkalukutsut ajetaan oikeasti tämän välilehden Relateen, sanamuodot on kirjoitettu valmiiksi. Oikea LLM-agentti saa samat työkalut",
      "A scripted example agent: the tool calls really run against Relate in this tab, the wording is pre-written (no LLM, no API key). A real LLM agent gets the same tools")} (<code>get_schema</code>, <code>read_cypher</code>) ${L("Relaten MCP-palvelimelta.", "from Relate's MCP server.")} <button class="linkbtn" data-open>${L("näytä kyselyt", "show queries")}</button></p>`;
  box.querySelector(".x").onclick = () => { agentRun++; trailTimer.forEach(clearTimeout); box.hidden = true; clearPaint(); };
  reveal(box);
  box.querySelector("[data-open]").onclick = openEngine;
  const found = {};
  AGENT.forEach((a, i) => trailTimer.push(setTimeout(() => {
    if (id !== agentRun || !db) return;
    if (a.think) return addStep({ cls: "intro agent", html: `💭 ${esc(a.think)}` });
    if (a.memo) {
      return addStep({ cls: "final", html: `📝 <b>${L("Muistio HR:lle, ma 30.11.", "Memo to HR, Mon 30 Nov")}</b><ul class="memo">` +
        `<li>${L("Kotiinlähtö", "Going home")}: ${esc(found.q2 || "")}</li><li>${L("Toimiston sauna", "Office sauna")}: ${esc(found.q5 || "")} ${L("Kulkuoikeudet ja kuluraportti tarkistettava.", "Check door access rights and the expense report.")}</li>` +
        `<li>${L("Yöviesti #koko-firma", "3 a.m. post in #all-company")}: ${esc(found.q4 || "")} ${L("Viesti ei ole yhtiön kanta palkoista.", "The message is not the company's position on pay.")}</li><li>${L("Kulut", "Expenses")}: ${esc(found.expenses || "")}</li></ul>` +
        L("Jokainen kohta perustuu yllä oleviin kyselyihin, ei muistikuviin.", "Every point comes from the queries above, not from anyone's memory.") });
    }
    const qq = a.q ? QUESTIONS.find((x) => x.id === a.q) : null;
    const cypher = qq ? qq.cypher : a.cypher, label = a.label || `${L("Agentti", "Agent")}: read_cypher(${qq.label})`;
    const r = exec(label, cypher, a.params);
    if (r.error) return addStep({ cls: "bad", html: esc(r.error) });
    let sum;
    if (a.after) { const r2 = exec(L("Agentti: get_schema()", "Agent: get_schema()"), a.after); sum = a.sum(r, r2); } else sum = a.sum(r);
    found[a.q || "expenses"] = sum;
    if (a.paint) { clearPaint(); light(a.paint(r)); }
    const first = cypher.split("\n")[0];
    addStep({ cls: "hop tool", hop: `🔧 ${a.tool} · ${nRows(r.rows.length)} · ${fmtMs(r._ms)} ms`,
      html: `<code class="call">${highlight(first.length > 60 ? first.slice(0, 59) + "…" : first)}</code><span class="ev">→ ${esc(sum)}</span>` });
  }, i * 1300)));
}

function inspect(k) {
  const id = Number(k.slice(1));
  const r = exec(L("Klikattu solmu", "Clicked node"), "MATCH (n) WHERE id(n) = $id\nOPTIONAL MATCH (n)-[r]-(m)\nRETURN n, collect({type: type(r), out: startNode(r) = n, m: m}) AS neighbours", { id });
  if (r.error || !r.rows.length) return;
  const n = r.rows[0].n, nb = r.rows[0].neighbours.filter((x) => x.m);
  const box = $("#nodeinfo");
  box.hidden = false;
  const props = Object.entries(n.properties).filter(([key]) => key !== "icon");
  box.innerHTML = `<button class="x" aria-label="${L("Sulje", "Close")}">×</button><h3>${esc(iconFor(n.labels[0], n.properties))} ${esc(n.properties.name || labelFor(n.labels[0], n.properties))} <small>:${esc(n.labels[0])}</small></h3>` +
    `<table>${props.map(([key, v]) => `<tr><th>${esc(key)}</th><td>${esc(fmtVal(v))}</td></tr>`).join("")}</table>` +
    `<ul>${nb.map((x) => `<li><code>${x.out ? `—[:${esc(x.type)}]→` : `←[:${esc(x.type)}]—`}</code> ${esc(iconFor(x.m.labels[0], x.m.properties))} ${esc(x.m.properties.name || labelFor(x.m.labels[0], x.m.properties))}</li>`).join("")}</ul>`;
  box.querySelector(".x").onclick = () => { box.hidden = true; clearPaint(); };
  const m = new Map([[k, GOLD]]);
  nb.forEach((x) => m.set(`n${x.m.id}`, ORANGE));
  paint(m, new Set(), GOLD, [[k]]);
  reveal(box);
}

function openEngine() { $("#engine").classList.add("open"); $("#scrim").hidden = false; }
function closeEngine() { $("#engine").classList.remove("open"); $("#scrim").hidden = true; }

// ---------- load ----------
async function load() {
  if (busy) return;
  busy = true;
  $("#load").disabled = true;
  reveal($("#stage"));
  $("#tick").classList.remove("dead");
  $("#dot").classList.remove("off");
  if (!db) {
    db = new RelateDb();
    logEntry({ label: "new RelateDb()", note: L("Uusi tyhjä kanta WebAssembly-muistiin (:memory:).", "A new empty database in WebAssembly memory (:memory:).") });
  }
  netBase = performance.getEntriesByType("resource").length;
  clearPaint(); syncLogged = false;
  for (const s of STEPS) {
    exec(`${L("Lataus", "Load")}: ${s.label}`, s.cypher, s.params);
    await sleep(380);
  }
  loaded = true; busy = false;
  $("#load").textContent = L("✓ Pikkujoulut ladattu kantaan", "✓ Party loaded into the database");
  renderTasks();
}

// ---------- own queries ----------
const CHIPS = [
  { label: L("➕ Uusi vihje: Sanna nakkikioskilla 01.10", "➕ New tip: Sanna at the hot-dog kiosk at 01:10"), cypher: `MATCH (s:Person {key: 'Sanna'}), (pl:Place {key: 'kiosk'})
CREATE (e:Evidence {id: 'E16', kind: 'photo', label: '${L("kuva", "photo")}', t: datetime('2026-11-28T01:10'),
  text: '${L("Lukijan vihje: Sanna jonottaa nakkikioskilla.", "Reader tip: Sanna queueing at the hot-dog kiosk.")}'})-[:AT]->(pl),
  (e)-[:SHOWS]->(s)
RETURN e`, after: L("Avaa nyt uudelleen kysymys “Kuka valehtelee kotiinlähdöstä?”", "Now open “Who is lying about going home?” again") },
  { label: L("Kuka oli missä klo 00–02?", "Who was where 00:00–02:00?"), cypher: `MATCH (e:Evidence)-[:SHOWS]->(p:Person), (e)-[:AT]->(pl:Place)
WHERE e.t >= datetime('2026-11-28T00:00') AND e.t < datetime('2026-11-28T02:00')
RETURN substring(toString(e.t), 11, 5) AS time, p.name AS who, pl.name AS place, e.label AS evidence
ORDER BY time` },
  { label: L("Skeema", "Schema"), cypher: `MATCH (n) RETURN labels(n)[0] AS label, count(*) AS nodes ORDER BY nodes DESC` },
  { label: L("Relate-versio", "Relate version"), cypher: `CALL dbms.components() YIELD name, versions RETURN name, versions` },
];

// ---------- start ----------
// Static page text is English in index.html; elements with data-fi get the Finnish version.
function applyLang() {
  document.documentElement.lang = LANG;
  if (LANG === "fi") {
    for (const e of document.querySelectorAll("[data-fi]")) e.innerHTML = e.dataset.fi;
    for (const e of document.querySelectorAll("[data-fi-title]")) e.title = e.dataset.fiTitle;
    const fi = document.querySelector("meta[name=description]")?.dataset.fiContent;
    if (fi) document.querySelector("meta[name=description]").content = fi;
  }
  for (const a of document.querySelectorAll(".langs a")) a.classList.toggle("on", a.dataset.lang === LANG);
}

function renderStatic() {
  applyLang();
  $("#sunday").innerHTML = SUNDAY.map(([who, t, txt]) =>
    `<div class="msg"><b>${esc(who)}</b><span>${esc(txt)}</span><time>${esc(LANG === "fi" ? t : t.replace(".", ":"))}</time></div>`).join("");
  renderTasks();
  $("#legend").innerHTML = Object.entries(STYLE).map(([k, v]) => `<span><i style="background:${v.c}"></i>${NAMES[k]}</span>`).join("");
  $("#stage").addEventListener("click", (e) => { if (!e.target.isConnected || e.target.closest(".card, .tick")) return; clearPaint(); $("#nodeinfo").hidden = true; });
  for (const b of document.querySelectorAll("[data-open-engine]")) b.onclick = openEngine;
  $("#engine-close").onclick = closeEngine;
  $("#scrim").onclick = closeEngine;
  snow();
  $("#chips").innerHTML = CHIPS.map((c, i) => `<button class="chip" data-i="${i}">${esc(c.label)}</button>`).join("");
  for (const b of document.querySelectorAll("#chips .chip")) b.onclick = () => {
    const c = CHIPS[Number(b.dataset.i)];
    $("#cq").value = c.cypher;
    runOwn(c.after);
  };
  $("#runcq").onclick = () => runOwn();
  $("#load").onclick = load;
}
function runOwn(after) {
  if (!db || !loaded) { logEntry({ label: L("Oma kysely", "Your query"), note: L("Kanta on tyhjä. Paina ensin Lataa.", "The database is empty. Press Load first.") }); return; }
  const r = exec(L("Oma kysely", "Your query"), $("#cq").value, null, after ? esc(after) : "");
  if (!r.error) { const ids = idsIn(r.rows); if (ids.n.size) paint(new Map([...ids.n].map((k) => [k, GOLD])), ids.r, GOLD); }
}

async function start() {
  renderStatic();
  try {
    wasm = await init();
    db = new RelateDb();
    const r = run("CALL dbms.components() YIELD name, versions RETURN name, versions");
    const rel = r.rows.find((x) => x.name === "Relate");
    $("#ver").textContent = `Relate ${rel ? rel.versions[0] : "?"} · WebAssembly · :memory: · ${L("yksi välilehti", "one browser tab")}`;
    $("#tick-ver").textContent = `Relate ${rel ? rel.versions[0] : "?"} · WASM`;
    logEntry({ label: L("Yhteys kantaan", "Connected to the database"), cypher: "CALL dbms.components() YIELD name, versions RETURN name, versions", r, ms: r._ms,
      note: L("Kanta käynnistyi tähän välilehteen. Se on tyhjä, kunnes lataat pikkujoulut.", "The database started inside this tab. It stays empty until you load the party.") });
    netBase = performance.getEntriesByType("resource").length;
    $("#m-nodes").textContent = "0"; $("#m-rels").textContent = "0";
    meters();
    $("#load").disabled = false;
    $("#load").textContent = L("🎄 Lataa Fiktio Oy:n pikkujoulut", "🎄 Load Fiktio Ltd's office party");
    $("#dot").classList.add("on");
  } catch (e) {
    $("#ver").textContent = `${L("WASM ei käynnistynyt", "WASM failed to start")}: ${e.message}`;
    $("#load").textContent = L("Selain ei tue WebAssemblyä", "This browser can't run WebAssembly");
  }
}
start();
