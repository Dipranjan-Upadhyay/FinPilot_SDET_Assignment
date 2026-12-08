# Accessibility evidence (brief §6, FP-07)

Captured 8 Dec 2026 on Windows 11 against the local stack (web http://localhost:3100, API http://localhost:3101), seeded data, `main@15fe014` app code.

## 1. Automated scan (axe-core 4.14.1 via @axe-core/playwright, Chromium)

Rules: WCAG 2.0/2.1 level A and AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`). Spec: `qa/ui/specs/a11y.spec.ts`.
Gate: a route fails on any **serious or critical** violation except the two already registered (DEF-020, DEF-021), which are annotated on the test and reproduced by their own `[DEF]` tests.

| Test | Route | Signed in as | axe passes | Violations (rule: elements) | Defect |
|---|---|---|---|---|---|
| UI-A11Y-01 | `/login` | (none) | 25 | color-contrast: 3 | DEF-020 |
| UI-A11Y-02 | `/customers` | viewer | 29 | color-contrast: 23; label-content-name-mismatch: 20 | DEF-020, DEF-021 |
| UI-A11Y-03 | `/customers/C0002` | viewer | 29 | color-contrast: 9 | DEF-020 |
| UI-A11Y-04 | `/customers/C0002/positions` | viewer | 24 | color-contrast: 17 | DEF-020 |
| UI-A11Y-05 | `/customers/C0002/transactions` | viewer | 27 | color-contrast: 18 | DEF-020 |
| UI-A11Y-06 | `/customers/C0002/goals` | viewer | 23 | color-contrast: 1 | DEF-020 |
| UI-A11Y-07 | `/admin/imports` | admin | 27 | color-contrast: 7 | DEF-020 |
| UI-A11Y-08 | `/admin/data-quality` | admin | 23 | color-contrast: 7 | DEF-020 |

All violations are `serious`; there were no `critical` ones. No other WCAG A/AA rule failed. That includes form labels, button and link names, ARIA attributes, document language/title and image alternatives. Each JSON file in this folder holds the rule, impact, count and up to 3 sample selectors and messages per violation (for example `/login .hint` and `/customers .tbl .cell-sub`, contrast 1.95:1 where 4.5:1 is required).

`UI-A11Y-09 [DEF-020]` scans all 8 routes for contrast and fails until DEF-020 is fixed. `UI-A11Y-10 [DEF-021]` does the same for the customer-row names.

## 2. Keyboard and focus (tool-assisted manual walk)

`keyboard_focus_walk.md` records each Tab stop, its text and whether it shows a visible focus indicator. It was produced by `tabwalk.cjs` (run from `qa/`: `node <path>/tabwalk.cjs . http://localhost:3100 out.md`), and I reviewed the output by hand.

* `/customers`: logical order (brand, nav, Sign out, search, 3 filters, rows); 20/20 stops have a visible indicator.
* `/customers/C0002/goals`: rail nav, then the page's own section nav; 12/12 visible.
* New goal dialog: focus moves into the dialog (first stop: Goal name); 8/8 visible; **Escape closes the dialog**.
* Finding (minor, folded into DEF-021): each customer row is **two** Tab stops (`tr[role=link]` and the name link inside it), so keyboard users press Tab twice per customer.
* Automated keyboard coverage: `UI-UX-01` (sign in with Tab/typing/Enter only) runs in Chromium, Firefox and on the Pixel 7 viewport.

## 3. Severity split (as the brief asks)

| Kind | Items |
|---|---|
| Accessibility | DEF-020 (contrast, Medium/P2), DEF-021 (accessible name, Low/P3) |
| Functional (found by the responsive/a11y work) | DEF-019 mobile navigation cannot open (High/P2) |
| Cosmetic | none recorded |

## 4. Limits (not claimed)

* No screen-reader session (NVDA/VoiceOver) was run. Names and roles were checked through axe and the walk above, not by listening.
* Contrast was checked in the app's default theme only, at 1280x720.
* Firefox and mobile were covered for functional/keyboard tests; axe ran in Chromium only (the rules are engine-independent).
* WebKit is installed in Playwright but no WebKit project was run, so Safari is not claimed.
* Zoom/reflow at 200-400 % and reduced-motion were not tested.
