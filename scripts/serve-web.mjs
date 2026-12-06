// Static server for web/, on a port we open ourselves.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname, join} from "node:path";

const ROOT = new URL("../web/", import.meta.url);
const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml"
};
const PORT = Number(process.argv[2] ?? 4360);

// Serve the SAME headers production will. A dev server that omits the CSP
// lets a violation ship: inline style attributes are blocked by `style-src
// 'self'`, and nothing local would ever have said so.
const PROD_HEADERS = Object.fromEntries(
    (await readFile(new URL("_headers", ROOT), "utf8"))
        .split("\n")
        .filter((l) => /^\s{2}\S+:/.test(l))
        .map((l) => {
            const i = l.indexOf(":");
            return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        })
);

createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split("?")[0]);
    const file = path === "/" ? "index.html" : path.replace(/^\//, "");
    try {
        const body = await readFile(new URL(file, ROOT));
        res.writeHead(200, {
            ...PROD_HEADERS,
            "Content-Type": TYPES[extname(file)] ?? "application/octet-stream"
        });
        res.end(body);
    } catch {
        res.writeHead(404, {"Content-Type": "text/plain"});
        res.end("not found");
    }
}).listen(PORT, () => console.log(`web/ on http://localhost:${PORT}`));
