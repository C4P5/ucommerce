// Live state, read straight from the Hedera mirror node.
//
// No wallet, no backend, no API key and no proxy: the mirror node answers both
// account reads and read-only contract calls with `access-control-allow-origin: *`,
// so a static page can be the real thing rather than a screenshot of it.
//
// Contract returns are hand-decoded. Every field of the offer struct is a static
// type, so it comes back as ten consecutive 32-byte words — which is cheaper to
// read than shipping an ABI library to do the same job.

const MIRROR = "https://testnet.mirrornode.hedera.com";
const SYNDICATION = "0xB084C8e90031DcEe5E9Cea7cE30f274648110d6d";
const TOPIC_ASSESSMENT = "0.0.11759420";
const SETTLEMENT_DP = 6;

const SEL = {
  offerCount: "0x1115c24d",
  offer: "0x761610fc",
  unitPrice: "0xe5c242f0",
  backing: "0xc9503fe2",
  totalEscrow: "0xa3d89844",
  feesAccrued: "0x94db0595",
  outstandingKg: "0x7505df05",
  escrowOf: "0x2d2a8d9c"
};
const STATES = ["None", "Open", "Executed", "Missed"];

const $ = (f) => document.querySelector(`[data-f="${f}"]`);
const word = (hex, i) => BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64));
const pad = (n) => BigInt(n).toString(16).padStart(64, "0");

const money = (micros, dp = 2) =>
  (Number(micros) / 10 ** SETTLEMENT_DP).toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp
  });

async function ethCall(data) {
  const res = await fetch(`${MIRROR}/api/v1/contracts/call`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({to: SYNDICATION, data})
  });
  if (!res.ok) throw new Error(`mirror node ${res.status}`);
  const {result} = await res.json();
  if (!result) throw new Error("empty result");
  return result;
}

/** Write a value, and mark it if it actually changed. The mark is the page's
 *  only authored motion, so it has to mean something: the market moved. */
function put(field, value) {
  const el = $(field);
  if (!el) return;
  const next = String(value);
  if (el.textContent === next) return;
  const first = el.dataset.seeded !== "1";
  el.textContent = next;
  el.dataset.seeded = "1";
  if (!first) {
    el.classList.remove("moved");
    void el.offsetWidth; // restart the animation rather than queue it
    el.classList.add("moved");
  }
}

function countdown(deadlineSec) {
  const left = Number(deadlineSec) - Math.floor(Date.now() / 1000);
  if (left <= 0) return "closed";
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function decodeOffer(hex) {
  return {
    supplier: "0x" + hex.slice(2 + 24, 2 + 64),
    pricePerTonne: word(hex, 1),
    tonnes: Number(word(hex, 2)),
    unitKg: Number(word(hex, 3)),
    unitsTotal: Number(word(hex, 4)),
    unitsSold: Number(word(hex, 5)),
    feeBps: Number(word(hex, 6)),
    deadline: word(hex, 7),
    state: Number(word(hex, 8))
  };
}

async function readOffers() {
  const count = Number(word(await ethCall(SEL.offerCount), 0));
  const ids = [];
  for (let i = count - 1; i >= 0 && ids.length < 12; i--) ids.push(i);

  // Newest first, all at once. Walking these in series meant a visitor sat
  // looking at em-dashes while a dozen round trips queued up behind each other.
  return Promise.all(
    ids.map(async (i) => {
      const [raw, price] = await Promise.all([
        ethCall(SEL.offer + pad(i)),
        ethCall(SEL.unitPrice + pad(i))
      ]);
      const o = decodeOffer(raw);
      o.id = i;
      o.unitPrice = word(price, 0);
      o.roundTotal = o.unitPrice * BigInt(o.unitsTotal);
      o.fee = (o.roundTotal * BigInt(o.feeBps)) / 10000n;
      return o;
    })
  );
}

/** A round whose deadline has passed is still `Open` on chain until someone
 *  pokes it — nothing is automatic, including the state change. For those
 *  hours the old page showed an OPEN chip and a live buy button over a
 *  `subscribe` that reverts with PastDeadline(). Offering an action that
 *  cannot succeed is the exact failure this market argues against, so the
 *  expired window gets its own state, and its own action: the permissionless
 *  refund, which at that moment is the thing anyone can actually do. */
function renderTicket(o, escrowMicros) {
  if (!o) {
    $("state").textContent = "No round open";
    $("state").className = "state state--executed";
    $("gaugeFill").style.setProperty("--fill", "0%");
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  const expired = o.state === 1 && Number(o.deadline) <= now;
  const owing = escrowMicros > 0n;

  put("series", "UCOARA");
  put("offerId", o.id);
  put("tonnes", o.tonnes);
  put("unitKg", o.unitKg);
  put("price", money(o.pricePerTonne));
  put("unitPrice", money(o.unitPrice, 3));
  put("roundTotal", money(o.roundTotal));
  put("fee", (o.feeBps / 100).toFixed(2));
  put("sold", o.unitsSold);
  put("total", o.unitsTotal);
  put("left", o.unitsTotal - o.unitsSold);

  if (expired) {
    put("closesLabel", "deadline");
    put("closes", "passed, unfilled");
  } else if (o.state === 1) {
    put("closesLabel", "closes in");
    put("closes", countdown(o.deadline));
  } else {
    put("closesLabel", "round");
    put("closes", o.state === 2 ? "cleared" : "missed");
  }

  const pct = (o.unitsSold / o.unitsTotal) * 100;
  $("gaugeFill").style.setProperty("--fill", `${pct}%`);
  $("gaugeLabel").setAttribute(
    "aria-label",
    `${o.unitsSold} of ${o.unitsTotal} units sold`
  );

  const state = $("state");
  state.textContent = expired ? "Expired" : STATES[o.state];
  state.className =
    "state " +
    (expired
      ? "state--expired"
      : o.state === 1
        ? "state--open"
        : o.state === 2
          ? "state--executed"
          : "state--missed");

  const code = document.querySelector("[data-copy]");
  const btn = document.querySelector("[data-copy-btn]");
  const lead = document.querySelector(".act__lead");

  // Refundable means: money is still escrowed on a round that can no longer
  // fill. Only then is the refund a call that succeeds, so only then is it
  // offered. A MISSED round already paid back has nothing to refund and the
  // call would revert with NothingToRefund.
  if ((expired || o.state === 3) && owing) {
    if (lead)
      lead.textContent =
        "The deadline passed with the round unfilled. Nobody has to act — but anyone can, and the contract pays every subscriber back in full.";
    if (code) {
      code.textContent = `node scripts/refund.mjs ${o.id}`;
      code.closest(".cmd").hidden = false;
    }
    if (btn) btn.disabled = false;
  } else if (o.state === 1) {
    if (code) {
      code.textContent = `node scripts/subscribe.mjs ${o.id} 1`;
      code.closest(".cmd").hidden = false;
    }
    if (btn) btn.disabled = false;
  } else {
    // Nothing can be done to a round that is over, so the control goes away
    // rather than sitting there greyed out above a command that reverts.
    if (code) code.closest(".cmd").hidden = true;
    if (btn) btn.disabled = true;
    if (lead)
      lead.textContent =
        o.state === 2
          ? "This round cleared. The next one opens against a fresh assessment."
          : "This round missed its deadline and every subscriber was refunded in full. The next one opens against a fresh assessment.";
  }
}

function renderRounds(offers) {
  const tb = $("rounds");
  if (!offers.length) {
    tb.innerHTML = `<tr class="sheet__empty"><td colspan="6">No rounds opened yet.</td></tr>`;
    return;
  }
  tb.innerHTML = offers
    .map(
      (o) => `<tr>
        <td class="r num">${o.id}</td>
        <td>${STATES[o.state]}</td>
        <td class="r num">$${money(o.pricePerTonne)}</td>
        <td class="r num">${o.unitsSold}/${o.unitsTotal}</td>
        <td class="r num">$${money(o.roundTotal)}</td>
        <td class="r num">${o.state === 2 ? "$" + money(o.fee) : "—"}</td>
      </tr>`
    )
    .join("");
}

async function readBooks() {
  const [b, escrow, fees, kg] = await Promise.all([
    ethCall(SEL.backing),
    ethCall(SEL.totalEscrow),
    ethCall(SEL.feesAccrued),
    ethCall(SEL.outstandingKg)
  ]);
  const held = word(b, 0);
  const owed = word(b, 1);
  put("held", money(held));
  put("owed", money(owed));
  put("escrow", money(word(escrow, 0)));
  put("fees", money(word(fees, 0)));
  put("outstanding", word(kg, 0).toString());
  put("backs", held === owed ? "Balanced — held equals owed" : "MISMATCH");
}

/** HCS splits anything over 1024 bytes and the mirror node returns each chunk
 *  as its own message. A reader that parses the first chunk dies at byte 1024,
 *  so group by the transaction that started them and reassemble. */
async function readAssessment() {
  const res = await fetch(
    `${MIRROR}/api/v1/topics/${TOPIC_ASSESSMENT}/messages?limit=25&order=desc`
  );
  if (!res.ok) return;
  const {messages} = await res.json();

  const groups = new Map();
  for (const m of messages) {
    const k = m.chunk_info?.initial_transaction_id
      ? `${m.chunk_info.initial_transaction_id.account_id}-${m.chunk_info.initial_transaction_id.transaction_valid_start}`
      : m.consensus_timestamp;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }

  for (const chunks of [...groups.values()].reverse()) {
    const total = chunks[0].chunk_info?.total ?? 1;
    if (chunks.length !== total) continue;
    chunks.sort((a, b) => (a.chunk_info?.number ?? 1) - (b.chunk_info?.number ?? 1));
    let body;
    try {
      body = JSON.parse(chunks.map((c) => atob(c.message)).join(""));
    } catch {
      continue;
    }

    const i = body.inputs ?? {};
    if (i.anchor) {
      put("anchorPeriod", i.anchor.period);
      put("anchorValue", money(i.anchor.unitValueMicros));
      $("anchorUrl").href = i.anchor.url;
    }
    if (i.corroboration) {
      put("corrobPeriod", i.corroboration.period);
      put("corrobValue", money(i.corroboration.unitValueMicros));
      $("corrobUrl").href = i.corroboration.url;
    }
    put("liveValue", i.live ? "$" + money(i.live.unitValueMicros) : "no pool yet");
    put("publishedValue", money(body.pricePerTonneMicros));
    put(
      "publishedAt",
      new Date(Number(body.observedAt) * 1000).toISOString().slice(0, 10)
    );
    put("sourceHash", body.sourceHash ?? "—");
    put("signer", body.signer ?? "—");
    // Say the chunking out loud: a 1,911-byte assessment is two HCS messages.
    const seqs = chunks.map((c) => c.sequence_number);
    put(
      "seq",
      seqs.length > 1
        ? `messages ${seqs[0]}–${seqs[seqs.length - 1]}, reassembled from ${seqs.length} chunks`
        : `message ${seqs[0]}`
    );
    return;
  }
}

async function tick() {
  const status = $("status");
  try {
    // Three independent reads. Nothing here depends on anything else here.
    const [offers] = await Promise.all([readOffers(), readBooks(), readAssessment()]);
    const shown = offers.find((o) => o.state === 1) ?? offers[0];
    // The ticket needs to know whether money is still owed on this round, which
    // is what separates "refundable" from "already paid back".
    const escrow = shown ? word(await ethCall(SEL.escrowOf + pad(shown.id)), 0) : 0n;
    renderTicket(shown, escrow);
    renderRounds(offers);
    status.textContent = `Read from the Hedera mirror node at ${new Date().toLocaleTimeString("en-GB")}. No key, no account, no backend — check it yourself.`;
  } catch (e) {
    status.textContent = `Could not reach the mirror node (${e.message}). The figures above are the last good read; reload to retry.`;
  }
}

// Copy: a working control, with a state that says what happened.
document.querySelector("[data-copy-btn]")?.addEventListener("click", async (ev) => {
  const btn = ev.currentTarget;
  const label = btn.querySelector("span");
  try {
    await navigator.clipboard.writeText(document.querySelector("[data-copy]").textContent);
    btn.dataset.done = "1";
    label.textContent = "Copied";
  } catch {
    label.textContent = "Select it";
  }
  setTimeout(() => {
    delete btn.dataset.done;
    label.textContent = "Copy";
  }, 1800);
});

tick();
// 20s covers both the chain state and the countdown, which only resolves to
// days-and-hours anyway.
setInterval(tick, 20000);
