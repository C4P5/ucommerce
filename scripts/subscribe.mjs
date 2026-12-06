// Subscribe to an open round.
//
// If this purchase is the one that fills the round, the trade clears in THIS
// transaction. There is no keeper and no cron on a blockchain: the buyer who
// completes the threshold is the one with both the reason and the opportunity
// to trigger it.
//
// Usage:  node scripts/subscribe.mjs <offerId> <units> [ROLE]
//   e.g.  node scripts/subscribe.mjs 0 60 BUYER

import {Contract, JsonRpcProvider, Wallet, formatUnits} from "ethers";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const OFFER_ID = Number(process.argv[2] ?? 0);
const UNITS = Number(process.argv[3] ?? 1);
const ROLE = (process.argv[4] ?? "BUYER").toUpperCase();

// HTS allowances have TWO ceilings, not one.
//
// The known trap is that approve(spender, type(uint256).max) fails because HTS
// amounts are int64. The less known one, measured here: int64 max ALSO fails,
// with AMOUNT_EXCEEDS_TOKEN_MAX_SUPPLY (289) — Hedera refuses any allowance
// above the token's own supply. 0.0.5449 has 700,000,000 tokens, so int64 max
// is six orders of magnitude over the limit.
//
// So approve the exact amount. Which is what you should do regardless: an
// infinite approval is a standing liability for no benefit.

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);
const ERC20 = [
    "function approve(address,uint256) returns (bool)",
    "function allowance(address,address) view returns (uint256)",
    "function balanceOf(address) view returns (uint256)"
];

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const buyer = new Wallet(env(`${ROLE}_KEY`), provider);
const SYN = env("SYNDICATION_EVM");

const syn = new Contract(SYN, artifact.abi, buyer);
const settlement = new Contract(env("SETTLEMENT_TOKEN_EVM"), ERC20, buyer);

const unitPrice = await syn.unitPrice(OFFER_ID);
const cost = unitPrice * BigInt(UNITS);

console.log(`${ROLE}  ${buyer.address}`);
console.log(`  settlement      ${formatUnits(await settlement.balanceOf(buyer.address), 6)}`);
console.log(`  buying          ${UNITS} units x $${formatUnits(unitPrice, 6)} = $${formatUnits(cost, 6)}`);

const allowance = await settlement.allowance(buyer.address, SYN);
if (allowance < cost) {
    console.log(`  approving       exactly $${formatUnits(cost, 6)} (never an infinite approval)`);
    const at = await settlement.approve(SYN, cost, {gasLimit: 1_000_000});
    await at.wait();
    console.log(`  approved        ${at.hash}`);
}

const before = await syn.offer(OFFER_ID);
const tx = await syn.subscribe(OFFER_ID, UNITS, {gasLimit: 2_500_000});
console.log(`  tx              ${tx.hash}`);
const rc = await tx.wait();
console.log(`  status          ${rc.status === 1 ? "SUCCESS" : "FAILED"}  (gas used ${rc.gasUsed})`);

const o = await syn.offer(OFFER_ID);
const STATE = ["NONE", "OPEN", "EXECUTED", "MISSED"];
console.log(`\n  OFFER #${OFFER_ID}`);
console.log(`    units         ${before.unitsSold} -> ${o.unitsSold} / ${o.unitsTotal}`);
console.log(`    state         ${STATE[Number(before.state)]} -> ${STATE[Number(o.state)]}`);

// Decode what happened, from events rather than from assumption.
const parsed = rc.logs
    .map((l) => {
        try {
            return syn.interface.parseLog(l);
        } catch {
            return null;
        }
    })
    .filter(Boolean);
for (const e of parsed) {
    if (e.name === "Subscribed") {
        console.log(`    Subscribed    ${e.args.units} units, paid $${formatUnits(e.args.paid, 6)}`);
    } else if (e.name === "Executed") {
        console.log(
            `    EXECUTED      supplier +$${formatUnits(e.args.toSupplier, 6)}, ` +
                `fee $${formatUnits(e.args.fee, 6)}, minted ${e.args.kgMinted} kg  <- IN THIS TX`
        );
    } else if (e.name === "ExecutionDeferred") {
        console.log(`    DEFERRED      clearing failed; anyone may now call execute(${OFFER_ID})`);
    }
}

const [held, owed] = await syn.backing();
console.log(`\n  backing         held ${formatUnits(held, 6)}  owed ${formatUnits(owed, 6)}  ${held === owed ? "OK" : "BROKEN"}`);
console.log(`    totalEscrow   ${formatUnits(await syn.totalEscrow(), 6)}`);
console.log(`    feesAccrued   ${formatUnits(await syn.feesAccrued(), 6)}`);
console.log(`    outstandingKg ${await syn.outstandingKg()}`);
console.log(`\n  hashscan        https://hashscan.io/testnet/transaction/${tx.hash}`);
