# AjoNova savings-circle contract

One immutable circle per deployed Soroban contract, using Soroban SDK 28.0.0 and standard token transfers. Deployed and verified on Stellar testnet, with a Varial-connected app using the backend API. See [deployment instructions and funding](DEPLOYMENT.md) and the [public deployment record](deployments/testnet.json).

## Linux / WSL

Enter `wsl -d Ubuntu-24.04` from PowerShell, then:

```sh
cd /mnt/c/Users/USER/Desktop/Ajo_nova/contracts
rustup target add wasm32v1-none
# Stellar CLI is already installed in this development environment.
export PATH="$HOME/.local/bin:$PATH"
export CARGO_TARGET_DIR="$HOME/.cache/ajonova-target"
cargo test --workspace --locked
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
stellar contract build
```

SDK 28 requires Stellar CLI v25.2.0 or later for Wasm builds. Native tests use Cargo. New environments can install the CLI following the [official setup instructions](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup). The artifact is `$CARGO_TARGET_DIR/wasm32v1-none/release/ajonova_savings_circle.wasm`. This Linux cache survives WSL restarts, unlike `/tmp`.

## Interface

| Entry point | Behavior |
| --- | --- |
| `__constructor(token, members, amount, round_seconds, deposit, penalty)` | Fix token, payout order, round contribution, duration, security deposit, and missed-round penalty. Accept 2-10 distinct members; positive contribution and deposit; penalty greater than zero and no greater than deposit; duration 1-2,678,400 seconds (31 days). Reject arithmetic overflow. |
| `get_circle()` | Return configuration, joined and paid members, recorded misses, charged penalties, claim balances, current round, deadline, and status. Extend instance TTL. |
| `join(member)` | Require that member's signature and transfer their security deposit into escrow. The last member joining starts round zero. |
| `contribute(member, round)` | Require the member's signature and fixed contribution before the deadline. The last contribution pays the scheduled pot and advances the round. Deposits stay in escrow. |
| `flag_missed()` | After an active round expires, persist missing members and emit a `missed` event once per member. Permissionless and idempotent. After cancellation, return the recorded list. |
| `cancel_expired()` | Permissionlessly settle an expired enrollment or active round. Calculate refunds, deposit deductions, and compensation in state, without external token transfers. Permanently cancel the circle. |
| `get_claimable(member)` | Return that address's available claim amount (zero before settlement or after claiming). |
| `claim(member)` | Require the claimant's signature and transfer their full available refund/compensation. Failed transfers preserve their entitlement; another member can still claim independently. |

## Identity

The demo uses invited members and signed Stellar wallets. Membership and payment history identify a wallet within this circle. They do not establish legal identity, prove one wallet per person, or follow a person across wallets. There is no identity provider, NIN/BVN collection, or biometric flow. Human uniqueness verification can be added separately later.

## Deposits and penalties

All token amounts are base units, not display amounts. For a token with seven decimals, 50 tokens is `500000000`. Select the verified USDC contract for the intended network during deployment; accepting a token address does not establish that it is trustworthy or USDC.

1. Joining escrows the configured deposit in the same token as contributions. Every member must fund their deposit before the circle becomes active.
2. Enrollment has its own deadline: deployment timestamp plus `round_seconds`. If it expires before everyone joins, cancellation makes only the deposits actually received claimable. No missed-payment flags or penalties apply to unfinished enrollment.
3. Successful rounds pay only the contribution pot. Deposits remain untouched. After every member receives a pot, each member can claim their full deposit.
4. An active-round miss is determined by the absence of a recorded contribution at the deadline. Flagging does not itself slash funds. Cancellation records all misses and deducts the fixed penalty from each missing member's deposit, provided at least one member contributed that round.
5. The penalty pool goes equally to the contributors in the failed round, alongside their contribution refunds and full deposits. Rounding remainders are assigned one base unit at a time in the configured payout order, independent of join order or claim order. Nothing goes to an administrator.
6. If everyone misses, there are no contributors to compensate: penalties are waived, deposits are returned, and every member remains flagged. Cancellation permanently ends the circle; it does not fund a replacement payout or continue the rotation.
7. Claims are calculated once, and each claim can be withdrawn once. Earlier completed payouts remain final.

Example in base units: three members, contribution 50, deposit 10, penalty 5. If two contribute and one misses, the contract holds 130. The two contributors can claim 63 and 62; the missing member can claim 5. The total remains 130. After a successful full cycle, all three receive their original deposits back.

A small deposit provides limited compensation, not a repayment guarantee. A member who receives an early payout may owe more in future contributions than their entire deposit. Wallet signatures and identity verification do not eliminate that exposure.

## Events and operational boundaries

Typed events: `joined`, `paid`, `payout`, `deferred`, `missed`, `penalty`, `cancel`, and `claimed`. Recorded misses and slashed members remain queryable through `get_circle` after cancellation. There is no administrator withdrawal, editable configuration, or upgrade method.

- Rounds are zero-based. Each new round starts immediately after payout. Its deadline is that transaction's ledger timestamp plus the duration. Contributions are rejected at the exact deadline; flagging and cancellation are then permitted.
- Someone must submit the deadline transaction. Contracts do not wake up on a timer. The final contribution attempts payout immediately. A blocked recipient leaves all contributions recorded in `PayoutPending`; anyone can call `retry_payout(round)` during a fresh grace period. If it expires, cancellation refunds contributions and deposits without missed-member flags or penalties.
- Token restrictions, frozen balances, clawbacks, or dishonest token contracts can prevent transfers. Individual claims isolate a frozen recipient, but cannot make that recipient's token transferable. A failed contribution is not recorded as paid, regardless of the external reason for failure.
- Only ordinary exact-value token transfers are supported, without fees or rebasing. Unexpected tokens sent directly to the contract are not counted toward pots or deposits and currently have no recovery path.
- Calls extend instance TTL with a threshold of 604,800 ledgers and extension of 1,209,600 ledgers. `maintain` extends both instance and code TTL. The separate maintenance worker handles daily calls and archival restoration; simulations alone do not persist TTL changes.
- The app deploys one contract per circle and stores a persistent off-chain circle/event registry. Cross-circle reputation and passkey login are not included. The frontend wallet connection supports the Varial browser extension. The deployment script prepares a three-wallet testnet circle only.

## Verification

Native tests use a registered Stellar asset contract and check complete rotations, custody conservation, unanimous consent and deposit funding, failed transfers, authorization, stale rounds, deadline boundaries, enrollment refunds, persistent misses, fixed penalties, exact compensation rounding, frozen and repeated claims, full-deposit penalties, and invalid configuration. Authorization mocking is confined to tests; dedicated tests disable it to confirm signatures are required and deadline settlement is permissionless.
