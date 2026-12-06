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
| `Syndication.sol` | **written, compiles, 32 tests green** |
| Test suite | **32/32 passing** offline against a mocked `0x167` |
| Deployed to testnet | not yet — accounts awaiting funding |
| Assessor agent | not yet |
| Broker agent | not yet |
| x402 endpoint | not yet |
| Web UI | not yet |

Run the tests:

```bash
git clone --recursive <this repo>
cd ucommerce
npm install          # Hedera SDK + the Hiero Solidity interfaces
forge test
```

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

Verified while scoping this: there is **no free, machine-readable UCO assessment on
any basis**. Bursa Malaysia returns 403 to automated requests, CME drops the
connection, and Fastmarkets and Quantum Commodity Intelligence both publish the series
*names* and paywall every value. The number this entire market prices against cannot
be read by a program.

## What it does

- **The unit.** A round syndicates **one tonne** — a real UCO handling unit, the
  IBC/tote scale at which aggregators move oil before consolidating into ~20–24 mt
  flexitanks and 500 mt barges — into **100 units of 10 kg**, at the real assessment
  price per tonne. Quoted on the **Argus UCO FOB ARA** basis: the assessment whose
  500 mt barge and 14–28 day forward window this design actually implements, and the
  only basis with both a physical trade and a listed contract settling on the same
  number.
- **The instrument** is a fungible, cash-settled front-month claim. Fungible because an
  AMM cannot trade "lot #47". **Cash-settled, and we do not use the word
  "deliverable"** — there is no mechanism behind it, so there is no claim.
- **Nothing is scaled down for the demo.** The tonne, the 10 kg unit and the price per
  tonne are all real. The production path to a 25 mt exchange lot is the same contract
  with `tonnes = 25, unitKg = 250`.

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
| Price @ ~$1,200/t | **$12/unit**, $1,200/round | $300/unit, $30,000/lot |
| Broker fee @ 1% | **$12/round** | $300/lot |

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
