// SPIKE 3 — buy settlement token on SaucerSwap with HBAR.
//
// Why this exists: HBAR is easy to move (any wallet, any faucet), but moving an
// HTS token from MetaMask means going through the ERC-20 facade, which is a
// system-contract call needing ~1M gas instead of 21k — and MetaMask's
// estimator does not know that, so it quietly underprices and the transaction
// fails. Swapping sidesteps the whole problem: send HBAR, get settlement token.
//
// It also proves the SaucerSwap leg end to end, which the secondary market
// needs anyway.
//
// THE TRAP WORTH KNOWING: the router exposes two different WHBAR accessors.
//   WHBAR()  -> 0x…3ad1  (0.0.15057) the wrapper CONTRACT
//   whbar()  -> 0x…3ad2  (0.0.15058) the wrapper TOKEN
// A swap path must use the TOKEN. Put the contract in a path and getPair
// returns the zero address and the pool looks like it does not exist.
//
// Usage:  node scripts/spike3-swap.mjs [hbarAmount] [ROLE]
//   e.g.  node scripts/spike3-swap.mjs 100 BUYER

import {Contract, JsonRpcProvider, Wallet, parseEther, formatUnits} from "ethers";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const HBAR_IN = process.argv[2] ?? "100";
const ROLE = process.argv[3] ?? "BUYER";

const ROUTER = "0x0000000000000000000000000000000000004b40"; // 0.0.19264
const WHBAR_TOKEN = env("WHBAR_EVM"); // 0x…3ad2, the TOKEN not the wrapper
const SETTLEMENT = env("SETTLEMENT_TOKEN_EVM"); // 0x…1549
const SLIPPAGE_BPS = 300n; // 3%

const ROUTER_ABI = [
    "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[])",
    "function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[])"
];
const ERC20_ABI = ["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"];

const provider = new JsonRpcProvider(env("HEDERA_RPC"), {chainId: 296, name: "hedera-testnet"});
const wallet = new Wallet(env(`${ROLE}_KEY`), provider);
const router = new Contract(ROUTER, ROUTER_ABI, wallet);
const settlement = new Contract(SETTLEMENT, ERC20_ABI, provider);

const path = [WHBAR_TOKEN, SETTLEMENT];
// getAmountsOut wants WHBAR's own units: 8 decimals, i.e. tinybar.
const amountInTinybar = BigInt(Math.round(Number(HBAR_IN) * 1e8));

const quote = await router.getAmountsOut(amountInTinybar, path);
const expected = quote[1];
const minOut = (expected * (10_000n - SLIPPAGE_BPS)) / 10_000n;

const before = await settlement.balanceOf(wallet.address);
console.log(`${ROLE}  ${wallet.address}`);
console.log(`  settlement before   ${formatUnits(before, 6)}`);
console.log(`  swapping            ${HBAR_IN} HBAR`);
console.log(`  quoted              ${formatUnits(expected, 6)}  (min ${formatUnits(minOut, 6)} at ${Number(SLIPPAGE_BPS) / 100}% slippage)`);

const tx = await router.swapExactETHForTokens(
    minOut,
    path,
    wallet.address,
    Math.floor(Date.now() / 1000) + 600,
    {
        // HBAR is 18-decimal at the EVM layer: 1 tinybar = 1e10 weibar, so
        // parseEther maps HBAR to weibar directly.
        value: parseEther(HBAR_IN),
        // An HTS transfer inside the swap is a system-contract call. The relay's
        // estimate is routinely far too low; set it explicitly.
        gasLimit: 1_200_000
    }
);
console.log(`  tx                  ${tx.hash}`);
const rc = await tx.wait();
console.log(`  status              ${rc.status === 1 ? "SUCCESS" : "FAILED"}  (gas used ${rc.gasUsed})`);

const after = await settlement.balanceOf(wallet.address);
console.log(`  settlement after    ${formatUnits(after, 6)}   (+${formatUnits(after - before, 6)})`);
console.log(`  hashscan            https://hashscan.io/testnet/transaction/${tx.hash}`);
