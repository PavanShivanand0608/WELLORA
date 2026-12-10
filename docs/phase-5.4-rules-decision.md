# Phase 5.4 — R1–R5 Rule Decisions

**Status: Draft for review. No rule engine or database schema change is authorized by this document.** The values below are proposals to make the rules testable; they are not active application behavior.

## What the project currently specifies

`instruction.md` defines the five rule conditions and the confidence formula. `docs/phase-5.4-data-contract.md` proposes account-timezone ISO weeks, a four-hour elapsed pre-event window, per-record regular-meal baselines, PostgreSQL-only structured history during transition, and a sugar-to-carbohydrate measure for R5. The contract explicitly says its baseline calculation still requires approval and that minimum evidence counts for R1, R2, and R5 are unspecified.

The local `wellora` database currently has migrations 001–006 applied. Generated-pattern provenance/evidence changes are not present in the current schema. This proposal does not add those fields or run migrations.

## Rule-by-rule decision table

| Rule | Literal condition in `instruction.md` | Already specified | Unresolved decision | Proposed definition for approval |
|---|---|---|---|---|
| R1 | Pre-window protein is **more than 25% below** the weekly regular-meal baseline; described as low protein before cravings. | Strict relative threshold: pre-window measure `< 0.75 × baseline`. | Whether only `CRAVING` events qualify (the description implies this, the condition does not say so); statistic for multiple meals in a window; baseline statistic; minimum baseline/window coverage; weekly support needed before showing a pattern. | For each `CRAVING` event, take the arithmetic mean of quantity-adjusted protein totals for recorded PostgreSQL meal rows in `[event−4h,event)`. Compare with the arithmetic mean per `REGULAR` meal row in that event’s local ISO week. Fire only when the pre-window mean is strictly below 75% of a positive, sufficiently supported baseline. |
| R2 | Pre-window fibre is **more than 25% below** the weekly regular-meal baseline; described as low fibre before hunger. | Strict relative threshold: pre-window measure `< 0.75 × baseline`. | Whether “hunger” means canonical `HUNGRY` only; whether `CRAVING` qualifies; same window/baseline aggregation and evidence requirements as R1; how incomplete fibre snapshots affect coverage. | Same statistic and baseline as R1, evaluated only for canonical `HUNGRY` events. Missing fibre is excluded and reduces coverage; it is never treated as zero. |
| R3 | Gap since last meal is **more than 5 hours** before unplanned eating. | Strict threshold: exactly 5 hours does not fire; a longer gap does. | Whether “last meal” includes prior unplanned events as well as regular meals; whether historical MongoDB legacy meals count; week-boundary treatment; whether one occurrence is a weekly pattern or only an event observation. | Measure elapsed time between the current unplanned event and the latest preceding canonical PostgreSQL `meal_logs` event of either log type. Exclude the current event. Do not infer a gap if no prior structured event exists. Keep the gap calculation in instants, not local wall-clock time. Historical MongoDB meals remain excluded. |
| R4 | Unplanned event at **22:00 or later**, **3 or more times per week**. | Local-time cutoff is inclusive at 22:00; weekly count threshold is 3. | “Week” and timezone are not stated in the rule itself; duplicate-event counting; whether the result is a weekly pattern vs per-event label. | Count unique PostgreSQL unplanned event public IDs in the account’s ISO Monday-to-Monday week, using the saved IANA timezone. A single event counts once. Fire at count ≥3. |
| R5 | Refined-carbohydrate **or** sugar share in the pre-window is above baseline; described as sugar then craving. | No numeric comparison threshold is given. | No refined-carbohydrate field/source is present in the current nutrition contract; “share” numerator/denominator and aggregation are undefined; “above” could mean any positive difference or a material increase; cue eligibility and minimum sample support are unspecified. | Do not infer refined carbohydrate. For `CRAVING` events only, compare the pre-window carbohydrate-weighted `sugar_g / carbs_g` share with the mean share among quantity-adjusted `REGULAR` meals in the same local ISO week. Proposed materiality threshold: pre-window share **> 1.25 ×** weekly baseline share. Do not evaluate when carbohydrates are zero/unknown or baseline share is zero/unknown. |

## Shared proposed evaluation contract

1. **Population and ownership:** Use one canonical PostgreSQL `meal_logs` row per structured meal event. The MongoDB hybrid supplement is not another event. Exclude historical MongoDB legacy meals until a separately approved, reliable link exists. Apply the authenticated user and saved account timezone; never accept a client-supplied user ID.
2. **Week:** ISO Monday 00:00 inclusive through following Monday 00:00 exclusive in the saved IANA timezone. Convert each boundary to an instant using the timezone database; weeks crossing daylight-saving transitions may be 167 or 169 hours.
3. **Pre-event window:** `[t − 4 elapsed hours, t)`, using instants; exclude the triggering event. This follows the proposed contract’s default of four hours. Approval is still needed on whether four hours is fixed or configurable.
4. **Nutrition:** Use saved quantity-adjusted nutrition snapshots, never recompute from subsequently edited catalog rows. `NULL` means unknown and is excluded; zero remains a recorded zero. R1/R2 need a positive baseline. No nutrition values are estimated.
5. **Baseline:** Proposed per-record mean of `REGULAR` meal totals in the same local ISO week. R1/R2 use protein/fibre totals respectively. R5 uses per-meal sugar share. The contract explicitly marks per-record semantics as proposed, not approved.
6. **Cue eligibility:** Proposed R1 and R5 only for canonical `CRAVING`, R2 only for canonical `HUNGRY`, R3 for any unplanned event, R4 for any unplanned event. This follows the descriptive pattern names; the original fire conditions do not explicitly define cue gates. The SQL value `JUST_BECAUSE` must not be interpreted as a specific detailed cue.
7. **Proposed minimum evidence:** Require at least five eligible regular baseline meals across three distinct local dates in the week; at least three eligible unplanned events for a weekly R1/R2/R5 summary; and at least two firing events for R1/R2/R3/R5. R4 keeps its specified three late events. These counts are suggestions, not existing thresholds, and need approval or replacement.
8. **Support score:** The source formula says `evidence_count / total_unplanned_meals_in_week`, clamped to `[0,1]`. Proposed `evidence_count` is unique events on which that rule fires; the denominator is all unique unplanned events that week. Also report `eligible_count` and coverage. This is an occurrence share, not a calibrated probability; approve whether the UI may call it “confidence.”
9. **Interpretation:** Use language such as “was recorded before” or “co-occurred with.” Do not say that a food caused a craving, hunger, or later behavior. In particular, replace the original R5 phrase “sugar spike, then craving” with non-causal wording if approved.
10. **Generated versus manual records:** A future implementation needs rule ID/version, week/timezone, evaluated/eligible/support counts, source event references, calculation timestamp, and an idempotency key. Generated records must not overwrite manual hunger observations. Any required migration must be additive and separately reviewed.

## Synthetic examples (illustrative only)

- **R1:** Weekly regular-meal protein mean is 20 g. A qualifying pre-window mean of 14 g is 30% lower and passes the event threshold. Exactly 15 g is 25% lower, not *more than* 25%, so it does not pass.
- **R2:** Baseline fibre mean is 8 g. A 5.5 g pre-window mean is 31.25% lower and passes; exactly 6 g does not.
- **R3:** A prior structured meal at 12:00 and event at 17:00 is exactly five hours and does not pass. An event after 17:00 passes. A missing prior event yields “not evaluable,” not a fabricated gap.
- **R4:** Local events at 21:59 do not count. Events at 22:00 do. Three unique late events in one ISO week pass; two do not.
- **R5:** A weekly regular-meal sugar share of 0.12 gives a proposed 1.25× threshold of 0.15. A pre-window share of 0.16 passes; 0.15 does not. This is a sugar-share observation only; it does not establish refined carbohydrate content or a “spike.”

## Decisions needed before implementation

- [ ] Approve or change the four-hour window and whether it is fixed/configurable.
- [ ] Approve the proposed per-meal baseline and pre-window aggregation.
- [ ] Confirm the cue gates (R1/R5 `CRAVING`; R2 `HUNGRY`) or allow all unplanned cues.
- [ ] Approve minimum baseline and weekly evidence counts, including R3 aggregation.
- [ ] Approve the proposed R5 sugar-share calculation and 25% relative threshold, or specify another supported threshold.
- [ ] Confirm unique-event denominator and whether the UI labels the ratio “support share” rather than probabilistic confidence.
- [ ] Approve the source/timezone policy and additive provenance/evidence storage needed by the engine.

**No R1–R5 computation, recommendation, or schema change is implemented by this decision draft.**
