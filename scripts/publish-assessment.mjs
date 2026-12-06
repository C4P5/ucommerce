// The assessor publishes a signed assessment to HCS, inputs and all.
//
// This is the inversion of a price reporting agency. Argus and Platts collect
// reported trades, apply a methodology, and print a number — the inputs are
// never shown, because the unpublished inputs are the product. Here the
// message carries the number, the signature, the methodology constants AND
// every input with its source URL, on a consensus-ordered immutable stream
// whose submit key is the assessor's alone.
//
// Anyone can take this message, re-run the two URLs, recompute the sourceHash,
// and check the signature. That is the whole claim.

import {
    Client,
    PrivateKey,
    AccountId,
    TopicMessageSubmitTransaction,
    Hbar
} from "@hiero-ledger/sdk";
import {Wallet} from "ethers";
import {readFileSync} from "node:fs";
import {buildAssessment, METHOD} from "../src/agent/assessment.mjs";

const envText = readFileSync(new URL("../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const a = await buildAssessment({
    mirror: env("MIRROR"),
    pair: env("UCO_PAIR") || null,
    ucoFirst: env("UCO_PAIR_UCO_FIRST") === "true"
});

// Same EIP-712 payload the contract verifies, so the published signature is
// the one that can actually open an offer — not a parallel attestation.
const signer = new Wallet(env("ASSESSOR_KEY"));
const domain = {
    name: "UCOMMERCE",
    version: "1",
    chainId: 296,
    verifyingContract: env("SYNDICATION_EVM")
};
const types = {
    Assessment: [
        {name: "pricePerTonne", type: "uint64"},
        {name: "observedAt", type: "uint64"},
        {name: "sourceHash", type: "bytes32"}
    ]
};
const value = {pricePerTonne: a.pricePerTonne, observedAt: a.observedAt, sourceHash: a.sourceHash};
const signature = await signer.signTypedData(domain, types, value);

const message = {
    kind: "assessment",
    commodity: "UCO",
    basis: METHOD.basis,
    methodology: `v${METHOD.version}`,
    pricePerTonneMicros: a.pricePerTonne,
    pricePerTonneUsd: (a.pricePerTonne / 1e6).toFixed(2),
    observedAt: a.observedAt,
    sourceHash: a.sourceHash,
    signature,
    signer: signer.address,
    eip712: {domain, primaryType: "Assessment"},
    inputs: a.inputs,
    verify: [
        "re-fetch inputs.anchor.url and inputs.corroboration.url",
        "unitValue = primaryValue / netWgt * 1000, to 6dp",
        "snap to methodology.tickMicros",
        "sourceHash = keccak256(canonical JSON of inputs)",
        "recover the EIP-712 signature against eip712.domain"
    ]
};

const payload = JSON.stringify(message);
const key = PrivateKey.fromStringECDSA(env("ASSESSOR_KEY"));
const client = Client.forTestnet()
    .setOperator(AccountId.fromString(env("ASSESSOR_ID")), key)
    .setDefaultMaxTransactionFee(new Hbar(5));

const tx = await new TopicMessageSubmitTransaction()
    .setTopicId(env("HCS_ASSESSMENT"))
    .setMessage(payload)
    .freezeWith(client)
    .sign(key);

const resp = await tx.execute(client);
const receipt = await resp.getReceipt(client);
client.close();

console.log(`published to HCS topic ${env("HCS_ASSESSMENT")}`);
console.log(`  assessment    $${(a.pricePerTonne / 1e6).toFixed(2)}/t  ${METHOD.basis}`);
console.log(`  sourceHash    ${a.sourceHash}`);
console.log(`  signer        ${signer.address}`);
console.log(`  bytes         ${payload.length}`);
console.log(`  sequence      ${receipt.topicSequenceNumber?.toString()}`);
console.log(`  tx            ${resp.transactionId.toString()}`);
console.log(`\n  topic         https://hashscan.io/testnet/topic/${env("HCS_ASSESSMENT")}`);
