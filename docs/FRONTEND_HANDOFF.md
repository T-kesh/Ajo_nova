# AjoNova backend and wallet handoff

The API supports multiple registered testnet circles. The default corrected deployment is recorded in `contracts/deployments/demo-v2.json`. A persistent SQLite registry stores immutable circle metadata, invitations, creation intents and indexed events. The web server holds no signing keys; the separate CLI maintenance worker uses a local testnet identity. See [operations](OPERATIONS.md) for storage and worker hosting.

## Wallet choice

Use `@stellar/stellar-sdk` for Stellar transaction construction, RPC submission, and status. For the first browser wallet connection, use Varial (formerly Freighter). If multi-wallet support is needed, evaluate [Stellar Wallets Kit](https://github.com/stellar/ecosystem-resources/blob/main/wallet-integration/stellar-wallets-kit.md); WalletConnect can be added for compatible mobile wallets. [Viem](https://viem.sh/) targets Ethereum/EVM and is not the Stellar SDK.

The frontend now uses the current `@stellar/varial-sdk` extension API. `lib/wallet/provider.ts` loads its default export explicitly to handle the published UMD/CJS package correctly. `lib/wallet/varial.ts` validates permission, account and testnet selection, with a bounded detection retry on explicit connection. `lib/wallet/use-wallet.ts` manages connection state and the app's existing controls. Wallet connection alone is not an authenticated application session. Invitations are immutable wallet-address lists bound to a signed deployment; joining requires the invited wallet signature. Editable profiles would need a separate signed login flow.

## Browser integration

Open the app, select **Connect wallet**, then **Connect Varial**, and approve the extension's access request. The app shows the connected public address. Its disconnect action clears this app's local preference; it does not revoke extension permissions. The reconnection preference and public transaction recovery records are saved locally, never a seed phrase, secret key or signed transaction. Silent restoration only runs after a previous explicit connection, and never opens a new approval prompt.

Account and network selection are checked periodically while the app is open and again immediately before and after signing. Wrong-network connections are rejected. The existing app circle reads live state, while the landing-page illustration remains simulated. Polling pauses while the tab is hidden and refreshes as soon as it becomes visible again.

The existing circle action button selects enrollment/deposit, contribution, claim, or expired-circle settlement according to on-chain state. Nonmember wallets can connect but cannot join, contribute, or claim from the fixed-member circle. Circle creation deploys a new contract with 2–10 invited wallets in payout order, configurable deposits and penalties, and a daily, weekly, monthly or short demo period. Copy invitation shares a circle-specific URL. The connected creator must be included in the member list.

The client validates the actual prepared transaction's contract, action, member and round before requesting a signature. It compares signed and unsigned transaction hashes before submission. It retains the transaction hash before the send attempt so an ambiguous network error does not cause an automatic resubmission. Public transaction hashes, source, sequence, expiry and creation-intent identifiers persist in versioned local storage before broadcasting. Reloaded pending attempts are reconciled automatically while connected. Signed XDR and secrets are never stored. Activity also reads confirmed events from the persistent index. Only a successful RPC receipt is displayed as success. A busy RPC that declines to enqueue a transaction is displayed as `NOT_SUBMITTED`.

The automated tests mock extension and RPC responses. Manual extension approval and an end-to-end transaction with funded member wallets still need to be checked in a browser. The explicit CLI smoke script signs only with the existing local demo identity, without exporting its key. Mocked browser tests never access that identity.

Invitation URLs open the app and select the circle directly. Selection follows browser back/forward navigation. Circle state, the registry list and activity refresh independently, so one unavailable circle cannot hide other invitations. Read failures show a persistent retry action, and a wallet with no circles gets an explicit empty state.

The create dialog can connect Varial without losing the draft. Once connected, its address populates an empty member list. During submission the draft is disabled and the dialog stays open, with distinct preparation/signing/confirmation feedback. Pending attempts expose a status check before another deployment. Wallet requests time out with recovery guidance instead of leaving controls indefinitely busy. If clipboard access is blocked, sharing reveals a selectable link.

### Browser regression checks

```sh
npm run build
npm run test:browser
```

Playwright starts the production server on port 3200 and runs 19 scenarios. Windows uses installed Microsoft Edge in a separate headless profile; other platforms use Playwright Chromium (`npx playwright install chromium` once). Set `AJONOVA_BROWSER_URL` to test an already running local build on another port. Wallet access/signing uses the actual SDK message protocol with an in-memory test key, and API/chain responses are intercepted. No test approves the user's extension, reads CLI keys or submits real transactions. Failure traces and mobile screenshots stay in ignored `test-results/`.

## Frontend display and accessibility

Token amounts are formatted from base-unit decimal strings with `lib/format.ts`, using `BigInt` rather than floating point. The token code and decimals come from `/api/config`; the deployment values are used only while that request is in flight. A non-zero balance below one cent is shown as `<0.01` instead of rounding to zero.

Circle state includes `PayoutPending`. When a round's payout transfer fails, the app labels the circle **Payout pending** and offers a permissionless `retry_payout` bound to the current round. An expired pending payout offers `cancel_expired` instead. Membership is not required for either action, though the source account still pays the fee.

The landing page illustration is simulated, but its member statuses now match the selected round's collected amount instead of showing every member as confirmed.

Accessibility and responsiveness notes:

- Dialogs trap Tab, focus the first control on open, restore focus to the trigger on close, and expose `aria-describedby`.
- Each screen has a skip link; switching from the landing page to the app moves focus to the app heading.
- Active navigation uses `aria-current="page"`; the round switcher is a labelled group.
- Error toasts announce with `role="alert"` and use an error icon; informational toasts remain `role="status"`.
- At 560 px and below the sidebar is replaced by a fixed bottom navigation bar.

`next.config.ts` sets `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and `Cross-Origin-Opener-Policy`. A nonce-based Content-Security-Policy is still required before public launch; the Google Fonts import should also move to `next/font` at that point.

## Run the API

```sh
npm ci
npm run dev -- --port 3100
```

For a separate frontend, create `.env.local` and set its exact origin, for example `FRONTEND_ORIGIN=http://localhost:3000`. Restart the API after changing it. Same-origin requests need no setting. Cross-origin browser requests are rejected unless their origin matches this setting. No wildcard CORS or credentials are enabled. `.env.example` is a template; Next.js does not automatically load that filename.

Validation: `npm test`, `npm run typecheck`, `npm run build`.

## Endpoints

| Endpoint | Purpose |
| --- | --- |
| `GET /api/config` | Public testnet RPC URL, network passphrase, contract ID, token metadata, members, and deployment terms. |
| `GET /api/circle` | Fresh RPC simulation of `get_circle`; returns current chain state and observed ledger. Sends no transaction, so simulated TTL changes do not persist. |
| `POST /api/transactions/prepare` | Validate an action, fetch the source sequence and current fees, simulate it, and return assembled unsigned XDR for wallet signing. Sends no transaction. |
| `GET /api/transactions/{hash}` | Return RPC transaction status and available ledger/return value. A `NOT_FOUND` response can mean not yet seen or outside RPC retention, rather than definitive failure. |
| `GET /api/circles?member=G...` | Registered circles, optionally filtered by invited wallet. |
| `POST /api/circles/prepare` | Prepare deployment with `{source,name,members,amount,deposit,penalty,roundSeconds}`. Monetary inputs are decimal strings; metadata is bound into the signed deployment salt. |
| `POST /api/circles/register` | Verify `{intentId,transactionHash}` against a successful signed deployment before adding its immutable registry record. |
| `GET /api/circles/{id}` | Fresh state for a registered circle. |
| `POST /api/circles/{id}/prepare` | Prepare an action for that circle, enforcing its actual member list. |
| `GET /api/circles/{id}/activity` | Indexed events, cursor and any known RPC retention gap. |
| `POST /api/transactions/reconcile` | Resolve a saved hash using RPC, Horizon, ledger time and source sequence. Timeout alone never means failure. |
| `GET /api/worker/status` | Last maintenance/indexing run and errors; cannot trigger signing. |

All endpoints disable caching. HTTP status codes distinguish malformed input (400), forbidden origins/members (403), an unfunded account or required restoration (409), invalid content type (415), body size (413), simulation failure (422), and RPC unavailability (503). Errors have the shape `{ "error": { "code": "...", "message": "..." } }`. Unsupported methods, arbitrary contract/RPC overrides, and secret-key fields are rejected. Requests are limited to 4 KB. Monetary values and large ledger integers are decimal strings: never convert token amounts to JavaScript floating-point values.

The body for preparation is:

```json
{
  "source": "GBGR5Y6G6QZGSY7ZUQOZAFDTTLC6MPLK764RDREIU2LKLH5RVZ2HLNDV",
  "method": "contribute",
  "round": 0
}
```

Allowed methods: `join`, `contribute`, `claim`, `flag_missed`, `cancel_expired`, `retry_payout`, `maintain`. Supply `round` only for `contribute` and `retry_payout`. It is zero-based and must come from current circle state. For member actions, `source` is both the transaction signer and the contract's member argument; the caller cannot supply another member. Expiry actions and `retry_payout` are permissionless but still need a funded source account to pay fees.

A successful response includes `unsignedXdr`, `source`, `networkPassphrase`, `rpcUrl`, `contractId`, `method`, `feeStroops`, `minResourceFeeStroops`, `expiresAt` (Unix seconds), and `simulatedAtLedger`. Transactions expire after approximately 120 seconds. Prepare and submit one transaction at a time per source account; if time or sequence has changed, prepare a new transaction and request a new wallet signature.

## Signing flow

1. Connect the user's wallet and ensure Stellar testnet is selected.
2. Fetch `/api/config` and `/api/circle`.
3. POST the desired action using the connected public address.
4. Show the action, token amount, and fee. Have the wallet inspect and sign the returned unsigned XDR on the supplied testnet passphrase. Do not send a seed phrase or private key to the API.
5. Submit the signed transaction through Stellar RPC. Handle `ERROR` and `TRY_AGAIN_LATER`; do not treat `PENDING` as confirmation.
6. Poll `/api/transactions/{hash}` until `SUCCESS` or `FAILED`, with a bounded timeout. Refresh `/api/circle` after success. Preserve the hash if confirmation times out.

The following submission helper takes signed XDR from whichever wallet adapter the frontend selects:

```ts
import { rpc, TransactionBuilder } from '@stellar/stellar-sdk';

async function submitSignedXdr(signedXdr: string, config: {
  rpcUrl: string;
  networkPassphrase: string;
}) {
  const server = new rpc.Server(config.rpcUrl);
  const transaction = TransactionBuilder.fromXDR(signedXdr, config.networkPassphrase);
  return server.sendTransaction(transaction);
}
```

The wallet adapter is responsible for the extension/mobile request, rejection handling, signed-XDR extraction, and account/network selection. The API never signs, submits, or pays fees for a user.

## Current demo constraints

The deployed circle has three fixed local-demo addresses. A newly created Varial address is not one of its members: deploying another circle with your team's public addresses is necessary to use those wallets. The backend deliberately rejects other addresses for member actions. No assumption that the wallet being installed matches a demo identity is made.

At deployment, the demo accounts had test XLM and USDC trustlines but no test USDC. Join preparation will fail simulation until a deposit can be paid; after the enrollment deadline it will also fail. See [funding and enrollment details](../contracts/DEPLOYMENT.md). Simulation success is not a guarantee of later ledger success if state changes before submission.

Profiles, general authentication sessions and passkey login remain outside this increment. The registry, invitation links, circle deployment, persistent event indexing and permissionless maintenance are implemented. Continuous automation requires an always-on worker and persistent storage; see [operations](OPERATIONS.md). Browser approval and a funded three-member demonstration remain manual verification steps.
