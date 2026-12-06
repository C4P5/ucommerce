// Take delivery of units bought in a cleared round.
//
// Pull, not push: one holder at a time, so no single failing transfer can
// block everybody else. A push loop over subscribers is how a round with one
// bad recipient strands everyone's units.
//
// Usage:  node scripts/claim.mjs <offerId> [ROLE]

import {Contract, JsonRpcProvider, Wallet, formatUnits} from "ethers";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const OFFER_ID = Number(process.argv[2] ?? 0);
const ROLE = (process.argv[3] ?? "BUYER").toUpperCase();

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);
const ERC20 = ["function balanceOf(address) view returns (uint256)"];

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const holder = new Wallet(env(`${ROLE}_KEY`), provider);
const syn = new Contract(env("SYNDICATION_EVM"), artifact.abi, holder);
const uco = new Contract(env("UCO_EVM"), ERC20, provider);

const units = await syn.unitsOf(OFFER_ID, holder.address);
console.log(`${ROLE}  ${holder.address}`);
console.log(`  units held      ${units} (unclaimed)`);
console.log(`  UCO before      ${formatUnits(await uco.balanceOf(holder.address), 3)} kg`);

const tx = await syn.claimUnits(OFFER_ID, {gasLimit: 1_500_000});
console.log(`  tx              ${tx.hash}`);
const rc = await tx.wait();
console.log(`  status          ${rc.status === 1 ? "SUCCESS" : "FAILED"}  (gas used ${rc.gasUsed})`);

console.log(`  UCO after       ${formatUnits(await uco.balanceOf(holder.address), 3)} kg`);
console.log(`  still in escrow ${formatUnits(await uco.balanceOf(env("SYNDICATION_EVM")), 3)} kg (unclaimed by others)`);
console.log(`\n  token           https://hashscan.io/testnet/token/${env("UCO_TOKEN_ID")}`);
console.log(`  hashscan        https://hashscan.io/testnet/transaction/${tx.hash}`);
