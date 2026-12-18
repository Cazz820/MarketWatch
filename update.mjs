// Daily updater for MarketWatch. Needs Node 20+, no packages, no API keys.
// Usage: node scripts/update.mjs [path/to/data.json]
import fs from "node:fs";
import { INDEXES, parseYahoo, parseStooq, parseFred, parseRss, makeRow, buildLatest, buildSpotlight, pickCompanies, chg } from "./lib.mjs";

const DATA_PATH = process.argv[2] || "site/data.json";
const SEC_UA = process.env.SEC_USER_AGENT || "MarketWatch student project (set the SEC_USER_AGENT secret)";
const BROWSER_UA = "Mozilla/5.0 (compatible; MarketWatch/1.0)";
const companies = JSON.parse(fs.readFileSync(new URL("./companies.json", import.meta.url)));

async function fetchText(url, ua = BROWSER_UA, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
      const r = await fetch(url, { headers: { "User-Agent": ua, Accept: "*/*" }, signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) { err = e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  }
  throw new Error(`${url} -> ${err.message}`);
}
const warn = m => console.warn(`::warning::${m}`);
const etNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
};

/* ---------- 1. closes ---------- */
async function loadSeries(ix) {
  const tries = [
    ["Yahoo Finance", `https://finance.yahoo.com/quote/${encodeURIComponent(ix.y)}/`, async () => parseYahoo(await fetchText(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ix.y)}?range=1y&interval=1d`))],
  ];
  if (ix.s) tries.push(["Stooq", "https://stooq.com/", async () => parseStooq(await fetchText(`https://stooq.com/q/d/l/?s=${encodeURIComponent(ix.s)}&i=d`))]);
  if (ix.f) tries.push(["FRED (St. Louis Fed)", `https://fred.stlouisfed.org/series/${ix.f}`, async () => parseFred(await fetchText(`https://fred.stlouisfed.org/graph/fcsv?id=${ix.f}&cosd=${new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10)}`))]);
  const got = [];
  for (const [name, url, fn] of tries) {
    try { const m = await fn(); if (m.size > 20) got.push({ name, url, m }); else warn(`${ix.name}: ${name} returned too little data`); }
    catch (e) { warn(`${ix.name}: ${name} failed: ${e.message}`); }
  }
  return got;
}

async function updateCloses(data) {
  const lastDate = data.days.at(-1).date;
  const all = {};
  for (const ix of INDEXES) all[ix.k] = await loadSeries(ix);
  for (const k of ["sp", "dj", "nq"]) if (!all[k].length) throw new Error(`no source gave ${k} closes`);
  const now = etNow();
  const closed = d => d < now.date || (d === now.date && now.minutes >= 16 * 60 + 20);
  const fresh = [...all.sp[0].m.keys()].filter(d => d > lastDate && closed(d)).sort();
  let added = 0;
  for (const d of fresh) {
    const close = {};
    for (const ix of INDEXES) {
      const src = all[ix.k];
      if (!src.length || !src[0].m.has(d)) { if (ix.k === "ru") { close.ru = null; continue; } throw new Error(`${ix.name} has no close for ${d} yet`); }
      close[ix.k] = src[0].m.get(d);
      for (const other of src.slice(1)) if (other.m.has(d) && Math.abs(chg(other.m.get(d), close[ix.k])) > 0.15)
        throw new Error(`${ix.name} on ${d}: ${src[0].name} says ${close[ix.k]} but ${other.name} says ${other.m.get(d)}`);
    }
    const prev = data.days.at(-1);
    for (const k of ["sp", "dj", "nq"]) if (Math.abs(chg(prev[k], close[k])) > 12) throw new Error(`${k} moved more than 12% on ${d}; refusing to publish without a human check`);
    const used = all.sp[0];
    data.days.push(makeRow(d, close, prev, used.name, used.url));
    added++;
  }
  if (!added) { console.log("No new closes."); return false; }
  if (data.days.length > 400) data.days = data.days.slice(-400);
  const y = data.days.at(-1).date.slice(0, 4);
  const base = {};
  for (const ix of INDEXES) { const m = all[ix.k][0]?.m; if (!m) continue; const ds = [...m.keys()].filter(d => d < y + "-01-01").sort(); if (ds.length) base[ix.k] = m.get(ds.at(-1)); }
  const name = all.sp[0].name;
  data.latest = buildLatest(data.days, base, [
    { t: `Closing prices: ${name}${all.sp.length > 1 ? " (checked against " + all.sp.slice(1).map(s => s.name).join(" and ") + ")" : ""}`, u: all.sp[0].url },
    { t: "Nasdaq market activity", u: "https://www.nasdaq.com/market-activity" },
    { t: "S&P Dow Jones Indices", u: "https://www.spglobal.com/spdji/en/indices/equity/sp-500/" },
    { t: "Federal Reserve press releases", u: "https://www.federalreserve.gov/newsevents/pressreleases.htm" },
  ]);
  data.updated = data.days.at(-1).date;
  console.log(`Added ${added} market day(s), latest ${data.updated}.`);
  return true;
}

/* ---------- 2. headlines from official feeds ---------- */
async function updateNews(data) {
  const feeds = [["Federal Reserve", "https://www.federalreserve.gov/feeds/press_all.xml", BROWSER_UA], ["SEC", "https://www.sec.gov/news/pressreleases.rss", SEC_UA]];
  let items = [];
  for (const [name, url, ua] of feeds) {
    try { items = items.concat(parseRss(await fetchText(url, ua), name).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)); }
    catch (e) { warn(`news: ${name} feed failed: ${e.message}`); }
  }
  if (!items.length) return false;
  items.sort((a, b) => b.date.localeCompare(a.date));
  data.news = items.slice(0, 8).map(({ h, b, tags, u }) => ({ h, b, tags, u }));
  return true;
}

/* ---------- 3. Daily Spotlight ---------- */
async function updateSpotlight(data) {
  const runDate = data.days.at(-1).date;
  if (data.spotlights.some(s => s.date === runDate)) { console.log("Spotlight already exists for", runDate); return false; }
  const order = pickCompanies(companies, data.spotlights.map(s => s.ticker), runDate);
  const failures = [];
  for (const co of order.slice(0, 8)) {
    try {
      const json = JSON.parse(await fetchText(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(co.cik).padStart(10, "0")}.json`, SEC_UA));
      if (!String(json.entityName || "").toLowerCase().includes(co.m)) throw new Error(`entity name "${json.entityName}" does not match`);
      const entry = buildSpotlight(json.facts, co, runDate);
      data.spotlights.unshift(entry);
      data.spotlights = data.spotlights.slice(0, 30);
      console.log(`Spotlight: ${co.n} (${co.t})`);
      return true;
    } catch (e) { failures.push(`${co.t}: ${e.message}`); }
    await new Promise(r => setTimeout(r, 400));            // be polite to the SEC (limit is 10 requests a second)
  }
  warn("No Spotlight added today. Tried: " + failures.join(" | "));
  return false;
}

/* ---------- run ---------- */
const data = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
let changed = false, failed = false;
for (const [label, fn] of [["closes", updateCloses], ["news", updateNews], ["spotlight", updateSpotlight]]) {
  try { changed = (await fn(data)) || changed; }
  catch (e) { console.error(`::error::${label} step failed: ${e.message}`); failed = true; if (label === "closes") break; }
}
if (changed) { fs.writeFileSync(DATA_PATH, JSON.stringify(data)); console.log("data.json updated."); }
if (failed) process.exitCode = 1;
