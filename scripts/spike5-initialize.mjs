// SPIKE 5 — initialize: associate the settlement token, then create the UCO
// token from inside the contract.
//
// This is the spike that actually matters. Everything up to here was verified
// against a mock etched at 0x167. This is the first time the contract talks to
// the real Hedera Token Service.
//
// Two things it proves or disproves:
//   1. A contract can create a fungible token with ITSELF as the supply
//      authority, paying with msg.value rather than gas.
//   2. The token comes out with exactly one key. The README claims no admin,
//      freeze, wipe, pause or KYC key exists — so no holder can ever be
//      censored, including by us. That claim is checked here against the
//      mirror node, not asserted.

import {Contract, JsonRpcProvider, Wallet, parseEther} from "ethers";
import {readFileSync, writeFileSync} from "node:fs";

const ENV = new URL("../.env", import.meta.url);
let envText = readFileSync(ENV, "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const HBAR_FOR_TOKEN = process.argv[2] ?? "20"; // token creation is paid in HBAR, not gas

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const owner = new Wallet(env("DEPLOYER_KEY"), provider);
const syn = new Contract(env("SYNDICATION_EVM"), artifact.abi, owner);

console.log(`Syndication ${env("SYNDICATION_EVM")}`);
console.log(`  owner             ${await syn.owner()}`);
console.log(`  settlement        ${await syn.settlement()}  (decimals ${await syn.settlementDecimals()})`);
console.log(`  uco before        ${await syn.uco()}`);
console.log(`  paying            ${HBAR_FOR_TOKEN} HBAR for token creation`);

const tx = await syn.initialize({value: parseEther(HBAR_FOR_TOKEN), gasLimit: 1_500_000});
console.log(`  tx                ${tx.hash}`);
const rc = await tx.wait();
console.log(`  status            ${rc.status === 1 ? "SUCCESS" : "FAILED"}  (gas used ${rc.gasUsed})`);

const uco = await syn.uco();
console.log(`  UCO TOKEN         ${uco}`);

// Verify the key claim against the mirror node rather than trusting the source.
const tokenId = `0.0.${BigInt(uco)}`;
await new Promise((r) => setTimeout(r, 4000)); // let the mirror node catch up
const info = await (await fetch(`${env("MIRROR")}/api/v1/tokens/${tokenId}`)).json();

const KEYS = ["admin_key", "kyc_key", "freeze_key", "wipe_key", "supply_key", "pause_key", "fee_schedule_key"];
console.log(`\n  token ${tokenId} — ${info.name} (${info.symbol}), ${info.decimals} decimals`);
console.log(`  treasury          ${info.treasury_account_id}`);
for (const k of KEYS) {
    const v = info[k];
    console.log(`  ${k.padEnd(18)}${v ? `${v._type} ${String(v.key).slice(0, 24)}…` : "none"}`);
}

const onlySupply = KEYS.filter((k) => info[k]).length === 1 && info.supply_key;
console.log(
    `\n  ${onlySupply ? "VERIFIED" : "CLAIM FAILS"}: ${onlySupply ? "exactly one key (supply). No admin, freeze, wipe, pause or KYC key exists." : "the token has keys the README says it does not."}`
);

envText = envText.includes("UCO_EVM=")
    ? envText.replace(/^UCO_EVM=.*$/m, `UCO_EVM=${uco}`)
    : `${envText}UCO_EVM=${uco}\nUCO_TOKEN_ID=${tokenId}\n`;
writeFileSync(ENV, envText);
console.log(`\n  hashscan          https://hashscan.io/testnet/token/${tokenId}`);
