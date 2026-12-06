// Static server for web/, on a port we open ourselves.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname} from "node:path";

const ROOT = new URL("../web/", import.meta.url);
const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml"
};
const PORT = Number(process.argv[2] ?? 4360);

// Serve the SAME headers production will. A dev server that omits the CSP
// lets a violation ship: inline style attributes are blocked by `style-src
// 'self'`, and nothing local would ever have said so.
//
// Per section, though. Flattening `_headers` into one bag handed every file
// the immutable year-long Cache-Control that belongs to /fonts/*, so an edited
// page kept rendering from the browser cache and looked like it had not saved.
const SECTIONS = [];
for (const line of (await readFile(new URL("_headers", ROOT), "utf8")).split("\n")) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
        SECTIONS.push({pattern: line.trim(), headers: {}});
        continue;
    }
    const i = line.indexOf(":");
    if (i > 0 && SECTIONS.length) {
        SECTIONS.at(-1).headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
}

// `_headers` globs are only ever "exact" or "prefix/*", so no regex is needed
// — and none is wanted, since escaping one is how this line broke first time.
const matches = (pattern, path) =>
    pattern.endsWith("*") ? path.startsWith(pattern.slice(0, -1)) : path === pattern;

createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split("?")[0]);
    const file = path === "/" ? "index.html" : path.replace(/^\//, "");
    try {
        const body = await readFile(new URL(file, ROOT));
        const headers = {};
        for (const s of SECTIONS) if (matches(s.pattern, "/" + file)) Object.assign(headers, s.headers);
        // Local only: whatever production does not deliberately cache is sent
        // no-store, so an edit is visible on reload instead of in an hour.
        if (!headers["Cache-Control"]) headers["Cache-Control"] = "no-store";
        res.writeHead(200, {
            ...headers,
            "Content-Type": TYPES[extname(file)] ?? "application/octet-stream"
        });
        res.end(body);
    } catch {
        res.writeHead(404, {"Content-Type": "text/plain"});
        res.end("not found");
    }
}).listen(PORT, () => console.log(`web/ on http://localhost:${PORT}`));
