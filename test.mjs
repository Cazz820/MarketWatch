import assert from "node:assert/strict";
import fs from "node:fs";
import { parseYahoo, parseStooq, parseFred, parseRss, makeRow, buildLatest, envFor, buildSpotlight, pickCompanies, fiscalEnds } from "../scripts/lib.mjs";

let n = 0; const ok = (name, fn) => { try { fn(); n++; console.log("  ok  " + name); } catch (e) { console.log("FAIL  " + name + "\n      " + e.message); process.exitCode = 1; } };

/* ----- price parsers ----- */
ok("Yahoo JSON", () => {
  const j = { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: [1765981800, 1766068200, 1766154600], indicators: { quote: [{ close: [7280.5, null, 7301.333] }] } }] } };
  const m = parseYahoo(JSON.stringify(j));
  assert.equal(m.size, 2); assert.equal(m.get("2025-12-17"), 7280.5); assert.equal(m.get("2025-12-19"), 7301.33);
});
ok("Stooq CSV", () => { const m = parseStooq("Date,Open,High,Low,Close,Volume\n2026-12-17,1,2,3,7301.33,0\n2026-12-18,1,2,3,7400.1,0\n"); assert.equal(m.get("2026-12-18"), 7400.1); assert.throws(() => parseStooq("Exceeded the daily hits limit")); });
ok("FRED CSV (both header styles, missing values)", () => {
  for (const h of ["DATE,SP500", "observation_date,SP500"]) { const m = parseFred(`${h}\n2026-12-16,7000.5\n2026-12-17,.\n2026-12-18,7301.33\n`); assert.equal(m.size, 2); assert.equal(m.get("2026-12-18"), 7301.33); }
});
ok("RSS parsing, CDATA, entities, tags", () => {
  const xml = `<rss><channel><item><title><![CDATA[Federal Reserve Board announces interest rate decision &amp; statement]]></title><link>https://x.test/a</link><pubDate>Wed, 17 Dec 2026 14:00:00 GMT</pubDate><description>&lt;p&gt;The FOMC raised the federal funds rate; inflation remains elevated.&lt;/p&gt;</description></item><item><title>No date</title></item></channel></rss>`;
  const it = parseRss(xml, "Federal Reserve");
  assert.equal(it.length, 1); assert.equal(it[0].h, "Federal Reserve Board announces interest rate decision & statement");
  assert.equal(it[0].date, "2026-12-17"); assert.ok(it[0].tags.includes("Fed") && it[0].tags.includes("Rates") && it[0].tags.includes("Inflation"));
  assert.ok(!/[<>]/.test(it[0].b));
});

/* ----- market rows, labels, recap ----- */
const live = JSON.parse(fs.readFileSync(new URL("./fixture-data.json", import.meta.url)));
ok("a day row built from real closes (Dec 17 -> Dec 18)", () => {
  const a = live.days.at(-2), b = live.days.at(-1);
  const row = makeRow(b.date, { sp: b.sp, dj: b.dj, nq: b.nq, ru: b.ru }, a, "Test", "https://x.test");
  assert.equal(row.label, "Dec 18"); assert.match(row.why, /S&P 500 rose .*Dow .*Nasdaq/); assert.ok(!/undefined|NaN/.test(row.why));
});
ok("envFor rules", () => {
  assert.equal(envFor({ sp: 0.28, dj: -0.31, nq: 1.09 }).label, "Choppy");
  assert.equal(envFor({ sp: 0.3, dj: -0.2, nq: 0.4 }).label, "Calm");
  assert.equal(envFor({ sp: -2.9, dj: -3.1, nq: -3 }).label, "Stressed");
});
ok("buildLatest on real data", () => {
  const L = buildLatest(live.days, { sp: 6845.5, dj: 47880.1, nq: 23242.0, ru: 2480.9 }, [{ t: "x", u: "https://x.test" }]);
  assert.equal(L.tiles.length, live.days.at(-1).ru != null ? 4 : 3);
  assert.equal(L.story.length, 4); assert.ok(L.title.startsWith("Latest recap:")); assert.ok(!/undefined|NaN/.test(JSON.stringify(L)));
  console.log("      ", L.asof, "|", L.env.label, "|", L.story.map(s => s.t).join(" ").slice(0, 330));
});

/* ----- Spotlight round trip: Costco's verified statements -> SEC "company facts" format -> back ----- */
const costco = live.spotlights.find(s => s.ticker === "COST");
const TAG = { rev: "Revenues", cogs: "CostOfRevenue", sga: "SellingGeneralAndAdministrativeExpense", opinc: "OperatingIncomeLoss", intexp: "InterestExpense", ebt: "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", tax: "IncomeTaxExpenseBenefit", ni: "NetIncomeLoss", eps: "EarningsPerShareDiluted", cash: "CashAndCashEquivalentsAtCarryingValue", mktsec: "MarketableSecuritiesCurrent", ar: "AccountsReceivableNetCurrent", inv: "InventoryNet", prepaid: "PrepaidExpenseAndOtherAssetsCurrent", ca: "AssetsCurrent", ppe: "PropertyPlantAndEquipmentNet", lease: "OperatingLeaseRightOfUseAsset", ta: "Assets", ap: "AccountsPayableCurrent", accrued: "AccruedLiabilitiesCurrent", std: "DebtCurrent", cl: "LiabilitiesCurrent", ltd: "LongTermDebtNoncurrent", ltlease: "OperatingLeaseLiabilityNoncurrent", tl: "Liabilities", apic: "AdditionalPaidInCapital", aoci: "AccumulatedOtherComprehensiveIncomeLossNetOfTax", re: "RetainedEarningsAccumulatedDeficit", eq: "StockholdersEquity", tle: "LiabilitiesAndStockholdersEquity", sbc: "ShareBasedCompensation", da: "DepreciationDepletionAndAmortization", cfo: "NetCashProvidedByUsedInOperatingActivities", capex: "PaymentsToAcquirePropertyPlantAndEquipment", cfi: "NetCashProvidedByUsedInInvestingActivities", buyback: "PaymentsForRepurchaseOfCommonStock", div: "PaymentsOfDividends", cff: "NetCashProvidedByUsedInFinancingActivities", xfx: "EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", dcash: "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect" };
function toFacts(entry, mut = () => {}) {
  const ends = ["2026-08-30", "2025-08-31", "2024-09-01"], f = {};
  const put = (tag, unit, rec) => ((f[tag] ??= { units: {} }).units[unit] ??= []).push(rec);
  const sections = { income: entry.income, balance: entry.balance, cash: entry.cash };
  for (const [sec, rows] of Object.entries(sections)) for (const r of rows) {
    const tag = TAG[r.k]; if (!tag || (sec === "cash" && r.k === "ni")) continue;
    r.v.forEach((v, i) => {
      const end = ends[i], start = new Date(Date.parse(end) - 364 * 864e5).toISOString().slice(0, 10);
      const val = r.k === "eps" ? v : Math.abs(v) * 1e6 * (["capex", "buyback", "div"].includes(r.k) ? 1 : Math.sign(v) || 1);
      put(tag, r.k === "eps" ? "USD/shares" : "USD", { ...(sec === "balance" ? {} : { start }), end, val: ["capex", "buyback", "div"].includes(r.k) ? Math.abs(v) * 1e6 : (r.k === "eps" ? v : v * 1e6), form: "10-K", filed: "2026-10-08", accn: "0000909832-26-000093", fy: 2026, fp: "FY" });
    });
  }
  mut(f);
  return { "us-gaap": f };
}
const co = { t: "COST", n: "Costco Wholesale Corporation", cik: 909832, m: "costco" };
ok("fiscalEnds finds three fiscal years", () => assert.deepEqual(fiscalEnds(toFacts(costco)), ["2026-08-30", "2025-08-31", "2024-09-01"]));
let built;
ok("Spotlight rebuilt from SEC-format facts", () => {
  built = buildSpotlight(toFacts(costco), co, "2026-12-14");
  const A = (e, sec, k) => e[sec].find(r => r.k === k)?.v;
  for (const [sec, k] of [["income", "rev"], ["income", "cogs"], ["income", "ebt"], ["income", "tax"], ["income", "ni"], ["balance", "cash"], ["balance", "ca"], ["balance", "ta"], ["balance", "tl"], ["balance", "eq"], ["balance", "re"], ["cash", "cfo"], ["cash", "cfi"], ["cash", "cff"], ["cash", "dcash"], ["cash", "capex"], ["cash", "buyback"], ["cash", "div"]])
    assert.deepEqual(A(built, sec, k), A(costco, sec, k), `${sec}.${k}`);
  assert.equal(built.cols[0], "FY2026"); assert.equal(built.balCols[0], "Aug 30, 2026");
  assert.match(built.url, /sec\.gov\/Archives\/edgar\/data\/909832\/000090983226000093\/0000909832-26-000093-index\.htm/);
  assert.equal(built.quiz.length, 3); built.quiz.forEach(q => { assert.equal(q.o.length, 3); assert.ok(q.a >= 0 && q.a < 3); });
  assert.ok(!/undefined|NaN/.test(JSON.stringify(built)));
  console.log("      notes:\n       - " + built.notice.join("\n       - "));
});
ok("balance sheet 'other' lines make every subtotal add up", () => {
  const v = k => built.balance.find(r => r.k === k).v, g = ks => [0, 1].map(i => ks.reduce((a, k) => a + (built.balance.find(r => r.k === k) ? v(k)[i] : 0), 0));
  assert.deepEqual(g(["cash", "mktsec", "ar", "inv", "prepaid", "xoca"]), v("ca"));
  assert.deepEqual(g(["ca", "ppe", "lease", "xota"]), v("ta"));
  assert.deepEqual(g(["cl", "ltd", "ltlease", "xotl"]), v("tl"));
  assert.deepEqual(g(["tl", "eq"]), v("ta"));
});
ok("a statement that does not balance is refused", () => assert.throws(() => buildSpotlight(toFacts(costco, f => { f.Liabilities.units.USD[0].val += 5e6; }), co, "2026-12-14"), /does not tie/));
ok("cash flow that does not add up is refused", () => assert.throws(() => buildSpotlight(toFacts(costco, f => { f.NetCashProvidedByUsedInFinancingActivities.units.USD[0].val += 3e6; }), co, "2026-12-14"), /does not tie/));
ok("missing data is refused, not guessed", () => assert.throws(() => buildSpotlight(toFacts(costco, f => { delete f.Assets; }), co, "2026-12-14"), /missing ta/));
ok("stale annual data is refused", () => assert.throws(() => buildSpotlight(toFacts(costco), co, "2028-06-01"), /too old/));
ok("rotation skips featured companies", () => { const all = JSON.parse(fs.readFileSync(new URL("../scripts/companies.json", import.meta.url))); const o = pickCompanies(all, ["AMZN", "TSLA"], "2026-12-21"); assert.ok(!o.some(c => ["AMZN", "TSLA"].includes(c.t))); assert.equal(o.length, all.length - 2); });


console.log(`\n${n} checks passed${process.exitCode ? ", some FAILED" : ""}.`);
