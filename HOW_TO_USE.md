# Wallet QA Seeding Runner — How to Use

## What is this?

A one-click data seeder for wallet test cases. Opens in your browser, shows all 114 TCs. Each row has a **Seed** button that prepares the exact backend state needed to test that case — bank account, wallet balance, posture changes, state rotations — all via real API calls and events, not mock data.

## Setup (one-time, ~2 min)

1. **Clone the DATASEEDER repo** (if not already):
   ```
   git clone git@github.com:wiom-tech/DATASEEDER.git
   cd DATASEEDER && npm install
   ```

2. **Start the server**:
   ```
   npm start
   ```
   Opens at `http://localhost:3000`.

3. **Configure your CSP** at `http://localhost:3000`:
   - Paste your **JWT token** (from the CSP app login)
   - Set your **CSP ID** (UUID from the JWT)
   - Open **Service URLs** and set **Payment Settlement** to `https://csp-payment-settlement-service-qa.i2e1agents.in`
   - Other service URLs should auto-populate if previously saved

4. **Open the runner**:
   ```
   http://localhost:3000/tc-runner/wallet_test_cases.html
   ```

## Daily workflow

1. Open the runner URL above
2. Find the TC you want to test (use search / filters)
3. Click **Seed** on that row
4. Wait 2-5 seconds — button flips colour:
   - 🟢 **System** — seeded via events/APIs (cleanest)
   - 🟡 **DB-seeded** — needed a direct SQL step (e.g. wallet state rollback from SETTLING)
   - 🔴 **Blocked** — known backend bug prevents clean seeding (check ℹ for details)
   - ⚪ **UI only** — no backend data needed, just open the app
5. Click **ℹ** to see exactly what happened — every API call, event fired, SQL run, with HTTP status + response
6. Open the CSP app → navigate to Wallet → test the TC
7. Tick the checkbox when done → move to next TC

## What "Seed" actually does (examples)

| TC | What Seed runs |
|---|---|
| **TC-O-001** (ACTIVE state) | Bootstrap: resets wallet→ACTIVE, enforcement→CLEAR, compensation→FULL, all services to baseline |
| **TC-O-002** (HOLD state) | Bootstrap + fires `COMP_POSTURE_CHANGED → FINANCIAL_HOLD` event to payment-settlement |
| **TC-O-018** (Withdrawal happy path) | Bootstrap + adds HDFC bank account via gateway + fires 2x ₹500 intervention credits |
| **TC-O-004** (SETTLING state) | Bootstrap + fires `EXIT_TRIGGER_TRANCHE_1` event |
| **TC-O-058** (CARRY_FEE in ledger) | Bootstrap + fires `CUSTODY_CARRY_FEE_ACCRUED` event |

## Auto-revert between TCs

When you seed a state-rotation TC (like HOLD or SETTLING) and then seed a different TC, the runner **automatically reverts** the previous state first. You'll see `pre-revert [TC-O-004]: sql-wallet-to-active` in the ℹ trace.

For SETTLING/CLOSED: revert uses SQL (wallet state machine is one-way by design — not a bug).

## Classification badges on each TC

| Badge | Meaning |
|---|---|
| **STD** | Standard — needs backend data, seeded via events/APIs |
| **ROT** | State rotation — flips wallet/posture to a non-default state, auto-reverts on next seed |
| **UI** | UI-only — no backend seeding needed (loading shimmers, navigation, stub elements) |
| **BLK** | Blocked — known backend bug or missing handler; seeding runs but test outcome is affected |

## Known limitations

- **BASE_PAYOUT / BONUS_CREDIT entries** can't be seeded via events (no handler exists on payment-settlement). Flagged as bug D-09.
- **Ledger pagination** (TC-O-044) is seeded with 20+ entries but gateway returns only 1 entry (bug B-04).
- **Admin JWT** TCs (TC-O-028, TC-O-041, TC-O-052) need a separate Admin login to fully verify.
- **Gateway /netbox/request-devices** always 403 (OWNER vs CSP_OWNER role mismatch — bug D-01). Use DATASEEDER's direct asset-custody bypass.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Seed" buttons don't appear | Open via `http://localhost:3000/tc-runner/...` not `file://`. Server must be running. |
| All seeds fail with `Failed to fetch` | DATASEEDER not running. `npm start`. |
| Seed says "System" but app shows wrong state | Re-enter the wallet module in the app (kills local cache). Pull to refresh. |
| `cspId not configured` | Save config at `http://localhost:3000` first. |
| JWT expired | Re-login in the CSP app, pull new JWT. |
