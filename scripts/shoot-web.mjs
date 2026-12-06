// Look at the built result at the sizes it ships at, in one batched pass.
import {chromium} from "playwright";
const out = process.argv[2] ?? "/tmp/shots";
// The default headless path wants a separate headless-shell build; this uses
// the full chromium that is already on disk.
const b = await chromium.launch({channel: "chromium"});
for (const [name, w, h] of [["720p", 1280, 720], ["desktop", 1440, 1000], ["phone", 390, 844]]) {
    const ctx = await b.newContext({viewport: {width: w, height: h}, deviceScaleFactor: 2});
    const p = await ctx.newPage();
    const errs = [];
    p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
    p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
    await p.goto("http://localhost:4360/", {waitUntil: "load"});
    await p.waitForTimeout(4000);
    await p.screenshot({path: `${out}/${name}-fold.png`});
    await p.screenshot({path: `${out}/${name}-full.png`, fullPage: true});
    const info = await p.evaluate(() => ({
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        sold: document.querySelector('[data-f="sold"]')?.textContent,
        fill: getComputedStyle(document.querySelector('[data-f="gaugeFill"]')).width,
        held: document.querySelector('[data-f="held"]')?.textContent,
        hash: document.querySelector('[data-f="sourceHash"]')?.textContent?.slice(0, 14),
        rows: document.querySelectorAll('[data-f="rounds"] tr').length,
        status: document.querySelector('[data-f="status"]')?.textContent?.slice(0, 60),
        font: getComputedStyle(document.body).fontFamily.split(",")[0]
    }));
    console.log(`${name.padEnd(8)} overflow=${info.over}px font=${info.font} sold=${info.sold} fill=${info.fill} held=${info.held} rows=${info.rows}`);
    console.log(`         hash=${info.hash} | ${info.status}`);
    if (errs.length) console.log(`         ERRORS: ${errs.join(" | ")}`);
    await ctx.close();
}
await b.close();
