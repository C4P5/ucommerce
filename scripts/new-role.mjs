// Create and fund a new role account, from an account whose key we already hold.
//
// Sending HBAR to an EVM address auto-creates the account, so this needs no
// AccountCreateTransaction and no HAPI client — one relay transaction and the
// account exists with unlimited auto-association.
//
// Usage:  node scripts/new-role.mjs SUPPLIER 8 [FROM]

import {JsonRpcProvider, Wallet, parseEther, formatEther} from "ethers";
import {PrivateKey} from "@hiero-ledger/sdk";
import {readFileSync, writeFileSync} from "node:fs";

const ENV = new URL("../.env", import.meta.url);
let envText = readFileSync(ENV, "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const ROLE = (process.argv[2] ?? "").toUpperCase();
const HBAR = process.argv[3] ?? "8";
const FROM = (process.argv[4] ?? "DEPLOYER").toUpperCase();
if (!ROLE) throw new Error("usage: node scripts/new-role.mjs ROLE [hbar] [FROM]");
if (env(`${ROLE}_KEY`)) throw new Error(`${ROLE} already exists in .env — refusing to overwrite`);

// ECDSA, not ED25519: an ED25519 account can never satisfy ecrecover, so the
// contract rejects it at registration (audit D44).
const key = PrivateKey.generateECDSA();
const address = `0x${key.publicKey.toEvmAddress()}`;

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const funder = new Wallet(env(`${FROM}_KEY`), provider);

console.log(`creating ${ROLE}`);
console.log(`  address      ${address}`);
console.log(`  funding from ${FROM} (${funder.address}), balance ${formatEther(await provider.getBalance(funder.address))} HBAR`);

// MEASURED: 400,000 gas reverts with INSUFFICIENT_GAS. Lazy account creation
// (HIP-583) is protocol work, not a balance update, so it costs far more than
// the 21,000 a plain EVM transfer would suggest.
const tx = await funder.sendTransaction({to: address, value: parseEther(HBAR), gasLimit: 1_000_000});
console.log(`  tx           ${tx.hash}`);
await tx.wait();

// The relay reports the balance; the mirror node reports the account id.
await new Promise((r) => setTimeout(r, 4000));
const acct = await (await fetch(`${env("MIRROR")}/api/v1/accounts/${address}?limit=1`)).json();

envText += `\n# ${ROLE} — created by scripts/new-role.mjs\n${ROLE}_KEY=${key.toStringRaw()}\n${ROLE}_EVM=${address}\n${ROLE}_ID=${acct.account ?? ""}\n`;
writeFileSync(ENV, envText);

console.log(`  account      ${acct.account}`);
console.log(`  balance      ${(Number(acct.balance?.balance ?? 0) / 1e8).toFixed(2)} HBAR`);
console.log(`  auto-assoc   ${acct.max_automatic_token_associations}`);
console.log(`\n  written to .env (gitignored)`);
