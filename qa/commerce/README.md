# Chips commerce browser acceptance

Run the real Chips frontend from the release checkout in a separate process. The suite starts an in-memory HTTP upstream on loopback for each test, including the reads issued during server rendering. Chromium uses the storefront UI, cookies, forms and same-origin API proxy. The fixture issuer stands in for Steam. Playwright intercepts the reserved HTTPS host `hosted.chips-qa.invalid` to verify the hosted payment POST and both return URLs without reaching a bank.

## Run

Use Node 24. From the repository root, start a dedicated frontend in one terminal.

```sh
cd frontend
npm ci
CHIPS_BACKEND_ORIGIN=http://127.0.0.1:5392 NEXT_TELEMETRY_DISABLED=1 \
  ./node_modules/.bin/next dev --webpack --hostname 127.0.0.1 --port 5391
```

In a second terminal, run both desktop Chromium and Pixel 7 Chromium emulation.

```sh
cd qa/commerce
npm ci
npx playwright install chromium
npm test
```

The test runner owns port 5392. Each test probes the fixture through the running frontend before navigating or submitting a form. A fresh browser context and upstream isolate each case. For another pair of ports, set `CHIPS_QA_FRONTEND` and `CHIPS_QA_UPSTREAM` in the runner and give the frontend the matching `CHIPS_BACKEND_ORIGIN`. All three origins must point to the dedicated local processes. Use a separate release checkout and matching dependencies when recording final QA.

## Scenarios and evidence

| Area | Assertions |
| --- | --- |
| Identity and cart | Guest adds CS2, Rust and TF2, reloads, follows Steam redirects and returns to one atomic three-item merge. Invalid OTP and trade URL are rejected. Successful linking, persistence and logout are checked in the UI. |
| Purchase | Cart offers payment from Chips. Double-click, a lost receipt after commit and reload reuse one idempotency key. A concurrent removal rejects a stale checkout. A late cart response cannot undo a newer add. |
| Fulfillment | Account history initially shows pending skin lines. A partial order shows the fixture’s distinct delivered, failed and review stages. |
| Wallet | A shortfall of 17 Chips opens the cart-linked top-up form. A smaller amount is rejected. The form displays the enabled funding method. A 17.01 Chips card top-up rounds to 1,001 kopecks and the resume button rechecks an expired payment before opening checkout. A success-tagged return stays pending until fixture settlement, then the UI restores all three items. Transaction history shows one fixture ledger credit. |
| Steam refill | Guest login and email, 50–9,433 RUB bounds, 5% fee, quote failure, lost payment-create response, status lookup and delivery states. A return URL alone cannot produce a success message. |
| Unavailable commerce | Disabled checkout and top-up produce visible feedback and zero order or payment instructions. |

`npm test -- --project=desktop` runs one viewport. `npm test -- --grep 'lost receipt'` selects one scenario across both. The runner writes `test-results/report.json`. Each result includes a `fixture-evidence` JSON attachment with request bodies, response statuses and ordering, hosted form fields, balances and order lines. Failed cases retain a screenshot and Playwright trace. Copy the report and traces before another run overwrites them. Record the frontend commit and launch mode alongside a release report.

## Reuse

Import `test`, `expect` and `seedCustomer` from `browser.mjs` in another commerce spec. The `fixture` parameter exposes the state and request log for that test. Seeded identity is useful for independent wallet and failure scenarios. The guest-cart scenario exercises the browser login redirects.

- `fixture.failOnce(path, 503)` fails a single request before a mutation. Pass `true` as the third argument to commit and then lose its successful receipt.
- `fixture.holdNext(path)` pauses dispatch. Pass `true` to capture the response before delaying delivery. Await `gate.entered` and call `gate.release()` in a `finally` block.
- `fixture.settleWallet(id)` applies one simulated wallet credit for that payment. Order and payment states can be set explicitly to exercise individual history and return screens.
- `npm run fixture` serves the same HTTP contracts for a separate manual pass. Stop that process before running the automated suite. Hosted payment form interception runs inside the Playwright context.

These tests establish frontend behavior against synthetic HTTP responses. Steam verification, email dispatch, database locking, durable ledger entries, Clickit settlement and SIH delivery require separate backend or provider evidence. Pixel 7 coverage uses Chromium emulation.
