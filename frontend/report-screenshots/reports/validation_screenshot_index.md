# Validation Screenshot Index

Audit date: 2026-11-25  
Directory: `frontend/report-screenshots/validation/`

## Saved files already present in the workspace

| File | Named scenario | Verification result | Recommendation |
|---|---|---|---|
| `authentication/01_empty_sign_in.png` | Empty sign-in fields | Verified: actual WELLORA landing page with required email/password errors visible | Suitable as evidence for this one case; image is 1688 × 1656, not the requested 1440 × 900 viewport |
| `authentication/02_invalid_email.png` | Invalid email | Not verified: image shows unrelated conversation/document UI, not WELLORA | Exclude from report; preserve the file and review before sharing |
| `authentication/03_empty_registration.png` | Empty registration | Not verified: image shows a sign-in state and unrelated editor/terminal UI, not the named registration case | Exclude from report; preserve the file and review before sharing |
| `authentication/04_weak_password.png` | Weak password | Not verified: registration form is present, but the named weak-password validation message is not visible; unrelated account details/overlay are also visible | Exclude from report; preserve the file and review before sharing |
| `authentication/05_password_mismatch.png` | Password mismatch | Not verified: image shows an unrelated Meal Log state and account/journal content | Exclude from report; preserve the file and review before sharing |

## Capture status

- PNG files present: **5**.
- Files verified as actual evidence for their named validation: **1**.
- New PNGs saved by this audit: **0**.
- The browser returned genuine screenshots inline, including an invalid-credentials state, but this CUA surface does not provide a workspace file-write operation. Its security policy rejected the attempted data-URL route and explicitly prohibited workarounds. The inline images are not counted as saved files.
- The requested 1440 × 900 screenshots and per-module coverage were not achieved. The four mismatched files were not overwritten or deleted.

The existing verified sign-in image is the only saved image recommended for reuse. Do not include the other four in an academic or public report until they are replaced through an approved screenshot workflow and the unrelated private content has been handled.
