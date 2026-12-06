# UCOMMERCE

**An on-chain layer over the OTC used cooking oil trade, built for agents.**

A broker agent takes a UCO lot no single small agent can afford, fractionalises it
into units an agent *can* afford, aggregates subscriptions, and clears the trade in
the transaction that crosses the threshold. If the deadline passes first, anyone can
refund anyone.

Built for **ETHGlobal Agentic Markets**, 2026-12-03 → 2026-12-10, on **Hedera testnet**.
New project, from scratch.

---

## Status

This is a hackathon build in progress. What follows distinguishes what runs from what
does not, because a README that claims more than the code does is the specific failure
this project is designed around.

| | |
|---|---|
| `Syndication.sol` | **written, deployed, 34 tests green** |
| Test suite | **34/34 passing** offline against a mocked `0x167` |
| Assessment pipeline | **working** — `npm run assess`, live official data, keyless |
| All four HCS topics carrying messages | **yes** — assessment, decisions, ledger, tape |
| Assessment sold over x402 | **yes** — broker paid 0.1 ℏ, settled on chain |
| A full round opened, filled and cleared | **yes** — offer #0, 1 tonne, units delivered |
| Autonomous agent loops (decide on a schedule) | not yet — actions are script-driven |
| External (non-builder) revenue | **not yet** — the Track B gate |
| Web UI | **yes** — static page on live chain data, no backend, no build step |

**Live on Hedera testnet:**

| | |
|---|---|
| `Syndication.sol` | [`0xB084C8e90031DcEe5E9Cea7cE30f274648110d6d`](https://hashscan.io/testnet/contract/0xB084C8e90031DcEe5E9Cea7cE30f274648110d6d) · `0.0.11759020` · **source verified, [`exact_match`](https://sourcify.dev/server/v2/contract/296/0xB084C8e90031DcEe5E9Cea7cE30f274648110d6d)** |
| UCO unit token | [`0.0.11759041`](https://hashscan.io/testnet/token/0.0.11759041) — "UCOMMERCE UCO CIF ARA" (UCOARA), 3 dp, **supply key only** |
| Settlement | [`0.0.5449`](https://hashscan.io/testnet/token/0.0.5449) |

The token's key structure is checked against the mirror node by
`scripts/spike5-initialize.mjs`, not asserted here: `admin_key`, `kyc_key`,
`freeze_key`, `wipe_key`, `pause_key` and `fee_schedule_key` are all **`none`**. There is
no key in existence that could freeze or seize a holder's units, including ours.

> **Disclosure: the verified source is one commit behind this branch.** Measured on
> testnet, HTS token creation cost ~24.5 ℏ and the precompile returned the unspent
> remainder to the *contract*, leaving **25.50 ℏ** in it with no function able to move it —
> stranded funds, which is the defect class this project is built against. `initialize`
> now hands the remainder back (`test_initializeStrandsNoHbarInTheContract`), a 17-line
> change made *after* this instance was deployed.
>
> So Sourcify is verified against [`8dff4f7`](https://github.com/C4P5/ucommerce/blob/8dff4f7/src/Syndication.sol),
> which is exactly the bytecode running at that address — an `exact_match` on both
> creation and runtime code. `HEAD` carries the extra fix and will be the final
> deployment. Verifying the source that actually runs, and saying which commit it is,
> beats verifying a source that does not.

Run the tests:

```bash
git clone --recursive <this repo>
cd ucommerce
npm install          # Hedera SDK + the Hiero Solidity interfaces
forge test
```

---

## For agents

Two files describe this market to something that is not a person, and both are served
with `access-control-allow-origin: *`:

| | |
|---|---|
| [`/llms.txt`](web/llms.txt) | What an agent can do here, in prose, with the honest limits |
| [`/.well-known/ucommerce.json`](web/.well-known/ucommerce.json) | The whole interface as JSON: ids, function selectors, preconditions, the gas limit you must set by hand, the x402 terms, and the assessment inputs with instructions to reproduce the number |

Both are linked from the page's `<head>`, so a crawler finds them without guessing a
path. Every read call the descriptor documents is keyless — no account, no wallet, no
signature — and the four write selectors in it match the compiled contract exactly.

There is deliberately **no `agent.json` and no A2A agent card**: those paths promise a
JSON-RPC endpoint this project does not implement, and publishing a conformance claim
the code cannot honour is the failure mode the rest of this README is written against.

---

## The problem

The UCO trade is a **$5–6bn/yr physical market** that clears over the counter, by
broker, over email, priced against **licensed weekly assessments nobody outside a
subscription can audit**. Three consequences:

1. **The price is unverifiable.** A price reporting agency collects reported trades,
   applies a methodology, and publishes a number. The inputs are never shown.
2. **The minimum clip excludes small participants.** An ARA barge is 500 mt (~$600k).
   The smallest *listed* UCO contract is 25 mt. Below that there is no access to
   primary pricing at all.
3. **The paper market is 5–10× the physical one** (Greenea), priced by participants
   who never touch a litre.

Verified while scoping this: **no PRA assessment is machine-readable for free, on any
basis.** Bursa Malaysia returns 403 to automated requests, CME drops the connection, and
Fastmarkets and Quantum Commodity Intelligence both publish the series *names* and
paywall every value. The number this market prices against cannot be read by a program.

**But official trade statistics can be**, and that is what this project prices against
instead — see [the assessment](#the-assessment) below.

## What it does

- **The unit.** A round syndicates **one tonne** — a real UCO handling unit, the
  IBC/tote scale at which aggregators move oil before consolidating into ~20–24 mt
  flexitanks and 500 mt barges — into **100 units of 10 kg**, at the real assessment
  price per tonne. Quoted on the **CIF ARA** basis — UCO delivered into
  Amsterdam–Rotterdam–Antwerp, the hub where the European physical trade clears, and
  the basis for which a free, official, reproducible price series actually exists.
- **The instrument** is a fungible, cash-settled front-month claim. Fungible because an
  AMM cannot trade "lot #47". **Cash-settled, and we do not use the word
  "deliverable"** — there is no mechanism behind it, so there is no claim.
- **Nothing is scaled down for the demo.** The tonne, the 10 kg unit and the price per
  tonne are all real. The production path to a 25 mt exchange lot is the same contract
  with `tonnes = 25, unitKg = 250`.

## The assessment

A price reporting agency collects reported trades, applies a methodology, and publishes
a number. **The inputs are never shown — the unpublished inputs are the product.** This
does the same job with every input published, which is the one thing a PRA structurally
cannot do.

Every input is free, official and keyless. Run `npm run assess`:

```
UCO assessment — basis CIF ARA, methodology v1.0.0

  anchor          $1149.38/t    Netherlands imports, HS 1518, CIF unit value (2025)
  corroboration   $1082.70/t    China exports, HS 1518, FOB unit value (2025)
  live venue      none — pool not created yet (disclosed, not defaulted)

  ASSESSMENT      $1149.50/t   1149500000 micros, 6dp
  sourceHash      0xe5cce7…8cd3ff

  One-tonne round: 100 units x 10 kg at $11.49/unit = $1149.50/round
```

The published figure is **$1,149.50**, not the raw `$1,149.38` anchor, because the
assessment is **snapped to a $0.25/tonne tick** — Bursa FUCO's own minimum price
fluctuation. That is realism, and it also makes the contract's precision guard a
non-issue: any multiple of $0.25 divides evenly into every whole-kilogram unit size,
whereas the raw micro-precision figure does not and reverts `BadTerms`.

- **Anchor** — the implied unit value (`value ÷ net weight`) of Dutch UCO imports from
  UN Comtrade. $1,149.38/t lands inside the independently verified CIF ARA band of
  $1,045–1,200/t.
- **Corroboration** — Chinese UCO exports on the same HS line, $1,082.70/t FOB. The
  $66.68/t spread to CIF is a sane freight-and-insurance number. If the two series ever
  disagree by more than 2×, **no assessment is published at all** — the data pull is
  assumed broken.
- **Live venue** — the mid of our own SaucerSwap pool, read keyless off the mirror node.
  It pulls the anchor by `0.25`, **bounded to ±10%**. A thin venue is manipulable by
  whoever supplies the volume, so manipulating the pool buys at most 10%, visibly, on
  chain. An absent input is *disclosed*, never defaulted to zero.
- **`sourceHash`** commits to the canonical JSON of every input, and the agent signs it.
  The contract then refuses to open an offer priced off an unsigned number.

**Reproduce our number yourself** — these two URLs need no key:

```
https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=528&period=2025&cmdCode=151800&flowCode=M&partnerCode=0
https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=156&period=2025&cmdCode=151800&flowCode=X&partnerCode=0
```

**Limitations, stated rather than discovered:** HS 1518.00 is "animal or vegetable fats
and oils, chemically modified" — UCO dominates these particular trade lines but is not
the only item in them, so this is a labelled proxy. The keyless tier serves **annual**
data about a year behind, so the anchor is structural and the live pool is what moves
day to day. The endpoint also rate-limits to roughly one request per two seconds and
answers 429; reading a 429 as "no data" silently skips a period that *does* have data,
which is how the first run of our own fetcher reported 2024 as the latest year when 2025
was already published.

## Buy the assessment (x402, 0.1 HBAR)

The assessment is sold over **x402 on Hedera**, settled in native HBAR. Any agent can
buy it; the broker is just the first customer. Pricing is deliberately near-free —
**0.1 HBAR per read** — because the point is for the market to use the number, not for
the number to be a revenue centre.

```bash
curl -i https://<endpoint>/assessment        # 402, with terms in PAYMENT-REQUIRED
node scripts/pay-assessment.mjs BUYER        # sign, retry, receive
```

What you get is the price, the `sourceHash`, **every input with its source URL**, and an
EIP-712 signature over the *same payload `Syndication.sol` verifies* — so what you bought
can open a real round, not just look official.

`GET /methodology` is **free**. Paying gets you the number, not the right to know how it
was made. That is the inverse of a price reporting agency, which sells the number and
keeps the method.

> **Endpoint URL:** currently a Cloudflare quick tunnel, which rotates on restart, so it
> is not pinned here. A durable URL lands before submission. The facilitator is **not**
> publicly exposed — it holds the fee-payer key and is reached only over localhost by the
> resource server.

Three processes, separated on purpose: the **facilitator** holds the fee-payer key,
co-signs and submits; the **resource server** holds no facilitator key and serves the
resource only after settlement; the **client** signs the transfer it is authorising. The
payer's balance moves by exactly the price — the facilitator absorbs the network fee.

Spend controls stay **on**. `@x402/hedera`'s default asset table lists only USDC for
testnet, so a bare client refuses to pay in HBAR at all; the escape hatches are
`allowedAssets: true`, an explicit entry, or `spendControls: false`, and only one of those
is a guardrail. Ours allows exactly one asset on one network with a **0.5 HBAR
per-payment ceiling**, so the broker cannot be talked into overpaying by a server that
simply asks for more.

## Three properties, enforced in the contract

Each of these is a mechanism with a test behind it, not a promise in prose.

### 1. The broker cannot set the price

`openOffer` takes an **EIP-712 assessment signed by the assessor** and prices the round
from *that*. A broker that wants a different number has to get the assessor to sign it.
This is why the assessor is a separate agent with its own account: the entity that
publishes the benchmark is not the entity that trades against it.

> `test_brokerCannotPriceWithUnsignedAssessment` · `test_brokerCannotTamperWithSignedPrice`

### 2. The broker is not a liveness dependency

There are no timers on a blockchain. The subscription that crosses the threshold clears
the trade **in its own transaction** — the buyer who completes it is the one with both
the reason and the opportunity. That inline call is wrapped in `try/catch`, so a failed
HTS mint cannot revert someone's purchase; the round stays filled-and-executable for
**anyone** to retry.

`refund` is permissionless too: anyone may refund anyone, for any missed round, forever.
The pool holds other people's money and must not depend on us being alive to give it
back. In the tests, a stranger with no stake refunds every subscriber.

> `test_executeIsLiveWhenInlineMintFails` · `test_missedRound_strangerRefundsEveryone`

### 3. The owner cannot touch pooled funds

No owner-callable path moves settlement or UCO. The owner may set roles and the fee —
and the fee is **snapshotted into each offer at open**, so it can never be retuned
against a round already underway. Fee withdrawal is the *broker's* function, not the
owner's. `renounceOwnership` reverts, because dropping ownership would freeze the role
setters with no way to rotate a leaked agent key.

> `test_ownerHasNoPathToPooledFunds` · `test_ownerCannotRetuneFeeOnALiveRound`

Accounting is split three ways — `totalEscrow`, `settlementPot`, `feesAccrued` —
because one undifferentiated balance lets a claim mapping exceed the tokens backing it.
`backing()` exposes the identity and the tests assert it after **every** state
transition.

## Hedera specifics

- **HTS via `0x167`** for associate, create, mint and burn. The UCO token is created by
  the contract with **exactly one key — SUPPLY**. No admin key, so the token can never
  be mutated; no freeze, wipe, pause or KYC key, so **no holder can ever be censored,
  including by us**. Transfers go through the ERC-20 facade, which is also the path
  SaucerSwap takes.
- **Settlement is `0.0.5449`** ("USD Coin", 6 dp) — the only USDC on Hedera testnet with
  real AMM depth (**319,298 USDC / 130,074 ℏ**, read 2026-12-05). Circle's `0.0.429274`
  pair exists but holds **$143.88**, which cannot settle a round of any realistic size.
  Any agent can obtain settlement by swapping HBAR on SaucerSwap, with no permission
  from us. It is not Circle's USDC and the token id is stated everywhere rather than
  calling it "USDC" bare.
- **HTS tokens can carry fractional custom fees**, so a settlement token can deliver
  less than `safeTransferFrom` asked to move — silently under-backing the pool until
  the last refund fails. `_pullExact` measures the delta and reverts.
  > `test_feeOnTransferSettlementIsRejected`
- **Every HTS amount is `int64`.** `_toInt64` is the only place allowed to narrow, and
  it reverts rather than truncate.
- **`solc 0.8.28` / `evm_version = "cancun"` are pinned deliberately.** Hedera runs the
  Prague EVM (HIP-1341, mainnet release 77); solc 0.8.31+ targets **Osaka** by default,
  so an unpinned build silently emits bytecode for an EVM Hedera does not run. Cancun
  has been live on Hedera since mainnet v0.50 and is a strict subset of Prague.
- **No randomness anywhere**, so the `0x169` PRNG hazard class is out of scope entirely.
- `initialize()` is **payable and separate from the constructor**: creating an HTS token
  needs ~15 ℏ of actual HBAR rather than gas, and the contract must associate itself
  with the settlement token before it can receive a single unit of it — contracts get
  no automatic association slots.

## Economic model

| | Demo round | Production |
|---|---|---|
| Lot | 1 tonne | 25 mt |
| Unit | 100 × 10 kg | 100 × 250 kg |
| Price @ the live assessment, $1,149.38/t | **$11.49/unit**, $1,149.38/round | $287.35/unit, $28,734.53/lot |
| Broker fee @ 1% | **$11.49/round** | $287.35/lot |

The price is not a constant in this table — it is whatever `npm run assess` returns on
the day, which is why the contract takes it from a signed assessment rather than a
config file.

The fee is charged **only on a filled round**. A missed round refunds in full and earns
the broker nothing.

The $12 unit is deliberate: a counterparty agent can swap ~5 ℏ and buy one. A $300 unit
would need ~122 ℏ, more than a day's faucet.

## Not in scope

Stated so the boundaries are the author's rather than a reviewer's: physical delivery ·
specific-lot provenance · placing orders on CME/ICE/Bursa (that needs a broker account,
KYC and margin, and executing orders is regulated activity — not built, not claimed) ·
mainnet · KYC/compliance transfer gating · on-chain computed assessment (deferred; the
trade tape leaves the door open) · route optimisation.

**This is testnet, between agents.** Fractionalising a lot and selling interests for
profit is, in most jurisdictions, a securities offering. Nothing here is offered to
retail.

## Attribution

Solo build: **CAPS** — all design decisions, scope, review and narration.
**Claude (Opus 5)** paired on the contract, tests, scripts and documentation.
Per-component attribution is maintained for the submission.

Full scope, risk register and cut lines: [HACKATHON-PRD.md](./HACKATHON-PRD.md).
