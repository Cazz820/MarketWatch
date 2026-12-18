// Pure logic for MarketWatch. No network, no dependencies, so it can be tested offline.
export const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYMS = 864e5;
export const INDEXES = [
  { k: "sp", name: "S&P 500", y: "^GSPC", s: "^spx", f: "SP500", about: "500 large U.S. companies" },
  { k: "dj", name: "Dow", y: "^DJI", s: "^dji", f: "DJIA", about: "30 big U.S. companies" },
  { k: "nq", name: "Nasdaq", y: "^IXIC", s: "^ndq", f: "NASDAQCOM", about: "Over 3,000 stocks, heavy in tech" },
  { k: "ru", name: "Russell 2000", y: "^RUT", s: null, f: null, about: "2,000 smaller companies" },
];

/* ---------- small helpers ---------- */
const parts = d => d.split("-").map(Number);
export const labelOf = d => { const [, m, day] = parts(d); return `${MONTHS[m - 1]} ${day}`; };
const utc = d => new Date(d + "T12:00:00Z");
export const weekday = (d, long) => utc(d).toLocaleDateString("en-US", { weekday: long ? "long" : "short", timeZone: "UTC" });
export const asofText = d => { const [y, m, day] = parts(d); return `${weekday(d)} ${MONTHS[m - 1]} ${day}, ${y}`; };
export const longDate = d => { const [y, m, day] = parts(d); return `${MONTHS[m - 1]} ${day}, ${y}`; };
export const chg = (a, b) => (b / a - 1) * 100;
const r2 = n => Math.round(n * 100) / 100;
const abs2 = n => Math.abs(n).toFixed(2) + "%";
const dir = n => (n > 0.005 ? "rose" : n < -0.005 ? "fell" : "was flat");
const daysBetween = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / DAYMS);
const ordinal = n => n + (["th", "st", "nd", "rd"][(n % 100 >> 3 ^ 1 && n % 10) || 0] || "th");

/* ---------- price series parsers: each returns Map(date -> close) ---------- */
export function parseYahoo(text) {
  const j = JSON.parse(text);
  const r = j.chart.result[0];
  const off = (r.meta && r.meta.gmtoffset) || 0;
  const q = r.indicators.quote[0].close;
  const m = new Map();
  r.timestamp.forEach((t, i) => {
    const c = q[i];
    if (c == null || !isFinite(c)) return;
    m.set(new Date((t + off) * 1000).toISOString().slice(0, 10), r2(c));
  });
  return m;
}
export function parseStooq(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!/^date,/i.test(lines[0])) throw new Error("Stooq did not return a CSV");
  const m = new Map();
  for (const l of lines.slice(1)) {
    const c = l.split(",");
    const v = parseFloat(c[4]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(c[0]) && isFinite(v)) m.set(c[0], r2(v));
  }
  return m;
}
export function parseFred(text) {
  const lines = text.trim().split(/\r?\n/);
  if (!/^(date|observation_date),/i.test(lines[0])) throw new Error("FRED did not return a CSV");
  const m = new Map();
  for (const l of lines.slice(1)) {
    const c = l.split(",");
    const v = parseFloat(c[1]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(c[0]) && isFinite(v)) m.set(c[0], r2(v));
  }
  return m;
}

/* ---------- market-day rows ---------- */
export function dayWhy(row, prev) {
  const ks = INDEXES.slice(0, 3).map(ix => ({ ...ix, c: prev ? chg(prev[ix.k], row[ix.k]) : null }));
  if (!prev) return "First day tracked.";
  const txt = ks.map(x => `${x.name === "S&P 500" ? "The S&P 500" : "the " + x.name} ${dir(x.c)}${Math.abs(x.c) < 0.005 ? "" : " " + abs2(x.c)}`);
  const sorted = [...ks].sort((a, b) => b.c - a.c);
  const lead = sorted[0], lag = sorted[2];
  return `${txt[0]}, ${txt[1]} and ${txt[2]}. The ${lead.name} did best and the ${lag.name} did worst.`;
}
export function makeRow(date, close, prev, srcName, srcUrl) {
  const row = { date, label: labelOf(date), sp: close.sp, dj: close.dj, nq: close.nq, ru: close.ru ?? null };
  row.why = dayWhy(row, prev);
  row.src = srcUrl;
  row.srcName = srcName;
  return row;
}

/* A simple, rule-based label from the day's moves. It is a rule of thumb, never a forecast. */
export function envFor(c) {
  const three = [c.sp, c.dj, c.nq];
  const bigDown = three.filter(x => x <= -2).length;
  const maxAbs = Math.max(...three.map(Math.abs));
  const f = n => (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(2) + "%";
  const moves = `S&P 500 ${f(c.sp)}, Dow ${f(c.dj)}, Nasdaq ${f(c.nq)}`;
  const tail = " This is a simple rule of thumb based only on today's moves, not a forecast.";
  if (c.sp <= -2 || bigDown >= 2)
    return { label: "Stressed", why: `The big indexes fell sharply in one day (${moves}). A drop of 2% or more in a day is unusual.` + tail };
  if (maxAbs < 0.7)
    return { label: "Calm", why: `All three big indexes moved less than 0.7% (${moves}).` + tail };
  return { label: "Choppy", why: `The indexes moved by noticeably different amounts (${moves}), so there was no single clear direction.` + tail };
}

export function buildLatest(days, ytdBase, sourceNote) {
  const n = days.length, last = days[n - 1], prev = days[n - 2];
  const wk = days[Math.max(0, n - 6)];           // the close 5 trading days earlier
  const c = {};
  for (const ix of INDEXES) c[ix.k] = prev && prev[ix.k] != null && last[ix.k] != null ? chg(prev[ix.k], last[ix.k]) : null;
  const tiles = INDEXES.filter(ix => last[ix.k] != null).map(ix => ({
    key: ix.k, name: ix.name, close: last[ix.k],
    day: c[ix.k] == null ? null : Math.round(c[ix.k] * 100) / 100,
    week: wk[ix.k] != null ? Math.round(chg(wk[ix.k], last[ix.k]) * 100) / 100 : null,
    ytd: ytdBase && ytdBase[ix.k] ? Math.round(chg(ytdBase[ix.k], last[ix.k]) * 100) / 100 : null,
    about: ix.about,
  }));
  const env = envFor(c);
  // how unusual was this day, compared with the days this site has tracked
  const moves = days.slice(1).map((d, i) => chg(days[i].sp, d.sp));
  const sorted = [...moves].sort((a, b) => a - b);
  const rankUp = sorted.length - sorted.indexOf(c.sp);       // 1 = best day
  const rankDown = sorted.indexOf(c.sp) + 1;                 // 1 = worst day
  const medAbs = [...moves.map(Math.abs)].sort((a, b) => a - b)[Math.floor(moves.length / 2)];
  let how;
  if (moves.length >= 10 && rankUp <= 3 && c.sp > 0) how = `That was the ${rankUp === 1 ? "best" : ordinal(rankUp) + "-best"} day for the S&P 500 among the ${moves.length} trading days tracked here since ${days[0].label}.`;
  else if (moves.length >= 10 && rankDown <= 3 && c.sp < 0) how = `That was the ${rankDown === 1 ? "worst" : ordinal(rankDown) + "-worst"} day for the S&P 500 among the ${moves.length} trading days tracked here since ${days[0].label}.`;
  else how = `That was an ordinary-sized move. Across the ${moves.length} trading days tracked here since ${days[0].label}, the typical daily move was about ${medAbs.toFixed(1)}%.`;
  const sp = tiles.find(t => t.key === "sp");
  const year = last.date.slice(0, 4);
  const word = c.sp > 0.05 ? "rose" : c.sp < -0.05 ? "fell" : "were about flat";
  const story = [
    { h: "What happened.", t: `Stocks ${word}. The S&P 500 ${dir(c.sp)}${Math.abs(c.sp) < 0.005 ? "" : " " + abs2(c.sp)} to ${last.sp.toLocaleString("en-US", { minimumFractionDigits: 2 })}, the Dow ${dir(c.dj)}${Math.abs(c.dj) < 0.005 ? "" : " " + abs2(c.dj)} and the Nasdaq ${dir(c.nq)}${Math.abs(c.nq) < 0.005 ? "" : " " + abs2(c.nq)}.` },
    { h: "How it compares.", t: how },
    { h: "Where things stand.", t: `The S&P 500 is ${sp.week >= 0 ? "up" : "down"} ${Math.abs(sp.week).toFixed(1)}% over the past five trading days` + (sp.ytd != null ? ` and ${sp.ytd >= 0 ? "up" : "down"} ${Math.abs(sp.ytd).toFixed(1)}% for ${year}.` : ".") },
    { h: "The reason.", t: "This edition does not write a reason for each day's move. To see what the news was, check the official sources below and the Federal Reserve and SEC headlines on the My stocks tab." },
  ];
  return {
    asof: asofText(last.date), title: `Latest recap: ${weekday(last.date, true)} ${labelOf(last.date)}`, tiles, env, story,
    sources: sourceNote,
  };
}

/* ---------- news from official RSS feeds ---------- */
const decode = s => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#0?39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, "&");
const strip = s => decode(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const TAGS = [
  [/federal reserve|FOMC|open market committee|monetary policy/i, "Fed"],
  [/interest rate|federal funds|discount rate|rates\b/i, "Rates"],
  [/inflation|consumer price|producer price/i, "Inflation"],
  [/\bbanks?\b|banking|stress test|capital requirement/i, "Banks"],
  [/crypto|digital asset|bitcoin|blockchain/i, "Crypto"],
  [/artificial intelligence|\bAI\b/i, "AI"],
  [/\bETFs?\b|exchange-traded/i, "ETF"],
  [/enforcement|charges|fraud|settle/i, "Enforcement"],
  [/Nvidia|NVDA/i, "NVDA"], [/\bAMD\b|Advanced Micro/i, "AMD"], [/Broadcom|AVGO/i, "AVGO"], [/Tesla|TSLA/i, "TSLA"],
  [/semiconductor|chip/i, "Semiconductors"], [/\benergy\b|\boil\b/i, "Energy"], [/technology|\btech\b/i, "Technology"],
];
export function tagsFor(text, source) {
  const t = [source];
  for (const [re, name] of TAGS) if (re.test(text) && !t.includes(name)) t.push(name);
  return t;
}
export function parseRss(xml, source) {
  const out = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const b = m[0];
    const get = tag => { const r = b.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i")); return r ? strip(r[1]) : ""; };
    const title = get("title"), link = get("link"), desc = get("description"), pub = get("pubDate");
    const t = Date.parse(pub);
    if (!title || !isFinite(t)) continue;
    const date = new Date(t).toISOString().slice(0, 10);
    const body = desc.length > 200 ? desc.slice(0, 197).replace(/\s+\S*$/, "") + "…" : desc;
    out.push({ h: title, b: `${source}, ${labelOf(date)}.${body ? " " + body : ""}`, tags: tagsFor(title + " " + desc, source), u: link, date });
  }
  return out;
}

/* ---------- Daily Spotlight from SEC XBRL "company facts" ---------- */
const TAGMAP = {
  rev: ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet", "RevenueFromContractWithCustomerIncludingAssessedTax"],
  cogs: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"],
  gp: ["GrossProfit"],
  rd: ["ResearchAndDevelopmentExpense"],
  sga: ["SellingGeneralAndAdministrativeExpense"],
  opex: ["OperatingExpenses"],
  opinc: ["OperatingIncomeLoss"],
  intexp: ["InterestExpense", "InterestExpenseNonoperating"],
  ebt: ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"],
  tax: ["IncomeTaxExpenseBenefit"],
  ni: ["NetIncomeLoss", "ProfitLoss"],
  eps: ["EarningsPerShareDiluted"],
  shs: ["WeightedAverageNumberOfDilutedSharesOutstanding"],
  cash: ["CashAndCashEquivalentsAtCarryingValue"],
  mktsec: ["MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent", "ShortTermInvestments"],
  ar: ["AccountsReceivableNetCurrent", "ReceivablesNetCurrent"],
  inv: ["InventoryNet"],
  prepaid: ["PrepaidExpenseAndOtherAssetsCurrent", "PrepaidExpenseCurrent", "OtherAssetsCurrent"],
  ca: ["AssetsCurrent"],
  ppe: ["PropertyPlantAndEquipmentNet"],
  lease: ["OperatingLeaseRightOfUseAsset"],
  gw: ["Goodwill"],
  intang: ["IntangibleAssetsNetExcludingGoodwill"],
  ta: ["Assets"],
  ap: ["AccountsPayableCurrent"],
  accrued: ["AccruedLiabilitiesCurrent"],
  std: ["DebtCurrent", "LongTermDebtCurrent", "ShortTermBorrowings"],
  cl: ["LiabilitiesCurrent"],
  ltd: ["LongTermDebtNoncurrent"],
  ltlease: ["OperatingLeaseLiabilityNoncurrent"],
  tl: ["Liabilities"],
  apic: ["AdditionalPaidInCapital", "AdditionalPaidInCapitalCommonStock", "CommonStocksIncludingAdditionalPaidInCapital"],
  aoci: ["AccumulatedOtherComprehensiveIncomeLossNetOfTax"],
  re: ["RetainedEarningsAccumulatedDeficit"],
  eq: ["StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest", "StockholdersEquity"],
  tle: ["LiabilitiesAndStockholdersEquity"],
  sbc: ["ShareBasedCompensation"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet", "DepreciationAndAmortization"],
  cfo: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  cfi: ["NetCashProvidedByUsedInInvestingActivities", "NetCashProvidedByUsedInInvestingActivitiesContinuingOperations"],
  buyback: ["PaymentsForRepurchaseOfCommonStock"],
  div: ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"],
  cff: ["NetCashProvidedByUsedInFinancingActivities", "NetCashProvidedByUsedInFinancingActivitiesContinuingOperations"],
  xfx: ["EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "EffectOfExchangeRateOnCashAndCashEquivalents"],
  dcash: ["CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect", "CashAndCashEquivalentsPeriodIncreaseDecrease"],
};
const unitFor = k => (k === "eps" ? "USD/shares" : k === "shs" ? "shares" : "USD");
const isFlow = k => !["cash","mktsec","ar","inv","prepaid","ca","ppe","lease","gw","intang","ta","ap","accrued","std","cl","ltd","ltlease","tl","apic","aoci","re","eq","tle"].includes(k);

function pick(facts, k, endT) {
  const flow = isFlow(k);
  for (const tag of TAGMAP[k]) {
    const arr = facts?.["us-gaap"]?.[tag]?.units?.[unitFor(k)];
    if (!arr) continue;
    const c = arr.filter(f => String(f.form).startsWith("10-K") && f.end &&
      (flow ? f.start && daysBetween(f.end, f.start) >= 350 && daysBetween(f.end, f.start) <= 380 && daysBetween(f.end, endT) <= 7
            : !f.start && daysBetween(f.end, endT) <= 3));
    if (c.length) { c.sort((a, b) => (a.filed < b.filed ? 1 : -1)); return c[0]; }
  }
  return null;
}
const mil = v => Math.round(v / 1e6);

export function fiscalEnds(facts) {
  const ends = new Set();
  for (const tag of TAGMAP.ni) for (const f of facts?.["us-gaap"]?.[tag]?.units?.USD || [])
    if (String(f.form).startsWith("10-K") && f.start && daysBetween(f.end, f.start) >= 350 && daysBetween(f.end, f.start) <= 380) ends.add(f.end);
  return [...ends].sort().reverse();
}

const fmtB = m => { const a = Math.abs(m); return (m < 0 ? "−" : "") + (a >= 1000 ? `$${(a / 1000).toFixed(1)} billion` : `$${a.toLocaleString("en-US")} million`); };
const fmtM = m => (m < 0 ? "−" : "") + "$" + Math.abs(m).toLocaleString("en-US") + "M";
const pc = x => (x * 100).toFixed(1) + "%";

export function buildSpotlight(facts, co, runDate) {
  const ends = fiscalEnds(facts);
  if (!ends.length) throw new Error("no annual 10-K data found");
  const E = [ends[0]];
  for (const e of ends.slice(1)) if (daysBetween(e, E[E.length - 1]) > 300 && E.length < 3) E.push(e);
  if (E.length < 3) throw new Error("fewer than three fiscal years available");
  if (daysBetween(runDate, E[0]) > 560) throw new Error("latest annual data is too old");

  const get = (k, n) => {                       // n = how many year-columns
    const out = [], metas = [];
    for (let i = 0; i < n; i++) { const f = pick(facts, k, E[i]); out.push(f ? f.val : null); metas.push(f); }
    return { v: out, m: metas };
  };
  const val = {}, meta = {};
  for (const k of Object.keys(TAGMAP)) { const n = isFlow(k) ? 3 : 2; const g = get(k, n); val[k] = g.v; meta[k] = g.m; }
  const M = {};                                  // values in millions (EPS stays in dollars)
  for (const k of Object.keys(val)) { if (val[k].some(x => x == null)) continue; M[k] = val[k].map(x => (k === "eps" ? Math.round(x * 100) / 100 : mil(x))); }

  for (const k of ["rev", "ni", "ta", "tl", "eq", "ca", "cash", "cfo", "cfi", "cff", "dcash"]) if (!M[k]) throw new Error(`missing ${k}`);
  const tie = (a, b, what) => { if (Math.abs(a - b) > 0) throw new Error(`${what} does not tie (${a} vs ${b})`); };
  for (let i = 0; i < 2; i++) tie(M.ta[i], M.tl[i] + M.eq[i], "assets = liabilities + equity");
  for (let i = 0; i < 3; i++) tie(M.cfo[i] + M.cfi[i] + M.cff[i] + (M.xfx ? M.xfx[i] : 0), M.dcash[i], "cash flow sections add to change in cash");
  tie(M.cash[1] + M.dcash[0], M.cash[0], "balance-sheet cash = last year's cash + change in cash");
  for (let i = 0; i < 3; i++) {
    if (M.ebt && M.tax) tie(M.ebt[i] - M.tax[i], M.ni[i], "pre-tax income − tax = net income");
    if (M.gp && M.cogs) tie(M.rev[i] - M.cogs[i], M.gp[i], "revenue − cost of revenue = gross profit");
  }

  const row = (l, k, v, o = {}) => ({ l, k, v, ...o });
  const income = [], balance = [], cash = [];
  const add = (arr, l, k, o) => { if (M[k]) arr.push(row(l, k, M[k], o)); };
  add(income, "Revenue", "rev"); add(income, "Cost of revenue", "cogs");
  if (M.gp) add(income, "Gross profit", "gp", { sub: 1 });
  add(income, "Research and development", "rd"); add(income, "Selling, general and administrative", "sga");
  add(income, "Total operating expenses", "opex", { sub: 1 }); add(income, "Operating income", "opinc", { sub: 1 });
  add(income, "Interest expense", "intexp"); add(income, "Income before income tax", "ebt", { sub: 1 });
  add(income, "Income tax expense", "tax"); add(income, "Net income", "ni", { sub: 1, total: 1 });
  add(income, "Diluted EPS ($ per share)", "eps", { dec: 2 }); add(income, "Diluted shares (millions)", "shs");

  const sumOf = (ks, i) => ks.reduce((a, k) => a + (M[k] ? M[k][i] : 0), 0);
  const other = (arr, label, key, total, listed) => {
    const v = [0, 1].map(i => M[total][i] - sumOf(listed, i));
    if (v.some(x => x < -1)) throw new Error(`${label} came out negative, so lines overlap`);
    if (v.some(x => Math.abs(x) >= 1)) arr.push(row(label, key, v)), (M[key] = v);
  };
  add(balance, "Cash and cash equivalents", "cash"); add(balance, "Marketable securities", "mktsec");
  add(balance, "Accounts receivable, net", "ar"); add(balance, "Inventories", "inv"); add(balance, "Prepaid and other current assets", "prepaid");
  other(balance, "Other current assets (not itemized here)", "xoca", "ca", ["cash", "mktsec", "ar", "inv", "prepaid"]);
  add(balance, "Total current assets", "ca", { sub: 1 });
  add(balance, "Property and equipment, net", "ppe"); add(balance, "Operating lease assets", "lease"); add(balance, "Goodwill", "gw"); add(balance, "Intangible assets, net", "intang");
  other(balance, "Other long-term assets (not itemized here)", "xota", "ta", ["ca", "ppe", "lease", "gw", "intang"]);
  add(balance, "Total assets", "ta", { sub: 1, total: 1 });
  add(balance, "Accounts payable", "ap"); add(balance, "Accrued liabilities", "accrued"); add(balance, "Short-term debt", "std");
  if (M.cl) { other(balance, "Other current liabilities (not itemized here)", "xocl", "cl", ["ap", "accrued", "std"]); add(balance, "Total current liabilities", "cl", { sub: 1 }); }
  add(balance, "Long-term debt", "ltd"); add(balance, "Long-term operating lease liabilities", "ltlease");
  other(balance, "Other long-term liabilities (not itemized here)", "xotl", "tl", ["cl", "ltd", "ltlease"].filter(k => M[k]));
  add(balance, "Total liabilities", "tl", { sub: 1 });
  add(balance, "Paid-in capital", "apic"); add(balance, "Accumulated other comprehensive income", "aoci"); add(balance, "Retained earnings", "re");
  other(balance, "Other equity items (not itemized here)", "xeq", "eq", ["apic", "aoci", "re"]);
  add(balance, "Total shareholders' equity", "eq", { sub: 1 });
  balance.push(row("Total liabilities and shareholders' equity", "tle", M.tle ? M.tle : M.ta.map((x, i) => x), { sub: 1, total: 1 }));
  if (M.tle) for (let i = 0; i < 2; i++) tie(M.tle[i], M.ta[i], "liabilities + equity total");

  cash.push(row("Net income", "ni", M.ni)); add(cash, "Stock-based compensation", "sbc"); add(cash, "Depreciation and amortization", "da");
  add(cash, "Net cash from operating activities", "cfo", { sub: 1, total: 1 });
  if (M.capex) cash.push(row("Purchases of property and equipment", "capex", M.capex.map(x => -Math.abs(x))));
  add(cash, "Net cash used in investing activities", "cfi", { sub: 1 });
  if (M.buyback) cash.push(row("Share repurchases", "buyback", M.buyback.map(x => -Math.abs(x))));
  if (M.div) cash.push(row("Dividends paid", "div", M.div.map(x => -Math.abs(x))));
  add(cash, "Net cash used in financing activities", "cff", { sub: 1 });
  if (M.xfx) cash.push(row("Effect of exchange rates on cash", "xfx", M.xfx));
  add(cash, "Change in cash", "dcash", { sub: 1, total: 1 });
  if (M.capex) M.capex = M.capex.map(x => -Math.abs(x));
  if (M.buyback) M.buyback = M.buyback.map(x => -Math.abs(x));
  if (M.div) M.div = M.div.map(x => -Math.abs(x));

  /* ---- plain-English notes built only from the numbers ---- */
  const g = (k, i = 0) => (M[k] ? M[k][i] / M[k][i + 1] - 1 : null);
  const revG = g("rev"), niG = g("ni");
  const nm = [0, 1].map(i => M.ni[i] / M.rev[i]);
  const notes = [];
  notes.push(`Revenue ${revG >= 0 ? "grew" : "fell"} ${Math.abs(revG * 100).toFixed(1)}% to ${fmtB(M.rev[0])}.` +
    (M.ni[1] > 0 ? ` Net income ${niG >= 0 ? "grew" : "fell"} ${Math.abs(niG * 100).toFixed(1)}% to ${fmtB(M.ni[0])}, which is ${Math.abs(niG) > Math.abs(revG) ? "a bigger change than" : "a smaller change than"} the change in revenue.` : ` Net income was ${fmtB(M.ni[0])}.`));
  notes.push(`Net income was ${pc(nm[0])} of revenue, compared with ${pc(nm[1])} a year earlier.` +
    (M.gp ? ` Gross margin was ${pc(M.gp[0] / M.rev[0])} versus ${pc(M.gp[1] / M.rev[1])}.` : "") +
    (M.opinc ? ` Operating margin was ${pc(M.opinc[0] / M.rev[0])}.` : ""));
  notes.push(`Operating cash flow was ${fmtB(M.cfo[0])} compared with net income of ${fmtB(M.ni[0])}` + (M.ni[0] > 0 ? `, or ${(M.cfo[0] / M.ni[0]).toFixed(2)} times profit.` : "."));
  if (M.capex) notes.push(`The company spent ${fmtB(-M.capex[0])} on property and equipment, which is ${pc(-M.capex[0] / M.cfo[0])} of its operating cash flow.`);
  if (M.buyback || M.div) { const tot = -((M.buyback ? M.buyback[0] : 0) + (M.div ? M.div[0] : 0)); notes.push(`It returned ${fmtB(tot)} to shareholders through ${M.buyback && M.div ? "buybacks and dividends" : M.buyback ? "buybacks" : "dividends"}.`); }
  if (M.ltd) notes.push(`Long-term debt ${M.ltd[0] >= M.ltd[1] ? "rose" : "fell"} from ${fmtB(M.ltd[1])} to ${fmtB(M.ltd[0])}.`);
  notes.push(`Cash and cash equivalents ${M.cash[0] >= M.cash[1] ? "rose" : "fell"} from ${fmtB(M.cash[1])} to ${fmtB(M.cash[0])}.`);

  const dayN = Math.floor(Date.parse(runDate) / DAYMS);
  const place = (correct, wrong, shift) => { const o = [...wrong]; const at = shift % 3; o.splice(at, 0, correct); return { o, a: at }; };
  const quiz = [];
  if (M.gp && M.cogs) { const p = place(fmtM(M.gp[0]), [fmtM(M.rev[0] + M.cogs[0]), fmtM(M.cogs[0])], dayN);
    quiz.push({ q: `Revenue was ${fmtM(M.rev[0])} and cost of revenue was ${fmtM(M.cogs[0])}. What is gross profit?`, o: p.o, a: p.a, why: "Gross profit = Revenue − Cost of revenue." }); }
  else if (M.ebt && M.tax) { const p = place(fmtM(M.ni[0]), [fmtM(M.ebt[0] + M.tax[0]), fmtM(M.tax[0])], dayN);
    quiz.push({ q: `Income before tax was ${fmtM(M.ebt[0])} and income tax expense was ${fmtM(M.tax[0])}. What is net income?`, o: p.o, a: p.a, why: "Net income = Income before income tax − Income tax expense." }); }
  else quiz.push({ q: `Revenue was ${fmtM(M.rev[0])} this year and ${fmtM(M.rev[1])} last year. Did it grow or shrink?`, o: ["Grew", "Shrank", "Stayed exactly the same"], a: revG >= 0 ? 0 : 1, why: "Compare this year with last year: (This year ÷ Last year) − 1." });
  { const p = place(fmtM(M.eq[0]), [fmtM(M.ta[0] + M.tl[0]), fmtM(M.tl[0])], dayN + 1);
    quiz.push({ q: `Total assets were ${fmtM(M.ta[0])} and total liabilities were ${fmtM(M.tl[0])}. What was shareholders' equity?`, o: p.o, a: p.a, why: "Assets = Liabilities + Equity, so Equity = Assets − Liabilities." }); }
  { const hi = M.cfo[0] >= M.ni[0];
    const right = hi ? "Cash from operations was higher, often because costs like depreciation reduce profit but take no cash that year" : "Some profit was not received as cash that year, for example because customers owed more or inventory grew";
    const p = place(right, ["The company lost money", "The numbers must contain a mistake"], dayN + 2);
    quiz.push({ q: `Net income was ${fmtM(M.ni[0])} but operating cash flow was ${fmtM(M.cfo[0])}. What does that tell you?`, o: p.o, a: p.a, why: "Accrual accounting records profit when it is earned. Cash can arrive earlier or later, so the two numbers differ." }); }

  const say = [
    `${co.n} kept about ${Math.round(nm[0] * 100)} cents of profit from every dollar of sales last year. That is a net margin of ${pc(nm[0])}.`,
    `Profit and cash are different things. ${co.n}'s operating cash flow (${fmtB(M.cfo[0])}) was ${M.cfo[0] >= M.ni[0] ? "higher" : "lower"} than its net income (${fmtB(M.ni[0])}).`,
    `A balance sheet always balances: ${fmtB(M.ta[0])} of assets equals ${fmtB(M.tl[0])} of liabilities plus ${fmtB(M.eq[0])} of equity.`,
  ];

  const ni0 = meta.ni[0];
  const acc = ni0.accn, cikNum = String(co.cik);
  const fy = ni0.fy && /^\d{4}$/.test(String(ni0.fy)) ? +ni0.fy : +E[0].slice(0, 4);
  const fmtD = d => longDate(d);
  return {
    date: runDate, company: co.n, ticker: co.t, cik: cikNum, form: "10-K",
    period: `Fiscal year ended ${fmtD(E[0])}`,
    cols: [`FY${fy}`, `FY${fy - 1}`, `FY${fy - 2}`], balCols: [fmtD(E[0]), fmtD(E[1])],
    units: "US$ millions, except per-share amounts",
    url: `https://www.sec.gov/Archives/edgar/data/${cikNum}/${acc.replace(/-/g, "")}/${acc}-index.htm`,
    why: `${co.n} (${co.t}) is the Daily Spotlight for ${labelOf(runDate)}. The numbers below come straight from its annual report (Form 10-K, filed ${fmtD(ni0.filed)}) through the SEC's public data feed, so you can compare them with the filing yourself. For the year, ${co.n} reported revenue of ${fmtB(M.rev[0])} and net income of ${fmtB(M.ni[0])}.`,
    notice: notes.slice(0, 5), income, balance, cash, quiz, say,
  };
}

/* the next company in the rotation that has not been featured yet */
export function pickCompanies(all, used, runDate) {
  const left = all.filter(c => !used.includes(c.t));
  const pool = left.length ? left : all;
  const start = Math.floor(Date.parse(runDate) / DAYMS) % pool.length;
  return pool.slice(start).concat(pool.slice(0, start));
}
