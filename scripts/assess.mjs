// Print the current assessment, with the URLs that reproduce it.
//
// This is the assessor agent's output in human-readable form. The agent itself
// signs this and publishes it to HCS; this script exists so the number can be
// checked by hand, by us or by anyone grading the project.

import {buildAssessment, METHOD} from "../src/agent/assessment.mjs";
import {readFileSync} from "node:fs";

const env = (() => {
    try {
        const t = readFileSync(new URL("../.env", import.meta.url), "utf8");
        return (k) => (t.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [, ""])[1].trim();
    } catch {
        return () => "";
    }
})();

const usd = (micros) => `$${(micros / 1e6).toFixed(2)}/t`;

const a = await buildAssessment({
    mirror: env("MIRROR") || "https://testnet.mirrornode.hedera.com",
    pair: env("UCO_PAIR") || null,
    ucoFirst: env("UCO_PAIR_UCO_FIRST") === "true"
});

const {anchor, corroboration, live} = a.inputs;

console.log(`
UCO assessment — basis ${METHOD.basis}, methodology v${METHOD.version}

  anchor          ${usd(anchor.unitValueMicros).padEnd(13)} ${anchor.label} (${anchor.period})
  corroboration   ${usd(corroboration.unitValueMicros).padEnd(13)} ${corroboration.label} (${corroboration.period})
  live venue      ${live ? `${usd(live.unitValueMicros).padEnd(13)} ${live.label}` : "none — pool not created yet (disclosed, not defaulted)"}

  ASSESSMENT      ${usd(a.pricePerTonne)}   ${a.pricePerTonne} micros, 6dp
  observedAt      ${a.observedAt}
  sourceHash      ${a.sourceHash}

  Methodology: the anchor is the published official unit value. The live venue
  mid pulls it by ${METHOD.liveWeight}, bounded to ±${METHOD.maxDriftFromAnchor * 100}% of the anchor — so
  manipulating a thin pool buys at most ${METHOD.maxDriftFromAnchor * 100}%, visibly, on chain. If the two
  official series disagree by more than ${METHOD.corroborationBand[1]}x, nothing is published at all.

  Reproduce this number yourself:
    ${anchor.url}
    ${corroboration.url}
`);

const unit = Math.round((a.pricePerTonne * 10) / 1000); // 10 kg unit
console.log(
    `  One-tonne round: 100 units x 10 kg at $${(unit / 1e6).toFixed(2)}/unit ` +
        `= $${((unit * 100) / 1e6).toFixed(2)}/round, 1% fee = $${((unit * 100) / 1e6 / 100).toFixed(2)}\n`
);
