// Publish the tape, the decision trail and the ledger to HCS.
//
// Three of the four topics were created and left empty while the README and
// the page linked a judge straight at them. An empty topic behind a confident
// link is a claim the artifact does not support, which is the exact failure
// this project argues against — so this fills them from chain state.
//
// EVERY ENTRY IS RECONSTRUCTED FROM THE CHAIN and says so. Nothing here is
// backdated: each message carries the consensus time it was actually written
// plus the transaction or contract state it describes. A decision record
// written after the fact and presented as contemporaneous would be a lie, and
// an audit trail that lies is worse than no audit trail.
//
// From this point on, open-round.mjs publishes its decision at the moment it
// acts, so only the existing rounds ever needed backfilling.

import {publish, env, hbarFlows} from "../src/agent/hcs-write.mjs";

const MIRROR = env("MIRROR");
const SYN = env("SYNDICATION_EVM");
const SEL = {
    offerCount: "0x1115c24d",
    offer: "0x761610fc",
    unitPrice: "0xe5c242f0",
    feesAccrued: "0x94db0595"
};
const STATES = ["NONE", "OPEN", "EXECUTED", "MISSED"];
const word = (hex, i) => BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64));
const pad = (n) => BigInt(n).toString(16).padStart(64, "0");
const usd = (micros) => `$${(Number(micros) / 1e6).toFixed(3)}`;
const hbar = (tinybar) => `${(Number(tinybar) / 1e8).toFixed(4)} HBAR`;

async function ethCall(data) {
    const r = await fetch(`${MIRROR}/api/v1/contracts/call`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({to: SYN, data})
    });
    if (!r.ok) throw new Error(`mirror ${r.status}`);
    return (await r.json()).result;
}

const now = () => new Date().toISOString();
const PROVENANCE =
    "Reconstructed from contract state and mirror-node records by scripts/publish-books.mjs. " +
    "Written at the consensus time of this message, not at the time of the event it describes.";

// ── read the rounds ─────────────────────────────────────────────────────────

const count = Number(word(await ethCall(SEL.offerCount), 0));
const offers = [];
for (let i = 0; i < count; i++) {
    const h = await ethCall(SEL.offer + pad(i));
    const unitPrice = word(await ethCall(SEL.unitPrice + pad(i)), 0);
    const unitsTotal = Number(word(h, 4));
    offers.push({
        id: i,
        supplier: "0x" + h.slice(26, 66),
        pricePerTonneMicros: word(h, 1).toString(),
        tonnes: Number(word(h, 2)),
        unitKg: Number(word(h, 3)),
        unitsTotal,
        unitsSold: Number(word(h, 5)),
        feeBps: Number(word(h, 6)),
        deadline: Number(word(h, 7)),
        state: STATES[Number(word(h, 8))],
        assessmentRef: "0x" + h.slice(2 + 9 * 64, 2 + 10 * 64),
        unitPriceMicros: unitPrice.toString(),
        roundTotalMicros: (unitPrice * BigInt(unitsTotal)).toString()
    });
}
console.log(`read ${offers.length} rounds from ${SYN}\n`);

// ── decisions ───────────────────────────────────────────────────────────────

for (const o of offers) {
    const msg = {
        kind: "decision",
        action: "openOffer",
        offerId: o.id,
        decidedBy: env("BROKER_ID"),
        // What the broker actually chose, and what it provably did not.
        chose: {
            whetherToSyndicate: true,
            lotTonnes: o.tonnes,
            unitKg: o.unitKg,
            unitsTotal: o.unitsTotal,
            deadlineUnix: o.deadline
        },
        couldNotChoose: {
            pricePerTonneMicros: o.pricePerTonneMicros,
            why:
                "openOffer takes an EIP-712 assessment signed by the assessor and prices the " +
                "round from it. The broker cannot set this number; it can only decline to use it."
        },
        assessmentRef: o.assessmentRef,
        rationale:
            `A ${o.tonnes}t lot at ${usd(o.pricePerTonneMicros)}/t is ` +
            `${usd(o.roundTotalMicros)}, which no single counterparty here is sized for. ` +
            `Split into ${o.unitsTotal} units of ${o.unitKg}kg it is ` +
            `${usd(o.unitPriceMicros)} a unit — small enough for an agent funded by a faucet.`,
        feeBpsSnapshotAtOpen: o.feeBps,
        outcome: o.state,
        provenance: PROVENANCE,
        writtenAt: now()
    };
    const r = await publish("HCS_DECISIONS", "BROKER", msg);
    console.log(`decisions  seq ${r.sequence}  offer #${o.id}  (${r.bytes} bytes)`);
}

// ── tape ────────────────────────────────────────────────────────────────────

for (const o of offers.filter((x) => x.state === "EXECUTED")) {
    const feeMicros = (BigInt(o.roundTotalMicros) * BigInt(o.feeBps)) / 10000n;
    const r = await publish("HCS_TAPE", "BROKER", {
        kind: "fill",
        offerId: o.id,
        series: "UCOARA",
        basis: "CIF ARA",
        pricePerTonneMicros: o.pricePerTonneMicros,
        tonnes: o.tonnes,
        unitKg: o.unitKg,
        unitsFilled: o.unitsSold,
        roundTotalMicros: o.roundTotalMicros,
        brokerFeeMicros: feeMicros.toString(),
        paidToSupplierMicros: (BigInt(o.roundTotalMicros) - feeMicros).toString(),
        supplier: o.supplier,
        settlementToken: env("SETTLEMENT_TOKEN_ID"),
        assessmentRef: o.assessmentRef,
        note:
            "A trade tape is what a price reporting agency ingests. Published here so the " +
            "assessment can one day be computed from the venue's own trades rather than " +
            "anchored to external statistics.",
        provenance: PROVENANCE,
        writtenAt: now()
    });
    console.log(`tape       seq ${r.sequence}  offer #${o.id}  (${r.bytes} bytes)`);
}

// ── ledger ──────────────────────────────────────────────────────────────────

const feesAccrued = word(await ethCall(SEL.feesAccrued), 0).toString();
const roles = ["ASSESSOR", "BROKER", "SUPPLIER", "FACILITATOR"];
const flows = {};
for (const role of roles) {
    const id = env(`${role}_ID`);
    if (!id) continue;
    flows[role] = {account: id, ...(await hbarFlows(id, MIRROR))};
}

const ledger = {
    kind: "ledger",
    period: {to: now(), note: "cumulative since each account was created"},
    unitNote: "HBAR flows in tinybar; settlement amounts in 6-decimal units of " + env("SETTLEMENT_TOKEN_ID"),
    agents: {
        ASSESSOR: {
            account: flows.ASSESSOR?.account,
            revenue: {
                x402AssessmentReads: {
                    hbarInflowTinybar: flows.ASSESSOR?.inflowTinybar,
                    priceEachTinybar: env("ASSESSMENT_PRICE_TINYBAR"),
                    counterparties: "INTERNAL ONLY so far — BROKER and BUYER are both ours"
                }
            },
            cost: {hbarOutflowTinybar: flows.ASSESSOR?.outflowTinybar, of: "HCS submits and gas"}
        },
        BROKER: {
            account: flows.BROKER?.account,
            revenue: {
                syndicationFeesMicros: feesAccrued,
                of: "1% on each filled round, accrued in the contract and withdrawable by the broker",
                counterparties: "INTERNAL ONLY so far — the subscriber was our own buyer"
            },
            cost: {
                hbarOutflowTinybar: flows.BROKER?.outflowTinybar,
                of: "x402 assessment reads, contract calls and gas"
            }
        },
        SUPPLIER: {account: flows.SUPPLIER?.account, note: "receives settlement on a filled round; a labelled stand-in for the physical seller"},
        FACILITATOR: {
            account: flows.FACILITATOR?.account,
            cost: {hbarOutflowTinybar: flows.FACILITATOR?.outflowTinybar, of: "network fees it absorbs co-signing x402 settlements"},
            note: "infrastructure, not an agent with a book"
        }
    },
    honestly:
        "No revenue here has yet come from a counterparty outside this project. Track B asks " +
        "for exactly that, and until it happens this ledger shows a working economic loop " +
        "rather than a qualifying one. Said plainly rather than netted away.",
    verify: `Every figure is re-derivable from ${MIRROR} and from feesAccrued() on ${SYN}.`,
    provenance: PROVENANCE,
    writtenAt: now()
};

const r = await publish("HCS_LEDGER", "BROKER", ledger);
console.log(`ledger     seq ${r.sequence}  (${r.bytes} bytes)`);

console.log("\nsummary");
console.log(`  broker fees accrued      ${usd(feesAccrued)}`);
for (const [role, f] of Object.entries(flows)) {
    console.log(`  ${role.padEnd(12)} in ${hbar(f.inflowTinybar).padEnd(16)} out ${hbar(f.outflowTinybar)}  (${f.transactions} txs)`);
}
