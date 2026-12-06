// Publish to an HCS topic, as a given role.
//
// Each topic has a submit key, so only its owner can write to it. That is the
// point: a stream anyone can append to is a noticeboard, not a record.

import {Client, PrivateKey, AccountId, TopicMessageSubmitTransaction, Hbar} from "@hiero-ledger/sdk";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../../.env", import.meta.url), "utf8");
export const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

/** Submit one message. Returns {sequence, transactionId, bytes}. */
export async function publish(topicEnvKey, role, message) {
    const key = PrivateKey.fromStringECDSA(env(`${role}_KEY`));
    const client = Client.forTestnet()
        .setOperator(AccountId.fromString(env(`${role}_ID`)), key)
        .setDefaultMaxTransactionFee(new Hbar(5));

    const payload = typeof message === "string" ? message : JSON.stringify(message);
    try {
        const tx = await new TopicMessageSubmitTransaction()
            .setTopicId(env(topicEnvKey))
            .setMessage(payload)
            .freezeWith(client)
            .sign(key);
        const resp = await tx.execute(client);
        const receipt = await resp.getReceipt(client);
        return {
            sequence: receipt.topicSequenceNumber?.toString(),
            transactionId: resp.transactionId.toString(),
            bytes: payload.length
        };
    } finally {
        client.close();
    }
}

/** HBAR in and out for an account, taken from its own transfer deltas.
 *
 *  Not from charged_tx_fee: a transaction this account is merely a PARTY to —
 *  an x402 settle, say — carries a fee paid by someone else entirely, and
 *  summing those would invent costs this agent never bore. The signed delta on
 *  this account is what it actually gained or spent. */
export async function hbarFlows(accountId, mirror) {
    let url = `${mirror}/api/v1/transactions?account.id=${accountId}&limit=100&order=asc`;
    let inflow = 0n;
    let outflow = 0n;
    let count = 0;

    while (url) {
        const res = await fetch(url);
        if (!res.ok) break;
        const body = await res.json();
        for (const tx of body.transactions ?? []) {
            if (tx.result !== "SUCCESS") continue;
            for (const t of tx.transfers ?? []) {
                if (t.account !== accountId) continue;
                const amt = BigInt(t.amount);
                if (amt >= 0n) inflow += amt;
                else outflow += -amt;
            }
            count += 1;
        }
        url = body.links?.next ? `${mirror}${body.links.next}` : null;
    }
    return {inflowTinybar: inflow.toString(), outflowTinybar: outflow.toString(), transactions: count};
}
