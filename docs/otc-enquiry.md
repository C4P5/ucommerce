# The OTC enquiry

Validation has scored 1/5 in three consecutive scorecards on the sibling project and has
never been touched. It is 15% of the grade. One reply from a real trader moves it to 3/5,
costs no code, and has mail latency — so it goes out before anything else today.

**Two rules.** Be honest about what you are: a builder prototyping an on-chain UCO
market, not a buyer with a mandate. Posing as a buyer to extract a quote wastes a real
trader's time, and it would be an odd way to run a project whose entire thesis is that
claims should be checkable. And **ask permission to quote anonymously** — a line you are
allowed to publish is worth far more than one you aren't.

---

## Who to contact, in priority order

| # | Who | Why them | Reach |
|---|---|---|---|
| 1 | **Greenea** | A *broker* — literally the counterparty role UCOMMERCE models. They publish public market outlooks, so they already talk to outsiders, and the "paper market 5–10× the physical one" figure in our pitch is theirs. Highest chance of a substantive reply. | `contact@greenea.com` · greenea.com/en/contact-us · also `greenea.asia` for the China/FOB side |
| 2 | **Turco & Co** | Pure UCO trading, small enough that an email reaches a person rather than a form. | turcoandco.com |
| 3 | **Olleco** | UK collector/processor — 3 UCO processing sites, 14 depots. The *supply* side, so they can answer the small-clip question from the other direction. | `enquiries@olleco.co.uk` |
| 4 | **Argent Energy** | Integrated: collects UCO and produces biodiesel from it. Sees both ends of the price. | `info@argentenergy.com` |

Also worth a look as a lead list: `sustainablecommodities.eu/markets/who-buys-used-cooking-oil-in-europe`.

Contact details above came from each company's own contact page via search on 2026-12-06
— **confirm on the site before sending**, snippets go stale. A LinkedIn message to a named
broker at Greenea will likely outperform the generic inbox, and you have the profile for it.

---

## The three questions, and why these three

Ask exactly these. They are short, answerable from experience, and each one tests
something the design currently *assumes*.

1. **Does anything below barge size trade at all?** Our entire thesis is "the clip is too
   big for the participants." If a trader says nothing under 300 mt moves, that is either
   the gap we are filling or a reason the gap exists — **and both answers are worth
   having.** This is the most valuable question on the list.
2. **What does a 25 mt FOB ARA clip price at relative to the published assessment** —
   premium, discount, or not quotable at that size? Tests whether our price basis is
   usable at our unit size.
3. **How is the assessment used in an actual physical contract** — a fixed price agreed on
   the day, or formula-priced off the assessment on a later pricing date? This determines
   whether a *signed, timestamped* assessment is genuinely the right primitive or whether
   real contracts reference a pricing window instead.

---

## Ready to send

*Written for: UCO brokers and collectors — people who price this physically every week
and have no reason to care about blockchains. Hence no jargon, no pitch, and an explicit
"no sales interest."*

> **Subject:** Quick question on small-lot UCO pricing — research, not a purchase
>
> Hello,
>
> I'm a developer in Montevideo building an open-source prototype that models how UCO is
> priced and traded. I'm not buying or selling anything and I have nothing to sell you —
> I'm trying to make sure the model reflects how the market actually works rather than how
> it looks from the outside.
>
> Three short questions, if you have a minute:
>
> 1. Does anything meaningfully below barge size trade — a 25-tonne clip, or a single
>    tonne — or is the practical floor a 300–1,500 mt parcel?
> 2. If a 25-tonne lot were quoted FOB ARA, would it price at a premium or a discount to
>    the published assessment — or is it simply not quotable at that size?
> 3. In a real physical contract, is the price fixed on the day, or formula-priced off the
>    assessment on a later pricing date?
>
> Even one-line answers would be genuinely useful. If you're willing, I'd like to cite
> your answer **anonymously** ("a European UCO broker, December 2026") in the project
> write-up — and I'll happily send you what I build.
>
> Thank you for your time,
> CAPS — Montevideo, Uruguay

---

## When a reply arrives

1. Capture the raw answer verbatim in this file, dated, with the respondent anonymised.
2. If it concerns price, the assessor agent publishes it as a **signed assessment input**
   with its source hash — which is the thing Argus cannot do: show you the inputs.
3. Quote it in the README under validation. One sentence from a working broker outweighs
   any amount of our own modelling.
4. **If the answer contradicts the design** — e.g. "nothing under 300 mt ever trades, and
   here's why" — that goes in the README too, as a named limitation. A project that
   publishes the finding that complicates its own thesis is more credible than one that
   doesn't, and the sibling project's audit is the precedent for that being a strength.

## Already in hand and never written down

- A Montevideo parrillada confirmed it is **charged** for Monday collection — primary-source
  corroboration that free removal is itself the payment at the generator end.
- A mentor review exists (Edgar Navarro).

Both are real validation evidence sitting uncaptured. Write them up here with dates.
