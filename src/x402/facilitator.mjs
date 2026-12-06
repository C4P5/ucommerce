// The x402 facilitator: verify and settle native HBAR payments.
//
// Non-custodial by construction. The buyer partially signs a TransferTransaction
// authorising buyer -> seller; this process only co-signs as the advertised fee
// payer and submits. It never holds the buyer's funds, and it never sees the
// protected resource.
//
// Deliberately a SEPARATE process from the resource server, because the
// resource server must not hold this key. That separation is the entire reason
// the pattern is safe to run.
//
//   GET  /health     liveness
//   GET  /supported  payment kinds + the fee-payer clients must use
//   POST /verify     validate a signed payload against requirements
//   POST /settle     co-sign, submit, await SUCCESS

import express from "express";
import {x402Facilitator} from "@x402/core/facilitator";
import {ExactHederaScheme} from "@x402/hedera/exact/facilitator";
import {
    PrivateKey,
    toFacilitatorHederaSigner,
    createHederaClient,
    createHederaSignAndSubmitTransaction,
    createHederaVerifyPayerSignature,
    createHederaPreflightTransfer,
    createHederaResolveEvmAddress,
    createHederaGetTransactionRecord
} from "@x402/hedera";
import {readFileSync} from "node:fs";

const envText = readFileSync(new URL("../../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const PORT = Number(process.env.PORT ?? 4020);
const NETWORK = env("X402_NETWORK") || "hedera:testnet";
const ACCOUNT_ID = env("FACILITATOR_ID");
const FEE_PAYER_KEY = PrivateKey.fromStringECDSA(env("FACILITATOR_KEY"));

if (!ACCOUNT_ID) throw new Error("FACILITATOR_ID missing from .env");

// Only four members are required; the rest sharpen error messages and let the
// scheme resolve aliases and read back records, so they are worth wiring.
const signer = toFacilitatorHederaSigner({
    getAddresses: () => [ACCOUNT_ID],
    signAndSubmitTransaction: createHederaSignAndSubmitTransaction(
        (network) => createHederaClient(network),
        FEE_PAYER_KEY
    ),
    verifyPayerSignature: createHederaVerifyPayerSignature(),
    preflightTransfer: createHederaPreflightTransfer(),
    resolveEvmAddress: createHederaResolveEvmAddress(),
    getTransactionRecord: createHederaGetTransactionRecord()
});

const facilitator = new x402Facilitator().register(NETWORK, new ExactHederaScheme(signer));

const app = express();
app.use(express.json({limit: "256kb"}));

app.get("/health", (_req, res) => res.json({ok: true, network: NETWORK, feePayer: ACCOUNT_ID}));

app.get("/supported", (_req, res) => res.json(facilitator.getSupported()));

for (const [path, fn] of [
    ["/verify", "verify"],
    ["/settle", "settle"]
]) {
    app.post(path, async (req, res) => {
        const {paymentPayload, paymentRequirements} = req.body ?? {};
        if (!paymentPayload || !paymentRequirements) {
            return res.status(400).json({error: "paymentPayload and paymentRequirements required"});
        }
        try {
            const out = await facilitator[fn](paymentPayload, paymentRequirements);
            console.log(`${fn}  ${out.success === false ? `FAIL ${out.errorReason ?? ""}` : "ok"}`);
            res.json(out);
        } catch (e) {
            console.error(`${fn} threw:`, e.message);
            res.status(500).json({success: false, errorReason: e.message});
        }
    });
}

app.listen(PORT, () => {
    console.log(`facilitator listening on :${PORT}`);
    console.log(`  network   ${NETWORK}`);
    console.log(`  fee payer ${ACCOUNT_ID}  (co-signs and pays network fees; never holds buyer funds)`);
});
