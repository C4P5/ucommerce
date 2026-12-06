// SPIKE 4 — deploy Syndication.sol to Hedera testnet.
//
// Deliberately NOT a `forge script`. The brain records a forge script with
// several broadcasts landing two of three transactions on Hedera and leaving a
// WRONG_NONCE behind. One transaction per invocation, every time.
//
// Deliberately through the JSON-RPC relay, too: a contract created via HAPI
// gets only a long-zero address, which would change `verifyingContract` in the
// EIP-712 domain and quietly invalidate every assessment signature.

import {ContractFactory, JsonRpcProvider, Wallet} from "ethers";
import {readFileSync, writeFileSync} from "node:fs";

const ENV = new URL("../.env", import.meta.url);
let envText = readFileSync(ENV, "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const artifact = JSON.parse(
    readFileSync(new URL("../out/Syndication.sol/Syndication.json", import.meta.url), "utf8")
);

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const deployer = new Wallet(env("DEPLOYER_KEY"), provider);

const args = [
    deployer.address, // owner — the deployer, which is not an agent's operating key
    env("SETTLEMENT_TOKEN_EVM"),
    env("ASSESSOR_EVM"),
    env("BROKER_EVM"),
    100 // 1% fee, snapshotted into every offer at open
];

console.log("deploying Syndication");
console.log("  owner       ", args[0]);
console.log("  settlement  ", args[1]);
console.log("  assessor    ", args[2]);
console.log("  broker      ", args[3]);
console.log("  feeBps      ", args[4]);
console.log("  balance     ", (await provider.getBalance(deployer.address)) / 10n ** 18n, "HBAR");

const factory = new ContractFactory(artifact.abi, artifact.bytecode.object, deployer);
const contract = await factory.deploy(...args, {gasLimit: 8_000_000});
const tx = contract.deploymentTransaction();
console.log("  tx          ", tx.hash);

await contract.waitForDeployment();
const address = await contract.getAddress();
console.log("  DEPLOYED    ", address);
console.log("  hashscan    ", `https://hashscan.io/testnet/contract/${address}`);

envText = envText.includes("SYNDICATION_EVM=")
    ? envText.replace(/^SYNDICATION_EVM=.*$/m, `SYNDICATION_EVM=${address}`)
    : `${envText}\n# deployed by scripts/spike4-deploy.mjs\nSYNDICATION_EVM=${address}\n`;
writeFileSync(ENV, envText);
console.log("\n  wrote SYNDICATION_EVM to .env — next: node scripts/spike5-initialize.mjs");
