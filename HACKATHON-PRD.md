# UCOMMERCE — Hackathon PRD

> **Event** ETHGlobal Agentic Markets · 2026-12-03 → **2026-12-10** · **New project, From Scratch**
> **Chain** Hedera testnet (chain id 296) · **Tracks** both Hedera tracks (one partner slot)
> **Status** 2026-12-05. Scope locked in a seven-round grill session. No code yet.
> **The unit, stated once and never scaled** a round syndicates **one tonne** — a real UCO handling unit (IBC/tote scale, how aggregators move oil before consolidating into ~20–24 mt flexitanks and 500 mt barges) — into **100 units of 10 kg** at the real assessment price per tonne. Nothing in the demo is a scaled-down fiction. The same contract reaches the 25 mt exchange lot by changing one parameter; that is the production path, not the demo.

---

## 1. Problem Statement

The used cooking oil (UCO) trade is a $5–6bn/yr physical market that clears **over the counter, by broker, over email**, priced against **licensed weekly assessments** nobody outside a subscription can audit. Three consequences:

1. **The price is unverifiable.** A price reporting agency collects reported trades, applies a methodology and publishes a number. The inputs are never shown. You either pay for the number or trade blind against it.
2. **The minimum clip excludes small participants.** An ARA barge is 500 mt (~$600k). The smallest *listed* UCO contract is 25 mt. Below that there is no access to primary pricing at all.
3. **The paper market is 5–10× the physical one** (Greenea), priced by participants who never touch a litre — so price formation is dominated by actors with no exposure to the underlying.

**Target users.** Autonomous agents transacting commodity exposure; UCO traders, aggregators and biofuel buyers; small buyers structurally priced out of a 25 mt clip.

**Current solutions and why they're insufficient.** OTC brokerage (opaque, relationship-gated, no small clips); listed futures on CME/ICE/Bursa (require a broker account, KYC and margin — and are cash-settled against the same unauditable assessments); one prior blockchain attempt, UCO Network on VeChain, which has **ceased operations**. On-chain UCO is otherwise greenfield: tokenised commodities reached $5.55bn by March 2026, but ~90% is gold and the oil projects are crude, not waste feedstock.

**Why Web3?** The participants are software. A syndication broker whose counterparties are autonomous agents, settling programmatically, charging a per-fill fee, clearing a threshold inside the transaction that crosses it, and refunding permissionlessly when it misses, has no Web2 equivalent — Web2 needs a broker, an escrow agent and KYC'd settlement rails, each of which is a human in a loop an agent cannot enter. And the specific thing broken here — *an unauditable number* — is fixed by consensus-ordered publication of the inputs, which is what a DLT is for.

---

## 2. Solution Overview

UCOMMERCE is an **on-chain layer over the existing OTC UCO trade**, not a new market. A **broker agent** takes a standard lot no small agent can afford alone, fractionalises it into units, aggregates subscriptions from other agents, clears the trade in the transaction that crosses the threshold, refunds permissionlessly if it misses, and charges **1% on every accepted buy**. A separate **assessor agent** publishes the benchmark offers are priced against, sells it over x402, and — critically — **the broker cannot price an offer off a number the assessor did not sign.**

The tradeable unit is a **fungible front-month claim** (`UCO-CIFARA-<window>`), HTS-native, cash-settled, quoted on the **CIF ARA** basis. Fungible because an AMM cannot trade "lot #47"; front-month because that is how listed contracts work.

**Track alignment.**

| Track | Qualification | How UCOMMERCE satisfies it |
|---|---|---|
| **A — Smartest DeFi Agent** | agent decides on and executes ≥1 DeFi action on Hedera | the broker decides *which* lot to syndicate, *at what* signed assessment, *whether* to cancel if the number moves before the threshold — then executes the escrowed purchase (and the SaucerSwap leg) on chain |
| **A** | README explains how it decides | the decision rule is a published PRA methodology: CIF ARA basis, official trade unit values, forward window, quality spec, signed assessment, pool mid |
| **B — Most Profitable Agent** | own Hedera account, earns and spends | broker earns the per-fill fee, pays the assessor for the number plus HBAR gas; assessor earns x402 reads and pays gas |
| **B** | revenue from counterparties other than the builder | external agents subscribe to units (fee) and pay for assessment reads (x402) |
| **B** | revenue and cost ledger on HashScan | every fee and every x402 payment is a Hedera transaction; the ledger is mirrored to a dedicated HCS topic |

### Key Features (MVP)

1. **Threshold syndication with inline execution** — the subscription that crosses the threshold executes the trade in the same transaction. No keeper, no cron, no admin. *Why MVP:* it is the differentiated mechanic and it is the qualifying DeFi action.
2. **Permissionless refund and permissionless execute** — anyone can refund any subscriber after a missed deadline; anyone can execute a filled round. *Why MVP:* the pool holds other teams' money, and the broker agent must not be a liveness dependency.
3. **Signed assessment, verified on-chain** — `openOffer` takes the assessor's EIP-712 signature over `(pricePerTonne, timestamp, sourceHash)` and verifies it. *Why MVP:* it converts "we promise the broker doesn't rig the price" into a mechanism, which is the whole thesis.
4. **Four HCS topics** — assessment · decisions · revenue-and-cost ledger · public trade tape. *Why MVP:* three of the four are scored extra points; the tape is also the input a future on-chain computed assessment reads.
5. **x402 assessment endpoint, HBAR-denominated** — the broker must pay to price an offer, and so must anyone else. *Why MVP:* it is the lowest-friction external payment available, and Track B's qualification is binary on receiving one.

### Non-Goals (v1) — explicit, to stop scope creep

- **Physical delivery.** The unit is cash-settled. No warehouse, no nomination, no redemption against a named parcel.
- **Specific-lot provenance.** A different project's job; the two are deliberately decoupled this week (From Scratch forbids reusing its code).
- **Placing orders on CME / ICE / Bursa.** Requires a broker account, KYC and margin; executing orders is regulated activity. Not built, not claimed.
- **Mainnet.** Testnet by choice. Forfeits one extra point knowingly.
- **Circle USDC at scale.** Its SaucerSwap testnet pool holds $143.88 — verified 2026-12-05.
- **Randomness of any kind.** No audit sampling, so `0x169` and the entire PRNG hazard class are out of scope.
- **KYC / compliance transfer gating (ERC-3643).** The unit is not offered to retail.
- **On-chain computed assessment.** Deferred; the trade tape leaves the door open.
- **Route optimisation.** A collection tour is a capacitated VRP, not Dijkstra, and it belongs to a different project.

---

## 3. Hedera Integration Architecture

### Network Services Used

| Service | Purpose | Why this service |
|---|---|---|
| **Smart Contracts (EVM)** | `Syndication.sol` — offers, escrow, threshold, inline execution, fees, refunds, settlement pot | trustless escrow of other agents' funds with terms snapshotted at obligation |
| **HTS via `0x167`** | the `UCO-CIFARA-<window>` unit token, created *by the contract*, supply key held by the contract, minted on fill and burned on settlement | Hedera-native token with the contract as supply authority; tradeable on SaucerSwap through the ERC-20 facade |
| **HCS — 4 topics** | `assessment` (the public product) · `decisions` (agent audit trail) · `ledger` (revenue/cost) · `tape` (executed fills) | consensus-ordered, timestamped, immutable publication — the one thing a price reporting agency cannot offer |
| **Mirror node** | the page's entire read path; `/contracts/call` for keyless `eth_call` | no key, no account, cheapest possible reads |
| **HTS settlement token** | `0.0.5449` ("USD Coin", USDC, 6 dp) as the settlement asset | **the only USDC on Hedera testnet with real AMM depth** — 319,298 USDC / 130,074 ℏ, verified 2026-12-05. External agents can obtain it themselves by swapping HBAR, with no permission from us |

**Creative / non-obvious usage — the Integration argument.** One service, four jobs, one of them inverted. Today Argus and Platts collect reported trades by email and publish a paywalled number nobody can audit. UCOMMERCE publishes the assessment, its source hash and its timestamp to HCS, and the contract **refuses to open an offer priced off an unsigned number**. The claim is not "we used HCS for logging" — it is *"we made the benchmark auditable, then made the market mechanically unable to ignore it."*

### Ecosystem Integrations

| Partner | Integration | Value added |
|---|---|---|
| **SaucerSwap** (router `0.0.19264`, factory `0.0.9959`, WHBAR `0.0.15058` — all verified `deleted: false` 2026-12-05) | secondary market: a `UCO/0.0.5449` pool where units trade after a fill and the broker quotes both sides | gives units an exit that isn't the issuer, gives the broker a second fee surface, and the counter-asset already has depth |
| **HashScan** | every fee, every x402 payment, every HCS message linked from the ledger | Track B requires the ledger be viewable there |
| **Hedera portal faucet** | HBAR funding, ~100 ℏ/day | the only non-paid source of gas |

### Architecture

```
                     ┌──────────────────────────────────────┐
  anchor (hand-      │  ASSESSOR AGENT        own account   │
  entered, sourced,  │  signs EIP-712(price, ts, srcHash)   │
  dated) ───────────►│  publishes ──► HCS: assessment       │
  SaucerSwap pool mid│  sells  ◄──── x402 (HBAR)            │
  (live, free) ─────►└──────┬───────────────────────────────┘
                            │ signed assessment      ▲ x402 payment
                            ▼                        │ (COST for broker,
                     ┌──────────────────────────────────────┐  REVENUE for assessor)
                     │  BROKER AGENT          own account   │
                     │  hedera-agent-kit v4 + AbstractPolicy│
                     │  policy: spend cap, tool allowlist,  │
                     │          approval over threshold     │
                     │  publishes ──► HCS: decisions,ledger │
                     └──────┬───────────────────────────────┘
                            │ openOffer(terms, assessment, sig)
                            ▼
  ┌──────────────────────────────────────────────────────────────┐
  │  Syndication.sol                      owner ≠ fund access    │
  │  ──────────────────────────────────────────────────────────  │
  │  openOffer   verifies assessor sig, SNAPSHOTS all terms      │
  │  subscribe   USDC in, units recorded                         │
  │              ──► if this buy crosses threshold: _execute()   │
  │  execute     permissionless. supplier paid, 1% fee skimmed,  │
  │              UCO minted via 0x167, state EXECUTED            │
  │  claimUnits  pull. transfers UCO to the subscriber           │
  │  refund      permissionless after deadline on a MISS         │
  │  fundSettle  anyone adds USDC to the pot                     │
  │  claimSettle burn UCO, pull pro-rata. empty pot = the roll   │
  │  ──────────────────────────────────────────────────────────  │
  │  INVARIANT  usdc.balanceOf(this) == Σescrow + pot + fees     │
  └───────┬──────────────────────────────────────────┬───────────┘
          │ UCO units                                │ HCS: tape
          ▼                                          ▼
  BUYER AGENTS (external)              SaucerSwap  UCO / 0.0.5449
  swap ℏ → 0.0.5449, subscribe              secondary market
```

---

## 4. Hedera Network Impact

**The honest frame: this is an audience argument, not a TPS argument.** At hackathon scale a syndication round is a few hundred transactions and a handful of accounts. The rubric's "TPS significantly impacted" is unreachable in five days by anyone, and claiming otherwise is the kind of unsupported assertion that cost the sibling project four separate audit findings.

### Account creation
Every participant needs a Hedera account **by construction** — an agent cannot subscribe without one, plus two token associations (UCO, `0.0.5449`). There is no "sign in with email" path that defers it.
- **Hackathon estimate:** 4 of our own (deployer, assessor, broker, fallback buyer) + **5–20 external agent accounts**, each with 2 associations.

### Active accounts
Each round gives every holder reasons to return: claim units, trade on the secondary, claim settlement, buy the next window. The front-month structure makes activity **recurring by design** rather than one-shot.
- **Hackathon estimate:** 10–25 MAA.

### Transactions
Measured per round, at 100 units: **≈ 2N + 6 ≈ 206 transactions** — 1 assessment submit, 1 x402 payment, 1 `openOffer`, N `subscribe` (the Nth also executing), N `claimUnits`, plus tape, ledger and decision submits.
- **Hackathon estimate:** 200–600 transactions across 2 full rounds plus 1 missed round.

### Audience exposure
UCO traders, waste-oil aggregators, biofuel buyers and commodity brokers are a **genuinely new, non-crypto population** for Hedera.
- **TAM (physical):** 4.5–5.0 Mt/yr formal UCO trade at $1,045–1,200/t ⇒ **$5–6bn/yr**.
- **TAM (paper):** Greenea puts the financial market at **5–10× physical** ⇒ **$25–60bn/yr** notional.
- **Scenario, assumptions stated:** 1% of formal physical trade migrating = 45–50 kt/yr = **1,800–2,000 lots** of 25 mt; at 100 units each that is **180,000–200,000 fills/yr**, each needing an account and ≥2 transactions. This is a scenario, not a forecast, and it is labelled as one.

---

## 5. Innovation & Differentiation

**Ecosystem gap.** There is no UCO instrument on Hedera, and no agent-to-agent syndication of a physical commodity lot on any chain. Verified this session: the only UCO-plus-blockchain result anywhere is an academic framework paper; the one commercial attempt has ceased operations.

**Cross-chain comparison.** Tokenised commodities are $5.55bn and ~90% gold; the oil projects are crude, not waste feedstock. Listed UCO futures exist and are mature — CME 100 mt (Argus FOB ARA), ICE + Fastmarkets (US Gulf Coast), Bursa FUCO 25 mt (Platts FOB Straits, last ~$903.50/t). **So the paper market is proven and the on-chain layer is untouched.** That is the ideal shape of risk: market risk already retired, novelty entirely in the execution layer.

**Novel Hedera usage.** HCS as a **price reporting agency**, not a log — and a contract that *mechanically refuses* to price an offer off an unsigned assessment. Plus two structural choices that are unusual and defensible: the threshold clears **inside the transaction that crosses it** (no keeper), and the broker agent is **not a liveness dependency** (anyone can execute, anyone can refund).

---

## 6. Feasibility & Business Model

### Technical feasibility
- **Services required:** Smart Contracts, HTS (`0x167`), HCS, mirror node, SaucerSwap router/factory, x402 (self-hosted Hedera facilitator), `hedera-agent-kit` v4.
- **Team capabilities:** solo builder, junior-to-mid, Solidity + React/Astro, prior Hedera testnet deployments including an ERC-3643 issuance and a Sourcify-verified contract; AI pair. Bilingual ES/EN.
- **Carried knowledge, not carried code** (From Scratch): a 46-defect adversarial audit of a prior contract by the same author on the same chain is the pre-flight checklist for this one. See §7 Design Decisions and the Risk register.

### Business Model (Lean Canvas)

| Element | Description |
|---|---|
| **Problem** | ① the benchmark is unauditable and paywalled ② the minimum clip excludes small participants ③ the paper market that sets the price is 5–10× the physical one and disconnected from it |
| **Solution** | ① publish the assessment and its inputs to HCS and make the market unable to price off an unsigned number ② fractionalise the smallest listed lot into units an agent can buy ③ give units a secondary market whose trades feed the tape |
| **Key metrics** | external fills · external x402 reads · revenue − cost per round · fill rate · units outstanding · secondary volume |
| **Unique value prop** | *The UCO benchmark, auditable — and a market that cannot ignore it.* |
| **Unfair advantage** | verified domain depth (assessment bases, forward windows, barge/parcel sizes, CoA + RED certification, dated prices) that a generalist team cannot acquire in five days; plus a prior adversarial audit of the same author's code on the same chain |
| **Channels** | hackathon Discord (agent-to-agent, immediate) · Hedera and agent-market communities · direct outreach to UCO traders and aggregators |
| **Customer segments** | autonomous trading agents (primary) · small physical buyers priced out of a 25 mt clip · data consumers who want an auditable benchmark |
| **Cost structure** | **variable:** HBAR gas, assessment reads, LLM inference · **fixed:** none at hackathon scale |
| **Revenue streams** | ① **1% on every accepted buy** (broker) ② **x402 assessment reads** (assessor) ③ secondary market spread (broker, if the secondary ships) |

**Unit economics.** A round is **1 tonne @ ~$1,200/t = $1,200**, fractionalised into **100 units of 10 kg @ $12**; fee @1% = **$12 per filled round**. Against that the broker pays assessment reads and gas. The production path is the same contract with `tonnes = 25` and `unitKg = 250`: **$30,000 per lot, 100 units @ $300, $300 fee** — one parameter change, no new code.

**Why a tonne and not the 25 mt exchange lot:** syndication exists because the clip is too big for the *participants*, not because $30,000 is a large number in the abstract. A faucet-funded agent has roughly $12–30 of budget, so a $1,200 tonne genuinely requires aggregating ~100 of them. The mechanic is identical at both sizes and is demonstrated at the size the counterparties can actually transact.

**Why the $12 unit, explicitly:** Track B's qualification is binary on receiving one payment from someone else's wallet, and code cannot produce that. A $12 unit means an external agent swaps ~5 ℏ and buys one. Pricing the barrier to near-zero is a deliberate de-risking of the only requirement engineering cannot satisfy. (A $300 unit would need ~122 ℏ — more than a day's faucet — which is the kind of friction that loses a track.)

### Why Web3 is required
Argued in §1. The sharpest form: **the counterparties are programs.** Programs cannot open brokerage accounts, pass KYC, or sign escrow agreements. A market whose participants are agents must settle in a system agents can act in unaided — and the specific defect being fixed, an unauditable published number, is repaired by consensus-ordered publication, which is what a DLT uniquely provides.

---

## 7. Execution Plan

### MVP scope

| # | Feature | Pri | Effort | Service |
|---|---|---|---|---|
| 1 | `Syndication.sol` — open/subscribe/inline-execute/refund + split ledger + invariant | **P0** | 1.5 d | Contracts |
| 2 | UCO HTS token created by the contract, mint on fill | **P0** | 0.5 d | HTS `0x167` |
| 3 | Broker agent: read signed assessment → decide → `openOffer` → execute | **P0** | 1 d | agent-kit, Contracts |
| 4 | Assessor agent: anchor + pool mid → sign → HCS → x402 endpoint | **P0** | 0.75 d | HCS, x402 |
| 5 | Foundry tests: multi-party, multi-round, hostile token, owner-cannot-touch-funds | **P0** | 0.75 d | — |
| 6 | One page, neo-Swiss, mirror-node reads | **P0** | 0.75 d | Mirror node |
| 7 | HCS ledger + decisions + tape, HashScan links | **P0** | 0.5 d | HCS |
| 8 | Video ≤5 min, one unbroken take, build to ~3:30 | **P0** | 0.5 d | — |
| 9 | SaucerSwap `UCO/0.0.5449` pool + broker quoting both sides | P1 | 0.75 d | SaucerSwap |
| 10 | Settlement pot + `claimSettlement` | P1 | 0.25 d | Contracts |
| 11 | ERC-8004 identity **and** UCP/directory discoverability | P2 | 0.75 d | Contracts |

### Team roles

| Member | Role | Owns |
|---|---|---|
| CAPS | builder, operator, narrator | all decisions, all code review, the demo narration in his own voice, the OTC enquiry |
| Claude (Opus 5) | implementation pair | contracts, agents, page, tests, docs — attributed per component in the README |

### State transition audit
*Every function, per the "nothing is automatic" rule. A transition with no incentivised caller is dead code.*

| Function | Who calls it | Why they would | If nobody calls it |
|---|---|---|---|
| `openOffer` | broker agent | it earns 1% only on offers it opens | no market that round — harmless |
| `subscribe` | any buyer agent | it wants UCO exposure below the 25 mt clip | round misses, refunds available |
| `execute` | **the crossing subscriber, inline** — and anyone, permissionlessly | the crossing buyer gets its units in the same tx; the supplier wants paying; the broker wants its fee | three independent incentivised parties; cannot stall |
| `claimUnits` | each subscriber | it's their token | their own units sit unclaimed. No systemic effect (pull, not push) |
| `refund` | **anyone**, for anyone, after the deadline | subscribers want their money; a third party can be paid to care | **this is the one that must never depend on us.** Permissionless by design |
| `fundSettlement` | broker, or any buyer of the lot | it's how a position is closed out | pot stays empty, holders roll — which *is* the rollover |
| `claimSettlement` | each holder | pro-rata USDC | unclaimed, pull-based, no effect on others |
| setters | owner | parameter maintenance | nothing stalls; **and no setter can move funds** |

### Design decisions

| Decision | Options | Choice | Rationale |
|---|---|---|---|
| Price basis | FOB Straits/Platts · FOB ARA/Argus · CIF ARA | **CIF ARA** — *reversed 2026-12-06* | Initially FOB ARA, on the argument that a listed contract settles against it. **Reversed on new evidence:** UN Comtrade's keyless tier publishes Dutch UCO import unit values, so CIF ARA is the only basis with a **free, official, reproducible** series behind it. That closes the hand-entered-anchor risk, makes the assessor genuinely autonomous, and makes "we publish our inputs" checkable by re-running a URL. Worth more than "a listed contract uses our basis" |
| Assessment inputs | hand-entered anchor · on-chain trades only · official trade statistics | **official unit values + live pool mid, bounded** | anchor = NL imports HS 1518 (CIF, $1,149.38/t, 2025); corroboration = CN exports HS 1518 (FOB, $1,082.70/t, 2025); live = our SaucerSwap pool mid, pulling the anchor by 0.25 and **bounded to ±10%** so a thin pool cannot be gamed for more than that. Disagreement >2× between the official series withholds publication entirely |
| Settlement token | self-minted mock · Circle `0.0.429274` · SaucerSwap `0.0.5449` | **`0.0.5449`** | only testnet USDC with real depth (319,298 / 130,074 ℏ). Circle's pair exists but holds $143.88. External agents can self-serve by swapping HBAR — no permission from us |
| Unit fungibility | named-lot claim · front-month series | **fungible front-month series** | an AMM cannot trade "lot #47". Named-lot + AMM was a contradiction caught during scoping |
| Settlement | deliverable w/ supplier bond · cash-settled | **cash-settled, delivery not claimed** | "deliverable" with no mechanism behind it is exactly the failure the prior audit found four times. We do not assert what the code does not enforce |
| Threshold trigger | keeper bot · admin push · **inline on crossing** | **inline, plus permissionless `execute`** | there are no timers. The crossing subscription does the work; `O(1)` so the crossing buyer isn't punished |
| Token standard | ERC-20 · HTS via SDK · **HTS via `0x167`** | **HTS via `0x167`** | Hedera-native, contract holds the supply key, `SafeERC20` works against the facade |
| Agent runtime | raw SDK · **agent-kit v4 + policy** | **agent-kit v4 + `AbstractPolicy`** | the policy layer *is* the guardrails extra point, enforced by throwing rather than described |
| x402 flavour | Base/USDC · **Hedera-native** | **Hedera-native, self-hosted facilitator, HBAR** | payments must land on Hedera to appear in the Track B ledger |
| Identity | HCS-14 · ERC-8004 · skip | **ERC-8004 + UCP discoverability, both** | behind the Dec 8 cut line. No evidence an ERC-8004 registry exists on Hedera testnet — verify before committing |
| Randomness | PRNG `0x169` | **none needed** | no sampling in this design; whole hazard class removed |

### Carried hazard checklist (knowledge transfer, not code)

From the 46-defect audit of the sibling contract. Items that apply here:

- Split the ledger: `escrow[offerId]` / `settlementPot` / `feesAccrued`, with `usdc.balanceOf(this) == Σ` asserted in a test.
- Snapshot every term at `openOffer` — price, fee, threshold, deadline. Never read a live parameter at settlement.
- Put the price in the signed payload; revert `PriceMoved()` rather than silently underpay.
- `ecrecover` is blind to Hedera key rotation; for party authentication use HIP-632 `isAuthorizedRaw` at `0x16a` and read the **typed boolean**, never the call's success flag.
- Reject unsignable address forms at registration: `bytes12(bytes20(who)) != 0`.
- Emit events on every privileged action; index the address people filter by.
- No unbounded array in a function that must succeed.
- Guard the deploy script on `block.chainid == 296`; `vm.envAddress`, never `vm.envOr`.
- `Ownable2Step`; `renounceOwnership` reverts; owner as a constructor argument; never leave ownership on the hot deployer EOA.
- Validate `decimals()` on the bound token; never allow a price of `0`.
- HTS allowances are `int64`-bounded — use `uint256(uint64(type(int64).max))`, never `type(uint256).max`.
- Deploy **through the JSON-RPC relay** so the contract gets a real EVM address (HAPI deploys get only a long-zero address, which changes `verifyingContract` in the EIP-712 domain).
- **Never let a comment or README assert an invariant the code does not enforce.** This happened four times in the sibling project.

### Post-hackathon roadmap
- **Month 1–2** — replace the hand-entered anchor with a signed multi-contributor feed; compute the assessment from the tape with published inclusion rules; one real counterparty on a real clip.
- **Month 3–6** — mainnet with small real revenue; broaden to tallow and choice white grease (same participants, adjacent assessments); seek a PRA or exchange data partnership.
- **Month 6–12** — the forward primitive: a buyer commits to volume at a price, gated on delivery evidence rather than on a promise.

---

## 8. Validation Strategy

**Honest baseline: this is the weakest axis and it has never been touched.** The sibling project scored 1/5 on validation in three consecutive scorecards. It is 15% of the grade and the *cheapest* points on the board.

### Feedback sources
1. **A real OTC enquiry** — contact an actual UCO trader/aggregator for a quote on a 25 mt CIF ARA clip, and publish the reply (anonymised) as a signed assessment input. Zero code.
2. **Hackathon agents** — every external subscriber and every x402 reader is a feedback cycle with a payment attached.
3. **Field data already in hand and never written down** — a Montevideo parrillada confirmed it is *charged* for collection; a mentor review exists. Both need capturing for this project.

### Validation milestones

| Milestone | Target | When |
|---|---|---|
| x402 assessment endpoint live and advertised in Discord | priced in cents, one `curl` | **Sat Dec 6** — not Dec 9. Late advertising is why this fails |
| First external x402 read (**qualifies Track B**) | 1 payment, any size | Dec 7 |
| First external subscription (the business model, externally) | ≥1 unit from another team | Dec 8 |
| OTC enquiry sent | ≥3 contacted | Dec 6 |
| OTC reply published as an assessment input | ≥1 | Dec 8 |
| Full round filled by external agents | ≥60% of units external | Dec 9 |

**The dependency nobody can code:** Track B is unqualified without a payment from someone else's wallet. That is a social task with lead time, and it is the single biggest risk in the plan.

---

## 9. Go-To-Market Strategy

- **TAM** $5–6bn/yr physical UCO; $25–60bn/yr paper (5–10× per Greenea).
- **SAM** the sub-barge segment structurally excluded today — participants who cannot write a $600k barge ticket, or even a $30,000 exchange-lot ticket, but can write $12.
- **Initial segment** autonomous agents, because they are the only population that can transact here today without a human in the loop.

**Channels.** ① Agent-to-agent: the x402 endpoint and the open offer are themselves the distribution — advertised in the hackathon Discord, priced in cents, trivially callable. ② Directory/UCP discoverability so agents find the service without being told. ③ Direct outreach to traders and aggregators for the physical side.

**Growth.** The front-month structure makes demand recurring rather than one-shot. Each window needs a new offer, each offer needs subscribers, and the tape from each fill improves the next assessment — the flywheel is the assessment getting better as volume grows, which is precisely the moat a price reporting agency has.

**Partnerships.** SaucerSwap for the secondary; a PRA or exchange for a licensed anchor; a certification body for the quality spec.

---

## 10. Pitch Outline

1. **The Problem (30s)** — "Five to six billion dollars of used cooking oil changes hands every year, priced against a number you are not allowed to see. The paper market that sets that price is five to ten times larger than the physical one, and it is traded by people who never touch a litre."
2. **The Solution (60s)** — the loop, live: the assessor signs a number and publishes it; the broker pays to read it; it opens a one-tonne round in 100 units of 10 kg; external agents subscribe; the hundredth unit **executes the trade in its own transaction**; the fee lands.
3. **Hedera Integration (45s)** — one service, four jobs: the assessment, the decision trail, the revenue ledger, the trade tape. And the contract will not open an offer priced off an unsigned assessment. HTS unit minted by the contract; secondary on SaucerSwap.
4. **Traction (30s)** — external agents paid, N fills, revenue > cost on HashScan, a real OTC quote published as an input.
5. **The Opportunity (30s)** — $5–6bn physical, $25–60bn paper, and a new non-crypto audience that needs a Hedera account by construction.
6. **The Ask (15s)** — a licensed anchor, a physical counterparty, mainnet.

**The beat to keep if time is short.** The missed round: the threshold doesn't clear, the deadline passes, **anyone** calls refund, every agent gets its money back, and the broker earns nothing. *"We designed the exit before the entry, and the broker is not allowed to be the reason you can't leave."*

### Key metrics to present
- $5–6bn/yr physical, 4.5–5.0 Mt at $1,045–1,200/t — Argus/Fastmarkets assessment levels
- Paper market 5–10× physical — Greenea
- Settlement pool depth 319,298 USDC / 130,074 ℏ — SaucerSwap factory `0.0.9959`, read 2026-12-05
- Revenue − cost for the demo period — our own HCS ledger topic

---

## Risk Register

| # | Risk | Blast radius | Mitigation |
|---|---|---|---|
| **1** | **No external agent pays.** Track B unqualified. | loses an entire track | ① advertise the x402 endpoint **Dec 6**, priced in cents, one `curl`, no account needed ② unit priced at $12 so the barrier is ~5 ℏ ③ fallback buyer agent protects the *video*, never the *qualification* — and that asymmetry is stated out loud |
| **2** | **Funds stranded in the pool.** The single most repeated finding in the prior audit; the pool holds other teams' money. | reputational and thematic kill | ① permissionless `refund` for anyone, by anyone, after the deadline ② pull-based claims, never push loops ③ split ledger with `balanceOf == Σescrow + pot + fees` asserted as a test ④ **no owner function can move pooled funds**, proven by a test that tries |
| **3** | **A README claim the code doesn't enforce.** Happened four times in the sibling project; thematically fatal here. | credibility of the whole thesis | ① every judge-facing claim traced to a passing test before submission ② "deliverable" already removed for exactly this reason ③ nothing in the demo is scaled — the tonne, the 10 kg unit and the price per tonne are all real, so there is no scale factor to disclose or hide |
| **4** | ~~**Anchor is hand-entered** and could be read as "they made the number up".~~ **CLOSED 2026-12-06.** | — | The anchor is now fetched autonomously from UN Comtrade's keyless endpoint: official, free, and reproducible by anyone who pastes the URL. Nothing is typed by a human. The residual risks are *data* risks, not credibility risks, and they are disclosed: HS 1518 is a labelled proxy, the series is annual and ~1 year behind, and the live pool component is bounded to ±10% of the anchor |
| **4b** | **Comtrade rate-limits to ~1 req / 2s and answers 429.** Reading a 429 as "no data" silently skips a period that does have data — this already happened once and made us report 2024 as the latest year when 2025 was published. | wrong price on camera | ① `getJson` retries the **same** period on 429 instead of walking past it ② the two series are fetched sequentially, never in parallel ③ a 6-hour disk cache, because annual data behind a 2-second limiter plus an agent republishing on a loop is a 429 mid-demo |
| **5** | **Five days, zero code at start.** The video was the top risk in four consecutive prior handoffs. | everything | ① cut lines pre-set below ② video is never cut ③ commit small and often from the first spike — weak version-control history is a stated disqualification risk |
| **6** | **Securities framing.** Fractionalising a lot and selling interests for profit is, in most jurisdictions, a securities offering. | prize eligibility / public copy | ① testnet, agents only, no retail offer ② say so in the README rather than waiting to be asked |
| **7** | **HTS sharp edges** — `int64` allowance ceiling, association requirements, `0x167` call conventions. | schedule | ① `uint256(uint64(type(int64).max))` for allowances ② associate in the setup script ③ deploy through the JSON-RPC relay |
| **8** | **`forge script` is not atomic on Hedera** — two of three transactions landed once, producing `WRONG_NONCE`. | lost hours mid-week | one broadcast per script; check `cast nonce` and the mirror node before any `--resume` |

### Cut lines — set now, in advance

| Gate | If behind | What goes |
|---|---|---|
| **never** | — | broker decides + executes one action, README explains how → **Track A qualified** |
| **never** | — | one external payment in + one own input paid, HashScan links → **Track B qualified** |
| **never** | — | the permissionless refund path. It holds other people's money |
| **never** | — | video ≤5 min, and the freeze-then-submit block |
| Sun Dec 6 | behind | secondary market (SaucerSwap pool + broker quoting) goes |
| Mon Dec 7 | behind | settlement pot goes; units are perpetual, say so |
| Tue Dec 8 | behind | ERC-8004 + UCP discoverability go |
| Wed Dec 9 | behind | the page degrades to a single read-only table |

---

## Accounts and keys

| Role | Account | Note |
|---|---|---|
| Deployer / owner | `0.0.7899676` · ECDSA · 1,998.27 ℏ | also funding source. Reuse is fine: only one project is submitted, so there is no From-Scratch implication, and on testnet a shared history reads as a year of continuous work. It is **not** an agent's operating key, which is what the audit's "never leave ownership on the hot deployer EOA" is actually about |
| Funding reserve | `0.0.7898549` · ED25519 · 965.07 ℏ | **reserve only.** ED25519 can never satisfy `ecrecover`, so it can never be a registered party |
| Compromised | `0.0.7899672` · 147.78 ℏ + 1,224.25 of `0.0.5449` | **leaked key.** Signs exactly one transaction ever: the sweep. Then abandoned |
| Assessor agent | fresh ECDSA `0x8185…5356` | own account, own ledger |
| Broker agent | fresh ECDSA `0x4e48…e108` | own account, own ledger — the hero agent |
| Fallback buyer | fresh ECDSA `0x6ee8…05ce` | protects the video, never the qualification |

**Why the agents get fresh accounts even though wallet reuse is fine.** Track B requires
"a revenue and cost ledger covering the demo period, viewable on HashScan." An account
carrying a year of unrelated traffic makes that ledger unreadable to a judge who opens
HashScan — the demo period's revenue and cost have to be legible *as* the books. This is
a scoring argument, not a security one.

---

## Parking Lot

- On-chain computed assessment, volume-weighted from the tape with published inclusion rules.
- The forward primitive — commit to volume at a price, settlement gated on delivery evidence.
- Multi-contributor signed inputs: several agents sign reported trades, the assessment is a deterministic function of them.
- Adjacent feedstocks — tallow, choice white grease — same participants, same mechanic.
- Adaptive pricing: the broker raises its fee, cuts spending, or stops trading as its own balance moves.

---

## Open items requiring CAPS (cannot be resolved from code)

**Resolved 2026-12-06: UCOMMERCE is the only submission.** The sibling project's v2 is
not entered — this market fits the event's framing better. That closes the one
qualification-level unknown (whether a team may file two submissions), and it also means
sharing a wallet with earlier work carries no From-Scratch implication.

1. **Confirm the video limit** is ≤5 min for this event, not the 2–4 min auto-reject band
   from a previous hackathon. Low priority: building to ~3:30 is safe under either rule.
2. **Send the OTC enquiries** (≥3 traders/aggregators). See `docs/otc-enquiry.md`.
3. **Advertise the x402 endpoint** in Discord the moment it is live.
