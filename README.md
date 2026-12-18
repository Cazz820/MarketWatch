# MarketWatch (GitHub edition)

A free, self-updating market classroom that runs entirely on GitHub. No API keys, no paid services.

**What it does every weekday evening (5:30 PM Eastern):**
1. Adds the day's closing numbers for the S&P 500, Dow, Nasdaq and Russell 2000 from public price data. A day is only added if the sources agree.
2. Pulls the newest press releases from the Federal Reserve and the SEC for the My stocks tab. Anything matching your starred names is highlighted.
3. Builds a Daily Spotlight from a real company's annual report (SEC EDGAR). It is only published if the statements add up (assets = liabilities + equity, cash flows add up to the change in cash, and so on).
4. Republishes the website.

## Set it up (about 10 minutes, all in your browser)

1. **Make a repository.** On github.com click **+ → New repository**. Name it `marketwatch`, choose **Public**, leave "Add a README" unchecked, click **Create repository**. (GitHub's free plan only publishes websites from public repositories, so everything in the repo is visible to anyone. Never put your email address or passwords in any file.)
2. **Upload the files.** Unzip the download. On the new repo's page click **uploading an existing file**. Drag in the `site`, `scripts` and `tests` folders and `README.md`. Click **Commit changes**.
3. **Add the automation file.** Click **Add file → Create new file**. In the name box type `.github/workflows/site.yml` (typing the slashes makes the folders). Open the `site.yml` file from the download, copy everything, paste it in, click **Commit changes**.
4. **Turn on the website.** Go to **Settings → Pages**. Under **Source** choose **GitHub Actions**.
5. **Add one secret.** Go to **Settings → Secrets and variables → Actions → New repository secret**. Name: `SEC_USER_AGENT`. Value: `MarketWatch Your Name your-email@example.com` (use your real name and email). The SEC asks every program that uses its data to say who is calling. GitHub keeps secrets hidden, so your email is not shown in the repo.
6. **Run it once.** Go to the **Actions** tab, click **Update and publish MarketWatch**, then **Run workflow**. After about two minutes the site is live at `https://YOUR-USERNAME.github.io/marketwatch/`. (The link also appears under **Settings → Pages**.)

After that it runs by itself every weekday.

## If something goes wrong
- A red run means part of the data update failed. The site is still published with the last good data. Open the run, then **build → Fetch the latest closes**. Lines starting with `warning` or `error` say which source failed and why.
- No Spotlight one day just means the script tried several companies and none passed the arithmetic check. It tries again the next day.
- If GitHub ever pauses the schedule after a long quiet period, open the Actions tab and click **Enable workflow**.

## What is different from the Claude-hosted version
- Written explanations for each day's move are gone. The recap states what happened and how unusual it was, using only numbers. The Spotlight notes and quiz questions are built from templates and the company's own numbers.
- Favorites and your paper trading account are saved in the browser you use. They do not sync across devices.
- The daily email is not included.

## Files
- `site/index.html` and `site/data.json`: the website and its data.
- `scripts/update.mjs`: the daily updater. `scripts/lib.mjs`: the logic. `scripts/companies.json`: the Spotlight rotation (add or remove companies here).
- `tests/test.mjs`: run `node tests/test.mjs` to check the logic offline.

Educational content only, not financial advice.
