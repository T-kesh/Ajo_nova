# AjoNova

<p align="center">
  <img src="public/ajonova-logo.jpeg" alt="AjoNova logo: a yellow and white savings circle above the AjoNova wordmark" width="320" />
</p>

On-chain savings circles inspired by the Nigerian Ajo / Esusu rotating savings tradition.

Members contribute a fixed amount of stablecoin each round. The Soroban contract holds contributions and pays the collected pot to the next member in the rotation. It also escrows security deposits, records missed payments, and settles penalties and individual claims. The contract is deployed on Stellar testnet; the dashboard remains a separate simulated prototype.

## Project setup

The project includes a Next.js and TypeScript frontend with a simulated landing-page example and a testnet app. The app connects Varial, reads the deployed circle, and requests wallet approval for testnet transactions. Circle creation remains a placeholder, and transaction activity is retained only for the current browser session.

Install dependencies with `npm install`, then run `npm run dev` and open http://localhost:3000. Use `npm run typecheck` for TypeScript checks and `npm run build` for a production build.

## Backend integration

Wallet-independent API routes provide current circle state, unsigned transaction preparation, and transaction status. The app connects Varial on testnet and uses these routes for the deployed circle; the landing-page illustration remains simulated. See the [frontend handoff](docs/FRONTEND_HANDOFF.md) for endpoints, signing behavior, cross-origin setup, and local commands.

## Stack

The Rust/Soroban contract lives in [`contracts/`](contracts/README.md), with WSL build instructions, lifecycle documentation, and the verified testnet deployment record. Its current member list contains the three local demo addresses; connecting a different Varial wallet does not add it to that list.

- Next.js, React, and TypeScript
- Soroban smart contracts in Rust
- Varial (formerly Freighter) wallet and Stellar testnet USDC
- Passkey login as a stretch goal

## Demo goal

Run a three-person circle through three contribution rounds and show each payout on-chain. The testnet deployment is ready; its demo wallets still need test USDC before enrollment. A contract cannot force future contributions, and small security deposits provide limited compensation rather than a repayment guarantee.

## License

Licensed under the [Apache License 2.0](LICENSE).
