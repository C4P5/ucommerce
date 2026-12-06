// SPIKE 2 — read the mirror node, confirm the four accounts exist, and write
// their account ids back into .env so nothing downstream has to guess.
//
// Keyless by design: the mirror node answers account and contract reads with
// no key and no account, which makes this safe to run repeatedly while
// waiting for funding to land.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV_PATH = join(ROOT, ".env");

let env = readFileSync(ENV_PATH, "utf8");
const read = (k) => (env.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const MIRROR = read("MIRROR");
const SETTLEMENT = read("SETTLEMENT_TOKEN_ID");
const ROLES = ["DEPLOYER", "ASSESSOR", "BROKER", "BUYER"];

const hbar = (tinybar) => (Number(tinybar) / 1e8).toFixed(2);
let allFunded = true;

console.log(`\nmirror: ${MIRROR}\n`);
console.log("ROLE       ACCOUNT        HBAR        0.0.5449     EVM");
console.log("-".repeat(78));

for (const role of ROLES) {
  const evm = read(`${role}_EVM`);
  let line = `${role.padEnd(10)} `;

  const res = await fetch(`${MIRROR}/api/v1/accounts/${evm}?limit=1`);

  if (!res.ok) {
    // 404 until the first HBAR transfer auto-creates the account.
    allFunded = false;
    console.log(`${line}${"not created".padEnd(14)}${"-".padEnd(12)}${"-".padEnd(13)}${evm}`);
    continue;
  }

  const a = await res.json();
  const id = a.account;
  const tokens = a.balance?.tokens ?? [];
  const settlement = tokens.find((t) => t.token_id === SETTLEMENT);
  const settleStr = settlement ? (Number(settlement.balance) / 1e6).toFixed(2) : "0.00";

  if (Number(a.balance?.balance ?? 0) === 0) allFunded = false;

  console.log(
    `${line}${id.padEnd(14)}${hbar(a.balance.balance).padEnd(12)}${settleStr.padEnd(13)}${evm}`
  );

  // persist the id so later scripts never have to resolve it again
  env = env.replace(new RegExp(`^${role}_ID=.*$`, "m"), `${role}_ID=${id}`);
}

writeFileSync(ENV_PATH, env, { encoding: "utf8" });

console.log("-".repeat(78));
console.log(
  allFunded
    ? "\nall four funded — spikes 3-6 are unblocked.\n"
    : "\nnot all funded yet. Re-run this after sending HBAR; it is idempotent.\n"
);
