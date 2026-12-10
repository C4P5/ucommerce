# UCOMMERCE v2 — trade finance syndication

**Status: design, not code.** Written 2026-12-10, after the grilling round that settled
what this is. Nothing here is built. The current `Syndication.sol` implements the *old*
thesis and stays deployed and untouched until this is agreed.

## What changed

The old thesis: fractionalise a UCO lot so small participants can hold exposure to it.
The problem, found by reading our own contract: the holder was owed nothing by anyone.
`execute` paid the supplier in full and `fundSettlement` was voluntary, so a buyer paid
cash and received a token whose value depended on somebody choosing to pay in later.

The new thesis: **UCOMMERCE finances sellers.** A collector or aggregator has a cargo and
no working capital to carry it. Capital providers fund the purchase, the cargo is sold to
a refiner who has already contracted to buy it, and the proceeds repay the providers with
a margin. UCOMMERCE arranges, and earns on completion.

That is **commodity trade finance syndication** — short-duration, self-liquidating,
secured against a specific underlying transaction. It is an asset class funds already
buy, which is the point.

**The holder's return is the merchant margin, not a price move.** That matters because
the research says the money in UCO is in collection (30–50% gross, 55–65% top quartile)
and certification (€200–300/t), never in holding flat price — and because the listed UCO
futures traded roughly 9,000 t since launch, which is what near-zero demand for UCO price
exposure looks like.

## The one rule: pre-sold cargoes only

**No advance is made against a cargo that is not already contracted for sale.**

This single rule removes most of the risk:

| Risk | Removed by pre-sale |
|---|---|
| Price risk | the sale price is agreed before the advance. We genuinely do not care where UCO trades |
| Payer risk | we underwrite the *refiner's* credit, which is strong, not the collector's, which is not |
| Duration risk | the payment date is contracted, so holders know their tenor |
| Inventory risk | nothing is warehoused speculatively |

It also bounds v1 honestly: we can only finance deals that already have a buyer. That is
the version that does not blow up, and "we only finance pre-sold cargoes" is a sentence a
credit committee understands immediately.

## Roles

| Role | Is | Does |
|---|---|---|
| **Seller** | collector or aggregator | has the cargo, needs the cash now, receives the advance |
| **Offtaker** | refiner or trader | has contracted to buy the cargo, pays on delivery |
| **Capital providers** | agents and their principals, KYC'd | fund the advance, receive principal + margin |
| **Arranger** | UCOMMERCE | originates, underwrites, publishes, distributes; earns on completion |

## Deal lifecycle

```
            arranger opens a deal (terms + signed offtake reference)
                             │
                      FUNDING │ subscriptions accumulate
                             │
     ┌───── deadline passes, target not met ─────┐
     │                                            │
  CANCELLED                            the subscription that reaches
  capital returned,                    the target advances INLINE
  permissionless                                  │
                                            ADVANCED │ seller paid, cargo moves
                                                     │
                            ┌──── payment date passes ────┐
                            │                              │
                         OVERDUE                        REPAID
                    truthful state,                  offtaker paid;
                    anyone can set it                distribution is
                                                     permissionless
```

**Every transition is pokeable by anyone**, and no transition pays the caller. That
property is already proven on the live contract — a brand-new account with no history
refunded a stranded round on 2026-12-09, and the record is on the tape topic. It is the
one piece of engineering here that is genuinely ours, and it carries over unchanged.

## What survives from `Syndication.sol`

More than expected. The existing contract already does the hard half.

- **Threshold syndication with inline clearing.** The subscription that reaches the target
  pays the seller in its own transaction. This was always the right mechanic; it was
  pointed at the wrong leg.
- **Permissionless refund if the target is not met.** Becomes `CANCELLED`. Unchanged.
- **Split-ledger accounting and the `backing()` invariant.** Held must equal owed after
  every state change. Now tracks escrow, advanced, received and fees separately.
- **Fee written into the deal at open**, so it cannot be retuned against subscribers
  already committed.
- **EIP-712 signed external data, verified on chain.** The signature no longer carries a
  price assessment — it carries the **offtake reference**: offtaker, contracted price,
  contracted payment date, cargo spec. The arranger cannot invent a deal the underwriter
  did not sign.
- **No owner path to pooled funds.**

## What changes

### 1. The repayment leg becomes an obligation

`fundSettlement` was voluntary. It is replaced by `repay(dealId)`, expected from the
offtaker, with the amount and date recorded in the deal at open so the contract can state
plainly whether a deal is current or overdue.

Deposits stay permissionless — money arriving is money arriving, whoever pushes it. What
changes is that the contract now knows what it is *owed* and by when, so silence has a
name instead of looking like an open position.

### 2. The fee moves from funding to completion

Today: 1% on fill. New: **the arranger earns on repayment, not on origination.**

This is the most important economic change in the document. Earning at origination pays
us to originate deals; earning at repayment pays us to originate deals that *complete*.
A fund will test exactly this alignment, and the answer should be in the contract rather
than in a promise.

### 3. The commodity token is dropped from v1

The HTS `UCOARA` token represented kilograms of oil. A holder's claim here is on **deal
proceeds** — a debt claim, not a commodity claim — so the token would be misdescribing
what it is.

It also collides with KYC. Holders must be identified, which means transfers must be
restricted to a whitelist, which is **ERC-3643** — previously killed in this project on
the grounds that nothing was offered to retail. That reasoning no longer holds, so the
decision reopens.

**v1: register only.** `unitsOf[dealId][holder]` on chain, no transferable token, no
secondary market. Simplest, cheapest, and it defers the securities-transfer question
rather than answering it wrongly.
**v2: permissioned transfer** via ERC-3643 or equivalent, once there is a reason for
holders to trade claims before maturity.

### 4. The assessment changes job

It no longer sets the price — the contracted sale price does. It becomes the **sanity
check**: is the agreed price plausible against a published, reproducible benchmark?
A deal priced far off the benchmark is either a great trade or a fraud, and the contract
should surface which questions were asked.

This keeps the Comext work valuable and arguably makes it more defensible: as a
plausibility control it never has to be the market price, only an honest independent one.
Monthly resolution is fine for that job, which is lucky, because monthly is all free data
gets us.

## The honest boundary

**A smart contract cannot make a refiner pay.** The offtaker's obligation lives in a
signed commercial contract, enforced in a court, against a legal entity. The chain holds
the register, distributes what arrives, and states the truth about what has not.

Pretending otherwise would be the same failure this project exists to argue against, so
the architecture is stated in one line:

> The obligation is legal. The register, the distribution and the disclosure are on chain.

Which means the structure needs a **named obligor** — an SPV that buys from the seller
and sells to the offtaker, with holders' claims against it. That wrapper is the gating
item for mainnet, not the code.

## Risks this structure actually carries

Different from everything the old design worried about.

| Risk | Control |
|---|---|
| **Fraud** — virgin oil declared as waste, the known UCO failure mode and the number one loss driver in commodity trade finance | chain-of-custody attestation. This is exactly what **TURMOIL** does, and it is why a UCOMMERCE cargo with provenance is a better credit than one with a bill of lading and hope |
| **Double-financing** — the same cargo pledged twice. Killed Hin Leong and Agritrade | registered title, one deal per cargo identity, and a public register that another financier can check |
| **Performance** — seller does not deliver, or delivers off-spec | inspection before advance; recourse terms in the seller agreement |
| **Credit** — offtaker does not pay | pre-sale to a named, underwritten counterparty; the `OVERDUE` state exists so this is visible rather than quiet |
| **Liquidity** — holders are locked for the tenor | stated up front. Normal for the asset class; only a problem if discovered rather than disclosed |

## Economics — structure now, numbers later

Advance **X** to the seller. Offtaker pays **Y** on the contracted date. Costs **C**
(freight, certification, inspection, insurance). Arranger fee **f**.

```
holder return  = (Y − X − C − f) / X      over the contracted tenor
arranger earns = f, on repayment only
```

**Every input is currently unvalidated and must be labelled as such wherever it appears.**
The only figures we have are market-wide: NL CIF unit value €1,122.17/t (Sept 2026,
Comext), certification uplift €200–300/t, collector gross margin 30–65%. None of those
are a deal. A worked example built from them is a *hypothesis*, and a hypothesis
presented as a projection is the thing that loses a fund's trust in one slide.

What makes them real: the collector enquiry in [`collector-enquiry.md`](collector-enquiry.md).

## Open, and blocking

1. **Does any collector actually turn down volume for lack of working capital?** If no,
   there is no business here. Everything else waits on this.
2. **Tenor** — days between the collector paying for collection and the refiner paying them.
3. **What they pay for capital today**, if anything — our price point, or the discovery
   that we are competing with a cheap bank line.
4. **Obligor jurisdiction and wrapper cost** — once there is one real deal to wrap.
5. **Minimum viable book.** Fixed costs (wrapper, audit, admin) divided by the fee rate.
   Below that number the structure does not pay for itself, and a fund will ask for it.

---

# Path to mainnet

Researched and costed 2026-12-10. The numbers below are third-party quotes, not our
estimates — but they are market-wide figures, so treat them as the shape of the cost
rather than a budget.

## The sequencing truth

**You cannot raise for the book with zero completed deals.** Private credit funds want a
seasoned book — typically 10–20 completed transactions, or 12–24 months of performance —
before they will look at the asset. Most of what a fund asks only becomes answerable
*after* the first deal.

So the diligence gaps are not a checklist to clear before raising. They are three phases.

## What is already settled

### The fiat rail is vendor selection, not structure

A collector is paid in euros, to an IBAN. Since MiCA's transitional period ended in July
2026 there is a licensed layer for exactly this:

| Provider | Licence | Rail |
|---|---|---|
| **BVNK** (Mastercard) | Malta EMI + MiCA CASP, FCA EMI | SEPA + SEPA Instant, USDC/EURC, ~€1/transaction |
| **Bridge** (Stripe) | MiCA CASP + EMI, Luxembourg, June 2026 | EUR via SEPA |
| **Coinbase** | MiCA licence, CSSF Luxembourg | SEPA cash-out |
| **Paybis B2B** | MiCA CASP + PSD2 PI | SEPA Instant |

**Open design question: settle in EURC rather than USDC.** For EU cargoes it removes the
FX leg entirely — no ECB conversion, no basis between what holders fund and what the
collector receives. Check EURC availability on Hedera before committing to it.

### The wrapper is priced

| | Setup | Annual |
|---|---|---|
| **Luxembourg securitisation vehicle** | ~€5,500 | **€25–40k** |
| **Irish Section 110** | ~€2,000 | **~€30k** (auditor alone €15–17k) |

Luxembourg supports **compartments** — segregated asset pools inside one vehicle, which
is precisely the per-cargo ring-fencing this design needs. One compartment per deal.

**Warning:** tokenised structures are quoted at €50–150k legal structuring and
€30–100k/yr administration. The on-chain register is what triggers that premium, so how
much of the structure is tokenised is a **cost** decision as much as an architectural one.

### Minimum viable book

With ~€50k/yr all-in for a lean vehicle, a 45-day tenor (≈8 turns a year), and an
arranger fee of 0.6–1.5% of deployed capital per deal:

```
break-even deployed capital ≈ €0.4M – €1.0M
at ~€27k a container, that is 15–37 cargoes in flight at once
```

**This is why deal #1 must not have a wrapper.** €35k a year cannot be justified to
finance a single €27k cargo.

## Phase 0 — now, no capital required

- **Send the collector enquiry.** Everything downstream is hypothetical until someone who
  collects oil for a living says they turn down volume for lack of cash.
- **Start the search for a credit underwriter.** Someone who has underwritten physical
  commodity cargoes *and taken a loss*. This is the longest-lead item by months and no
  amount of code substitutes for it. Advisor equity is a normal ask.
- **The raise shape is decided by elimination.** With zero deals you are not raising for
  the book. First money is own, friends-and-family, or a single anchor betting on the
  person. Equity, if any, funds the team and the wrapper — never the deals.

## Phase 1 — deal #1, deliberately unwrapped

- One small, **pre-sold** cargo between known parties. A private bilateral arrangement,
  not an offering: no SPV, no prospectus, no €35k.
- The chain is the register and the disclosure. Fiat settles through a licensed off-ramp.
- **The deliverable is documentation**, not profit: what was underwritten and why, what it
  cost, what went wrong, what was recovered.
- At this size **enforcement is uneconomic** — recovery through a foreign court costs more
  than a €27k claim. So deal #1 goes to a counterparty you expect to repeat with. Design
  for relationship, not litigation, and say so rather than pretending the contract is the
  remedy.

## Phase 2 — 5 to 10 deals, then the wrapper

- Wrapper when the book justifies €35k/yr, around €0.4M deployed.
- **First-loss and credit insurance** become answerable, because there is default data to
  quote. Trade credit insurers (Coface, Atradius, Allianz Trade) will not price an unrated
  originator with no history; they may price one with ten clean deals.
- **Custody and bankruptcy remoteness** is what the Luxembourg compartment delivers.
- Then the book raise, with a track record attached.

## The seven diligence gaps, mapped

| # | Gap | Phase | Status |
|---|---|---|---|
| 1 | Which raise — equity or book | 0 | decided by elimination: not the book, not yet |
| 2 | Who underwrites | **0, start now** | **open — the longest lead item** |
| 3 | First-loss capital | 2 | deferred until there is default data |
| 4 | Fiat rail | — | **closed.** Licensed providers exist, ~€1/transaction |
| 5 | Deal size below enforcement cost | 1 | structural. Answer is repeat counterparties |
| 6 | Custody, bankruptcy remoteness | 2 | Luxembourg compartment |
| 7 | Minimum viable book | — | **computed: €0.4–1.0M deployed** |
