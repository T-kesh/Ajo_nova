# AjoNova

On-chain savings circles inspired by the Nigerian Ajo / Esusu rotating savings tradition.

Members contribute a fixed amount of stablecoin each round. The planned Soroban contract holds the contributions and pays the collected pot to the next member in the rotation. Contributions and payouts will be visible on Stellar.

## Project setup

This initial commit establishes the Next.js and TypeScript project configuration. The application interface will follow in a separate commit; this scaffold alone does not provide a runnable page.

Install dependencies with `npm install`. After the application files are added, use `npm run dev` for development, `npm run typecheck` for TypeScript checks, and `npm run build` for a production build.

## Planned stack

- Next.js, React, and TypeScript
- Soroban smart contracts in Rust
- Freighter wallet and Stellar testnet USDC
- Passkey login as a stretch goal

## Demo goal

Run a three-person circle through three contribution rounds and show each payout on-chain. Live transactions require deployed contracts and funded wallets. A contract cannot force members to make future contributions; default handling and security deposits require explicit design.

## License

Licensed under the [Apache License 2.0](LICENSE).
