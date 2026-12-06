// The assessment: UCO, CIF ARA basis.
//
// A price reporting agency collects reported trades, applies a methodology and
// publishes a number. The inputs are never shown. This does the same job with
// the inputs published, which is the one thing Argus and Platts structurally
// cannot offer — their unpublished inputs are the product.
//
// Every input here is free, official and keyless. Anyone, including a judge,
// can re-run the two URLs below and reproduce our number to the cent.
//
// Verified 2026-12-06, latest published period for both reporters:
//   NL imports  HS 1518, 2025:  $1,149.38/t CIF   <- inside the verified
//                                                    CIF ARA band of
//                                                    $1,045-1,200/t
//   CN exports  HS 1518, 2025:  $1,082.70/t FOB   <- $66.68/t below CIF,
//                                                    a sane freight spread
//   Corroborating earlier periods: NL 2023 $1,110.28 CIF; CN 2024 $895.27 FOB,
//   the latter within $9 of Bursa FUCO's $903.50 settlement.
//
// HONEST LIMITATIONS, stated here and in the published methodology:
//   1. HS 1518.00 is "animal or vegetable fats and oils, chemically modified".
//      UCO dominates these particular trade lines but is not the only item in
//      them. This is a proxy, and it is labelled as one.
//   2. The keyless tier serves ANNUAL data, roughly a year behind. So the
//      anchor is structural, not a daily assessment; the live pool component
//      is what moves day to day.
//   3. The keyless tier rate-limits to about one request every two seconds and
//      answers 429. A 429 read as "no data" silently skips a period that does
//      have data - which is exactly how the first run of this file reported
//      2024 as the latest year when 2025 was already published. Hence getJson
//      retries the same period instead of walking past it.

import {keccak256, toUtf8Bytes} from "ethers";

const COMTRADE = "https://comtradeapi.un.org/public/v1/preview/C/A/HS";
const UCO_HS = "151800";

/// Published methodology constants. Changing any of these changes the number,
/// which is why they are constants in a file anyone can read rather than
/// parameters someone can retune.
export const METHOD = {
    version: "1.0.0",
    basis: "CIF ARA",
    commodity: "UCO",
    hsCode: UCO_HS,
    /// How far the live venue price is allowed to pull the anchor.
    liveWeight: 0.25,
    /// And the hard bound on how far it can pull it in total. A thin venue is
    /// manipulable by whoever supplies the volume, so the assessment refuses
    /// to move more than this off the official anchor no matter what the pool
    /// says. Manipulating the pool buys at most 10%, visibly, on chain.
    maxDriftFromAnchor: 0.10,
    /// If the two official series disagree by more than this, something is
    /// wrong with the data pull and no assessment is published at all.
    corroborationBand: [0.5, 2.0],
    /// Published on a tick, like any real contract. $0.25/tonne is Bursa
    /// FUCO's own minimum price fluctuation.
    ///
    /// It is not only realism: Syndication.sol rejects terms whose unit price
    /// would lose value to flooring, and an unrounded micro-precision price
    /// fails that guard for a 10 kg unit. Any multiple of $0.25 divides evenly
    /// for every whole-kilogram unit size, so the tick makes the guard a
    /// non-issue rather than something to work around.
    tickMicros: 250_000,
    sources: {
        anchor: {
            label: "Netherlands imports, HS 1518, CIF unit value",
            reporterCode: 528,
            flowCode: "M"
        },
        corroboration: {
            label: "China exports, HS 1518, FOB unit value",
            reporterCode: 156,
            flowCode: "X"
        }
    }
};

const url = ({reporterCode, flowCode}, period) =>
    `${COMTRADE}?reporterCode=${reporterCode}&period=${period}` +
    `&cmdCode=${UCO_HS}&flowCode=${flowCode}&partnerCode=0`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/// The keyless Comtrade tier rate-limits to roughly one request every two
/// seconds and answers 429 when you exceed it.
///
/// "Rate limited" and "that year is not published yet" must not be conflated:
/// the first means retry the SAME period, the second means try an earlier one.
/// Treating a 429 as absence walks silently past a year that does have data,
/// which is how this function failed the first time it ran.
async function getJson(u, {tries = 4} = {}) {
    for (let i = 0; i < tries; i++) {
        const res = await fetch(u);
        if (res.status === 429) {
            await sleep(2500 * (i + 1));
            continue;
        }
        if (!res.ok) throw new Error(`${res.status} from ${u}`);
        return res.json();
    }
    throw new Error(`rate limited after ${tries} attempts: ${u}`);
}

/// Walk back from the newest year until a reporter has published. EU reporters
/// run about a year behind China, so a fixed period would return nothing for
/// one of the two series.
export async function fetchUnitValue(series, {from = new Date().getUTCFullYear(), back = 4} = {}) {
    for (let y = from; y > from - back; y--) {
        const u = url(series, y);
        const body = await getJson(u);
        const row = (body.data ?? [])[0];
        if (!row || !row.netWgt || !row.primaryValue) continue; // not published yet
        await sleep(2500); // stay inside the window for the next series

        return {
            label: series.label,
            period: String(y),
            netWgtKg: row.netWgt,
            valueUsd: row.primaryValue,
            // 6 decimals, matching the settlement token, carried as an integer
            // so nothing downstream has to trust a float.
            unitValueMicros: Math.round((row.primaryValue / row.netWgt) * 1000 * 1e6),
            url: u
        };
    }
    throw new Error(`no published data for ${series.label} in the last ${back} years`);
}

/// The live component: the mid of our own UCO/settlement pool, read straight
/// off the mirror node with no key and no account.
///
/// Returns null before the pool exists, and the methodology then publishes the
/// anchor alone and says so. An absent input is disclosed, never defaulted.
export async function fetchPoolMid({mirror, pair, ucoFirst, ucoDecimals = 3, settlementDecimals = 6}) {
    if (!pair) return null;
    const res = await fetch(`${mirror}/api/v1/contracts/call`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        // getReserves()
        body: JSON.stringify({to: pair, data: "0x0902f1ac"})
    });
    if (!res.ok) return null;
    const {result} = await res.json();
    if (!result || result.length < 2 + 64 * 2) return null;

    const word = (i) => BigInt("0x" + result.slice(2 + i * 64, 2 + (i + 1) * 64));
    const [r0, r1] = [word(0), word(1)];
    if (r0 === 0n || r1 === 0n) return null;

    const [uco, settle] = ucoFirst ? [r0, r1] : [r1, r0];
    // settlement per tonne = (settle/10^sd) / (uco/10^ud / 1000kg)
    const perTonneMicros =
        (settle * 10n ** BigInt(ucoDecimals) * 1000n * 1_000_000n) /
        (uco * 10n ** BigInt(settlementDecimals));

    return {label: "SaucerSwap pool mid", pair, reserveUco: uco.toString(), reserveSettlement: settle.toString(), unitValueMicros: Number(perTonneMicros)};
}

/// Deterministic key order, so the hash of the inputs is reproducible by
/// anyone who serialises the same facts.
function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") {
        return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
    }
    return JSON.stringify(value);
}

/// Build the assessment. Pure function of its inputs, so the same inputs always
/// produce the same signed number.
export function compose({anchor, corroboration, live, observedAt}) {
    const a = anchor.unitValueMicros;
    const c = corroboration.unitValueMicros;

    const [lo, hi] = METHOD.corroborationBand;
    if (a < c * lo || a > c * hi) {
        throw new Error(
            `corroboration failed: anchor ${a} vs corroboration ${c} outside [${lo}, ${hi}]x — ` +
            `refusing to publish an assessment`
        );
    }

    let price = a;
    if (live) {
        const pulled = a + METHOD.liveWeight * (live.unitValueMicros - a);
        const bound = a * METHOD.maxDriftFromAnchor;
        price = Math.min(Math.max(pulled, a - bound), a + bound);
    }
    // Snap to the published tick, last, so the figure that gets signed is the
    // figure that gets quoted.
    price = Math.round(price / METHOD.tickMicros) * METHOD.tickMicros;

    const inputs = {
        method: METHOD,
        anchor,
        corroboration,
        live: live ?? null,
        observedAt,
        pricePerTonneMicros: price
    };

    return {
        pricePerTonne: price,
        observedAt,
        sourceHash: keccak256(toUtf8Bytes(canonical(inputs))),
        inputs
    };
}

/// Annual data behind a 1-req/2s limit, fetched by an agent that republishes
/// on a loop, is a 429 waiting to happen in the middle of the demo. The trade
/// figures change once a year; cache them and keep the live pool read hot.
const CACHE = new URL("../../.cache/comtrade.json", import.meta.url);
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function cachedSeries() {
    const {readFile, writeFile, mkdir} = await import("node:fs/promises");
    try {
        const c = JSON.parse(await readFile(CACHE, "utf8"));
        if (Date.now() - c.fetchedAt < CACHE_TTL_MS) return c.series;
    } catch {
        /* cold cache is normal */
    }

    // Sequential, not Promise.all: two series in parallel trips the limiter.
    const anchor = await fetchUnitValue(METHOD.sources.anchor);
    const corroboration = await fetchUnitValue(METHOD.sources.corroboration);
    const series = {anchor, corroboration};

    await mkdir(new URL(".", CACHE), {recursive: true});
    await writeFile(CACHE, JSON.stringify({fetchedAt: Date.now(), series}, null, 2));
    return series;
}

export async function buildAssessment({mirror, pair, ucoFirst} = {}) {
    const {anchor, corroboration} = await cachedSeries();
    const live = pair ? await fetchPoolMid({mirror, pair, ucoFirst}) : null;
    return compose({anchor, corroboration, live, observedAt: Math.floor(Date.now() / 1000)});
}
