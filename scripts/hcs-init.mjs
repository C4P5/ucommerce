// Create the four HCS topics.
//
// One service, four jobs — which is a stronger integration story than adding a
// fourth service, and one of the four is not obvious:
//
//   assessment  the published product. A price reporting agency collects
//               reported trades, applies a methodology and prints a number,
//               today by email and paywalled. Publishing the number AND its
//               inputs to a consensus-ordered, timestamped, immutable stream
//               inverts that. This is the non-obvious one.
//   decisions   the broker's audit trail: what it decided and why.
//   ledger      revenue and cost per agent, which Track B requires.
//   tape        executed fills — a public trade tape, and the input a future
//               on-chain computed assessment would read.
//
// Submit keys matter here. An assessment topic anyone can write to is not a
// benchmark, so the assessment topic only accepts the assessor's key.

import {
    Client,
    PrivateKey,
    AccountId,
    TopicCreateTransaction,
    Hbar
} from "@hiero-ledger/sdk";
import {readFileSync, writeFileSync} from "node:fs";

const ENV = new URL("../.env", import.meta.url);
let envText = readFileSync(ENV, "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const key = (role) => PrivateKey.fromStringECDSA(env(`${role}_KEY`));

const TOPICS = [
    ["ASSESSMENT", "ASSESSOR", "UCOMMERCE assessment: UCO CIF ARA, signed, with inputs"],
    ["DECISIONS", "BROKER", "UCOMMERCE broker decision trail"],
    ["LEDGER", "BROKER", "UCOMMERCE revenue and cost ledger, per agent"],
    ["TAPE", "BROKER", "UCOMMERCE trade tape: executed fills"]
];

const client = Client.forTestnet()
    .setOperator(AccountId.fromString(env("BROKER_ID")), key("BROKER"))
    .setDefaultMaxTransactionFee(new Hbar(5));

for (const [name, owner, memo] of TOPICS) {
    const existing = env(`HCS_${name}`);
    if (existing) {
        console.log(`${name.padEnd(11)} ${existing}  (already created, skipping)`);
        continue;
    }

    const ownerKey = key(owner);
    const tx = await new TopicCreateTransaction()
        .setTopicMemo(memo)
        .setAdminKey(ownerKey.publicKey)
        // Only this role may publish. A stream anyone can write to is a
        // noticeboard, not a record.
        .setSubmitKey(ownerKey.publicKey)
        .freezeWith(client)
        .sign(ownerKey);

    const receipt = await (await tx.execute(client)).getReceipt(client);
    const id = receipt.topicId.toString();
    console.log(`${name.padEnd(11)} ${id}  submit key: ${owner}`);

    envText += `HCS_${name}=${id}\n`;
    writeFileSync(ENV, envText);
}

client.close();
console.log("\ntopic ids written to .env");
