# MarketWatch (GitHub edition)

A free, self-updating market classroom that runs entirely on GitHub. No API keys, no paid services.

**What it does every weekday evening (5:30 PM Eastern):**
1. Adds the day's closing numbers for the S&P 500, Dow, Nasdaq and Russell 2000 from public price data. A day is only added if the sources agree.
2. Pulls the newest press releases from the Federal Reserve and the SEC for the My stocks tab. Anything matching your starred names is highlighted.
3. Builds a Daily Spotlight from a real company's annual report (SEC EDGAR). It is only published if the statements add up (assets = liabilities + equity, cash flows add up to the change in cash, and so on).
4. Republishes the website.

After that it runs by itself every weekday.


## Files
- `site/index.html` and `site/data.json`: the website and its data.
- `scripts/update.mjs`: the daily updater. `scripts/lib.mjs`: the logic. `scripts/companies.json`: the Spotlight rotation (add or remove companies here).
- `tests/test.mjs`: run `node tests/test.mjs` to check the logic offline.

Educational content only, not financial advice.
