# AjoNova

<p align="center">
  <img src="public/ajonova-logo.jpeg" alt="AjoNova logo: a yellow and white savings circle above the AjoNova wordmark" width="320" />
</p>

On-chain savings circles inspired by the Nigerian Ajo / Esusu rotating savings tradition.

Members contribute a fixed amount of stablecoin each round. The Soroban contract holds contributions and pays the collected pot to the next member in the rotation. It also escrows security deposits, records missed payments, and settles penalties and individual claims. The contract is deployed on Stellar testnet; the dashboard remains a separate simulated prototype.

## Project setup

The project includes a Next.js and TypeScript placeholder frontend with circle creation, a demo wallet, simulated contributions and payouts, and activity history. State resets on refresh; no real funds or on-chain transactions are involved.

Install dependencies with `npm install`, then run `npm run dev` and open http://localhost:3000. Use `npm run typecheck` for TypeScript checks and `npm run build` for a production build.

## Backend integration

Wallet-independent API routes provide current circle state, unsigned transaction preparation, and transaction status. See the [frontend handoff](docs/FRONTEND_HANDOFF.md) for endpoints, Varial integration boundaries, cross-origin setup, and local commands. The placeholder dashboard is not connected to these routes yet.

## Stack

The Rust/Soroban contract lives in [`contracts/`](contracts/README.md), with WSL build instructions, lifecycle documentation, and the verified testnet deployment record. It is not connected to the placeholder frontend yet.

- Next.js, React, and TypeScript
- Soroban smart contracts in Rust
- Varial (formerly Freighter) wallet and Stellar testnet USDC
- Passkey login as a stretch goal

## Demo goal

Run a three-person circle through three contribution rounds and show each payout on-chain. The testnet deployment is ready; its demo wallets still need test USDC before enrollment. A contract cannot force future contributions, and small security deposits provide limited compensation rather than a repayment guarantee.

## License

Licensed under the [Apache License 2.0](LICENSE).
