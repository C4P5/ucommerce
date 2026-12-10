// Refund every subscriber of a round whose deadline passed without filling.
//
// This is the liveness claim, run for real. `refund` is permissionless: the
// caller does not have to be the broker, the owner, or even a participant. It
// takes no fee and gains nothing — the only thing it needs is for somebody,
// anybody, to spend the gas. Nothing on a blockchain happens on its own.
//
// Subscribers are enumerated from the chain's own `Subscribed` logs through
// the keyless mirror node, not from a list we kept, so this works for a caller
// who has never seen our records.
//
// Usage:  node scripts/refund.mjs <offerId> [ROLE]
//   e.g.  node scripts/refund.mjs 1 STRANGER

import {Contract, JsonRpcProvider, Wallet, formatUnits, formatEther, getAddress} from "ethers";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const OFFER_ID = Number(process.argv[2] ?? 0);
const ROLE = (process.argv[3] ?? "STRANGER").toUpperCase();

const SUBSCRIBED = "0x01914e699bee45d5b321121612d8fddf72637c9df7a0dbd2ef34489522580a95";
const MIRROR = "https://testnet.mirrornode.hedera.com";

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);
const ERC20 = ["function balanceOf(address) view returns (uint256)"];

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const caller = new Wallet(env(`${ROLE}_KEY`), provider);
const SYN = env("SYNDICATION_EVM");
const syn = new Contract(SYN, artifact.abi, caller);
const settlement = new Contract(env("SETTLEMENT_TOKEN_EVM"), ERC20, provider);

const STATE = ["NONE", "OPEN", "EXECUTED", "MISSED"];
const o = await syn.offer(OFFER_ID);
const now = Math.floor(Date.now() / 1000);

console.log(`caller  ${ROLE}  ${caller.address}`);
console.log(`  hbar          ${formatEther(await provider.getBalance(caller.address))}`);
console.log(`  calls made    ${await provider.getTransactionCount(caller.address)} before this one`);
console.log(`\nOFFER #${OFFER_ID}`);
console.log(`  state         ${STATE[Number(o.state)]}`);
console.log(`  filled        ${o.unitsSold}/${o.unitsTotal}`);
console.log(`  deadline      ${new Date(Number(o.deadline) * 1000).toISOString()}  (${now > Number(o.deadline) ? "passed" : "NOT passed"})`);
console.log(`  escrow        $${formatUnits(await syn.escrowOf(OFFER_ID), 6)}`);

if (now <= Number(o.deadline)) throw new Error("deadline has not passed — refund would revert with DeadlineNotReached");
if (Number(o.state) === 2) throw new Error("round executed — there is nothing to refund");

// Who is owed? Ask the chain, not our own bookkeeping.
const topic1 = "0x" + BigInt(OFFER_ID).toString(16).padStart(64, "0");
const res = await fetch(`${MIRROR}/api/v1/contracts/${SYN}/results/logs?order=asc&limit=100`);
const {logs = []} = await res.json();
const buyers = [
    ...new Set(
        logs
            .filter((l) => l.topics?.[0]?.toLowerCase() === SUBSCRIBED && l.topics?.[1]?.toLowerCase() === topic1)
            .map((l) => getAddress("0x" + l.topics[2].slice(-40)))
    )
];
console.log(`\n  subscribers   ${buyers.length} found in the chain's own logs`);

let refunded = 0n;
for (const b of buyers) {
    const units = await syn.unitsOf(OFFER_ID, b);
    if (units === 0n) {
        console.log(`    ${b}  already refunded`);
        continue;
    }
    const before = await settlement.balanceOf(b);
    const tx = await syn.refund(OFFER_ID, b, {gasLimit: 1_000_000});
    const rc = await tx.wait();
    const after = await settlement.balanceOf(b);
    const moved = after - before;
    refunded += moved;
    console.log(`    ${b}  ${units} units  ->  +$${formatUnits(moved, 6)}  ${rc.status === 1 ? "OK" : "FAILED"}  gas ${rc.gasUsed}`);
    console.log(`      ${tx.hash}`);
    for (const l of rc.logs) {
        try {
            const e = syn.interface.parseLog(l);
            if (e?.name === "Missed") console.log(`      Missed(${OFFER_ID}) — round flipped OPEN -> MISSED by this call`);
            if (e?.name === "Refunded") console.log(`      Refunded(${OFFER_ID}, ${e.args.buyer}, $${formatUnits(e.args.amount, 6)})`);
        } catch {}
    }
}

const after = await syn.offer(OFFER_ID);
const [held, owed] = await syn.backing();
console.log(`\n  state         ${STATE[Number(o.state)]} -> ${STATE[Number(after.state)]}`);
console.log(`  escrow        $${formatUnits(await syn.escrowOf(OFFER_ID), 6)}`);
console.log(
    refunded > 0n
        ? `  returned      $${formatUnits(refunded, 6)} to ${buyers.length} buyer(s), by an account that earns nothing for it`
        : `  returned      nothing this run — every subscriber of #${OFFER_ID} was already paid back`
);
console.log(`  backing       held ${formatUnits(held, 6)}  owed ${formatUnits(owed, 6)}  ${held === owed ? "OK" : "BROKEN"}`);

// ── put it in the books ─────────────────────────────────────────────────────
//
// A tape that records only the rounds that cleared is a flattering tape. A
// price agency ingesting this has to know which rounds did NOT trade, or it
// will read silence as absence of supply rather than as a failed syndication.
//
// Note who signs what. The submit key for this topic is the broker's, so the
// broker is what writes the record — but the refund itself was performed by an
// account the broker does not control and cannot stop. The record says both,
// because "we wrote it" and "we did it" are different claims.

const REFUNDED = "0x7ca5472b7ea78c2c0141c5a12ee6d170cf4ce8ed06be3d22c8252ddfc7a6a2c4";

try {
    const {publish} = await import("../src/agent/hcs-write.mjs");
    const {logs = []} = await (
        await fetch(`${MIRROR}/api/v1/contracts/${SYN}/results/logs?order=desc&limit=100`)
    ).json();

    const events = [];
    for (const l of logs) {
        if (l.topics?.[0]?.toLowerCase() !== REFUNDED) continue;
        if (BigInt(l.topics[1]) !== BigInt(OFFER_ID)) continue;
        const r = await (await fetch(`${MIRROR}/api/v1/contracts/results/${l.transaction_hash}`)).json();
        const who = await (await fetch(`${MIRROR}/api/v1/accounts/${r.from}`)).json();
        // Independence is a claim about the caller, so it gets facts rather
        // than a flattering boolean. An account minted moments before the call
        // it makes is not an outside party, whoever it belongs to, and saying
        // so is cheaper than being caught saying otherwise.
        const age = Number(l.timestamp.split(".")[0]) - Number((who.created_timestamp ?? "0").split(".")[0]);
        events.push({
            buyer: getAddress("0x" + l.topics[2].slice(-40)),
            amountMicros: BigInt(l.data).toString(),
            transaction: l.transaction_hash,
            consensusTimestamp: l.timestamp,
            calledBy: {
                account: who.account ?? null,
                evm: r.from,
                accountCreated: who.created_timestamp ?? null,
                ageAtRefundSeconds: age
            },
            independence:
                age < 86_400
                    ? `The caller's account was created ${age}s before this refund, so it cannot be ` +
                      "presented as an unrelated third party. What this demonstrates is that the " +
                      "path is open to any account at all, not that an outsider walked it."
                    : "The caller had no prior call to this contract. Check its funding history " +
                      "on the mirror node before treating it as independent."
        });
    }

    const final = await syn.offer(OFFER_ID);
    const rec = await publish("HCS_TAPE", "BROKER", {
        kind: "missed",
        offerId: OFFER_ID,
        series: "UCOARA",
        basis: "CIF ARA",
        didNotTrade: true,
        doNotPrint:
            "This round did not clear. It is published so a tape reader sees the failed " +
            "syndication instead of a gap, and must not be counted as a transaction print.",
        pricePerTonneMicros: final.pricePerTonne.toString(),
        unitsSubscribed: Number(final.unitsSold),
        unitsTotal: Number(final.unitsTotal),
        deadlineUnix: Number(final.deadline),
        state: STATE[Number(final.state)],
        refunds: events,
        refundedInFullMicros: events.reduce((s, e) => s + BigInt(e.amountMicros), 0n).toString(),
        liveness:
            "refund(uint256,address) is permissionless and pays the subscriber, never the " +
            "caller. Whoever spends the gas gains nothing by it, which is why the people who " +
            "built this market are not a dependency of it.",
        recordedBy: {
            account: env("BROKER_ID"),
            note:
                "The broker holds the submit key for this topic and therefore writes the " +
                "record. It did not necessarily perform the refunds — see refunds[].calledBy."
        },
        performedByThisRun: refunded > 0n ? `$${formatUnits(refunded, 6)} this run` : "none this run; reconstructed from chain",
        provenance:
            "Refund events read from the contract's own logs through the keyless mirror node. " +
            "Written at the consensus time of this message, not at the time of the events it describes.",
        writtenAt: new Date().toISOString()
    });
    console.log(`\n  tape          HCS ${env("HCS_TAPE")} seq ${rec.sequence} (${rec.bytes} bytes)`);
} catch (e) {
    console.log(`\n  tape          NOT PUBLISHED (${e.message})`);
}
