# Stellar testnet deployment

Contract: [`CD4FVN2SGK2ZPZMJPW2H47HYOB34APHRTFT7MPCEBFU5MYIIH5UPM42C`](https://stellar.expert/explorer/testnet/contract/CD4FVN2SGK2ZPZMJPW2H47HYOB34APHRTFT7MPCEBFU5MYIIH5UPM42C).

[Deployment transaction](https://stellar.expert/explorer/testnet/tx/927adf8b5f350f40f1c065f4abece81c973bab5e815fc2d26d9f1d0ca2ced83a) confirmed `SUCCESS` in ledger 5969665. The constructor configuration was independently read back and matched the requested token, members, amounts, and duration. The optimized Wasm SHA-256 is `d6dc845c1fee69e833515130252bf7d3e69def235dbe65dfe906892b159f9ed6`.

The [deployment record](deployments/testnet.json) contains only public information. Secret keys remain in the Ubuntu user's Stellar CLI identity store, outside the repository. These generated identities are local demonstration wallets, not the user's Freighter wallets.

## Current state and terms

- Status at deployment: `Forming`, zero joined members, zero contributions.
- Contribution: **1 test USDC** per round.
- Security deposit: **0.5 test USDC** per member.
- Missed-round penalty: **0.25 test USDC**.
- Duration: **24 hours** per round; the deployment also starts a 24-hour enrollment window.
- Enrollment closes **29 November 2026 at 14:19:29 Africa/Lagos**. After that deadline, this instance cannot accept joins; a fresh demonstration needs a new circle instance.
- All three wallets have test XLM for transaction fees and the Circle test-USDC trustline. Their USDC balances were zero at deployment; no deposits or contributions have been submitted.

## Fund the demo

Use the [Circle testnet faucet](https://faucet.circle.com/), select Stellar testnet, and fund each public address below. **3.5 test USDC per wallet** is enough to fund its deposit and all three contributions without relying on its payout. Test XLM does not supply USDC.

| Local CLI alias | Stellar public address |
| --- | --- |
| `ajonova-demo-alice` | `GBGR5Y6G6QZGSY7ZUQOZAFDTTLC6MPLK764RDREIU2LKLH5RVZ2HLNDV` |
| `ajonova-demo-bob` | `GAUZFARDWGTCSI57RO4N6IB4DFSO4X2JXOA5O7NJG6GYBMG2WA5CJGWA` |
| `ajonova-demo-carol` | `GDUIQOKTADYAELHBTMX2DYTFTZ6EAD5BXFWER6YFGP7IYKUCJUCENSB3` |

The verified issuer is `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, from [Circle's official address list](https://developers.circle.com/stablecoins/usdc-contract-addresses). Its testnet Stellar asset contract is `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, resolved using the CLI; the deployed token reports seven decimal places. No custom imitation USDC was minted.

## Invoke after funding

From Ubuntu / WSL, add `~/.local/bin` to PATH if needed. Each member signs its own call using the corresponding local CLI alias:

```sh
stellar contract invoke --network testnet --source-account ajonova-demo-alice \
  --id CD4FVN2SGK2ZPZMJPW2H47HYOB34APHRTFT7MPCEBFU5MYIIH5UPM42C \
  --send=yes -- join --member ajonova-demo-alice
```

Repeat for Bob and Carol using their aliases as both source and member. The last join starts round zero. Each member then calls `contribute --member ALIAS --round 0`, using the same command prefix. After all three contributions, Alice receives 3 test USDC and round one begins. Repeat with round arguments `1` and `2` for Bob's and Carol's payouts. On completion, each member calls `claim --member ALIAS` to recover its deposit.

To inspect state without sending a transaction:

```sh
stellar contract invoke --network testnet --source-account ajonova-demo-alice \
  --id CD4FVN2SGK2ZPZMJPW2H47HYOB34APHRTFT7MPCEBFU5MYIIH5UPM42C \
  --send=no -- get_circle
```

## Deployment tooling

From the repository root inside WSL:

```sh
python3 contracts/scripts/check_testnet.py
python3 contracts/scripts/deploy_testnet.py
```

The preparation script verifies testnet health and protocol compatibility, creates missing local demo identities, funds test XLM, creates missing USDC trustlines, resolves the official USDC contract, and checks its decimals. `--deploy` submits a new deployment only if the manifest does not already contain a contract ID. It deliberately refuses to deploy duplicates. Keep existing deployment records when preparing another circle.

Rebuilding the Wasm uses the commands in [README.md](README.md). `record_testnet_receipt.py TRANSACTION_HASH` records a successful RPC receipt and the enrollment deadline in Lagos time for the deployment manifest. No scripts automatically fund USDC, enroll members, make contributions, commit files, or push the repository.
