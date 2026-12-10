# PNWMS Smart Meal Composer — Live Browser & Integration QA Report

**Date:** 2026-12-09
**Overall Status:** **PARTIAL — BROWSER AUTOMATION BLOCKED**

---

## 1. Executive Summary & Browser Blocker

Live Chrome browser automation could not execute because the Chrome DevTools MCP bridge failed to attach to Chrome:

```text
Could not connect to Chrome. Check if Chrome is running and remote debugging is enabled by going to chrome://inspect/#remote-debugging.
Cause: Could not find DevToolsActivePort for chrome at /Users/pavans/Library/Application Support/Google/Chrome/DevToolsActivePort
Cause: ENOENT: no such file or directory, open '/Users/pavans/Library/Application Support/Google/Chrome/DevToolsActivePort'
```

Because Chrome DevTools could not connect:
- **NOT TESTED IN BROWSER:** Live DOM rendering, interactive clicks/edits/saves in `/meals?mode=image`, mobile camera capture dialog (`capture="environment"`), browser console error inspection, browser network tab waterfall, and 360/390/768/1280/1440 px responsive layout checks.
- **TESTED & VERIFIED:** Isolated backend (`127.0.0.1:8015`), isolated Vite server (`localhost:5176`), live FastAPI EfficientNet-B0 (`127.0.0.1:8001`), live OpenRouter (`nvidia/nemotron-3.5-super-vl:free`), isolated PostgreSQL (`wellora_browser_qa_test`, migrations 001–012), isolated MongoDB (`wellora_browser_qa_test`), frontend recognition unit tests (`frontend/tests/recognitionDrafts.test.ts`), and full backend regression tests (`backend/tests/*.test.ts`).

---

## 2. Environment & Safeguards Verification

- **Populated `wellora` PostgreSQL (read-only verified):** Migrations `001`–`009` applied; `010`, `011`, and `012` remain unapplied. No real user records or populated databases were modified.
- **Model checkpoints:** `ai-service/models/food_classifier/pnwms_197_best.pth` was untouched; FastAPI `/health` reported `{"status":"ready","model_ready":true,"model":"EfficientNet-B0","num_classes":197,"device":"mps"}`.
- **Isolated QA databases:** `wellora_browser_qa_test` (PostgreSQL + MongoDB) was created solely for this QA run with synthetic catalog fixtures (`Verified Rolled Oats`, `Verified Idli`, `Unverified Aloo Gobi`) and dropped cleanly after QA.

---

## 3. Verification Matrix (Executed vs. Browser-Blocked)

| QA Scenario | Layer Tested | Status | Observed Evidence |
|---|---|---|---|
| Frontend Vite serves `/meals?mode=image` | Live HTTP | **PASS** | `GET http://localhost:5176/meals?mode=image` returned HTTP `200`. |
| Recognition UI auto-insertion, confidence & deduplication logic | Frontend unit suite (`frontend/tests/recognitionDrafts.test.ts`) | **PASS (6/6)** | Verified single food (`84.5%`), multiple foods (`45%, 31.5%, 21%`), duplicate candidate + existing-item deduplication (`skippedDuplicates: 1`), low-confidence/non-food retention (`< 40%`), verified catalog priority + gram scaling, and false-substring rejection (`"apple"` vs `"Pineapple"`). |
| Real South Indian multi-dish meal photo (`idli` + `sambar` + `coconut chutney`) | Live Express -> FastAPI -> Catalog | **PASS (single-label behavior observed)** | Uploaded generated realistic JPEG to `POST /api/recognition/predict`: returned HTTP `200`, `topPredictions`: `idli` (`99.12%`), `thali` (`0.53%`), `hara_bhara_kabab` (`0.12%`). Catalog search matched `Verified Idli` (`VERIFIED_SOURCE`, `116 kcal`). Note: single-label EfficientNet-B0 identifies the dominant dish (`idli`) and does not detect separate dishes (`sambar`, `chutney`) in one photo. |
| Low-confidence & non-food synthetic PNG uploads | Live Express -> FastAPI | **PASS** | `qa_synthetic_2.png` returned `chikki` (`4.94%`), `boondi_laddu` (`4.67%`), `murukku` (`3.84%`) — all below `40%` (`LOW_CONFIDENCE_THRESHOLD`). `qa_synthetic_1.png` returned `fish_and_chips` (`100%`), `aloo_gobi` (`0%`), `aloo_masala` (`0%`), confirming EfficientNet-B0 does not reject non-food images at the model layer. |
| Invalid / corrupt / empty image rejection | Live Express proxy | **PASS** | Corrupt JPEG -> `400 INVALID_IMAGE`; `text/plain` -> `415 UNSUPPORTED_IMAGE_TYPE`; 0-byte upload -> `400 IMAGE_REQUIRED`. |
| Unverified catalog provenance guard | Live Express + unit suite | **PASS** | `Unverified Aloo Gobi` (`USER_ENTERED`) was rejected by legacy Quick Log with `422 FOOD_NUTRITION_UNVERIFIED`; `findBestVerifiedCatalogMatch()` returned `matched: null, sawUnverifiedMatch: true`, routing unmatched/unverified items to `MANUAL` for OpenRouter estimation rather than treating them as verified. |
| Verified catalog scaling (`1.5 × Verified Idli`) | Live Express (`POST /api/meals/analyze-nutrition`) | **PASS** | Returned HTTP `200`, `status: "VERIFIED_SOURCE"`, `caloriesKcal: 174` without calling OpenRouter. |
| OpenRouter estimation (`Aloo gobi`, `150 g`) | Live Express -> OpenRouter (`nvidia/nemotron-3.5-super-vl:free`) | **PASS** | Returned HTTP `200`, `status: "ESTIMATED"`, `model: "nvidia/nemotron-3.5-super-vl:free"`, `caloriesKcal: 120`. |
| Multi-item Smart Meal save, idempotent replay & key conflict | Live Express + PostgreSQL | **PASS** | `POST /api/meals/smart` created 2-item group (`201`); exact replay with same `Idempotency-Key` returned `200` (`replayed: true`); changed body with same key returned `409 IDEMPOTENCY_KEY_REUSED`. |
| Cross-user data isolation | Live Express + PostgreSQL | **PASS** | Second synthetic user (`qa-user2`) received `pagination.total: 0` on `GET /api/meals/smart` and `404` on `GET /api/meals/smart/:publicId` for User 1's meal. |
| Daily nutrition totals & provenance | Live Express (`GET /api/meals/smart/analytics`) | **PASS** | Returned `mealCount: 1`, `itemCount: 2`, `caloriesKcal: 294` (`complete: true`), `proteinG: 9`, `carbohydratesG: 54`, `fatG: 5.1`, `provenance: { verifiedCount: 1, estimatedCount: 1, unknownCount: 0 }`. |
| Edit & soft delete | Live Express + PostgreSQL | **PASS** | `PUT /api/meals/smart/:publicId` advanced `revision` to `2`; `DELETE /api/meals/smart/:publicId` returned `deleted: true`. |
| Live DOM interaction, camera capture, console, network & 5-viewport responsiveness | Chrome DevTools (`browser` subagent) | **NOT TESTED (BLOCKED)** | Blocked by missing Chrome `DevToolsActivePort` (`ENOENT`). Static inspection confirmed `#smart-meal-image` retains `accept="image/jpeg,image/png" capture="environment"`, failed recognition preserves `drafts`, and explicit `Confirm & save meal` is required before calling `saveSmartMeal()`. |

---

## 4. Build, Typecheck, Lint & Regression Commands Executed

- `node --test frontend/tests/recognitionDrafts.test.ts` — **6/6 passed**
- `git diff --check` — **passed (exit 0)**
- `cd frontend && npx tsc -b && npm run build && npm run lint` — **passed** (`2,923` modules; `0` lint errors, `13` preexisting warnings)
- `cd backend && npm run typecheck && npm run build` — **passed**
- `cd backend && npm test` (with isolated MongoDB `*_test` and isolated PostgreSQL `*_test`, cleaned up afterward) — **94/94 passed, 0 failed, 0 skipped**

---

## 5. Next Steps to Complete Live Browser QA

1. Open Google Chrome and navigate to `chrome://inspect/#remote-debugging`, enable remote debugging, and approve the debugging prompt when asked (verifying `/Users/pavans/Library/Application Support/Google/Chrome/DevToolsActivePort` exists).
2. Start the isolated local stack (AI service on `8001`, backend on an isolated `*_test` database, and Vite dev server).
3. Re-run the live browser QA pass against `/meals?mode=image` and `/dashboard` across `360px`, `390px`, `768px`, `1280px`, and `1440px` viewports, inspecting the browser console and network tab.
