# Testnet operations

The app now defaults to the corrected circle in `contracts/deployments/demo-v2.json`:
`CB4DCZTX7ZMZ42LHLXHUDTRPJ2LNBXSOC4M73AAU774BW26C7JAF7WUP`.
Its deployment receipt is `0b1cbf785983857c182efe31e22f8bc2de665b59170652281e9b2ab000743c61`.
The original deployment is preserved as a legacy circle. New joins and contributions to that instance are disabled by the API; existing settlement and claims remain available.

## Storage and hosting

Use Node 24 or later. SQLite uses WAL mode at `.data/ajonova.sqlite`, or inside `AJONOVA_DATA_DIR`. Both the Next.js process and worker must use the same persistent directory. Back up the database using SQLite's backup API or stop both processes and copy the database together with its WAL files. Do not commit this directory.

This setup is suitable for one application host with persistent storage. Ephemeral/serverless filesystems and independent replicas do not share this registry. Move the store to a shared database before scaling across hosts. HTTPS and a reverse proxy with request limits are needed for a public deployment. Enable `AJONOVA_TRUST_PROXY=1` only if that proxy overwrites `X-Forwarded-For`. Otherwise the API applies a shared 600 requests/minute ceiling; trusted client IPs receive 120/minute. Circle preparations also have a 10/hour limit per source wallet. Requests are streamed with a 4 KB bound.

## Maintenance worker

```sh
npm run worker -- --dry-run
npm run worker
npm run worker -- --watch
```

One run recovers confirmed deployment registrations, retries pending payouts, settles expired circles, extends instance/code TTL daily, restores archived instance/code when simulation requests it, and indexes contract events. `--watch` repeats every minute. `--dry-run` still updates local indexing/registration, but sends no transactions. There is no public HTTP endpoint that can trigger keeper signing.

The worker uses the Stellar CLI identity selected by `AJONOVA_KEEPER_ALIAS` (default `ajonova-demo-alice`). On Windows it invokes the existing Ubuntu-24.04 CLI; on Linux it invokes `STELLAR_CLI` or `stellar`. Keys remain in the CLI identity store, outside the web server. Use a dedicated funded testnet keeper identity when hosting this service. Never copy secret keys into the repo or frontend environment variables.

The SQLite lease prevents two workers from running simultaneously. It renews every 30 seconds and expires after five minutes if a process crashes. Keeper calls are limited to ten writes per run; failed payout attempts have a five-minute cooldown. Financial automation excludes legacy or unrecognized code versions. Check `GET /api/worker/status` for the last completed run and errors. Alert if the worker has not completed in five minutes or reports repeated failures. A process supervisor must restart the worker after crashes and reboot; a terminal on a sleeping laptop is not continuous hosting.

Example systemd service on an always-on Linux host (adjust paths/user):

```ini
[Unit]
Description=AjoNova testnet keeper and event indexer
After=network-online.target
Wants=network-online.target

[Service]
User=ajonova
WorkingDirectory=/srv/ajonova
Environment=AJONOVA_DATA_DIR=/var/lib/ajonova
Environment=AJONOVA_KEEPER_ALIAS=ajonova-testnet-keeper
Environment=STELLAR_CLI=/usr/local/bin/stellar
ExecStart=/usr/bin/npm run worker -- --watch
Restart=always
RestartSec=15
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Configure the web service with the same `AJONOVA_DATA_DIR`. Install the CLI and fund its public keeper address with test XLM before enabling the service. This repository does not provision an external server or claim the worker is hosted continuously.

## Event history and retention

Events and the RPC cursor are committed atomically, with event-ID deduplication. Activity pagination uses both ledger and event ID, so events sharing a ledger are not skipped. `GET /api/circles/{id}/activity` returns `nextCursor`; pass its `before` and `beforeId` on the next request. The UI shows the latest 50 confirmed events plus local wallet attempts.

RPC event history is finite. If the worker falls behind retention, the endpoint exposes a `gap` instead of claiming complete history. Previously stored events remain available; recovering missing historical events requires an archive provider. Testnet resets also require publishing a new release and updating deployment records.

## Financial and wallet checks

The new demo was deployed, read back, recovered through the registry worker, and maintained on-chain. The demo wallets still require test USDC before joining. Contract tests cover full rotations and blocked payout settlement, but a funded three-person browser walkthrough and real Varial popup approval remain manual checks.

Run `npm test`, `npm run typecheck`, `npm run build`, and the Rust tests/Clippy when changing the contract. Deposits provide bounded compensation; they do not guarantee repayment after an early payout. A pending payout is not a missed contribution: expiry refunds every contributor and deposit without penalties.
