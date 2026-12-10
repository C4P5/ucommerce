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
console.log(`  returned      $${formatUnits(refunded, 6)} to ${buyers.length} buyer(s), by an account that earns nothing for it`);
console.log(`  backing       held ${formatUnits(held, 6)}  owed ${formatUnits(owed, 6)}  ${held === owed ? "OK" : "BROKEN"}`);
