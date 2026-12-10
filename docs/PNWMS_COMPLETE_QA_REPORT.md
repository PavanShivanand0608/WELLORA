# PNWMS Complete QA Report

> Historical QA snapshot: this report records the state at its run date. Later implementation updates are noted in the addendum at the end; they do not retroactively change the browser/database evidence recorded below.

**Run date:** 2 December 2026
**Overall result:** **PARTIAL**
**Recommendation:** Core API and admin workflows are demonstrable in a local academic setting. The trained image model should be presented as an experimental classifier, not as a verified food-recognition feature. This QA did not verify the rendered website in a browser, and the React application is not connected to the classifier.

## 1. Scope and test safety

The existing React + TypeScript + Vite frontend, Express + TypeScript backend, MongoDB/Mongoose authentication and data paths, PostgreSQL catalog and structured records, Python FastAPI classifier, and admin APIs were inspected and tested. No deployment, model training, migration, Git commit, or push was performed.

The backend suite used unique MongoDB databases ending in `_test` and cleaned those databases after its tests. A separate temporary MongoDB database was used for a fresh-process admin audit check. The two previously created QA accounts and their associated Mongo records were removed after verification. A strict guard confirmed PostgreSQL test connections used `wellora_phase511_test`; it was only read during the manual database comparison. The temporary catalog CRUD item was deleted and the original catalog count remained unchanged. No existing `wellora` MongoDB data was used or changed.

All QA images, cookies, temporary identities, derived test images, and scripts were kept outside the project under `/private/tmp` and removed after use. No model file or image dataset was added to Git.

## 2. Project and service verification

| Service | Result | Evidence |
|---|---|---|
| Frontend | **PASS** | Vite served the application at `127.0.0.1:5173`; HTTP 200. |
| Express API | **PASS** | `/api/health` and `/api/health/db` returned HTTP 200; MongoDB reported connected. |
| PostgreSQL | **PASS** | A guarded connection returned `current_database() = wellora_phase511_test`, PostgreSQL 19.0. |
| AI service | **PASS** | FastAPI `/health` returned ready with 197 classes on port 8001. |
| Express → AI health | **PASS** | Admin system health reported the AI service ready; a controlled stop changed it to unavailable, and a restart restored ready. |
| Port conflicts | **PASS** | The three configured local ports were available during testing. Temporary QA server on port 8002 was stopped. |
| Browser UI / responsive layout | **NOT TESTED** | The browser automation provider reported that local browser access was unavailable. API and SPA HTTP checks do not substitute for visual browser verification. |

All servers started for QA were stopped after testing.

## 3. Website and API functional checks

The backend automated suite covered authentication, cookie/CSRF behavior, protected routes, MongoDB lifecycle, meal APIs, analytics, recommendations, settings, and admin authorization. The live API run exercised 54 checks against isolated test data, including registration/login, role and account-status operations, admin endpoint access, health, and PostgreSQL catalog management.

| Module | Result | Verified behavior and limitation |
|---|---|---|
| Registration and login | **PASS** | Live API registration persisted a user to MongoDB; duplicate registration and invalid credentials returned expected errors. Password hashes were not included in API responses. |
| Logout and session restoration | **PASS** | Cookie-authenticated `/api/auth/me` restored the admin session after a fresh request; logout/protected-session behavior is covered by the backend suite. The browser page-refresh flow was not visually exercised. |
| CSRF and protected APIs | **PASS** | Unsafe request without a CSRF token returned 403. Unauthenticated admin request returned 401; normal-user admin access returned 403. |
| Dashboard counts | **PASS** | Registered-user count matched the isolated MongoDB count; catalog count matched the PostgreSQL `food_items` count. Active-user telemetry and recognition-request counts are explicitly not tracked. |
| Profile and settings | **PASS (API tests)** | Persistence, validation, omitted-field preservation, and user scoping passed automated tests. No rendered form interaction was verified in a browser. |
| Meal APIs and analytics | **PASS (Mongo API tests)** | CRUD, ownership, analytics date validation, and recommendation/settings regressions passed the Mongo integration suite. The PostgreSQL integration suite was skipped, so full PostgreSQL meal/health end-to-end coverage is incomplete in this run. |
| Quick Log / hybrid unplanned meals | **PARTIAL** | The implementation and contract were inspected. This QA did not complete a browser Quick Log workflow. PostgreSQL integration tests that cover schema-dependent paths did not run because the configured test database was already populated. |
| PostgreSQL food catalog | **PASS (live API)** | Admin create, edit, search, and delete were performed against the isolated PostgreSQL test database. The temporary item was removed and the catalog returned to its original count. |
| Recommendations and settings | **PASS (API tests)** | Recommendation restrictions, feedback, save/unsave, settings persistence, and owner isolation passed the backend suite. |
| Exercise/body metrics/nutrient alerts/hunger patterns | **PARTIAL** | APIs and screens exist, but the PostgreSQL integration suite was skipped and these workflows were not browser-tested. |
| Meal planning and water intake | **NOT IMPLEMENTED** | No meal-planning route or water-intake logging workflow was found. Settings include a hydration-reminder preference; this is not a water tracker. |
| AI image upload in the website | **NOT IMPLEMENTED** | No frontend upload/prediction flow or Express prediction proxy was found. The AI service is independently callable; Admin Recognition only displays service health. |

### API and regression results

- **Backend suite:** 62 passed, 0 failed, 1 skipped.
- The skipped test is PostgreSQL schema integration. The test requires an empty isolated database and correctly refuses to mutate the existing `wellora_phase511_test`, which already contains schema and records.
- The initial sandboxed test attempt was blocked by local socket `EPERM`; the suite was rerun with local test access and passed.
- **Backend TypeScript build:** passed.
- **Frontend TypeScript + production build:** passed.
- **Frontend lint:** exited successfully with 18 non-blocking warnings (React Fast Refresh exports, state updates in effects, render purity, hook dependencies, and ref access).
- **Frontend automated test runner:** no frontend test script is configured.
- **`git diff --check`:** passed.

The manual read-only PostgreSQL query confirmed the test database was exactly `wellora_phase511_test`; baseline counts were 3 users, 1 food item, and 2 meal logs. Those records were not modified. The schema integration suite was not forced against this populated database.

## 4. AI model verification

### Checkpoint and mapping

| Check | Result |
|---|---|
| Best checkpoint exists | **PASS** — 19,365,903 bytes |
| Backup checkpoint exists | **PASS** — 19,366,647 bytes |
| CSV mapping exists | **PASS** — 4,022 bytes |
| Restricted `weights_only=True` load | **PASS** |
| EfficientNet-B0 strict state-dictionary load | **PASS** |
| Class count / names | **PASS** — checkpoint declares 197 classes and has 197 names |
| CSV mapping and order | **PASS** — 197 contiguous indices; canonical labels exactly match checkpoint `class_names` order |
| Classifier dimensions | **PASS** — weight `[197, 1280]`, bias `[197]` |
| Evaluation mode / single startup load | **PASS** — eval mode and lifespan load-once behavior verified; repeat requests retain the loaded model |
| Preprocessing | **PASS** — RGB conversion, resize to 224×224, tensor shape `[1, 3, 224, 224]`, ImageNet mean `[0.485, 0.456, 0.406]` and standard deviation `[0.229, 0.224, 0.225]` |

The service used the best checkpoint and reported MPS in the live health response. No checkpoint was altered. The reported training validation accuracy of 59.57% was not independently reproduced; the test below is a small external-photo spot check, not a held-out validation set.

### Real-food image spot check

Fifteen real food photographs across 15 mapped classes were submitted to the live HTTP `/predict` endpoint. Each expected label exists in the 197-class mapping. The images were gathered temporarily from Wikimedia Commons after checking license metadata; the per-image attribution manifest was not retained, so these sample files should not be redistributed as a dataset. Each class has one sample only; use these aggregate rates as a rough spot check, not a generalization estimate.

| Test | Expected food | Top-1 prediction | Top-1 confidence | Top-3 predictions (confidence %) | Result |
|---:|---|---|---:|---|---|
| 1 | aloo_gobi | aloo_gobi | 22.69% | aloo_gobi (22.69%), chana_masala (8.24%), puri_bhaji (6.96%) | Top-1 correct |
| 2 | biryani | fried_rice | 34.38% | fried_rice (34.38%), risotto (26.27%), pad_thai (21.02%) | Incorrect |
| 3 | idli | idli | 71.71% | idli (71.71%), caprese_salad (4.16%), chicken_curry (3.42%) | Top-1 correct |
| 4 | masala_dosa | tiramisu | 16.57% | tiramisu (16.57%), chocolate_cake (13.85%), carrot_cake (13.24%) | Incorrect |
| 5 | samosa | samosa | 54.88% | samosa (54.88%), besan_laddu (42.41%), spring_rolls (0.81%) | Top-1 correct |
| 6 | gulab_jamun | gulab_jamun | 91.83% | gulab_jamun (91.83%), pho (5.30%), jalebi (0.95%) | Top-1 correct |
| 7 | pav_bhaji | chole_bhature | 35.09% | chole_bhature (35.09%), samosa (17.28%), hamburger (6.87%) | Incorrect |
| 8 | paneer_masala | chicken_curry | 24.99% | chicken_curry (24.99%), risotto (19.29%), gnocchi (7.82%) | Incorrect |
| 9 | chana_masala | pulled_pork_sandwich | 53.65% | pulled_pork_sandwich (53.65%), tacos (11.72%), uttapam (7.52%) | Incorrect |
| 10 | burger | seekh_kebab | 22.18% | seekh_kebab (22.18%), poha (15.18%), hara_bhara_kabab (13.75%) | Incorrect |
| 11 | caesar_salad | caesar_salad | 21.36% | caesar_salad (21.36%), tacos (8.96%), beef_carpaccio (7.42%) | Top-1 correct |
| 12 | sushi | sashimi | 52.66% | sashimi (52.66%), sushi (44.08%), dumplings (1.40%) | Top-3 only |
| 13 | lasagna | french_onion_soup | 61.24% | french_onion_soup (61.24%), lasagna (24.88%), prime_rib (2.02%) | Top-3 only |
| 14 | chicken_pizza | macaroni_and_cheese | 30.61% | macaroni_and_cheese (30.61%), lasagna (13.87%), french_onion_soup (12.93%) | Incorrect |
| 15 | apple_pie | tiramisu | 18.56% | tiramisu (18.56%), hummus (13.63%), carrot_cake (10.42%) | Incorrect |

**Spot-check metrics:** top-1 = 5/15 (**33.33%**); top-3 = 7/15 (**46.67%**); incorrect top-1 = 10/15; mean top-1 confidence = **40.83%**. Top-3 includes the top-1 result. Confidence is not accuracy.

### Image API and reliability

| Scenario | Actual result |
|---|---|
| JPEG and PNG food images | HTTP 200; three unique mapped classes; confidence percentages were descending and in range |
| Nutrition output | **PASS** — response contains classification only; no calorie or macro estimates |
| Missing image field | HTTP 422 |
| Empty upload | HTTP 400 |
| Corrupt image | HTTP 400 |
| Unsupported PDF content type | HTTP 415 |
| File over configured 10 MiB limit | HTTP 413 |
| Image over 40-megapixel dimension limit | HTTP 400 |
| 1×1 valid PNG | HTTP 200; resized and classified |
| Repeated requests / readiness after errors | **PASS** — repeated predictions succeeded and health remained ready |
| Concurrent requests | **PASS** — four concurrent HTTP requests using actual food photos transformed for dim lighting, crop, rotation, and low-quality JPEG all returned HTTP 200 with three predictions |
| Non-food photo | HTTP 200; cat photo predicted `club_sandwich` at 14.01%. There is no out-of-distribution rejection. The source photo is a CC0 Commons file: [Image of cat](https://commons.wikimedia.org/wiki/File:Image_of_cat.jpg). |

**Performance observed:** model startup-to-healthy was about 2.33 seconds in one run. One prediction batch recorded a 984 ms first request and a 25.93 ms mean for the following 14 requests (overall mean 89.8 ms); a separate run measured a 373 ms first prediction. Concurrent transformed requests were about 0.94 seconds each under simultaneous load. Live inference used MPS. Timing varies by warmup and concurrent load.

## 5. Admin dashboard and database verification

The backend admin APIs were tested with a temporary admin account promoted using the documented provisioning CLI in an isolated test database; no existing account was promoted.

| Admin feature | Result |
|---|---|
| Admin login, session restoration, logout/protection | **PASS** via API and automated tests |
| Normal user direct admin API access | **PASS** — 403; unauthenticated access — 401 |
| User list, search, details, pagination | **PASS** via live API; safe responses omit password hashes |
| Role promotion/demotion | **PASS**; persisted role changes and activity records checked |
| Activate/deactivate | **PASS**; stale inactive session blocked; reactivation restored access |
| Self role change, self-deactivation, self-delete | **PASS** — blocked; active admin stayed active |
| Last-admin safety | **PASS (guarded paths)** — self-demotion/deactivation/deletion protections were tested; no operation removed the only active administrator |
| Food catalog CRUD | **PASS** on isolated PostgreSQL test DB; invalid nutrition and duplicate inputs rejected; temporary row removed |
| System health | **PASS** — MongoDB/PostgreSQL/AI statuses checked; AI outage and recovery verified |
| Recognition request counts | **NOT TRACKED** — dashboard explicitly reports this rather than showing a fabricated count |
| Rendered Admin UI and mobile tables | **NOT TESTED** — browser access unavailable |

At the time of the database-backed dashboard comparison, the isolated Mongo QA account count was 2 and the dashboard reported 2. PostgreSQL contained 1 catalog item and the dashboard reported 1. Active-account counts were available; “active user” login telemetry was `null`/not tracked. The dedicated fresh audit check created one QA admin, observed the matching count of 1, and removed that exact test-only database afterward.

## 6. Admin activity logging

Before the fix, a successful login and read operations (dashboard, user list/search/details, and system health) did not generate audit events. I added these events, kept search text out of metadata, and verified the events in a fresh isolated live server. The same action set was covered by automated Mongo integration assertions.

| Admin action | Log created | Correct admin ID | Persisted / returned by a later API fetch | Result |
|---|---|---|---|---|
| Admin login | Yes | Yes | Yes | PASS |
| View dashboard | Yes | Yes | Yes | PASS |
| View user list | Yes | Yes | Yes | PASS |
| Search users | Yes; records only that a search was supplied, not the query | Yes | Yes | PASS |
| View user detail | Yes | Yes | Yes | PASS |
| Promote user | Yes | Yes | Yes | PASS |
| Demote user | Yes | Yes | Yes | PASS |
| Activate user | Yes | Yes | Yes | PASS |
| Deactivate user | Yes | Yes | Yes | PASS |
| Create food item | Yes | Yes | Yes | PASS |
| Edit food item | Yes | Yes | Yes | PASS |
| Delete temporary food item | Yes | Yes | Yes | PASS |
| View system health | Yes | Yes | Yes | PASS |

Activity pagination and normal-user denial are covered by regression tests. The `/activity-logs` read itself is intentionally not logged to avoid a self-referential stream of audit records. Failed operations are not recorded as successful actions; failure auditing is not implemented. Audit writes use MongoDB and are not transactionally atomic with PostgreSQL catalog writes, so an audit-store outage after a successful PostgreSQL mutation remains a cross-database consistency risk.

New role/status/deletion audit metadata no longer duplicates the target user's email; the opaque resource identifier and role/status values remain. Existing historical activity records were not altered and may still contain fields written by earlier code.

## 7. Security checks

- Authentication required on protected APIs; direct unauthenticated admin access returned 401 and normal-user access returned 403.
- Registration role mass assignment and profile role changes were rejected.
- Missing CSRF token on an unsafe request returned 403.
- Invalid/expired JWT and cross-user access cases are covered by backend tests.
- Responses and the frontend build were checked for password hashes, JWT secrets, and database credentials. No sensitive auth data appeared in the tested API responses.
- 217 project text files (excluding local `.env`, dependencies, build output, and model binaries) were scanned for common embedded Mongo credential, provider-token, and literal JWT patterns: **0 hits**. Zero real environment files and zero model binaries are tracked by Git; `backend/.env` and `frontend/.env.local` are ignored.
- No credential values were printed or added to this report.

Limitations: authentication rate-limit behavior was inspected but not driven to its threshold in the live tests. No production database or existing real-account data was queried for this report.

## 8. Findings and fixes

| Severity | Finding / root cause | Affected files | Action / status |
|---|---|---|---|
| Medium | Admin login and successful read views were absent because only administrative mutations emitted activity events. | `backend/app/controllers/adminController.ts`, `backend/app/services/authService.ts`, `backend/tests/adminIntegration.test.ts` | Added `admin.logged_in`, dashboard, user list/search/detail, and system health events. Verified in a fresh live isolated server and backend tests. |
| Low | User email was duplicated in role/status/deletion activity metadata despite a resource ID already identifying the target. | `backend/app/services/adminService.ts`, `backend/tests/adminIntegration.test.ts` | Removed redundant email fields and added regression assertions; resource ID remains. Historical activity is unchanged. |
| Medium | Classifier softmax always selects food labels; no out-of-distribution rejection/calibration exists. | `ai-service/app/inference.py`, `ai-service/app/main.py` (inspected; not modified) | Not changed: a safe threshold requires calibration against representative validation data. The API has no OOD guard. |
| High (feature gap) | Express only queries AI health; no prediction proxy or user-facing image upload exists. | `backend/app/services/adminService.ts`, `frontend/src/pages/admin/AdminRecognition.tsx`, `frontend/src/App.tsx` (inspected; not modified for this feature) | No integration added in QA. Do not present image recognition as a completed website workflow. |
| Medium (quality evidence) | Small external-photo spot check scored 33.33% top-1 and 46.67% top-3. This is not a representative benchmark. | `ai-service/models/food_classifier/pnwms_197_best.pth` (not modified) | No model changes made; collect a held-out set and evaluate before claiming recognition quality. |
| Low | Frontend lint reports 18 warnings. | `frontend/src/` files listed in lint output | No unrelated cleanup performed; warnings are listed above. |

## 9. Remaining issues and unverified scenarios

1. No visual browser, console, or responsive checks at 360/390/768/1280/1440 px were possible in this session.
2. Food recognition is not integrated into Quick Log or another user-facing page. There is no confirmation/correction or catalog lookup flow after image classification.
3. The classifier accepts non-food photos and returns one of its 197 food classes; no calibrated rejection path exists.
4. The 15-image test is too small for reliable accuracy or per-class performance claims. Multi-item-scene accuracy and controlled lighting/background tests remain insufficiently sampled.
5. PostgreSQL migration/schema integration tests were skipped rather than run against an already populated test database. Manual read-only connection/catalog comparison passed; full PostgreSQL repository integration remains unverified here.
6. PostgreSQL-backed health tracking and hybrid Quick Log workflows were not completed end-to-end in the browser.
7. Meal planning and water intake logging were not found as implemented modules. Hydration reminder settings alone do not implement water tracking.
8. Admin UI visuals and mobile table behavior remain unverified. Backend activity writes work; activity-log reads and failure audits are not logged by design/current implementation, respectively.
9. Admin activity writes and PostgreSQL catalog writes do not share an atomic transaction/outbox.
10. Frontend has no automated test runner; current verification is TypeScript/production build plus backend tests and API checks.

## 10. Commands to start and verify locally

Start MongoDB and PostgreSQL using the local services configured for your machine. Keep the application pointed at your development database for normal work; the automated backend tests choose isolated `_test` Mongo databases.

```sh
cd backend
npm run dev
```

```sh
cd frontend
npm run dev
```

```sh
cd ai-service
./.venv/bin/python run.py
```

Health URLs:

- Frontend: `http://127.0.0.1:5173/`
- Backend: `http://127.0.0.1:8000/api/health`
- Backend MongoDB readiness: `http://127.0.0.1:8000/api/health/db`
- AI service: `http://127.0.0.1:8001/health`

Verification commands:

```sh
cd backend && npm test && npm run build
cd frontend && npm run build && npm run lint
```

For PostgreSQL integration tests, configure all `POSTGRES_TEST_*` variables for a dedicated empty throwaway database ending in `_test`. The migration suite refuses to run against populated databases; do not point it at development or production data.

## 11. Final recommendation

**Academic demonstration:** Suitable for the authenticated core, meal/settings/recommendation APIs, PostgreSQL catalog, and tested admin API paths, with the browser limitation disclosed. Do not claim the website has integrated image recognition or that the model achieved the spot-check results as a formal metric.

**AI demonstration:** Only as an experimental 197-class classifier with a visible user confirmation step and a clear statement that confidence is not accuracy. Non-food rejection and recognition quality need more work before relying on it.

**Production deployment:** **Not recommended yet.** Complete browser/responsive verification, use a clean isolated PostgreSQL integration database, integrate image recognition safely if it is in scope, address out-of-distribution handling using validated data, and review cross-database audit consistency before deployment.

No deployment, commit, or push was performed.

## Files changed in this QA pass

- Created `docs/PNWMS_COMPLETE_QA_REPORT.md`.
- Updated admin audit event coverage in `backend/app/controllers/adminController.ts` and `backend/app/services/authService.ts`.
- Removed redundant target-email metadata in `backend/app/services/adminService.ts`.
- Added audit persistence, metadata privacy, normal-user access denial, self-deactivation, and activity-pagination assertions in `backend/tests/adminIntegration.test.ts`.
- No frontend files, database schema/migrations, MongoDB models, user data, or model binaries were changed.
- Existing uncommitted project changes were preserved; nothing was staged, committed, or pushed.

## Browser Agent Testing Report — 2026-12-02

This addendum records the visual, interactive checks performed in the actual local Chrome application for this QA session. It supersedes the earlier statement that no normal-user visual browser checks were possible, for the specific flows below only. It does not supersede backend test results or imply that the blocked administrator, database-audit, or food-image workflows passed.

### Test environment and evidence limits

- Frontend, Express backend, and AI service were started locally. Their health checks returned HTTP 200 in the isolated run. The AI health check establishes service readiness only; it does not demonstrate website image recognition.
- Browser UI checks used an isolated MongoDB test database. PostgreSQL was unavailable at `localhost:5432`; PostgreSQL-backed catalog and meal APIs returned HTTP 503. This blocked catalog-dependent Quick Log submission and prevented full PostgreSQL-backed meal verification.
- A browser-created synthetic QA account and profile changes were exercised in the isolated browser run. After that MongoDB process stopped, a separate fresh isolated MongoDB instance was used for later setup checks; it contained no account. An isolated admin-promotion command found no registered account and made no changes. No development or production account was changed.
- Chrome was subsequently unavailable to the browser-control session, so remaining UI work could not continue. No admin account was provisioned and no admin mutation was attempted.
- Screenshots were captured and displayed inline during browser interaction. The available browser tool did not provide a supported way to save those captures as PNG files into the workspace. Therefore, no new PNG files are claimed by this addendum. Existing validation screenshots under `frontend/report-screenshots/validation/` predate this browser session and are not evidence for the scenarios below.

### Browser interaction results

| Test | User role | Browser action | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| Registration | New isolated test account | Submitted registration through the visible landing-page form | Account is created and user reaches the authenticated application | Registration succeeded and routed to `/dashboard` | PASS |
| Login and session restoration | Test account | Signed in, refreshed while authenticated, and revisited the app | Session is restored without storing credentials in browser storage | Authenticated session remained available after refresh | PASS |
| Profile update | Test account | Edited profile fields in Settings, saved, then refreshed | Saved profile values remain visible | Success feedback appeared and the edited profile remained after refresh | PASS |
| Quick Log required validation | Test account | Submitted the Quick Log form without required fields | Required-field errors are shown; no meal is submitted | Summary and field-level validation errors appeared | PASS |
| Food catalog search | Test account | Searched for a catalog food from Quick Log | Matching PostgreSQL catalog results are returned | Request was blocked by PostgreSQL unavailability and the API returned 503 | BLOCKED |
| Quick Log meal submission | Test account | Attempted to complete a catalog-backed submission | Valid selected food can be saved and synchronized | Could not proceed because catalog data was unavailable; no hybrid meal was created | BLOCKED |
| Meal Log source presentation | Test account | Opened Meal Log | Legacy Mongo, PostgreSQL regular, and hybrid sources are visibly separated | Source sections/labels were visible; legacy section was empty, and database-dependent sections could not be verified with live PostgreSQL records | PARTIAL |
| Patterns empty state | Test account | Opened Patterns with no recorded history | Friendly empty state without fabricated trends | Empty state appeared and did not assert personal trends | PASS |
| Recommendations empty state and general ideas | Test account | Opened Recommendations with no meal history | General ideas are distinct from personalized insights | General suggestions appeared separately; no personalized history was claimed | PASS |
| Recommendation category and feedback | Test account | Filtered by Protein, selected Helpful, and saved a recommendation | Filter and actions update visible state | Filter result and confirmation states appeared | PASS |
| Recommendation state after refresh | Test account | Refreshed Recommendations | Saved/helpful state remains available | Saved and helpful state remained visible in the isolated browser session | PASS |
| Logout | Test account | Used the visible sign-out action | Session clears and protected pages are inaccessible | Sign-out returned to the landing page | PASS |
| Unauthenticated protected-route guard | Signed out | Navigated directly to `/admin` | Unauthenticated user is redirected away | Browser redirected to the public landing page | PASS (frontend guard only) |
| Normal-user admin-route guard | Signed in as normal test account | Navigated directly to `/admin` | Normal user cannot access admin UI | Browser redirected to `/dashboard` | PASS (frontend guard only; backend authorization is separately covered by API tests) |
| Administrator dashboard and user management | None | Attempted to provision/use an isolated admin account | Admin UI and APIs can be tested with a dedicated admin | Fresh isolated DB had no test account; browser control then became unavailable. No admin account or user was modified | BLOCKED |
| Persisted admin activity audit | None | Inspect database records created by real admin UI actions | Each tested admin action is persisted and visible | No admin actions were performed, and direct audit-record verification could not be done in this browser run | BLOCKED |
| Website food image recognition | Test account | Inspected available user-facing logging flow for image upload | Upload invokes the trained classifier and presents prediction | No image upload/recognition control was present in the website flow; no website prediction was possible | NOT IMPLEMENTED |
| Desktop layout | Test account | Viewed application at 1440 × 900 | Content fits viewport and navigation is usable | Recommendations layout was visible; no horizontal clipping was observed in that view | PASS (sampled page only) |
| Tablet layout | Test account | Viewed Meal Log at 768 × 1024 | Main content remains readable without clipping | The page heading/content visibly clipped at the right edge | FAIL |
| Mobile navigation | Test account | Used the mobile navigation drawer at approximately 390 px width | Drawer opens and route navigation works | Drawer interaction and route change worked; screenshot dimensions were inconsistent, so exact layout/overflow was not fully assessed | PARTIAL |
| 360 px and 1280 px layouts | — | Not performed | Responsive layout should remain usable | No evidence collected at these widths | NOT TESTED |

### Browser console and network observations

- PostgreSQL-backed catalog and meal requests returned HTTP 503 while PostgreSQL was unavailable. This prevented Quick Log catalog selection and meal persistence checks.
- The logged-out session produced an expected unauthenticated `/api/auth/me` response during session checking. No evidence from this run establishes a browser JavaScript crash.
- The AI service health endpoint was reachable, but the website had no image prediction UI or prediction proxy flow to exercise.

### Browser-phase conclusion

The tested normal-user authentication, profile, validation, empty states, recommendation feedback, and logout flows worked in the isolated browser session. Quick Log persistence, actual PostgreSQL meal data, administrator UI/audit persistence, and website AI image recognition remain unverified or unavailable as indicated above. The observed 768 px clipping is a responsive UI defect requiring a targeted layout fix and retest.

No application source, model artifact, database record, or Git history was changed by this browser-testing addendum. No commit or push was performed.

## Later implementation update (2 December 2026)

After the browser run above, the working tree gained a React meal-photo upload/preview page and authenticated Express proxy to the existing FastAPI classifier. The report's statement that no website upload flow existed describes the earlier QA snapshot and is no longer the current code status. The new flow has build and backend proxy tests, but it was not browser-tested and its prediction endpoint was not live-tested end-to-end in this follow-up. The existing 15-photo classifier spot-check (33.33% top-1, 46.67% top-3) remains the only reported semantic evidence; no accuracy improvement or food/non-food rejection has been established.
