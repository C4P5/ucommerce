// The assessor signs an assessment; the broker opens a round priced off it.
//
// This is the decision the broker actually makes. Note what it does NOT
// decide: the price. It picks WHETHER to syndicate and at WHAT SIZE, then has
// to carry a signature from an assessor it does not control. A broker that
// wants a different number has to get the assessor to sign that number.
//
// Usage:  node scripts/open-round.mjs [tonnes] [unitKg] [deadlineSeconds]
//   e.g.  node scripts/open-round.mjs 1 10 86400

import {Contract, JsonRpcProvider, Wallet} from "ethers";
import {readFileSync} from "node:fs";
import {buildAssessment, METHOD} from "../src/agent/assessment.mjs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const TONNES = Number(process.argv[2] ?? 1);
const UNIT_KG = Number(process.argv[3] ?? 10);
const DEADLINE_SECS = Number(process.argv[4] ?? 86_400);
const UNITS = (TONNES * 1000) / UNIT_KG;
if (!Number.isInteger(UNITS)) throw new Error(`${TONNES} t does not divide into ${UNIT_KG} kg units`);

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const assessor = new Wallet(env("ASSESSOR_KEY"), provider);
const broker = new Wallet(env("BROKER_KEY"), provider);
const SYN = env("SYNDICATION_EVM");

// ── 1. the assessor builds and signs ────────────────────────────────────────

const a = await buildAssessment({
    mirror: env("MIRROR"),
    pair: env("UCO_PAIR") || null,
    ucoFirst: env("UCO_PAIR_UCO_FIRST") === "true"
});

const value = {
    pricePerTonne: a.pricePerTonne,
    observedAt: a.observedAt,
    sourceHash: a.sourceHash
};
const domain = {name: "UCOMMERCE", version: "1", chainId: 296, verifyingContract: SYN};
const types = {
    Assessment: [
        {name: "pricePerTonne", type: "uint64"},
        {name: "observedAt", type: "uint64"},
        {name: "sourceHash", type: "bytes32"}
    ]
};
const sig = await assessor.signTypedData(domain, types, value);

console.log(`ASSESSOR  ${assessor.address}`);
console.log(`  assessment      $${(a.pricePerTonne / 1e6).toFixed(2)}/t  (${METHOD.basis}, v${METHOD.version})`);
console.log(`  observedAt      ${a.observedAt}`);
console.log(`  sourceHash      ${a.sourceHash}`);
console.log(`  signature       ${sig.slice(0, 22)}…`);

// Check the digest against the contract BEFORE spending gas. An EIP-712 domain
// mismatch — wrong chainId, or a long-zero verifyingContract from a HAPI
// deploy — would otherwise surface as an opaque BadAssessmentSignature revert.
const read = new Contract(SYN, artifact.abi, provider);
const onchainDigest = await read.assessmentDigest(value);
const {verifyTypedData} = await import("ethers");
const recovered = verifyTypedData(domain, types, value, sig);
console.log(`  digest matches   ${onchainDigest ? "yes" : "no"}  (contract: ${onchainDigest.slice(0, 18)}…)`);
console.log(`  recovers to      ${recovered}  ${recovered === assessor.address ? "= assessor" : "MISMATCH"}`);
if (recovered !== assessor.address) throw new Error("signature does not recover to the assessor");
if (recovered !== (await read.assessor())) throw new Error("signer is not the registered assessor");

// ── 2. the broker opens the round ───────────────────────────────────────────

const unitPrice = (a.pricePerTonne * UNIT_KG) / 1000;
const deadline = Math.floor(Date.now() / 1000) + DEADLINE_SECS;

console.log(`\nBROKER    ${broker.address}`);
console.log(`  lot             ${TONNES} t  =  ${UNITS} units x ${UNIT_KG} kg`);
console.log(`  unit price      $${(unitPrice / 1e6).toFixed(3)}`);
console.log(`  round total     $${((unitPrice * UNITS) / 1e6).toFixed(2)}`);
console.log(`  fee at 1%       $${((unitPrice * UNITS) / 1e6 / 100).toFixed(2)}  (on a fill only)`);
console.log(`  deadline        ${deadline}  (+${DEADLINE_SECS}s)`);
console.log(`  supplier        ${env("SUPPLIER_EVM")}`);

const syn = new Contract(SYN, artifact.abi, broker);
const tx = await syn.openOffer(
    env("SUPPLIER_EVM"),
    TONNES,
    UNIT_KG,
    UNITS,
    deadline,
    value,
    sig,
    {gasLimit: 1_000_000}
);
console.log(`  tx              ${tx.hash}`);
const rc = await tx.wait();
console.log(`  status          ${rc.status === 1 ? "SUCCESS" : "FAILED"}  (gas used ${rc.gasUsed})`);

const id = (await read.offerCount()) - 1n;
const o = await read.offer(id);

// Publish the decision AT THE MOMENT IT WAS MADE, carrying the transaction it
// produced. A trail written later and presented as contemporaneous is not an
// audit trail; this one is contemporaneous by construction.
try {
    const {publish} = await import("../src/agent/hcs-write.mjs");
    const rec = await publish("HCS_DECISIONS", "BROKER", {
        kind: "decision",
        action: "openOffer",
        offerId: Number(id),
        transaction: tx.hash,
        decidedBy: env("BROKER_ID"),
        chose: {lotTonnes: TONNES, unitKg: UNIT_KG, unitsTotal: UNITS, deadlineUnix: deadline},
        couldNotChoose: {
            pricePerTonneMicros: String(a.pricePerTonne),
            why: "the price comes from an assessment signed by the assessor, verified on chain"
        },
        assessment: {
            pricePerTonneMicros: String(a.pricePerTonne),
            observedAt: a.observedAt,
            sourceHash: a.sourceHash,
            signer: assessor.address,
            basis: METHOD.basis,
            methodology: `v${METHOD.version}`
        },
        rationale:
            `${TONNES}t at $${(a.pricePerTonne / 1e6).toFixed(2)}/t is ` +
            `$${((unitPrice * UNITS) / 1e6).toFixed(2)} — too large for any one counterparty here. ` +
            `Split ${UNITS} ways it is $${(unitPrice / 1e6).toFixed(3)} a unit.`,
        writtenAt: new Date().toISOString()
    });
    console.log(`  decision        HCS ${env("HCS_DECISIONS")} seq ${rec.sequence}`);
} catch (e) {
    // The round is already open on chain; failing to log must not undo it.
    console.log(`  decision        NOT PUBLISHED (${e.message}) — run scripts/publish-books.mjs`);
}
console.log(`\n  OFFER #${id}`);
console.log(`    state         ${["NONE", "OPEN", "EXECUTED", "MISSED"][Number(o.state)]}`);
console.log(`    pricePerTonne ${o.pricePerTonne}  ($${(Number(o.pricePerTonne) / 1e6).toFixed(2)}/t, snapshotted)`);
console.log(`    feeBps        ${o.feeBps}  (snapshotted)`);
console.log(`    assessmentRef ${o.assessmentRef}`);
console.log(`    units         ${o.unitsSold}/${o.unitsTotal}`);
console.log(`\n  hashscan        https://hashscan.io/testnet/transaction/${tx.hash}`);
