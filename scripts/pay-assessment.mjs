// Buy the assessment over x402. This is the broker paying for its own input.
//
// The flow: request, get 402 with terms, sign a native HBAR transfer
// authorising broker -> assessor, retry with the signature, and only then
// receive the number. The facilitator co-signs as fee payer and submits.
//
// Usage:  node scripts/pay-assessment.mjs [ROLE] [url]
//   e.g.  node scripts/pay-assessment.mjs BROKER

import {x402Client, x402HTTPClient} from "@x402/core/client";
import {ExactHederaScheme} from "@x402/hedera/exact/client";
import {PrivateKey, createClientHederaSigner} from "@x402/hedera";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const ROLE = (process.argv[2] ?? "BROKER").toUpperCase();
const URL_ = process.argv[3] ?? (env("ASSESSOR_URL") || "http://localhost:4021") + "/assessment";
const NETWORK = env("X402_NETWORK") || "hedera:testnet";

const accountId = env(`${ROLE}_ID`);
const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(env(`${ROLE}_KEY`)), {
    // CAIP-2, not "testnet": the config's own doc comment says it defaults to
    // testnet, but the validator only accepts the CAIP-2 form.
    network: NETWORK
});
// SPEND CONTROLS ARE THE GUARDRAIL, and they are on.
//
// @x402/hedera's DEFAULT_ASSETS for hedera:testnet lists USDC only, so native
// HBAR is not allowed by default and a bare client refuses to pay at all. The
// error offers three escapes — allowedAssets: true, an explicit entry, or
// spendControls: false. Only one of those is a guardrail.
//
// So: allow exactly one asset on exactly one network, with a hard per-payment
// ceiling. The broker cannot be talked into paying 100 HBAR for a price quote
// by a server that asks for it, because the client refuses before signing.
const MAX_PER_READ_TINYBAR = "50000000"; // 0.5 HBAR, 5x the advertised price

const client = new x402HTTPClient(
    x402Client.fromConfig({
        schemes: [{network: NETWORK, client: new ExactHederaScheme(signer)}],
        spendControls: {
            allowedAssets: [
                {network: NETWORK, asset: "0.0.0", maxAmountPerPayment: MAX_PER_READ_TINYBAR}
            ]
        }
    })
);

const mirror = env("MIRROR");
const balance = async (id) =>
    Number((await (await fetch(`${mirror}/api/v1/accounts/${id}?limit=1`)).json()).balance.balance) / 1e8;

const payerBefore = await balance(accountId);
const payeeBefore = await balance(env("ASSESSOR_ID"));

console.log(`${ROLE} ${accountId} buying the assessment`);
console.log(`  url             ${URL_}`);

const first = await fetch(URL_);
console.log(`  first request   HTTP ${first.status}`);
if (first.status !== 402) {
    console.log(await first.text());
    process.exit(1);
}

const body = await first.clone().json().catch(() => undefined);
const paymentRequired = client.getPaymentRequiredResponse((name) => first.headers.get(name), body);
const terms = paymentRequired.accepts[0];
console.log(`  terms           ${Number(terms.amount) / 1e8} HBAR -> ${terms.payTo}  (asset ${terms.asset}, ${terms.network})`);

const payload = await client.createPaymentPayload(paymentRequired);
const headers = client.encodePaymentSignatureHeader(payload);
console.log(`  signed          transfer authorised, retrying with PAYMENT-SIGNATURE`);

const paid = await fetch(URL_, {headers});
console.log(`  second request  HTTP ${paid.status}`);

// processResponse returns {status, paymentStatus, body} — not the {kind:...}
// the skill's snippet suggests.
const result = await client.processResponse(paid);
console.log(`  payment status  ${result.paymentStatus}`);
if (result.paymentStatus !== "settled") {
    console.log(`  FAILED          ${JSON.stringify(result).slice(0, 300)}`);
    process.exit(1);
}

const a = result.body ?? {};
console.log(`\n  PAID AND RECEIVED`);
console.log(`    assessment    $${a.pricePerTonneUsd}/t  ${a.basis} ${a.methodology}`);
console.log(`    sourceHash    ${a.sourceHash}`);
console.log(`    signer        ${a.signer}`);
console.log(`    signature     ${String(a.signature).slice(0, 24)}…  (usable to open an offer)`);

await new Promise((r) => setTimeout(r, 5000));
const payerAfter = await balance(accountId);
const payeeAfter = await balance(env("ASSESSOR_ID"));
console.log(`\n  ${ROLE} HBAR      ${payerBefore.toFixed(4)} -> ${payerAfter.toFixed(4)}  (${(payerAfter - payerBefore).toFixed(4)})`);
console.log(`  ASSESSOR HBAR   ${payeeBefore.toFixed(4)} -> ${payeeAfter.toFixed(4)}  (+${(payeeAfter - payeeBefore).toFixed(4)})`);
console.log(`\n  the payer's cost is the assessor's revenue — one transaction, both sides of the ledger`);
