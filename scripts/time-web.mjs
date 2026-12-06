// How long until the live values are actually on screen?
import {chromium} from "playwright";
const b = await chromium.launch({channel: "chromium"});
const p = await (await b.newContext({viewport: {width: 1280, height: 900}})).newPage();
const t0 = Date.now();
await p.goto("http://localhost:4360/", {waitUntil: "load"});
await p.waitForFunction(() => {
    const h = document.querySelector('[data-f="sourceHash"]')?.textContent;
    const held = document.querySelector('[data-f="held"]')?.textContent;
    return h && h !== "—" && held && held !== "—";
}, null, {timeout: 20000});
console.log(`live values on screen in ${Date.now() - t0}ms`);
await b.close();
