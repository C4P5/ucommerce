// Screenshot one section, for a close look without re-rendering the whole page.
import {chromium} from "playwright";
const sel = process.argv[2];
const out = process.argv[3];
const W = Number(process.argv[4] ?? 1280);
const b = await chromium.launch({channel: "chromium"});
const ctx = await b.newContext({viewport: {width: W, height: 900}, deviceScaleFactor: 2});
const p = await ctx.newPage();
await p.goto("http://localhost:4360/", {waitUntil: "load"});
await p.waitForTimeout(4000);
await p.locator(sel).screenshot({path: out});
await b.close();
