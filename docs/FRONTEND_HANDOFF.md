# AjoNova backend and wallet handoff

The API runs independently of the dashboard. It currently serves the single deployed testnet circle recorded in `contracts/deployments/testnet.json`. It does not require a database or access to local CLI signing identities.

## Wallet choice

Use `@stellar/stellar-sdk` for Stellar transaction construction, RPC submission, and status. For the first browser wallet connection, use Varial (formerly Freighter). If multi-wallet support is needed, evaluate [Stellar Wallets Kit](https://github.com/stellar/ecosystem-resources/blob/main/wallet-integration/stellar-wallets-kit.md); WalletConnect can be added for compatible mobile wallets. [Viem](https://viem.sh/) targets Ethereum/EVM and is not the Stellar SDK.

The frontend now uses the current `@stellar/varial-sdk` extension API. `lib/wallet/provider.ts` loads its default export explicitly to handle the published UMD/CJS package correctly. `lib/wallet/varial.ts` validates permission, account and testnet selection, with a bounded detection retry on explicit connection. `lib/wallet/use-wallet.ts` manages connection state and the app's existing controls. Wallet connection alone is not an authenticated application session; profiles and invitations will need signed login challenges when those features are introduced.

## Browser integration

Open the app, select **Connect wallet**, then **Connect Varial**, and approve the extension's access request. The app shows the connected public address. Its disconnect action clears this app's local preference; it does not revoke extension permissions. Only a reconnection preference is saved locally, never a seed phrase or secret key. Silent restoration only runs after a previous explicit connection, and never opens a new approval prompt.

Account and network selection are checked periodically while the app is open and again immediately before and after signing. Wrong-network connections are rejected. The existing app circle reads live state, while the landing-page illustration remains simulated. No CSS or layout redesign is included.

The existing circle action button selects enrollment/deposit, contribution, claim, or expired-circle settlement according to on-chain state. Nonmember wallets can connect but cannot join, contribute, or claim from the fixed-member circle. Circle creation remains unconnected and reports that limitation rather than pretending to deploy a circle.

The client validates the actual prepared transaction's contract, action, member and round before requesting a signature. It compares signed and unsigned transaction hashes before submission. It retains the transaction hash before the send attempt so an ambiguous network error does not cause an automatic resubmission. Activity displays transaction attempts from this session, with a status recheck for pending transactions; this history does not persist after a page reload. Only a successful RPC receipt is displayed as success. A busy RPC that declines to enqueue a transaction is displayed as `NOT_SUBMITTED`.

The automated tests mock extension and RPC responses. Manual extension approval and an end-to-end transaction with funded member wallets still need to be checked in a browser. No automated test signs with or exports the locally generated demo identities.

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

All endpoints disable caching. HTTP status codes distinguish malformed input (400), forbidden origins/members (403), an unfunded account or required restoration (409), invalid content type (415), body size (413), simulation failure (422), and RPC unavailability (503). Errors have the shape `{ "error": { "code": "...", "message": "..." } }`. Unsupported methods, arbitrary contract/RPC overrides, and secret-key fields are rejected. Requests are limited to 4 KB. Monetary values and large ledger integers are decimal strings: never convert token amounts to JavaScript floating-point values.

The body for preparation is:

```json
{
  "source": "GBGR5Y6G6QZGSY7ZUQOZAFDTTLC6MPLK764RDREIU2LKLH5RVZ2HLNDV",
  "method": "contribute",
  "round": 0
}
```

Allowed methods: `join`, `contribute`, `claim`, `flag_missed`, `cancel_expired`. Supply `round` only for `contribute`. It is zero-based and must come from current circle state. For member actions, `source` is both the transaction signer and the contract's member argument; the caller cannot supply another member. Expiry actions are permissionless but still need a funded source account to pay fees.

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

This increment does not include a metadata registry, persistent activity index, profiles, authentication sessions, invitations, deadline automation, arbitrary circle creation, or visual redesign. Public hosting should apply request-rate limits at the hosting layer to protect its RPC budget.
