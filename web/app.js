// İzmir Şehir Nabzı: the website. Plain JavaScript, no framework; data comes from /api.
// The page has four sections; the menu on the left shows one at a time (#barajlar, #harita,
// #hal, #hava), so the browser's back button and shared links work.
"use strict";

const $ = (sel) => document.querySelector(sel);
const SVG_NS = "http://www.w3.org/2000/svg";
const DAY_MS = 864e5;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Formatting (Turkish) ----------
const fmtPct = new Intl.NumberFormat("tr-TR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmtSigned = new Intl.NumberFormat("tr-TR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const fmtNum = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const fmtMoney = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });
const fmtDayMonth = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" });
const fmtMonth = new Intl.DateTimeFormat("tr-TR", { month: "short" });
const fmtMonthLong = new Intl.DateTimeFormat("tr-TR", { month: "long" });

const pct = (v) => fmtPct.format(v / 100);           // 39.4 -> "%39,4"
const signedPct = (v) => fmtSigned.format(v / 100);  // 12.5 -> "+%12,5"
const fmtPctWhole = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });
//   is a non-breaking space: "21,50" and "TL" never end up on two different lines.
const tl = (v) => `${fmtMoney.format(v)} TL`;
const million = (m3) => `${fmtNum.format(m3 / 1e6)} milyon m³`;
const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayLabel = (s) => fmtDay.format(parseDate(s));
const shortMonth = (d) => fmtMonth.format(d).replace(".", "");
const MONTHS = Array.from({ length: 12 }, (_, i) => fmtMonthLong.format(new Date(2001, i, 1)));
// Inside a sentence Turkish writes month names in lower case ("şubatta"), unlike in dates.
const monthName = (i) => MONTHS[i].toLocaleLowerCase("tr");
const MONTHS_IN = ["ocakta", "şubatta", "martta", "nisanda", "mayısta", "haziranda",
  "temmuzda", "ağustosta", "eylülde", "ekimde", "kasımda", "aralıkta"];

function titleCase(text) {
  return text.toLocaleLowerCase("tr").replace(/(^|[\s(\-\/])(\S)/g, (_, a, b) => a + b.toLocaleUpperCase("tr"));
}

// Upper case without Turkish letters, so "cilek" finds "Çilek". One letter in, one out, so a
// position found in the folded text is the same position in the original (see nabiz/names.py).
const FOLD = { Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U", Â: "A", Î: "I", Û: "U" };
const fold = (text) => text.toLocaleUpperCase("tr").replace(/[ÇĞİÖŞÜÂÎÛ]/g, (c) => FOLD[c]);

const UNITS = { KG: "kg", ADET: "adet", "BAĞ": "bağ" };
const unitLabel = (u) => UNITS[u] || u.toLocaleLowerCase("tr");
// "55,00 TL kilosu" reads like the market crier, "55,00 TL / kg" like a database.
const UNIT_PHRASES = { KG: "kilosu", ADET: "tanesi", "BAĞ": "bağı" };
const unitPhrase = (u) => UNIT_PHRASES[u] || `/ ${unitLabel(u)}`;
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
const POLLUTANTS = { PM10: "ince toz (PM10)", SO2: "kükürt dioksit (SO2)" };

// ---------- Small helpers ----------
async function getJSON(path, params = {}, signal) {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") url.searchParams.set(k, v);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status} ${url.pathname}`);
  return res.json();
}

// Several sections use the same lists (dams, stations, stats): fetch each once.
const cache = new Map();
function cached(path, params = {}) {
  const key = path + JSON.stringify(params);
  if (!cache.has(key)) cache.set(key, getJSON(path, params).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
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

function onSeg(selector, handler) {
  $(selector).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.getAttribute("aria-pressed") === "true") return;
    pressOnly(e.currentTarget, b);
    handler(b.dataset);
  });
}

// Place a tooltip beside a point (px, py, in host pixels), flipping left near the right edge.
function placeTip(host, tip, px, py) {
  tip.hidden = false;
  const left = px > host.clientWidth / 2 ? px - tip.offsetWidth - 12 : px + 12;
  tip.style.left = `${Math.max(0, left)}px`;
  tip.style.top = `${Math.max(0, py)}px`;
}

// ---------- Charts: shared pieces ----------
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
    ticks.push({ t: d.getTime(), label: d.getMonth() === 0 || ticks.length === 0 ? `${shortMonth(d)} ${d.getFullYear()}` : shortMonth(d) });
  }
  return ticks;
}

function nearest(ts, t) {
  let lo = 0, hi = ts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] < t) lo = mid; else hi = mid;
  }
  return Math.abs(ts[lo] - t) <= Math.abs(ts[hi] - t) ? lo : hi;
}

// Days without data are not bridged: a gap longer than maxGapDays starts a new piece of line,
// so a chart never draws values that were not measured.
function splitGaps(points, maxGapDays) {
  const segments = [];
  for (const p of points) {
    const current = segments.at(-1);
    if (current && p.t - current.at(-1).t <= maxGapDays * DAY_MS) current.push(p); else segments.push([p]);
  }
  return segments;
}

/**
 * Crosshair + tooltip for a time chart, by mouse, touch or keyboard (arrows, Home, End).
 * ts: the times that can be pointed at (sorted). dots(i): [{y, cls}] for the hover dots.
 * tip(i): the tooltip's content.
 */
function addHover(host, chart, { W, top, bottom, ts, X, dots, tip: content }) {
  const cross = svg("line", { y1: top, y2: bottom, class: "cross", visibility: "hidden" }, chart);
  const marks = [];
  const tip = el("div", { class: "tip", hidden: true });
  host.append(tip);
  const t0 = ts[0], t1 = ts.at(-1);
  let index = ts.length - 1;

  function show(i) {
    index = Math.max(0, Math.min(ts.length - 1, i));
    const x = X(ts[index]);
    cross.setAttribute("x1", x);
    cross.setAttribute("x2", x);
    cross.setAttribute("visibility", "visible");
    const ds = dots(index);
    while (marks.length < ds.length) marks.push(svg("circle", { r: 4 }, chart));
    marks.forEach((node, k) => {
      const d = ds[k];
      if (!d || d.y === null || d.y === undefined) { node.setAttribute("visibility", "hidden"); return; }
      node.setAttribute("class", d.cls || "dot");
      node.setAttribute("cx", x);
      node.setAttribute("cy", d.y);
      node.setAttribute("visibility", "visible");
    });
    tip.replaceChildren(...content(index));
    const scale = chart.getBoundingClientRect().width / W || 1;
    placeTip(host, tip, x * scale, top * scale);
  }
  function hide() {
    cross.setAttribute("visibility", "hidden");
    for (const m of marks) m.setAttribute("visibility", "hidden");
    tip.hidden = true;
  }
  chart.addEventListener("pointermove", (e) => {
    const r = chart.getBoundingClientRect();
    const x = (e.clientX - r.left) * (W / r.width);
    const x0 = X(t0), x1 = X(t1);
    show(nearest(ts, t0 + ((x - x0) / (x1 - x0 || 1)) * (t1 - t0)));
  });
  chart.addEventListener("pointerleave", hide);
  chart.addEventListener("focus", () => show(index));
  chart.addEventListener("blur", hide);
  chart.addEventListener("keydown", (e) => {
    const moves = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: ts.length - 1 };
    if (e.key in moves) { e.preventDefault(); show(moves[e.key]); }
  });
}

/**
 * A line over time. rows: [{date, ...}] oldest first.
 * o: {value, low?, high?, fmt, tick, yMin?, yMax?, label, empty, maxGapDays?}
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

  const segments = splitGaps(pts, o.maxGapDays ?? 10);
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

  host.append(chart);
  addHover(host, chart, {
    W, top: m.t, bottom: H - m.b, ts: pts.map((p) => p.t), X,
    dots: (i) => [{ y: Y(pts[i].y) }],
    tip: (i) => [
      el("strong", { text: o.fmt(pts[i].y) }),
      o.low ? el("span", { text: `${o.fmt(pts[i].lo)} ile ${o.fmt(pts[i].hi)} arası` }) : null,
      el("span", { text: dayLabel(pts[i].date) }),
    ].filter(Boolean),
  });
}

// The same numbers as a table, newest first, so nothing depends on hovering.
function renderTable(host, rows, columns, max = 400) {
  const shown = rows.slice(-max).reverse();
  const table = el("table", {},
    el("thead", {}, el("tr", {}, ...columns.map((c) => el("th", { scope: "col", text: c.title })))),
    el("tbody", {}, ...shown.map((r) => el("tr", {}, ...columns.map((c) => el("td", { text: c.format(r) }))))),
  );
  host.replaceChildren(el("div", { class: "table-scroll" }, table));
  if (rows.length > max) host.append(el("p", { class: "note", text: `Burada son ${max} gün var; tamamı API'de.` }));
}

// Re-draw charts when their width changes (phone rotation, window resize, a section shown).
const redraws = new Map();
const resizer = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const width = entry.contentRect.width;
    const draw = redraws.get(entry.target);
    if (!draw || width === 0) continue;                // hidden section: draw when it is shown
    if (Math.abs(width - (entry.target._lastWidth || 0)) > 4) {
      entry.target._lastWidth = width;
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

// ---------- Sections and the menu ----------
const PANELS = {
  barajlar: { title: "Barajlar", load: () => { loadTotal(); loadDams(); } },
  harita: { title: "Harita", load: () => loadMap() },
  hal: { title: "Hal fiyatları", load: () => { loadMovers(); loadDefaultProduct(); } },
  hava: { title: "Hava kalitesi", load: () => { loadAir(); setupCalendar(); } },
};
const loaded = new Set();

// A product can be part of the address (#hal/123), so a price history can be shared as a link.
const productInLink = () => Number(location.hash.match(/^#hal\/(\d+)$/)?.[1]) || null;

function route(moveFocus) {
  const asked = location.hash.slice(1).split("/")[0];
  const name = asked in PANELS ? asked : "barajlar";
  for (const s of document.querySelectorAll("section.panel")) s.hidden = s.dataset.panel !== name;
  for (const a of document.querySelectorAll(".sections a")) {
    if (a.dataset.panel === name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  document.title = name === "barajlar" ? "İzmir Şehir Nabzı" : `${PANELS[name].title}, İzmir Şehir Nabzı`;
  if (!loaded.has(name)) { loaded.add(name); PANELS[name].load(); }
  const linked = productInLink();
  if (linked && market.product?.id !== linked) openLinkedProduct(linked);
  if (moveFocus) {
    window.scrollTo(0, 0);
    document.querySelector(`section[data-panel="${name}"] [tabindex="-1"]`)?.focus({ preventScroll: true });
  }
}
window.addEventListener("hashchange", () => route(true));

// The menu can be closed to a narrow strip; the choice is remembered in this browser.
const sideToggle = $("#side-toggle");
function showMenu(open, remember) {
  document.documentElement.classList.toggle("menu-closed", !open);
  const label = open ? "Menüyü kapat" : "Menüyü aç";
  sideToggle.setAttribute("aria-expanded", String(open));
  sideToggle.setAttribute("aria-label", label);
  sideToggle.title = label;
  if (remember) { try { localStorage.setItem("menu", open ? "open" : "closed"); } catch { /* private mode */ } }
}
sideToggle.addEventListener("click", () => showMenu(document.documentElement.classList.contains("menu-closed"), true));
showMenu(!document.documentElement.classList.contains("menu-closed"), false);

// ---------- Dams: the city's total water, year over year ----------
const REF_YEAR = 2000;      // a leap year, so every month and day of any year has a place on the x axis
const refTime = (iso) => { const [, m, d] = iso.split("-").map(Number); return new Date(REF_YEAR, m - 1, d).getTime(); };

async function loadTotal() {
  let total;
  try {
    total = await cached("/api/dams/total");
  } catch {
    $("#dam-headline").textContent = "Baraj verilerine şu an ulaşamadık";
    $("#dam-sub").textContent = "Birkaç dakika sonra sayfayı yenileyin.";
    return;
  }
  const today = isoDate(new Date());
  const yesterday = isoDate(addDays(new Date(), -1));
  const when = total.date === today ? "Bugünkü ölçüme" : total.date === yesterday ? "Dünkü ölçüme" : `${fmtDayMonth.format(parseDate(total.date))} ölçümüne`;
  $("#dam-headline").textContent = `İzmir'in barajlarında ${million(total.water_m3)} su var`;
  const ago = total.year_ago;
  let sub = `${when} göre barajlar ${pct(total.rate)} dolu.`;
  if (ago) {
    const ratio = ago.water_m3 > 0 ? total.water_m3 / ago.water_m3 : 0;
    if (ratio >= 2) sub += ` Geçen yıl aynı gün yalnızca ${million(ago.water_m3)} su vardı; bugünkü su bunun ${fmtNum.format(Math.round(ratio))} katı.`;
    else if (ratio >= 1) sub += ` Geçen yıl aynı gün ${million(ago.water_m3)} vardı, yani durum biraz daha iyi.`;
    else sub += ` Geçen yıl aynı gün ${million(ago.water_m3)} vardı; bu yıl daha az su var.`;
  }
  sub += " Sayılar, barajlardan gerçekten kullanılabilen suyu gösteriyor.";
  $("#dam-sub").textContent = sub;

  const host = $("#year-chart");
  let rows;
  try {
    rows = await getJSON("/api/dams/total/history", { start: "2010-01-01", end: total.date });
  } catch {
    showError(host, "Geçmiş yılların verisi gelmedi. Sayfayı yenileyip tekrar deneyin.");
    return;
  }
  const thisYear = Number(total.date.slice(0, 4));
  const byYear = new Map();
  for (const r of rows) {
    const y = Number(r.date.slice(0, 4));
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push({ t: refTime(r.date), v: r.rate, w: r.water_m3, date: r.date });
  }
  // Earlier years (complete enough) become a band: the lowest and highest value seen on each day.
  const bandYears = [...byYear.keys()].filter((y) => y < thisYear - 1 && byYear.get(y).length >= 300).sort((a, b) => a - b);
  const band = new Map();
  for (const y of bandYears) {
    for (const p of byYear.get(y)) {
      const b = band.get(p.t) || { lo: Infinity, hi: -Infinity, n: 0 };
      b.lo = Math.min(b.lo, p.v);
      b.hi = Math.max(b.hi, p.v);
      b.n += 1;
      band.set(p.t, b);
    }
  }
  const data = {
    thisYear,
    now: byYear.get(thisYear) || [],
    last: byYear.get(thisYear - 1) || [],
    band: [...band].filter(([, b]) => b.n >= 3).map(([t, b]) => ({ t, lo: b.lo, hi: b.hi })).sort((a, b) => a.t - b.t),
    bandName: bandYears.length ? `${bandYears[0]}–${bandYears.at(-1)}` : "",
  };
  $("#key-this").textContent = String(thisYear);
  $("#key-last").textContent = String(thisYear - 1);
  if (data.bandName) {
    $("#key-band").textContent = `${data.bandName} arasında görülen en düşük ve en yüksek seviye`;
    $("#year-note").textContent = `Her çizgi bir yılı ocaktan aralığa gösteriyor. Açık renkli alan, ${data.bandName} yıllarının o gün nerede olduğunu gösterir.`;
  } else {
    $("#key-band").parentElement.hidden = true;
  }
  drawLater(host, () => yearChart(host, data));

  // Table: every year on the same day as the latest measurement (or up to 3 days before it).
  const same = [...byYear].map(([y, pts]) => {
    const target = refTime(total.date);
    const hit = pts.filter((p) => p.t <= target && p.t >= target - 3 * DAY_MS).at(-1);
    return hit ? { year: y, ...hit } : null;
  }).filter(Boolean);
  renderTable($("#year-table"), same, [
    { title: "Tarih", format: (r) => dayLabel(r.date) },
    { title: "Doluluk", format: (r) => pct(r.v) },
    { title: "Kullanılabilir su", format: (r) => million(r.w) },
  ]);
}

function yearChart(host, d) {
  host.replaceChildren();
  host.style.setProperty("--series", "var(--water)");
  const W = Math.max(host.clientWidth, 300);
  const narrow = W < 560;
  const H = narrow ? 240 : 320;
  const m = { t: 14, r: narrow ? 46 : 58, b: 30, l: 46 };
  const t0 = new Date(REF_YEAR, 0, 1).getTime(), t1 = new Date(REF_YEAR, 11, 31).getTime();
  const X = (t) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const Y = (v) => m.t + (1 - v / 100) * (H - m.t - m.b);
  const xy = (t, v) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`;

  const chart = svg("svg", {
    viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", tabindex: "0",
    "aria-label": `Barajların toplam doluluğu, ocaktan aralığa: ${d.thisYear} ve ${d.thisYear - 1} yılları` + (d.bandName ? `, ${d.bandName} arası en düşük ve en yüksek değerler bant olarak.` : "."),
  });
  for (const v of [0, 25, 50, 75, 100]) {
    svg("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }, chart);
    svg("text", { x: m.l - 8, y: Y(v), class: "tick", "text-anchor": "end", "dominant-baseline": "middle" }, chart).textContent = fmtPctWhole.format(v / 100);
  }
  for (let mo = 0; mo < 12; mo += narrow ? 2 : 1) {
    const t = new Date(REF_YEAR, mo, 15).getTime();
    svg("text", { x: X(t), y: H - 8, class: "tick", "text-anchor": "middle" }, chart).textContent = shortMonth(new Date(REF_YEAR, mo, 1));
  }

  const bandPath = splitGaps(d.band, 7).map((s) =>
    `M${s.map((p) => xy(p.t, p.hi)).join("L")}L${s.slice().reverse().map((p) => xy(p.t, p.lo)).join("L")}Z`).join("");
  if (bandPath) svg("path", { d: bandPath, class: "band" }, chart);
  const linePath = (pts) => splitGaps(pts, 7).map((s) => `M${s.map((p) => xy(p.t, p.v)).join("L")}`).join("");
  if (d.last.length) svg("path", { d: linePath(d.last), class: "line past" }, chart);
  if (d.now.length) svg("path", { d: linePath(d.now), class: "line" }, chart);

  // Direct labels at the end of both lines; the lower one moves down if they would touch.
  const ends = [];
  if (d.now.length) ends.push({ p: d.now.at(-1), text: String(d.thisYear), cls: "dot" });
  if (d.last.length) ends.push({ p: d.last.at(-1), text: String(d.thisYear - 1), cls: "dot past" });
  const ys = ends.map((e) => Y(e.p.v));
  if (ys.length === 2 && Math.abs(ys[0] - ys[1]) < 15) {
    const lower = ys[0] > ys[1] ? 0 : 1;
    ys[lower] = ys[1 - lower] + 15;
  }
  ends.forEach((e, i) => {
    svg("circle", { cx: X(e.p.t), cy: Y(e.p.v), r: 4, class: e.cls }, chart);
    svg("text", { x: X(e.p.t) + 9, y: ys[i], class: "endlabel", "dominant-baseline": "middle" }, chart).textContent = e.text;
  });

  host.append(chart);
  const nowBy = new Map(d.now.map((p) => [p.t, p]));
  const lastBy = new Map(d.last.map((p) => [p.t, p]));
  const bandBy = new Map(d.band.map((p) => [p.t, p]));
  const ts = [...new Set([...nowBy.keys(), ...lastBy.keys(), ...bandBy.keys()])].sort((a, b) => a - b);
  if (!ts.length) return;
  const row = (label, value) => el("span", { class: "row" }, label, el("b", { text: value }));
  addHover(host, chart, {
    W, top: m.t, bottom: H - m.b, ts, X,
    dots: (i) => [
      nowBy.has(ts[i]) ? { y: Y(nowBy.get(ts[i]).v), cls: "dot" } : null,
      lastBy.has(ts[i]) ? { y: Y(lastBy.get(ts[i]).v), cls: "dot past" } : null,
    ],
    tip: (i) => {
      const t = ts[i], b = bandBy.get(t);
      return [
        el("strong", { text: fmtDayMonth.format(new Date(t)) }),
        nowBy.has(t) ? row(String(d.thisYear), pct(nowBy.get(t).v)) : null,
        lastBy.has(t) ? row(String(d.thisYear - 1), pct(lastBy.get(t).v)) : null,
        b ? row(d.bandName, `${pct(b.lo)} ile ${pct(b.hi)}`) : null,
      ].filter(Boolean);
    },
  });
}

// ---------- Dams: one by one ----------
const dams = { list: [], selected: null, range: "1y" };

function shortDamName(name) {
  return name.replace(/\s+(Barajı|Göleti)$/u, "");
}

// Dams that reported in the 30 days before the newest reading; the rest are listed in a note.
function splitStaleDams(list) {
  const withData = list.filter((d) => d.latest_date);
  const newest = withData.reduce((a, d) => (d.latest_date > a ? d.latest_date : a), "");
  const cutoff = newest ? isoDate(addDays(parseDate(newest), -30)) : "";
  return {
    active: withData.filter((d) => d.latest_date >= cutoff).sort((a, b) => a.name.localeCompare(b.name, "tr")),
    stale: withData.filter((d) => d.latest_date < cutoff),
  };
}

async function loadDams() {
  try {
    dams.list = await cached("/api/dams");
  } catch {
    showError($("#gauges"), "Baraj verilerine şu an ulaşamadık. Birkaç dakika sonra sayfayı yenileyin.");
    return;
  }
  const { active, stale } = splitStaleDams(dams.list);
  const lead = active.find((d) => d.name.startsWith("Tahtalı")) || active[0];
  if (!lead) { $("#gauges").replaceChildren(el("p", { class: "empty", text: "Henüz baraj ölçümü yok." })); return; }

  $("#gauges").replaceChildren(...active.map((d, i) => {
    const tank = el("span", { class: "g-tank" }, el("span", { class: "g-water" }));
    tank.firstChild.style.setProperty("--level", d.occupancy_rate / 100);
    tank.firstChild.style.setProperty("--i", i);
    if (d.year_ago_rate !== null) {
      const mark = el("span", { class: "g-mark" });
      mark.style.setProperty("--mark", d.year_ago_rate / 100);
      tank.append(mark);
    }
    const label = `${d.name}, ${pct(d.occupancy_rate)} dolu` + (d.year_ago_rate !== null ? `, geçen yıl bu zaman ${pct(d.year_ago_rate)}` : "");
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
    ? `Bir aydır ölçümü gelmeyenler burada yok: ${stale.map((d) => `${d.name} (son ölçüm ${dayLabel(d.latest_date)})`).join(", ")}.`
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
  $("#dam-chart-title").textContent = `${dam.name} ne kadar dolu`;
  host.classList.add("loading");
  let rows;
  try {
    rows = await getJSON(`/api/dams/${dam.id}/readings`, { start, end: dam.latest_date });
  } catch {
    showError(host, "Bu barajın geçmişi gelmedi. Başka bir aralık seçin ya da sayfayı yenileyin.");
    host.classList.remove("loading");
    return;
  }
  if (dams.selected !== dam) return;          // the user picked another dam meanwhile
  host.classList.remove("loading");
  drawLater(host, () => lineChart(host, rows, {
    value: "occupancy_rate", fmt: pct, tick: (v) => `%${fmtNum.format(v)}`, yMin: 0, yMax: 100, maxGapDays: 7,
    label: `${dam.name} doluluk oranı, ${dayLabel(rows[0]?.date ?? dam.latest_date)} ile ${dayLabel(dam.latest_date)} arası`,
    empty: "Bu aralıkta hiç ölçüm yok.",
  }));
  renderTable($("#dam-table"), rows, [
    { title: "Tarih", format: (r) => dayLabel(r.date) },
    { title: "Doluluk", format: (r) => pct(r.occupancy_rate) },
  ]);
}

onSeg("#dam-range", ({ range }) => {
  dams.range = range;
  if (dams.selected) drawDamChart();
});

// ---------- Map ----------
const map = { zoom: "il", data: null };
// The area around the gulf, where most stations are (degrees).
const GULF = { west: 26.82, east: 27.32, south: 38.33, north: 38.53 };
// Where a station's name goes in the gulf view, so neighbours' names do not overlap.
const LABEL_SIDE = { BAYRAKLI: "top", KARSIYAKA: "left", GUZELYALI: "left" };
const DAM_LABEL_SIDE = { "Balçova": "bottom", "Ürkmez": "left", "Gördes": "left" };

async function loadMap() {
  const host = $("#map");
  try {
    const [geo, damList, stations] = await Promise.all([
      cached("/izmir-map.json"), cached("/api/dams"), cached("/api/air/latest", { pollutant: "PM10" }),
    ]);
    const newest = stations.reduce((a, s) => (s.date > a ? s.date : a), "");
    const cutoff = newest ? isoDate(addDays(parseDate(newest), -3)) : "";
    map.data = {
      geo,
      dams: splitStaleDams(damList).active.filter((d) => d.latitude !== null),
      stations: stations.filter((s) => s.latitude !== null).map((s) => ({ ...s, stale: s.date < cutoff }))
        .sort((a, b) => stationName(a.station).localeCompare(stationName(b.station), "tr")),
    };
  } catch {
    showError(host, "Harita şu an açılmadı. Birkaç dakika sonra sayfayı yenileyin.");
    return;
  }
  const { dams: ds, stations } = map.data;
  $("#map-dams").replaceChildren(...ds.map((d) =>
    el("li", {}, el("span", { text: shortDamName(d.name) }), el("b", { text: pct(d.occupancy_rate) }))));
  $("#map-stations").replaceChildren(...stations.map((s) =>
    el("li", {}, el("span", {}, stationName(s.station), s.stale ? el("small", { text: ` son ölçüm ${dayLabel(s.date)}` }) : null),
      el("b", { text: fmtNum.format(s.value) }))));
  drawLater(host, drawMap);
}

function drawMap() {
  const host = $("#map");
  const { geo, dams: ds, stations } = map.data;
  const { min_lon, max_lat, kx, scale } = geo.projection;
  const project = (lon, lat) => [(lon - min_lon) * kx * scale, (max_lat - lat) * scale];

  let vb = [0, 0, geo.width, geo.height];
  if (map.zoom === "korfez") {
    const [x0, y0] = project(GULF.west, GULF.north);
    const [x1, y1] = project(GULF.east, GULF.south);
    vb = [x0, y0, x1 - x0, y1 - y0];
  }
  const u = vb[2] / Math.max(host.clientWidth, 280);     // map units per screen pixel: markers keep their size
  const gulf = map.zoom === "korfez";

  const chart = svg("svg", { viewBox: vb.map((v) => v.toFixed(1)).join(" "), class: "map", "aria-label": "İzmir ilçeleri; barajlar ve hava ölçüm istasyonları işaretli" });
  const defs = svg("defs", {}, chart);
  for (const dist of geo.districts) {
    const path = svg("path", { d: dist.d, class: "district" }, chart);
    svg("title", {}, path).textContent = titleCase(dist.name);
  }

  const tip = el("div", { class: "tip", hidden: true });
  const labels = [];
  function marker(cx, cy, aria, lines) {
    const g = svg("g", { class: "marker", tabindex: "0", role: "img", "aria-label": aria }, chart);
    const showTip = () => {
      tip.replaceChildren(...lines);
      const rb = g.getBoundingClientRect(), hb = host.getBoundingClientRect();
      placeTip(host, tip, rb.left - hb.left + rb.width / 2, rb.top - hb.top - 8);
    };
    g.addEventListener("pointerenter", showTip);
    g.addEventListener("focus", showTip);
    g.addEventListener("pointerleave", () => { tip.hidden = true; });
    g.addEventListener("blur", () => { tip.hidden = true; });
    return g;
  }
  function label(x, y, text, side = "right") {
    const gap = 13 * u;
    const pos = {
      right: [x + gap, y, "start"], left: [x - gap, y, "end"],
      top: [x, y - gap - 4 * u, "middle"], bottom: [x, y + gap + 6 * u, "middle"],
    }[side];
    labels.push(svg("text", {
      x: pos[0], y: pos[1], "text-anchor": pos[2], "dominant-baseline": "middle", class: "label",
      style: `font-size:${13 * u}px;stroke-width:${4 * u}px`,
    }));
    labels.at(-1).textContent = text;
  }

  ds.forEach((d) => {
    const [cx, cy] = project(d.longitude, d.latitude);
    const r = 9 * u;
    const level = Math.max(0, Math.min(1, d.occupancy_rate / 100));
    const g = marker(cx, cy, `${d.name}, ${pct(d.occupancy_rate)} dolu`, [
      el("strong", { text: d.name }), el("span", { text: `${pct(d.occupancy_rate)} dolu, ${dayLabel(d.latest_date)}` }),
    ]);
    const clip = svg("clipPath", { id: `dam-clip-${d.id}` }, defs);
    svg("circle", { cx, cy, r }, clip);
    svg("circle", { cx, cy, r, class: "dam-ring" }, g);
    svg("rect", { x: cx - r, y: cy + r - 2 * r * level, width: 2 * r, height: 2 * r * level, "clip-path": `url(#dam-clip-${d.id})`, class: "dam-fill" }, g);
    svg("circle", { cx, cy, r, fill: "none", class: "dam-ring", style: "fill:none" }, g);
    label(cx, cy, `${shortDamName(d.name)} ${pct(d.occupancy_rate)}`, DAM_LABEL_SIDE[shortDamName(d.name)]);
  });

  stations.forEach((s) => {
    const [cx, cy] = project(s.longitude, s.latitude);
    const half = (gulf ? 6 : 4.5) * u;
    const name = stationName(s.station);
    const g = marker(cx, cy, `${name} istasyonu, PM10 ${fmtNum.format(s.value)} µg/m³, ${dayLabel(s.date)}`, [
      el("strong", { text: `${name} istasyonu` }), el("span", { text: `PM10 ${fmtNum.format(s.value)} µg/m³, ${dayLabel(s.date)}` }),
    ]);
    if (s.stale) g.setAttribute("opacity", ".45");
    svg("rect", { x: cx - half, y: cy - half, width: 2 * half, height: 2 * half, class: "station", transform: `rotate(45 ${cx} ${cy})` }, g);
    if (gulf) label(cx, cy, `${name} ${fmtNum.format(s.value)}`, LABEL_SIDE[s.station.toUpperCase()]);
  });

  // Names go on top of every marker. On a phone the whole province is too small for them;
  // the list under the map has the same numbers.
  if (gulf || host.clientWidth >= 520) for (const l of labels) chart.append(l);
  host.replaceChildren(chart, tip);
}

onSeg("#map-zoom", ({ zoom }) => {
  map.zoom = zoom;
  if (map.data) drawMap();
});

// ---------- Market: the week's biggest changes ----------
const movers = { market: "produce" };

async function loadMovers() {
  const wanted = movers.market;
  let data;
  try {
    data = await getJSON("/api/market/movers", { market: wanted, days: 7, limit: 5 });
  } catch {
    $("#movers-sub").textContent = "Fiyat değişimleri şu an gelmedi. Biraz sonra sayfayı yenileyin.";
    return;
  }
  if (movers.market !== wanted) return;
  if (!data.date || !data.compared_with) {
    $("#movers-sub").textContent = "Karşılaştıracak iki gün henüz yok.";
    $("#risers").replaceChildren();
    $("#fallers").replaceChildren();
    return;
  }
  const gap = (parseDate(data.date) - parseDate(data.compared_with)) / DAY_MS;
  const now = fmtDayMonth.format(parseDate(data.date)), then = fmtDayMonth.format(parseDate(data.compared_with));
  $("#movers-sub").textContent = gap > 10
    ? `${now} fiyatlarını, ondan önceki son bülten olan ${then} ile karşılaştırdık. Bir ürüne basın, fiyat geçmişi aşağıda açılsın.`
    : `${now} fiyatlarını bir hafta öncesiyle (${then}) karşılaştırdık. Bir ürüne basın, fiyat geçmişi aşağıda açılsın.`;
  const fill = (host, items, none) => host.replaceChildren(...(items.length
    ? items.map((p) => moverItem(p, wanted))
    : [el("li", { class: "note", text: none })]));
  fill($("#risers"), data.risers, "Bu hafta zamlanan ürün yok.");
  fill($("#fallers"), data.fallers, "Bu hafta ucuzlayan ürün yok.");
}

function moverItem(p, marketName) {
  const name = p.display_name;
  const button = el("button", {
    type: "button",
    "aria-label": `${name}: ${tl(p.price_before)} iken ${tl(p.price)} oldu, ${signedPct(p.change_pct)}. Fiyat geçmişini aç.`,
  },
    el("span", { class: "m-name", text: name }),
    el("span", { class: "m-price", text: `${fmtMoney.format(p.price_before)} → ${tl(p.price)}` }),
    el("span", { class: "m-change", text: signedPct(p.change_pct) }),
  );
  button.addEventListener("click", () => {
    input.value = name;
    selectProduct({ ...p, market: marketName });
    $(".product-head").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  });
  return el("li", {}, button);
}

onSeg("#movers-market", ({ market: m }) => {
  movers.market = m;
  loadMovers();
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

// Bold the part of the name the user typed. The search matches words in any order, so when
// the whole text is not in the name, the first word is marked.
function highlighted(shown, query) {
  const name = fold(shown);
  let typed = fold(query);
  let at = name.indexOf(typed);
  if (at < 0) {
    typed = typed.split(/\s+/)[0];
    at = name.indexOf(typed);
  }
  if (at < 0 || !typed) return [shown];
  return [shown.slice(0, at), el("mark", { text: shown.slice(at, at + typed.length) }), shown.slice(at + typed.length)];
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
    list.replaceChildren(el("li", { class: "message", role: "option", "aria-disabled": "true", text: `“${query}” diye bir ürün yok. Başka bir adla deneyin.` }));
  } else {
    list.replaceChildren(...market.options.map((p, i) => {
      const li = el("li", { id: `opt-${i}`, role: "option", "aria-selected": "false" },
        el("span", {}, ...highlighted(p.display_name, query)),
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
      list.replaceChildren(el("li", { class: "message", text: "Öneriler gelmedi. Biraz sonra yeniden deneyin." }));
      openList();
    }
  }
}

function choose(i) {
  const p = market.options[i];
  if (!p) return;
  input.value = p.display_name;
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

onSeg("#market-filter", ({ market: m }) => {
  market.filter = m;
  if (input.value.trim().length >= 2 && document.activeElement === input) suggest();
});

// rememberInLink: put the product in the address. Not for the default product, so a plain
// visit to #hal keeps a plain address.
async function selectProduct(p, rememberInLink = true) {
  market.product = p;
  if (rememberInLink) history.replaceState(null, "", `#hal/${p.id}`);
  const host = $("#price-chart");
  $("#product-name").textContent = p.display_name;
  $("#product-price").replaceChildren();
  $("#product-compare").textContent = "";
  host.classList.add("loading");
  try {
    market.rows = await getJSON(`/api/market/products/${p.id}/prices`, { start: "2010-01-01", end: isoDate(new Date()) });
  } catch {
    showError(host, "Bu ürünün fiyatları gelmedi. Başka bir ürün seçin ya da sayfayı yenileyin.");
    host.classList.remove("loading");
    return;
  }
  if (market.product !== p) return;
  host.classList.remove("loading");

  const rows = market.rows;
  const last = rows.at(-1);
  if (last) {
    $("#product-price").append(tl(last.avg_price), " ", el("small", { text: `${unitPhrase(p.unit)}, ortalama` }));
    const lastDay = parseDate(last.date);
    const before = (from, to) => rows.filter((r) => r.date >= isoDate(addDays(lastDay, from)) && r.date <= isoDate(addDays(lastDay, to))).at(-1);
    const week = before(-14, -7);
    const year = before(-372, -358);
    const parts = [];
    if (week) parts.push(`bir hafta önce ${tl(week.avg_price)}`);
    if (year) parts.push(`geçen yıl bu zamanlar ${tl(year.avg_price)}`);
    let text = `${dayLabel(last.date)} fiyatı.`;
    if (parts.length) {
      const said = `${parts.join(", ")}'ydi.`;
      text += ` ${said[0].toLocaleUpperCase("tr")}${said.slice(1)}`;
    }
    $("#product-compare").textContent = text;
  }
  drawPriceChart();
  drawSeason();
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
    label: `${p.display_name} ortalama fiyatı ve en düşük, en yüksek fiyat aralığı`,
    empty: "Bu ürün için seçilen aralıkta fiyat yok.",
  }));
  renderTable($("#price-table"), shown, [
    { title: "Tarih", format: (r) => dayLabel(r.date) },
    { title: "En düşük", format: (r) => tl(r.min_price) },
    { title: "Ortalama", format: (r) => tl(r.avg_price) },
    { title: "En yüksek", format: (r) => tl(r.max_price) },
  ]);
}

onSeg("#price-range", ({ range }) => {
  market.range = range;
  if (market.product) drawPriceChart();
});

async function loadDefaultProduct() {
  if (productInLink()) return;                  // the link names a product; route() opens it
  try {
    const [first] = await getJSON("/api/market/products", { search: "domates sera", market: "produce", limit: 1 });
    if (first && !market.product) selectProduct(first, false);
  } catch {
    showError($("#price-chart"), "Hal fiyatlarına şu an ulaşamadık. Birkaç dakika sonra sayfayı yenileyin.");
  }
}

async function openLinkedProduct(id) {
  let p;
  try {
    p = await getJSON(`/api/market/products/${id}`);
  } catch {
    // An old or mistyped link: fall back to the usual first product.
    history.replaceState(null, "", "#hal");
    loadDefaultProduct();
    return;
  }
  input.value = p.display_name;
  selectProduct(p, false);
}

/**
 * Which month is usually cheap. Prices rise every year (inflation), so a month is compared with
 * the 12 months around it (a centred moving average), not with a fixed yearly mean; otherwise
 * January would always look cheapest. Returns {index: [12 values, 100 = usual], from, to}.
 */
function seasonIndex(rows) {
  const monthly = new Map();
  for (const r of rows) {
    const key = r.date.slice(0, 7);
    const a = monthly.get(key) || [0, 0];
    a[0] += r.avg_price;
    a[1] += 1;
    monthly.set(key, a);
  }
  const keys = [...monthly.keys()].sort();
  if (!keys.length) return { traded: [] };
  const series = [];
  const [y0, m0] = keys[0].split("-").map(Number);
  const [y1, m1] = keys.at(-1).split("-").map(Number);
  for (let y = y0, mo = m0; y < y1 || (y === y1 && mo <= m1); mo === 12 ? (y += 1, mo = 1) : (mo += 1)) {
    const a = monthly.get(`${y}-${String(mo).padStart(2, "0")}`);
    series.push({ month: mo, v: a ? a[0] / a[1] : null });
  }
  const traded = [...new Set(series.filter((s) => s.v !== null).map((s) => s.month))].sort((a, b) => a - b);

  const ratios = Array.from({ length: 12 }, () => []);
  for (let i = 6; i < series.length - 6; i++) {
    if (series[i].v === null) continue;
    let sum = 0, weight = 0, have = 0;
    for (let k = -6; k <= 6; k++) {
      const v = series[i + k].v;
      if (v === null) continue;
      const w = Math.abs(k) === 6 ? 0.5 : 1;          // the 2x12 moving average
      sum += w * v;
      weight += w;
      have += 1;
    }
    if (have >= 11) ratios[series[i].month - 1].push(series[i].v / (sum / weight));
  }
  const raw = ratios.map((r) => (r.length ? r.reduce((a, b) => a + b, 0) / r.length : null));
  const present = raw.filter((v) => v !== null);
  if (present.length < 8) return { traded };
  const mean = present.reduce((a, b) => a + b, 0) / present.length;
  return { traded, index: raw.map((v) => (v === null ? null : (v / mean) * 100)), from: y0, to: y1 };
}

function drawSeason() {
  const host = $("#season");
  const sub = $("#season-sub");
  const s = seasonIndex(market.rows);
  if (!s.index) {
    host.replaceChildren();
    sub.textContent = s.traded.length && s.traded.length < 12
      ? `Bu ürün halde her ay satılmıyor (satıldığı aylar: ${s.traded.map((m) => monthName(m - 1)).join(", ")}), o yüzden ucuz ayı hesaplayamadık.`
      : "Ucuz ayı bulmak için en az iki yıllık fiyat lazım; bu ürünün kaydı daha yeni.";
    return;
  }
  const devs = s.index.map((v) => (v === null ? null : v - 100));
  const valid = devs.map((d, i) => [d, i]).filter(([d]) => d !== null);
  const [bestDev, best] = valid.reduce((a, b) => (b[0] < a[0] ? b : a));
  const [worstDev, worst] = valid.reduce((a, b) => (b[0] > a[0] ? b : a));
  const maxDev = Math.max(10, ...valid.map(([d]) => Math.abs(d)));

  sub.textContent = `Bu ürün en ucuz ${MONTHS_IN[best]}: fiyatı o ay genelde %${fmtNum.format(Math.round(-bestDev))} aşağı iniyor. `
    + `En pahalı ayı ise ${monthName(worst)} (%${fmtNum.format(Math.round(worstDev))} yukarıda). `
    + `${s.from}–${s.to} fiyatlarına bakarak hesapladık ve enflasyonun etkisini çıkardık. `
    + "Çubuklar, her ayın normal fiyattan yüzde kaç saptığını gösteriyor.";

  host.replaceChildren(...devs.map((d, i) => {
    const cell = el("div", { class: `s-month${d === null ? " none" : ""}${i === best ? " best" : ""}` });
    const up = el("div", { class: "s-up" }), down = el("div", { class: "s-down" });
    const round = d === null ? null : Math.round(d);
    if (d !== null) {
      const bar = el("span", { class: "s-bar" });
      bar.style.height = `${(Math.abs(d) / maxDev) * 100}%`;
      (d >= 0 ? up : down).append(bar);
    }
    const label = d === null ? `${MONTHS[i]}: veri yetmedi` : `${MONTHS[i]}: normalden %${Math.abs(round)} ${round > 0 ? "pahalı" : round < 0 ? "ucuz" : "farksız"}`;
    cell.title = label;
    cell.setAttribute("aria-label", label);
    cell.setAttribute("role", "img");
    cell.append(
      el("span", { class: "s-val", text: d !== null && round > 0 ? `+${round}` : "" }),
      up, down,
      el("span", { class: "s-val", text: d !== null && round < 0 ? `−${-round}` : d !== null && round === 0 ? "0" : "" }),
      el("span", { class: "s-name", text: shortMonth(new Date(2001, i, 1)) }),
    );
    return cell;
  }));
}

// ---------- Air quality: today ----------
let pollutant = "PM10";

async function loadAir() {
  const host = $("#air-bars");
  let rows;
  try {
    rows = await cached("/api/air/latest", { pollutant });
  } catch {
    showError(host, "Hava ölçümlerine şu an ulaşamadık. Birkaç dakika sonra sayfayı yenileyin.");
    return;
  }
  if (!rows.length) { host.replaceChildren(el("p", { class: "empty", text: `Henüz ${POLLUTANTS[pollutant]} ölçümü yok.` })); return; }

  const guide = WHO_DAILY[pollutant];
  const newest = rows.reduce((a, r) => (r.date > a ? r.date : a), "");
  // Only stations that measured in the last few days are compared; old values would mislead.
  const cutoff = isoDate(addDays(parseDate(newest), -3));
  const stale = rows.filter((r) => r.date < cutoff);
  const fresh = rows.filter((r) => r.date >= cutoff).sort((a, b) => b.value - a.value);
  const scaleMax = Math.max(guide, ...fresh.map((r) => r.value)) * 1.08;
  const share = (v) => `${(v / scaleMax) * 78}%`;     // leaves room for the value after the bar

  $("#air-sub").textContent = `${fmtDayMonth.format(parseDate(newest))} günü havada ne kadar ${POLLUTANTS[pollutant]} vardı, istasyon istasyon. `
    + "Sayılar bir metreküp havadaki mikrogram miktarı (µg/m³); küçük olan daha iyi.";
  const frame = el("div", { class: "bars-frame" });
  fresh.forEach((r, i) => {
    const over = r.value > guide;
    const bar = el("span", { class: over ? "bar over" : "bar" });
    bar.style.width = share(r.value);
    const line = el("span", { class: "guide", "aria-hidden": "true" });
    line.style.left = share(guide);
    if (i === 0) line.append(el("span", { class: "guide-label", text: `DSÖ sınırı ${guide}` }));
    frame.append(el("div", { class: "bar-row" },
      el("span", { class: "bar-name" }, stationName(r.station), r.date !== newest ? el("small", { text: dayLabel(r.date) }) : null),
      el("span", { class: "bar-track" }, line, bar,
        el("span", { class: "bar-value" }, fmtNum.format(r.value), over ? el("small", { text: "sınırın üstünde" }) : null)),
    ));
  });
  host.replaceChildren(frame);
  $("#air-note").textContent = `Dikey çizgi, Dünya Sağlık Örgütü'nün (DSÖ) bir günlük ortalama için önerdiği üst sınır: ${guide} µg/m³.`
    + (stale.length ? ` Birkaç gündür veri göndermeyen istasyonlar listede yok: ${stale.map((r) => `${stationName(r.station)} (son ölçüm ${dayLabel(r.date)})`).join(", ")}.` : "");
}

onSeg("#pollutant", ({ pollutant: p }) => {
  pollutant = p;
  loadAir();
  if (calendar.station) drawCalendar();
});

// ---------- Air quality: one station's year, day by day ----------
const calendar = { station: null, year: null, request: 0 };

async function setupCalendar() {
  let stations, stats;
  try {
    [stations, stats] = await Promise.all([cached("/api/air/latest", { pollutant: "PM10" }), cached("/api/stats")]);
  } catch {
    showError($("#calendar"), "Takvim şu an açılmadı. Birkaç dakika sonra sayfayı yenileyin.");
    return;
  }
  const air = stats.sources.find((s) => s.source === "air");
  if (!stations.length || !air?.first_date) { $("#calendar").replaceChildren(el("p", { class: "empty", text: "Henüz ölçüm yok." })); return; }

  const newest = stations.reduce((a, s) => (s.date > a ? s.date : a), "");
  const sorted = [...stations].sort((a, b) => stationName(a.station).localeCompare(stationName(b.station), "tr"));
  const fresh = sorted.find((s) => s.date >= isoDate(addDays(parseDate(newest), -3))) || sorted[0];
  const stationSelect = $("#cal-station");
  stationSelect.replaceChildren(...sorted.map((s) => el("option", { value: s.station_id, text: stationName(s.station) })));
  stationSelect.value = fresh.station_id;

  const first = Number(air.first_date.slice(0, 4)), last = Number(air.last_date.slice(0, 4));
  const yearSelect = $("#cal-year");
  yearSelect.replaceChildren(...Array.from({ length: last - first + 1 }, (_, i) => last - i).map((y) => el("option", { value: y, text: y })));
  yearSelect.value = last;

  calendar.station = fresh.station_id;
  calendar.year = last;
  stationSelect.addEventListener("change", () => { calendar.station = Number(stationSelect.value); drawCalendar(); });
  yearSelect.addEventListener("change", () => { calendar.year = Number(yearSelect.value); drawCalendar(); });
  drawCalendar();
}

async function drawCalendar() {
  const host = $("#calendar");
  const { station, year } = calendar;
  const p = pollutant;
  const request = ++calendar.request;
  host.style.opacity = ".45";
  let rows;
  try {
    rows = await getJSON(`/api/air/stations/${station}/readings`, { pollutant: p, start: `${year}-01-01`, end: `${year}-12-31` });
  } catch {
    host.style.opacity = "";
    showError(host, "Bu istasyonun ölçümleri gelmedi. Başka bir istasyon ya da yıl seçin.");
    return;
  }
  if (request !== calendar.request) return;           // a newer choice is already loading
  host.style.opacity = "";

  const values = new Map(rows.map((r) => [r.date, r.value]));
  const guide = WHO_DAILY[p];
  const edges = [guide / 2, guide, guide * 1.5, guide * 2];
  const bin = (v) => 1 + edges.filter((e) => v >= e).length;          // 1..5
  const name = $("#cal-station").selectedOptions[0]?.textContent || "";
  const over = rows.filter((r) => r.value > guide).length;
  const today = isoDate(new Date());

  $("#cal-sub").textContent = rows.length
    ? `${year} yılında ${name} istasyonu ${rows.length} gün ölçüm yaptı. Bunların ${over} gününde ${POLLUTANTS[p]}, DSÖ sınırının (${guide} µg/m³) üstündeydi. Her kare bir gün; renk koyulaştıkça hava kirleniyor.`
    : `${name} istasyonunda ${year} yılı için ${POLLUTANTS[p]} ölçümü yok.`;

  const grid = el("div", {
    class: "cal-grid", role: "img", tabIndex: 0,
    "aria-label": `${$("#cal-sub").textContent} Günler arasında ok tuşlarıyla gezebilirsiniz.`,
  });
  grid.append(el("span"));
  for (let d = 1; d <= 31; d++) grid.append(el("span", { class: d === 1 || d % 10 === 0 ? "cal-day show" : "cal-day", text: d, "aria-hidden": "true" }));
  for (let mo = 0; mo < 12; mo++) {
    grid.append(el("span", { class: "cal-month", text: shortMonth(new Date(year, mo, 1)), "aria-hidden": "true" }));
    const days = new Date(year, mo + 1, 0).getDate();
    for (let d = 1; d <= 31; d++) {
      if (d > days) { grid.append(el("span", { class: "cell" })); continue; }
      const iso = `${year}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const v = values.get(iso);
      const cls = v !== undefined ? `cell c${bin(v)}` : iso > today ? "cell" : "cell nodata";
      grid.append(el("span", { class: cls, "data-date": iso, ...(v !== undefined ? { "data-v": v } : {}) }));
    }
  }

  // The same small card answers the mouse and the keyboard.
  const tip = el("div", { class: "tip", hidden: true });
  let on = null;
  function show(cell, announce) {
    on?.classList.remove("on");
    on = cell;
    cell.classList.add("on");
    const v = cell.dataset.v;
    const lines = [
      v !== undefined ? `${fmtNum.format(Number(v))} µg/m³` : "Ölçüm yok",
      dayLabel(cell.dataset.date),
      v === undefined ? null : Number(v) > guide ? `DSÖ sınırının ${fmtNum.format(Number(v) / guide)} katı` : "DSÖ sınırının altında",
    ].filter(Boolean);
    tip.replaceChildren(el("strong", { text: lines[0] }), ...lines.slice(1).map((text) => el("span", { text })));
    const rb = cell.getBoundingClientRect(), hb = host.getBoundingClientRect();
    placeTip(host, tip, rb.left - hb.left + rb.width / 2, rb.bottom - hb.top + 6);
    if (announce) $("#cal-live").textContent = `${lines[1]}: ${[lines[0], ...lines.slice(2)].join(", ")}`;
  }
  function hide() { on?.classList.remove("on"); on = null; tip.hidden = true; }
  const cellFor = (d) => (d.getFullYear() === year ? grid.querySelector(`[data-date="${isoDate(d)}"]`) : null);

  grid.addEventListener("pointerover", (e) => {
    const cell = e.target.closest(".cell[data-date]");
    if (cell && cell !== on) show(cell, false);
  });
  grid.addEventListener("pointerleave", () => { if (document.activeElement !== grid) hide(); });
  grid.addEventListener("focus", () => {
    if (on) return;
    const start = rows.length ? parseDate(rows.at(-1).date) : new Date(year, 0, 1);   // the newest measurement
    const cell = cellFor(start);
    if (cell) show(cell, true);
  });
  grid.addEventListener("blur", hide);
  grid.addEventListener("keydown", (e) => {
    if (!on) return;
    const d = parseDate(on.dataset.date);
    const sameDayIn = (month) => new Date(year, month, Math.min(d.getDate(), new Date(year, month + 1, 0).getDate()));
    const next = {
      ArrowLeft: () => addDays(d, -1),
      ArrowRight: () => addDays(d, 1),
      ArrowUp: () => sameDayIn(d.getMonth() - 1),      // a row up is the month before
      ArrowDown: () => sameDayIn(d.getMonth() + 1),
      Home: () => new Date(year, d.getMonth(), 1),
      End: () => new Date(year, d.getMonth() + 1, 0),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    const cell = cellFor(next());
    if (cell) show(cell, true);
  });
  host.replaceChildren(grid, tip);

  const range = (a, b) => `${fmtNum.format(a)}–${fmtNum.format(b)}`;
  const steps = [range(0, edges[0]), range(edges[0], edges[1]), range(edges[1], edges[2]), range(edges[2], edges[3]), `${fmtNum.format(edges[3])} üstü`];
  $("#cal-legend").replaceChildren(
    ...steps.map((text, i) => el("li", {}, el("span", { class: `swatch cell c${i + 1}`, "aria-hidden": "true" }), text)),
    el("li", {}, el("span", { class: "swatch cell nodata", "aria-hidden": "true" }), "Ölçüm yok"),
    el("li", { text: `Birim µg/m³, DSÖ sınırı ${guide}` }),
  );
}

// ---------- Freshness, in the menu ----------
async function loadStats() {
  try {
    const s = await cached("/api/stats");
    const newest = s.sources.map((x) => x.last_date).filter(Boolean).sort().at(-1);
    if (newest) $("#last-data").textContent = `Son veri: ${dayLabel(newest)}`;
  } catch { /* the line is optional */ }
}

route(false);
loadStats();
