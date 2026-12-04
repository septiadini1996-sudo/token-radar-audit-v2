# Token Radar: Every Term Kept or Dropped on Two Held-Out Tests — Noise Control Rejected, Net $/Hour Verdicts, 758 Ledger

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/septiadini1996-sudo/token-radar-audit-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/septiadini1996-sudo/token-radar-audit-v2/reward.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Every protocol in the sealed DefiLlama snapshot, accounted for and ranked — and in this edition no
model term is taken on faith.** The snapshot holds 758 protocols. 416 already record a token. 144 are
excluded by class: centralized-exchange products, liquid staking, bridges, restaked and wrapped
products — tokens of tokens, not launches. That leaves **198 pre-token protocols** to rank, and the
ledger is printed in the dossier so the accounting can be checked line by line.

## The term audit — this edition's one new layer

At build time, inside `main.ts`, every candidate term of both models faces **two held-out tests**:
leave-one-out over the fitting set, and an era walk-forward that fits on the older half of the fitting
set and tests on the newer half (split at the median listing age). Δ = the error without the term
minus the error with it. **A term is in the live model only if both Δs are positive**; otherwise it is
dropped and removed before the board is priced. The candidates are the terms the net edition carried,
the ones it tested and rejected, two it never carried — **chain diversity** and **TVL peer-percentile
within category** — and a **noise control**: a deterministic pseudo-random number per protocol, an
FNV-1a hash of a seeded slug string. The noise control is the audit's own control experiment: a gate
that keeps it keeps anything.

**Value model** (median |log₁₀ error|; fitting set: the 128 traded comps):

| Term | Stood as | Δ LOO | Δ era | Verdict |
| --- | --- | --- | --- | --- |
| β on log TVL | carried | +0.0541 | +0.0157 | KEEP |
| Category offsets | carried | −0.0493 | +0.0132 | DROP |
| Growth tilt (7d change) | candidate | −0.0442 | −0.0235 | DROP |
| Maturity tilt (log age) | candidate | −0.0088 | −0.3437 | DROP |
| Class penalty | candidate | −0.0448 | −0.0016 | DROP |
| Chain diversity (chain count) | candidate | −0.0321 | −0.0074 | DROP |
| TVL peer-percentile in category | candidate | −0.0163 | −0.0660 | DROP |
| Noise control (hash of slug) | candidate | −0.0190 | +0.0376 | DROP |

**Token-odds model** (Brier; fitting set: all 758 protocols):

| Term | Stood as | Δ LOO | Δ era | Verdict |
| --- | --- | --- | --- | --- |
| Log TVL | carried | +0.0002 | +0.0008 | KEEP |
| Log age | carried | +0.0137 | +0.0098 | KEEP |
| Chain count | carried | +0.0013 | +0.0009 | KEEP |
| 7d change | carried | +0.0013 | −0.0006 | DROP |
| Category token rate | carried | +0.0197 | +0.0221 | KEEP |
| Class penalty flag | carried | +0.0000 | −0.0001 | DROP |
| TVL peer-percentile in category | candidate | +0.0026 | +0.0040 | KEEP |
| Noise control (hash of slug) | candidate | −0.0005 | −0.0002 | DROP |

The gate bit in both directions. Category offsets — the net edition's headline term — genuinely help
the era walk-forward and genuinely cost leave-one-out, so they are **gone**, and with them every
category multiple: all 198 rows are now priced by the pooled line alone. The noise control even
improves the value era split (+0.0376) and is still rejected, because it fails leave-one-out. And one
candidate earned its place: TVL peer-percentile enters the odds model on both tests.

## The value model

The 416 that already trade are the evidence. The **128** of them with both a TVL and a market cap train
the model. After the audit, the live model is the pooled line alone:
log₁₀ market cap = **3.0247 + 0.5223 × log₁₀ TVL**. Graded honestly, out of sample:

- **Leave-one-out median |log₁₀ error| 0.5313** over all 128 refits — the net edition's model, offsets
  and all, scored 0.5806 on the same test.
- Era walk-forward (older 64 comps → newer 64): **0.6347**, against the pre-audit model's 0.6215 —
  printed, not hidden: the offsets the gate removed were bought with exactly this currency, and the
  gate's rule is both tests or neither.
- β on TVL does the heavy lifting (build-up LOO 0.5804 → 0.5313 on its own); every further term was
  measured against it and failed at least one held-out test.
- **All 198 board rows (100%)** are priced by the pooled line alone — no category multiple survives,
  so none is printed.

## The token-odds model

Ranking value is not the same as ever launching. A logistic regression over all **758** protocols —
after the audit: log TVL, age, chain count, the category's own token rate (re-fit inside every fold),
and TVL peer-percentile within category — grades at **leave-one-out Brier 0.2006** against the base
rate's 0.2483, a 19.2% improvement, and 0.2546 on the era walk-forward (the pre-audit term set at
the same age offset: 0.2019 and 0.2593). The 7-day change is out — it helps leave-one-out and hurts the era split — and the class
penalty flag is out with it: measured against the audited model it earns nothing on either test. Each
board row's odds are this model, fit on the whole universe, read off its own record.

## The one change in this edition — the age offset, C = 90

The odds model reads a protocol's age as **ln(age + C)**. The net edition and the first audited
edition shipped C = 1 (that is, log1p). This edition ships **C = 90** — and nothing else is changed:
same terms, same audit, same value model, same verdict lines, same farm plans, same ledger.

The move was graded before it was adopted, against the audited model itself — its live term set
(log TVL, log age, chain count, category token rate, TVL peer-percentile), its own fitting code —
on three held-out tests:

| Age offset C | LOO Brier | 5×10-fold Brier | Era walk-forward Brier |
| --- | --- | --- | --- |
| 1 (as shipped) | 0.2041 | 0.2046 | 0.2600 |
| 30 | 0.2021 | 0.2025 | 0.2581 |
| **90** | **0.2006** | **0.2011** | **0.2546** |

C = 90 improves all three, monotonically through 30, and every one of the five 10-fold seeds
improves with it; LOO accuracy rises with it (0.6768 → 0.6834). So the offset moved, and then the
whole build re-ran on the moved feature: the term audit returns **the same live term sets** in both
layers (the age term's own deltas grow, +0.0137 / +0.0098 — it is a better feature now, not a
different model), the printed scores above are the audited model's own at the new offset, and the
audit's "before" scores move too (0.2019 / 0.2593) because the pre-audit term set reads the same age
feature — the same single change seen from the other side. One board row's verdict moves with its
odds (Skip → Thin); no row's price changes, because the value model is untouched.

## The verdicts — priced net, from the plan

Unchanged from the net edition: each verdict is computed from the row's own farm plan, never from the
implied value alone.

- **Expected** = token odds × **0.001%** of implied value — the share of a launch one small plan is
  priced against, printed as a parameter, the same for every row.
- **Gas** is priced by the plan chain's class: **Ethereum dearest** (fund $6, weekly action $12, $4 a
  week, claim $3), **Solana cheapest** ($1 / $2 / $1 / $1), every other chain on the standard schedule
  ($3 / $6–$8 / $2 / $1). The plan's five steps print their own gas, minutes and capital.
- **Fees** = a **0.5% round-trip fee** on the plan's capital ($50–$250 by TVL tier).
- **Net per hour** = (expected − gas − fees) over the plan's active minutes — setup, weekly actions
  and reviews, and the claim.

**Farm ≥ $25/h, Thin ≥ $5/h, else Skip.** Priced by the audited models, the result is
**Farm 25 · Thin 55 · Skip 118**. The verdicts still do not repeat the value ranking: 25 of the 50
highest-valued rows are not Farm — their odds or their chain's gas eat the plan — while the
lowest-ranked Farm row sits at rank #45 (Loopscale Lending, 72.3% token odds) and Farms at $33.76/h on
$50 of capital. Every row's detail view prints the whole computation: odds, gross, gas, fees, active
minutes, net.

## The dossier

Frame 1 carries four strips before the board: the **ledger** (758 = 198 + 416 + 144, with every
excluded class counted), the **integrity strip** (the entry rebuilds board and dossier twice
in-process from the sealed snapshot and prints their sha256 checksums — byte-identical, or the build
fails), the **audit strip** (the kept terms and the before → after scores of both models, and the
noise control's two rejections), and the **evidence strip** (β 0.5223, LOO 0.5313, Brier 0.2006, the
verdict counts). Behind the board: a detail view per protocol with the value decomposition term by
term and the verdict arithmetic line by line, the full audit tables, the two build-up tables, the
ledger frame, and the audited model printed against the market on the 24 largest traded comps —
errors included. The audit table also stands in the dossier's text as `audit.md`, written by the
build itself.

## Run it

```bash
node main.ts --input <path-to-snapshot.json>
```

Node 22, no dependencies, no network. It writes `board.json`, `data.js`, the dashboard (with
`audit.md`) and the screenshots to the output directory (`MAKEFUN_OUTPUT_DIR` or `./out`), and refuses
to print a board that fails its own gate.
