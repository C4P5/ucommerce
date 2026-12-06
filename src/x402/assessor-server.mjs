// The assessor's resource server: the assessment, behind HTTP 402.
//
// This is the assessor agent's revenue line and the broker's paid input, in one
// endpoint. The broker literally cannot price an offer without buying the
// number first, which is what makes x402 structural here rather than
// decorative — and any other agent can buy the same number on the same terms.
//
// Priced at 0.1 HBAR per read: deliberately near-free, because the thing that
// has to happen is an EXTERNAL agent paying us once, and every cent of price is
// friction against the only requirement code cannot satisfy.
//
// This process holds NO facilitator key. It asks the facilitator to verify and
// settle over HTTP.
//
//   GET /            service description, free
//   GET /methodology the published methodology constants, free - you can audit
//                    how the number is made without paying for the number
//   GET /assessment  402-gated: the signed assessment with all of its inputs

import express from "express";
import {HTTPFacilitatorClient, x402ResourceServer} from "@x402/core/server";
import {
    encodePaymentRequiredHeader,
    encodePaymentResponseHeader,
    decodePaymentSignatureHeader
} from "@x402/core/http";
import {ExactHederaScheme} from "@x402/hedera/exact/server";
import {readFileSync} from "node:fs";
import {Wallet} from "ethers";
import {buildAssessment, METHOD} from "../agent/assessment.mjs";

const envText = readFileSync(new URL("../../.env", import.meta.url), "utf8");
const env = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();

const PORT = Number(process.env.PORT ?? 4021);
const NETWORK = env("X402_NETWORK") || "hedera:testnet";
const FACILITATOR_URL = env("FACILITATOR_URL") || "http://localhost:4020";
const PAY_TO = env("ASSESSOR_ID"); // a Hedera account ID, never an EVM address
const PRICE_TINYBAR = env("ASSESSMENT_PRICE_TINYBAR") || "10000000"; // 0.1 HBAR

if (!PAY_TO) throw new Error("ASSESSOR_ID missing from .env");

const facilitator = new HTTPFacilitatorClient({url: FACILITATOR_URL});
const server = new x402ResourceServer(facilitator).register(NETWORK, new ExactHederaScheme());
await server.initialize(); // pulls the fee payer from the facilitator's /supported

// The buyer builds a TransferTransaction whose FEE PAYER must be the
// facilitator — otherwise the facilitator would be co-signing a transaction it
// is not paying for, and the client refuses to sign without knowing who that
// is. So the terms have to advertise it, and the honest source for that is the
// facilitator's own /supported rather than a constant copied into this file.
const supported = await (await fetch(`${FACILITATOR_URL}/supported`)).json();
const kind = (supported.kinds ?? []).find(
    (k) => k.network === NETWORK && k.scheme === "exact"
);
if (!kind?.extra?.feePayer) {
    throw new Error(`facilitator at ${FACILITATOR_URL} advertises no feePayer for ${NETWORK}`);
}
const FEE_PAYER = kind.extra.feePayer;

const requirements = () => [
    {
        scheme: "exact",
        network: NETWORK,
        asset: "0.0.0", // native HBAR
        amount: PRICE_TINYBAR, // tinybars, as a string. Never a float.
        payTo: PAY_TO,
        maxTimeoutSeconds: 120,
        extra: {feePayer: FEE_PAYER}
    }
];

const app = express();
// Behind a tunnel or a load balancer, req.protocol is the hop's scheme, not
// the client's. The resource URL is part of what the buyer agrees to pay for,
// so advertising http:// for an https:// endpoint is wrong, not cosmetic.
app.set("trust proxy", true);

app.get("/", (_req, res) =>
    res.json({
        service: "UCOMMERCE assessment",
        commodity: "UCO",
        basis: METHOD.basis,
        methodology: `v${METHOD.version}`,
        priceHbar: Number(PRICE_TINYBAR) / 1e8,
        paid: "/assessment",
        free: ["/", "/methodology"],
        hcsTopic: env("HCS_ASSESSMENT"),
        note: "Every input is free and official. You are paying for the signed, timestamped assessment, not for secret data."
    })
);

// The methodology is free on purpose. Paying should get you the number, not the
// right to know how it was made — that inverts a PRA, which sells the number
// and hides the method.
app.get("/methodology", (_req, res) => res.json(METHOD));

app.get("/assessment", async (req, res) => {
    const header = req.headers["payment-signature"] ?? req.headers["x-payment"];
    const accepts = requirements();

    if (!header) {
        const body = {
            x402Version: 2,
            error: "payment required",
            resource: {url: `${req.protocol}://${req.get("host")}${req.originalUrl}`, method: "GET"},
            accepts
        };
        res.setHeader("PAYMENT-REQUIRED", encodePaymentRequiredHeader(body));
        return res.status(402).json(body);
    }

    let payload;
    try {
        payload = decodePaymentSignatureHeader(String(header));
    } catch (e) {
        return res.status(400).json({error: `bad payment header: ${e.message}`});
    }

    const matched = server.findMatchingRequirements(accepts, payload);
    if (!matched) return res.status(402).json({error: "payment does not match requirements"});

    const verification = await server.verifyPayment(payload, matched);
    if (!verification.isValid) {
        return res.status(402).json({error: "verification failed", reason: verification.invalidReason});
    }

    // Settle BEFORE handing over the resource. A verified-but-unsettled payment
    // is not revenue.
    const settlement = await server.settlePayment(payload, matched);
    if (!settlement.success) {
        return res.status(402).json({error: "settlement failed", reason: settlement.errorReason});
    }

    const a = await buildAssessment({
        mirror: env("MIRROR"),
        pair: env("UCO_PAIR") || null,
        ucoFirst: env("UCO_PAIR_UCO_FIRST") === "true"
    });

    // The signature is over the same EIP-712 payload Syndication.sol verifies,
    // so what the buyer receives is usable to open an offer - not a parallel
    // attestation that only looks official.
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
    const value = {
        pricePerTonne: a.pricePerTonne,
        observedAt: a.observedAt,
        sourceHash: a.sourceHash
    };

    res.setHeader("PAYMENT-RESPONSE", encodePaymentResponseHeader(settlement));
    console.log(`sold assessment  $${(a.pricePerTonne / 1e6).toFixed(2)}/t  settled ${settlement.transaction ?? ""}`);

    res.json({
        basis: METHOD.basis,
        methodology: `v${METHOD.version}`,
        pricePerTonneMicros: a.pricePerTonne,
        pricePerTonneUsd: (a.pricePerTonne / 1e6).toFixed(2),
        observedAt: a.observedAt,
        sourceHash: a.sourceHash,
        signature: await signer.signTypedData(domain, types, value),
        signer: signer.address,
        eip712: {domain, primaryType: "Assessment", types},
        inputs: a.inputs
    });
});

app.listen(PORT, () => {
    console.log(`assessor resource server listening on :${PORT}`);
    console.log(`  network      ${NETWORK}`);
    console.log(`  facilitator  ${FACILITATOR_URL}  (this process holds no facilitator key)`);
    console.log(`  fee payer    ${FEE_PAYER}  (advertised by the facilitator, not hardcoded)`);
    console.log(`  payTo        ${PAY_TO}`);
    console.log(`  price        ${Number(PRICE_TINYBAR) / 1e8} HBAR per read`);
});
