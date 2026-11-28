# AjoNova

<p align="center">
  <img src="public/ajonova-logo.jpeg" alt="AjoNova logo: a yellow and white savings circle above the AjoNova wordmark" width="320" />
</p>

On-chain savings circles inspired by the Nigerian Ajo / Esusu rotating savings tradition.

Members contribute a fixed amount of stablecoin each round. The planned Soroban contract holds the contributions and pays the collected pot to the next member in the rotation. Contributions and payouts will be visible on Stellar.

## Project setup

The project includes a Next.js and TypeScript placeholder frontend with circle creation, a demo wallet, simulated contributions and payouts, and activity history. State resets on refresh; no real funds or on-chain transactions are involved.

Install dependencies with `npm install`, then run `npm run dev` and open http://localhost:3000. Use `npm run typecheck` for TypeScript checks and `npm run build` for a production build.

## Planned stack

- Next.js, React, and TypeScript
- Soroban smart contracts in Rust
- Freighter wallet and Stellar testnet USDC
- Passkey login as a stretch goal

## Demo goal

Run a three-person circle through three contribution rounds and show each payout on-chain. Live transactions require deployed contracts and funded wallets. A contract cannot force members to make future contributions; default handling and security deposits require explicit design.

## License

Licensed under the [Apache License 2.0](LICENSE).
