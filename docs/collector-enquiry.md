# The collector enquiry

The thesis changed on 2026-12-10: UCOMMERCE finances **sellers**, not buyers. That moves
the audience from brokers to **collectors and aggregators**, and makes one question
load-bearing above all others.

> **Does any collector actually turn down volume because they cannot fund the purchase?**

A yes means there is a business. A no means there is not, and everything in
[`trade-finance-spec.md`](trade-finance-spec.md) is a well-built answer to a question
nobody asked. Nothing downstream — wrapper, jurisdiction, contract work, fund
conversation — is worth starting until someone who collects oil for a living answers it.

[`otc-enquiry.md`](otc-enquiry.md) is **not** superseded; it asks good questions for the
old thesis and its question 1 still matters. It is just no longer the critical path.

**Three rules.**

1. **Be honest about what you are** — a builder researching how the trade is financed.
   Not a buyer, not a lender.
2. **Do not offer finance.** Ask how it works today; do not propose providing it.
   Offering credit is regulated activity in most places and this is a research email.
3. **Ask permission to quote anonymously.** A line you may publish is worth far more
   than one you may not.

---

## Who to contact, in priority order

Target **mid-size independent collectors and aggregators**. Vertically integrated majors
— Neste, Darling — bought their collection networks precisely because they had the
balance sheet; they have no capital gap and nothing to tell us.

| # | Who | Why them |
|---|---|---|
| 1 | **Olleco** (UK) | Collector/processor: 3 UCO processing sites, 14 depots. Squarely the profile — big enough to have the problem, independent enough to feel it. `enquiries@olleco.co.uk` (verified 2026-12-06, re-check before sending) |
| 2 | **Argent Energy** (UK) | Collects *and* refines, so they see both the payment they make and the one they receive. `info@argentenergy.com` (same caveat) |
| 3 | **A Spanish aggregator** | Spain prices **€1,954/t** against the Netherlands' €1,122/t under the same CN8 code, Sept 2026. Whatever moves through Spain is not what moves through Rotterdam, and the person who knows why is worth finding |
| 4 | **Tagaddod** | Collection and aggregation outside the EU, where the capital gap is likely widest. tagaddod.com |
| 5 | **Greenea** | A broker, so not the target — but they sit between collectors and refiners all day and can refer. Already on the old list |

Find addresses on each company's own contact page before sending; snippets go stale. A
LinkedIn message to a named operations or finance person will outperform a generic inbox.

---

## The three questions, and why these three

1. **Do you ever turn down volume because the cash is not there?** The entire demand
   hypothesis, in one sentence. Everything else is detail.
2. **How long between paying for collection and being paid by the refiner?** That is the
   tenor. It sizes the book, sets the holder's lock-up, and decides whether this is a
   30-day or a 90-day product.
3. **What does working capital cost you today — bank line, factoring, or nothing?** The
   price point. "Nothing, we self-fund" is a different business from "factoring at 14%",
   and the second one means we are competing, not filling a void.

A fourth, only if the conversation is going well: *what would make a cargo easier to
finance* — because the answer is usually paperwork, and paperwork is what provenance
attestation produces.

---

## Ready to send

*Written for: people who collect and move used cooking oil for a living and have no
reason to care about blockchains. No jargon, no pitch, no mention of the technology.*

> **Subject:** Research question on working capital in UCO collection — not a sales email
>
> Hello,
>
> I'm a developer in Montevideo researching how the used cooking oil trade is financed —
> specifically the gap between paying for collection and getting paid by the buyer. I'm
> not selling anything and I'm not offering finance; I'm trying to understand whether the
> gap is a real constraint or something the trade absorbs comfortably.
>
> Three short questions, if you have a minute:
>
> 1. Do you ever turn down volume, or collect less than you could, because the cash to
>    buy it isn't available at that moment?
> 2. Roughly how long is it between paying for a collection and being paid by the refiner
>    or trader who takes it?
> 3. Is working capital something you pay for today — a bank facility, invoice factoring —
>    or is it self-funded?
>
> One-line answers would be genuinely useful. If you're willing, I'd like to cite your
> answer **anonymously** ("a European UCO collector, December 2026") in an open write-up,
> and I'll happily send you what comes of it.
>
> Thank you for your time,
> CAPS — Montevideo, Uruguay

---

## When a reply arrives

1. Capture it verbatim in this file, dated, respondent anonymised.
2. **If the answer is no** — nobody turns down volume, capital is not a constraint —
   write that down first and loudest, in the spec and in the README. A project that
   publishes the finding that complicates its own thesis is more credible than one that
   does not, and it is cheaper to learn it from an email than from a wrapper.
3. If yes: the tenor and the cost of capital go straight into the economics in
   [`trade-finance-spec.md`](trade-finance-spec.md), replacing placeholders — and every
   figure still unvalidated stays labelled as a hypothesis until it isn't.
