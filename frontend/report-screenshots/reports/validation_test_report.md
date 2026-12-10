# WELLORA Validation Test Report

Audit date: 2026-11-25  
Environment: local WELLORA frontend at `http://localhost:5176`, backend at `http://localhost:8016`, synthetic UI test account in MongoDB database `wellora_phase543_ui_test_20261125`. PostgreSQL test settings were not loaded into the test process, and the existing `wellora_phase511_test` database was not modified.

## Result summary

- Identified forms: **9** React form components.
- Input workflows: **11** when the three Landing authentication modes are counted separately.
- Scenarios in this report: **50**.
- Final scenario status: **42 passed, 0 unresolved failures, 8 blocked**.
- One recommendation feedback scenario first exposed a defect, was fixed, and passed on retest. Its final status is Pass; the initial failing attempt is described below.
- Screenshots newly saved during this run: **0**. Five PNG files were already present; only one is valid evidence for its named case. See the screenshot index.

## Browser scenarios

| ID | Page/module | Scenario and input | Expected result | Actual result | Status |
|---:|---|---|---|---|---|
| 01 | Sign in | Submit empty email and password | Required-field errors for both | “Enter your email address.” and “Enter your password.” appeared | Pass |
| 02 | Sign in | Enter malformed email | Email-format error; no request | “Enter a valid email address.” appeared | Pass |
| 03 | Sign in | Valid test email with incorrect password | Generic credential error | “Email or password is incorrect.” appeared | Pass |
| 04 | Registration | Submit all fields empty | Required errors | Name, email, password and confirmation errors appeared | Pass |
| 05 | Registration | Submit weak password | Password policy error | “Use 12+ characters, at least 3 character types, and no more than 72 bytes.” appeared | Pass |
| 06 | Registration | Confirmation does not match | Mismatch error | “Passwords do not match.” appeared | Pass |
| 07 | Registration | Register a synthetic audit account | Successful registration; dashboard opens | API registration succeeded and dashboard opened | Pass |
| 08 | Authentication | Refresh while signed in | Session restored from cookie | Dashboard and signed-in identity remained after reload | Pass |
| 09 | Password reset request | Submit with empty email | Required email error | “Enter your email address.” appeared | Pass |
| 10 | Password reset request | Enter malformed email | Email-format error; no request | “Enter a valid email address.” appeared | Pass |
| 11 | Password reset request | Valid email/reset delivery | Provider sends reset email | Email delivery is not configured; a valid reset was not submitted | Blocked |
| 12 | Quick Log | Submit empty form | Highlight required fields | Global review message plus missing catalog food, category, cue and hunger errors appeared | Pass |
| 13 | Quick Log | Search a unique no-match string | Clear empty-results state | “No available catalog foods match that search…” appeared | Pass |
| 14 | Quick Log | Select catalog food and preview nutrition | Catalog result and recorded values shown | No eligible catalog foods exist in the isolated test account | Blocked |
| 15 | Quick Log | Submit zero/negative/over-limit quantity | Quantity validation before request | Quantity is disabled until a food is selected; no catalog item was available | Blocked |
| 16 | Quick Log | Hybrid submit, 201/202, idempotency retry | Correct completion/pending/retry behavior | Could not reach submission without an eligible catalog item; no fallback was attempted | Blocked |
| 17 | Meal Log | Compare legacy, relational and hybrid sections | Sources labelled separately, no duplicate hybrid row | Separate MongoDB legacy, PostgreSQL relational and hybrid sections were visible | Pass |
| 18 | Meal Log | Search for a no-match string | Empty search result state | No-match empty state was shown | Pass |
| 19 | Legacy meal editor | Submit without food name/category | Required errors | “Enter a food or meal name.” and “Choose a meal category.” appeared | Pass |
| 20 | Legacy meal editor | Quantity `-1` | Reject nonpositive quantity | “Quantity must be greater than zero and no more than 100,000.” appeared | Pass |
| 21 | Legacy meal editor | Calories `-10` | Reject negative nutrition | “Calories must be a number equal to or greater than zero.” appeared | Pass |
| 22 | PostgreSQL regular meal | Create/edit a regular meal | Catalog selection and persistence | The isolated account has no selectable catalog food, so the save/edit workflow could not be completed | Blocked |
| 23 | Food catalog editor | Submit missing required fields | Required fields block submission | Browser required-field validation blocked submission | Pass |
| 24 | Food catalog editor | Calories `-1` | Reject negative calories | Browser range validation blocked submission (“Value must be greater than or equal to 0.”) | Pass |
| 25 | Settings/profile | Clear required full name and save | Inline profile validation | “Enter your full name.” plus review message appeared | Pass |
| 26 | Settings/profile | Age `0` | Reject outside 1–120 | “Enter an age between 1 and 120.” appeared | Pass |
| 27 | Wellness goals | Daily calories `-1` | Reject nonpositive goal | “Daily calorie goal must be greater than zero.” appeared | Pass |
| 28 | Wellness goals | Daily calories `100001` | Reject above backend maximum | “Daily calorie goal must not exceed 100,000.” appeared after targeted fix | Pass |
| 29 | Settings | Timezone `Not/AZone` | Reject invalid IANA timezone; retain draft | “Enter a valid time zone, such as Asia/Kolkata.” appeared; no invalid value was saved | Pass |
| 30 | Settings | Cancel the invalid timezone draft | Restore saved value | UI returned to `UTC` and reported that unsaved changes were canceled | Pass |
| 31 | Exercise | Submit blank activity form | Required-field browser validation | Browser reported “Please fill in this field.” | Pass |
| 32 | Exercise | Duration `-1` | Reject value below minimum | Browser reported “Value must be greater than or equal to 0.1.” | Pass |
| 33 | Body metrics | Submit blank measurement form | Required-field browser validation | Browser reported “Please fill in this field.” | Pass |
| 34 | Body metrics | Weight `-1` | Reject nonpositive weight | Browser reported “Value must be greater than or equal to 0.1.” | Pass |
| 35 | Patterns | Submit blank observation | Require pattern type/description | Browser required-field validation blocked submission | Pass |
| 36 | Patterns | Evidence count `0` | Minimum evidence count is 1 | Browser reported “Value must be greater than or equal to 1.” | Pass |
| 37 | Patterns | Confidence `1.2` | Maximum confidence is 1 | Browser reported “Value must be less than or equal to 1.” | Pass |
| 38 | Patterns | Force start date after end date | Show range error and stop query | “Start date must be on or before the end date.” appeared and the invalid range did not remain in loading state. The automation set the value directly, bypassing the native date-picker bound. | Pass |
| 39 | Recommendations | Open with no meal history | Explain insufficient history; separate general ideas | Empty-history message and separately labelled general ideas appeared | Pass |
| 40 | Recommendations | Mark general idea Helpful | Persist and show selection | Feedback success appeared and Helpful became selected | Pass |
| 41 | Recommendations | Mark general idea Not relevant | Persist and show selection | Initial attempt exposed incorrect boolean mapping; after fix, Not relevant became selected and feedback success appeared | Pass after fix |
| 42 | Recommendations | Expand suggestion details | Show explanation and practical idea | Observed-pattern and preparation details expanded | Pass |
| 43 | Recommendations | Select Protein category | Filter visible suggestions | Protein filter selected and unrelated general ideas were removed | Pass |
| 44 | Recommendations | Save a general idea | Save and show collection | “Recommendation saved to your account” appeared and saved count became 1 | Pass |
| 45 | Recommendations | Unsave the saved idea | Remove from saved collection | “Recommendation removed from your saved list” appeared and count returned to 0 | Pass |
| 46 | Account | Sign out | Clear session and return to landing | Landing page appeared | Pass |
| 47 | Protected routes | Open `/dashboard` while signed out | Redirect to public landing | Browser remained at `/` | Pass |
| 48 | Responsive layout | Test 360, 390, 768, 1280, 1440 px | Inspect overflow and control layout at each width | This CUA session did not expose viewport emulation; no responsive result is claimed | Blocked |
| 49 | Browser console | Inspect console errors and React warnings | Report observed console output | Console-log inspection was not exposed by this browser surface | Blocked |
| 50 | Screenshot delivery | Save scenario screenshots as PNGs in workspace | Verify each saved file | Browser screenshots were visible inline, but the tool could not persist them. A browser security-policy rejection disallowed the attempted data-URL route and any workaround. | Blocked |

## Build and automated test results

- Backend `npm run build`: **passed**.
- Backend `npm test`: **49 passed, 0 failed, 1 skipped**. The skipped test is the destructive-from-empty PostgreSQL schema integration suite; it requires an empty test database and was intentionally not run against the user’s existing `wellora_phase511_test` (which already contains migration history).
- Frontend `npm run build`: **passed**, including `tsc -b`; production build completed with route-level chunks.
- `git diff --check`: **passed**.
- The backend suite used randomized MongoDB `_test` databases for its integration tests. No real user records or existing PostgreSQL data were deleted or migrated.

## Findings and limitations

1. The goal upper bounds and Patterns custom-date checks now have client feedback matching existing API constraints.
2. Quick Log and regular PostgreSQL meal submission remain unverified in the browser because the isolated account has no catalog entry with recorded nutrition. No catalog record or meal was fabricated to make the test pass.
3. A “Not relevant” recommendation feedback mapping defect was corrected and verified in-browser.
4. Password-reset email delivery is not connected, as the UI already discloses.
5. Only one of five pre-existing PNGs is valid for its filename. The four mismatched images were preserved; some contain unrelated account/journal content and should not be used in a public report.
6. Responsive viewport verification and browser console inspection remain blocked by available tooling. No claim is made that those checks passed.
