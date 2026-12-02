// İzmir Şehir Nabzı: the website. Plain JavaScript, no framework; data comes from /api.
"use strict";

const $ = (sel) => document.querySelector(sel);
const SVG_NS = "http://www.w3.org/2000/svg";
const DAY_MS = 864e5;

// ---------- Formatting (Turkish) ----------
const fmtPct = new Intl.NumberFormat("tr-TR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtNum = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const fmtMoney = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });
const fmtMonth = new Intl.DateTimeFormat("tr-TR", { month: "short" });

const pct = (v) => fmtPct.format(v / 100);           // 39.4 -> "%39,4"
const tl = (v) => `${fmtMoney.format(v)} TL`;
const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayLabel = (s) => fmtDay.format(parseDate(s));

function titleCase(text) {
  return text.toLocaleLowerCase("tr").replace(/(^|[\s(\-\/])(\S)/g, (_, a, b) => a + b.toLocaleUpperCase("tr"));
}

const UNITS = { KG: "kg", ADET: "adet", "BAĞ": "bağ" };
const unitLabel = (u) => UNITS[u] || u.toLocaleLowerCase("tr");
const MARKETS = { produce: "Sebze-meyve", fish: "Balık" };

// The municipality writes station names without Turkish letters.
const STATIONS = {
  CIGLI: "Çiğli", SIRINYER: "Şirinyer", GUZELYALI: "Güzelyalı", KARSIYAKA: "Karşıyaka",
  BAYRAKLI: "Bayraklı", BORNOVA: "Bornova", BERGAMA: "Bergama", ALSANCAK: "Alsancak",
  GAZIEMIR: "Gaziemir", KEMALPASA: "Kemalpaşa", TORBALI: "Torbalı", ALIAGA: "Aliağa",
  SEFERIHISAR: "Seferihisar", KONAK: "Konak",
};
const stationName = (s) => STATIONS[s.toUpperCase()] || titleCase(s);

// WHO 2021 air quality guidelines, 24-hour mean (µg/m³).
const WHO_DAILY = { PM10: 45, SO2: 40 };

// ---------- Small helpers ----------
async function getJSON(path, params = {}, signal) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") url.searchParams.set(k, v);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url.pathname}`);
  return res.json();
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("aria-") || k.startsWith("data-") || k === "role") node.setAttribute(k, v);
    else node[k] = v;
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
}

function svg(tag, attrs, parent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.append(node);
  return node;
}

function showError(host, message) {
  host.replaceChildren(el("p", { class: "error", text: message }));
}

function pressOnly(group, button) {
  for (const b of group.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b === button));
}

// ---------- Line chart (SVG, drawn by hand) ----------
function niceStep(range, count) {
  const raw = range / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}

function timeTicks(t0, t1) {
  const days = (t1 - t0) / DAY_MS;
  const ticks = [];
  if (days > 365 * 3) {
    const every = days > 365 * 9 ? 2 : 1;
    for (let y = new Date(t0).getFullYear() + 1; ; y += every) {
      const t = new Date(y, 0, 1).getTime();
      if (t > t1) break;
      ticks.push({ t, label: String(y) });
    }
    return ticks;
  }
  const every = days > 540 ? 6 : days > 200 ? 3 : 1;
  const start = new Date(t0);
  let d = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  while (d.getMonth() % every !== 0) d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  for (; d.getTime() <= t1; d = new Date(d.getFullYear(), d.getMonth() + every, 1)) {
    const month = fmtMonth.format(d).replace(".", "");
    ticks.push({ t: d.getTime(), label: d.getMonth() === 0 || ticks.length === 0 ? `${month} ${d.getFullYear()}` : month });
  }
  return ticks;
}

function nearest(points, t) {
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < t) lo = mid; else hi = mid;
  }
  return Math.abs(points[lo].t - t) <= Math.abs(points[hi].t - t) ? lo : hi;
}

/**
 * rows: [{date, ...}] oldest first.
 * o: {value, low?, high?, fmt, tick, yMin?, yMax?, label, empty}
 */
function lineChart(host, rows, o) {
  host.replaceChildren();
  host.style.setProperty("--series", `var(${host.dataset.color})`);
  if (!rows.length) { host.append(el("p", { class: "empty", text: o.empty })); return; }

  const W = Math.max(host.clientWidth, 300);
  const H = W < 560 ? 230 : 300;
  const m = { t: 14, r: W < 560 ? 70 : 84, b: 30, l: 46 };
  const pts = rows.map((r) => ({ t: parseDate(r.date).getTime(), y: r[o.value], lo: o.low ? r[o.low] : null, hi: o.high ? r[o.high] : null, date: r.date }));
  const t0 = pts[0].t, t1 = pts.length > 1 ? pts.at(-1).t : pts[0].t + DAY_MS;

  const yMin = o.yMin ?? 0;
  let yMax = o.yMax ?? Math.max(...pts.map((p) => p.hi ?? p.y));
  const step = niceStep(Math.max(yMax - yMin, 1), 4);
  if (o.yMax === undefined) yMax = Math.ceil(yMax / step) * step || step;

  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const Y = (v) => m.t + (1 - (v - yMin) / (yMax - yMin)) * (H - m.t - m.b);
  const xy = (p, v) => `${X(p.t).toFixed(1)},${Y(v).toFixed(1)}`;

  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", tabindex: "0", "aria-label": o.label });

  for (let v = yMin; v <= yMax + step / 1000; v += step) {
    svg("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }, chart);
    svg("text", { x: m.l - 8, y: Y(v), class: "tick", "text-anchor": "end", "dominant-baseline": "middle" }, chart).textContent = o.tick(v);
  }
  for (const k of timeTicks(t0, t1)) {
    svg("text", { x: X(k.t), y: H - 8, class: "tick", "text-anchor": "middle" }, chart).textContent = k.label;
  }

  // Days without data are not bridged: a gap longer than maxGapDays breaks the line,
  // so the chart never draws values that were not measured.
  const maxGap = (o.maxGapDays ?? 10) * DAY_MS;
  const segments = [];
  for (const p of pts) {
    const current = segments.at(-1);
    if (current && p.t - current.at(-1).t <= maxGap) current.push(p); else segments.push([p]);
  }
  const fills = segments.map((s) => o.low
    ? `M${s.map((p) => xy(p, p.hi)).join("L")}L${s.slice().reverse().map((p) => xy(p, p.lo)).join("L")}Z`
    : `M${X(s[0].t)},${Y(yMin)}L${s.map((p) => xy(p, p.y)).join("L")}L${X(s.at(-1).t)},${Y(yMin)}Z`);
  svg("path", { d: fills.join(""), class: o.low ? "band" : "area" }, chart);
  svg("path", { d: segments.map((s) => `M${s.map((p) => xy(p, p.y)).join("L")}`).join(""), class: "line" }, chart);
  for (const s of segments) {
    if (s.length === 1) svg("circle", { cx: X(s[0].t), cy: Y(s[0].y), r: 2, class: "dot" }, chart);   // a lone day still shows
  }

  const last = pts.at(-1);
  svg("circle", { cx: X(last.t), cy: Y(last.y), r: 4, class: "dot" }, chart);
  svg("text", { x: X(last.t) + 9, y: Y(last.y), class: "endlabel", "dominant-baseline": "middle" }, chart).textContent = o.fmt(last.y);

  // Hover and keyboard: a crosshair that snaps to the nearest day, with one tooltip.
  const cross = svg("line", { y1: m.t, y2: H - m.b, class: "cross", visibility: "hidden" }, chart);
  const hoverDot = svg("circle", { r: 4, class: "dot", visibility: "hidden" }, chart);
  const tip = el("div", { class: "tip", hidden: true });
  host.append(chart, tip);

  let index = pts.length - 1;
  function show(i) {
    index = Math.max(0, Math.min(pts.length - 1, i));
    const p = pts[index];
    const x = X(p.t);
    const scale = chart.getBoundingClientRect().width / W || 1;
    for (const [node, attrs] of [[cross, { x1: x, x2: x }], [hoverDot, { cx: x, cy: Y(p.y) }]]) {
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      node.setAttribute("visibility", "visible");
    }
    tip.replaceChildren(
      el("strong", { text: o.fmt(p.y) }),
      o.low ? el("span", { text: `${o.fmt(p.lo)} ile ${o.fmt(p.hi)} arası` }) : null,
      el("span", { text: dayLabel(p.date) }),
    );
    tip.hidden = false;
    const px = x * scale;
    const left = px > host.clientWidth / 2 ? px - tip.offsetWidth - 12 : px + 12;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${m.t * scale}px`;
  }
  function hide() {
    cross.setAttribute("visibility", "hidden");
    hoverDot.setAttribute("visibility", "hidden");
    tip.hidden = true;
  }
  chart.addEventListener("pointermove", (e) => {
    const r = chart.getBoundingClientRect();
    const x = (e.clientX - r.left) * (W / r.width);
    show(nearest(pts, t0 + ((x - m.l) / (W - m.l - m.r)) * (t1 - t0)));
  });
  chart.addEventListener("pointerleave", hide);
  chart.addEventListener("focus", () => show(index));
  chart.addEventListener("blur", hide);
  chart.addEventListener("keydown", (e) => {
    const moves = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: pts.length - 1 };
    if (e.key in moves) { e.preventDefault(); show(moves[e.key]); }
  });
}

// The same numbers as a table, newest first, so nothing depends on hovering.
function renderTable(host, rows, columns) {
  const MAX = 400;
  const shown = rows.slice(-MAX).reverse();
  const table = el("table", {},
    el("thead", {}, el("tr", {}, ...columns.map((c) => el("th", { scope: "col", text: c.title })))),
    el("tbody", {}, ...shown.map((r) => el("tr", {}, ...columns.map((c) => el("td", { text: c.format(r) }))))),
  );
  host.replaceChildren(el("div", { class: "table-scroll" }, table));
  if (rows.length > MAX) host.append(el("p", { class: "note", text: `Son ${MAX} gün gösteriliyor; tamamı API'de.` }));
}

// Re-draw charts when their width changes (phone rotation, window resize).
const redraws = new Map();
const resizer = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const draw = redraws.get(entry.target);
    if (draw && Math.abs(entry.contentRect.width - (entry.target._lastWidth || 0)) > 4) {
      entry.target._lastWidth = entry.contentRect.width;
      draw();
    }
  }
});
function drawLater(host, draw) {
  redraws.set(host, draw);
  host._lastWidth = host.clientWidth;
  resizer.observe(host);
  draw();
}

// ---------- Dams ----------
const dams = { list: [], selected: null, range: "1y" };

function shortDamName(name) {
  return name.replace(/\s+(Barajı|Göleti)$/u, "");
}

async function loadDams() {
  try {
    dams.list = await getJSON("/api/dams");
  } catch {
    $("#dam-headline").textContent = "Baraj verileri şu an yüklenemedi.";
    $("#dam-sub").textContent = "Birkaç dakika sonra sayfayı yenileyin.";
    return;
  }
  const withData = dams.list.filter((d) => d.latest_date);
  const newest = withData.reduce((a, d) => (d.latest_date > a ? d.latest_date : a), "");
  const cutoff = isoDate(addDays(parseDate(newest), -30));
  const active = withData.filter((d) => d.latest_date >= cutoff).sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const stale = withData.filter((d) => d.latest_date < cutoff);

  const lead = active.find((d) => d.name.startsWith("Tahtalı")) || active[0];
  if (!lead) { $("#dam-headline").textContent = "Henüz baraj ölçümü yok."; return; }

  const today = isoDate(new Date());
  const yesterday = isoDate(addDays(new Date(), -1));
  const when = lead.latest_date === today ? "bugün" : lead.latest_date === yesterday ? "dün" : `${dayLabel(lead.latest_date)} ölçümüne göre`;
  $("#dam-headline").textContent = `${lead.name} ${when} ${pct(lead.occupancy_rate)} dolu.`;
  $("#dam-sub").textContent = lead.year_ago_rate !== null
    ? `Bir yıl önce aynı günlerde doluluk ${pct(lead.year_ago_rate)} idi. Diğer barajlar aşağıda; birini seçince geçmişi açılır.`
    : "Diğer barajlar aşağıda; birini seçince geçmişi açılır.";

  const gauges = $("#gauges");
  gauges.replaceChildren(...active.map((d, i) => {
    const tank = el("span", { class: "g-tank" }, el("span", { class: "g-water" }));
    tank.firstChild.style.setProperty("--level", d.occupancy_rate / 100);
    tank.firstChild.style.setProperty("--i", i);
    if (d.year_ago_rate !== null) {
      const mark = el("span", { class: "g-mark" });
      mark.style.setProperty("--mark", d.year_ago_rate / 100);
      tank.append(mark);
    }
    const label = `${d.name}, ${pct(d.occupancy_rate)} dolu` + (d.year_ago_rate !== null ? `, bir yıl önce ${pct(d.year_ago_rate)}` : "");
    const button = el("button", { type: "button", class: "gauge", "aria-pressed": "false", "aria-label": label, title: label },
      el("span", { class: "g-value", text: pct(d.occupancy_rate) }),
      tank,
      el("span", { class: "g-name", text: shortDamName(d.name) }),
    );
    button.addEventListener("click", () => selectDam(d));
    button._dam = d;
    return button;
  }));

  $("#dam-note").textContent = stale.length
    ? `Son 30 günde ölçümü yayımlanmayan: ${stale.map((d) => `${d.name} (son ölçüm ${dayLabel(d.latest_date)})`).join(", ")}.`
    : "";

  selectDam(lead);
}

async function selectDam(dam) {
  dams.selected = dam;
  for (const g of document.querySelectorAll(".gauge")) g.setAttribute("aria-pressed", String(g._dam === dam));
  await drawDamChart();
}

async function drawDamChart() {
  const dam = dams.selected;
  const host = $("#dam-chart");
  const end = parseDate(dam.latest_date);
  const start = dams.range === "all" ? "2010-01-01"
    : isoDate(addDays(end, dams.range === "5y" ? -5 * 365 : -365));
  $("#dam-chart-title").textContent = `${dam.name} doluluk oranı`;
  host.classList.add("loading");
  let rows;
  try {
    rows = await getJSON(`/api/dams/${dam.id}/readings`, { start, end: dam.latest_date });
  } catch {
    showError(host, "Bu barajın geçmişi yüklenemedi. Başka bir aralık seçin ya da sayfayı yenileyin.");
    host.classList.remove("loading");
    return;
  }
  if (dams.selected !== dam) return;          // the user picked another dam meanwhile
  host.classList.remove("loading");
  drawLater(host, () => lineChart(host, rows, {
    value: "occupancy_rate", fmt: pct, tick: (v) => `%${fmtNum.format(v)}`, yMin: 0, yMax: 100, maxGapDays: 7,
    label: `${dam.name} doluluk oranı, ${dayLabel(rows[0]?.date ?? dam.latest_date)} ile ${dayLabel(dam.latest_date)} arası`,
    empty: "Bu aralıkta ölçüm yok.",
  }));
  renderTable($("#dam-table"), rows, [
    { title: "Tarih", format: (r) => dayLabel(r.date) },
    { title: "Doluluk", format: (r) => pct(r.occupancy_rate) },
  ]);
}

$("#dam-range").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !dams.selected) return;
  pressOnly(e.currentTarget, b);
  dams.range = b.dataset.range;
  drawDamChart();
});

// ---------- Market prices: search with suggestions ----------
const market = { filter: "", product: null, rows: [], range: "1y", options: [], active: -1, controller: null, timer: 0 };
const input = $("#product-search");
const list = $("#product-options");

function openList() { list.hidden = false; input.setAttribute("aria-expanded", "true"); }
function closeList() {
  list.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
  market.active = -1;
}

// Bold the part of the name the user typed.
function highlighted(name, query) {
  const shown = titleCase(name);
  const at = name.indexOf(query.toLocaleUpperCase("tr"));
  if (at < 0) return [shown];
  return [shown.slice(0, at), el("mark", { text: shown.slice(at, at + query.length) }), shown.slice(at + query.length)];
}

function optionMeta(p) {
  const recent = p.latest_date && p.latest_date >= isoDate(addDays(new Date(), -30));
  if (!p.latest_date) return MARKETS[p.market];
  return recent
    ? `${MARKETS[p.market]}, ${tl(p.latest_avg_price)}/${unitLabel(p.unit)}`
    : `${MARKETS[p.market]}, son fiyat ${dayLabel(p.latest_date)}`;
}

function renderOptions(query) {
  if (!market.options.length) {
    list.replaceChildren(el("li", { class: "message", role: "option", "aria-disabled": "true", text: `"${query}" adında bir ürün bulunamadı.` }));
  } else {
    list.replaceChildren(...market.options.map((p, i) => {
      const li = el("li", { id: `opt-${i}`, role: "option", "aria-selected": "false" },
        el("span", {}, ...highlighted(p.name, query)),
        el("span", { class: "opt-meta", text: optionMeta(p) }),
      );
      li.addEventListener("mousedown", (e) => { e.preventDefault(); choose(i); });
      return li;
    }));
  }
  openList();
}

function setActive(i) {
  const items = list.querySelectorAll("li[id]");
  if (!items.length) return;
  market.active = (i + items.length) % items.length;
  items.forEach((li, n) => li.setAttribute("aria-selected", String(n === market.active)));
  input.setAttribute("aria-activedescendant", items[market.active].id);
  items[market.active].scrollIntoView({ block: "nearest" });
}

async function suggest() {
  const query = input.value.trim();
  if (query.length < 2) { closeList(); return; }
  market.controller?.abort();                 // only the newest request matters
  market.controller = new AbortController();
  try {
    market.options = await getJSON("/api/market/products", { search: query, market: market.filter, limit: 8 }, market.controller.signal);
    if (input.value.trim() === query) renderOptions(query);
  } catch (e) {
    if (e.name !== "AbortError") {
      list.replaceChildren(el("li", { class: "message", text: "Öneriler yüklenemedi. Biraz sonra tekrar deneyin." }));
      openList();
    }
  }
}

function choose(i) {
  const p = market.options[i];
  if (!p) return;
  input.value = titleCase(p.name);
  closeList();
  selectProduct(p);
}

input.addEventListener("input", () => {
  clearTimeout(market.timer);
  market.timer = setTimeout(suggest, 180);    // wait until typing pauses
});
input.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); if (list.hidden) suggest(); else setActive(market.active + 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); setActive(market.active - 1); }
  else if (e.key === "Enter") { if (!list.hidden && market.options.length) { e.preventDefault(); choose(Math.max(market.active, 0)); } }
  else if (e.key === "Escape") closeList();
});
input.addEventListener("blur", () => setTimeout(closeList, 120));

$("#market-filter").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  pressOnly(e.currentTarget, b);
  market.filter = b.dataset.market;
  if (input.value.trim().length >= 2 && document.activeElement === input) suggest();
});

async function selectProduct(p) {
  market.product = p;
  const host = $("#price-chart");
  $("#product-name").textContent = titleCase(p.name);
  $("#product-price").replaceChildren();
  $("#product-compare").textContent = "";
  host.classList.add("loading");
  try {
    market.rows = await getJSON(`/api/market/products/${p.id}/prices`, { start: "2024-01-01", end: isoDate(new Date()) });
  } catch {
    showError(host, "Bu ürünün fiyatları yüklenemedi. Başka bir ürün seçin ya da sayfayı yenileyin.");
    host.classList.remove("loading");
    return;
  }
  if (market.product !== p) return;
  host.classList.remove("loading");

  const rows = market.rows;
  const last = rows.at(-1);
  if (last) {
    $("#product-price").append(tl(last.avg_price), " ", el("small", { text: `/ ${unitLabel(p.unit)}, ortalama` }));
    const lastDay = parseDate(last.date);
    const before = (from, to) => rows.filter((r) => r.date >= isoDate(addDays(lastDay, from)) && r.date <= isoDate(addDays(lastDay, to))).at(-1);
    const week = before(-14, -7);
    const year = before(-372, -358);
    const parts = [`${dayLabel(last.date)} bülteni.`];
    if (week) parts.push(`Bir hafta önce ${tl(week.avg_price)}`);
    if (year) parts.push(`${week ? "bir" : "Bir"} yıl önce ${tl(year.avg_price)}`);
    $("#product-compare").textContent = parts.length > 1 ? `${parts[0]} ${parts.slice(1).join(", ")} idi.` : parts[0];
  }
  drawPriceChart();
}

function drawPriceChart() {
  const p = market.product;
  const rows = market.rows;
  const host = $("#price-chart");
  let shown = rows;
  if (rows.length && market.range !== "all") {
    const lastDay = parseDate(rows.at(-1).date);
    const from = isoDate(addDays(lastDay, market.range === "3m" ? -91 : -365));
    shown = rows.filter((r) => r.date >= from);
  }
  drawLater(host, () => lineChart(host, shown, {
    value: "avg_price", low: "min_price", high: "max_price", fmt: tl,
    tick: (v) => fmtNum.format(v),
    label: `${titleCase(p.name)} ortalama fiyatı ve en düşük, en yüksek fiyat aralığı`,
    empty: "Bu ürün için seçilen aralıkta fiyat yok.",
  }));
  renderTable($("#price-table"), shown, [
    { title: "Tarih", format: (r) => dayLabel(r.date) },
    { title: "En düşük", format: (r) => tl(r.min_price) },
    { title: "Ortalama", format: (r) => tl(r.avg_price) },
    { title: "En yüksek", format: (r) => tl(r.max_price) },
  ]);
}

$("#price-range").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || !market.product) return;
  pressOnly(e.currentTarget, b);
  market.range = b.dataset.range;
  drawPriceChart();
});

async function loadDefaultProduct() {
  try {
    const [first] = await getJSON("/api/market/products", { search: "domates sera", market: "produce", limit: 1 });
    if (first) selectProduct(first);
  } catch {
    showError($("#price-chart"), "Hal fiyatları şu an yüklenemedi. Birkaç dakika sonra sayfayı yenileyin.");
  }
}

// ---------- Air quality ----------
let pollutant = "PM10";

async function loadAir() {
  const host = $("#air-bars");
  let rows;
  try {
    rows = await getJSON("/api/air/latest", { pollutant });
  } catch {
    showError(host, "Hava kalitesi verileri şu an yüklenemedi.");
    return;
  }
  if (!rows.length) { host.replaceChildren(el("p", { class: "empty", text: "Bu kirletici için ölçüm yok." })); return; }

  const guide = WHO_DAILY[pollutant];
  const newest = rows.reduce((a, r) => (r.date > a ? r.date : a), "");
  // Only stations that measured in the last few days are compared; old values would mislead.
  const cutoff = isoDate(addDays(parseDate(newest), -3));
  const stale = rows.filter((r) => r.date < cutoff);
  rows = rows.filter((r) => r.date >= cutoff);
  const scaleMax = Math.max(guide, ...rows.map((r) => r.value)) * 1.08;
  const share = (v) => `${(v / scaleMax) * 78}%`;     // leaves room for the value after the bar
  rows.sort((a, b) => b.value - a.value);

  $("#air-sub").textContent = `${dayLabel(newest)} günü istasyonlarda ölçülen ortalama değerler (µg/m³).`;
  const frame = el("div", { class: "bars-frame" });
  rows.forEach((r, i) => {
    const over = r.value > guide;
    const bar = el("span", { class: over ? "bar over" : "bar" });
    bar.style.width = share(r.value);
    const line = el("span", { class: "guide", "aria-hidden": "true" });
    line.style.left = share(guide);
    if (i === 0) {
      const tag = el("span", { class: "guide-label", text: `DSÖ önerisi ${guide}` });
      line.append(tag);
    }
    frame.append(el("div", { class: "bar-row" },
      el("span", { class: "bar-name" }, stationName(r.station), r.date !== newest ? el("small", { text: dayLabel(r.date) }) : null),
      el("span", { class: "bar-track" }, line, bar,
        el("span", { class: "bar-value" }, fmtNum.format(r.value), over ? el("small", { text: "öneri değerinin üstünde" }) : null)),
    ));
  });
  host.replaceChildren(frame);
  $("#air-note").textContent = `Dikey çizgi, Dünya Sağlık Örgütü'nün 24 saatlik ortalama için önerdiği üst değer: ${guide} µg/m³.`
    + (stale.length ? ` Son günlerde ölçüm göndermeyen istasyonlar: ${stale.map((r) => `${stationName(r.station)} (son ölçüm ${dayLabel(r.date)})`).join(", ")}.` : "");
}

$("#pollutant").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  pressOnly(e.currentTarget, b);
  pollutant = b.dataset.pollutant;
  loadAir();
});

// ---------- Footer: freshness ----------
async function loadStats() {
  try {
    const s = await getJSON("/api/stats");
    const newest = s.sources.map((x) => x.last_date).filter(Boolean).sort().at(-1);
    if (newest) $("#last-data").textContent = `En yeni veri: ${dayLabel(newest)}.`;
  } catch { /* the footer line is optional */ }
}

loadDams();
loadDefaultProduct();
loadAir();
loadStats();
