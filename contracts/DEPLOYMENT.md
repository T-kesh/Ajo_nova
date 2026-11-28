# Stellar testnet deployment

Contract: [`CB4DCZTX7ZMZ42LHLXHUDTRPJ2LNBXSOC4M73AAU774BW26C7JAF7WUP`](https://stellar.expert/explorer/testnet/contract/CB4DCZTX7ZMZ42LHLXHUDTRPJ2LNBXSOC4M73AAU774BW26C7JAF7WUP).

[Deployment transaction](https://stellar.expert/explorer/testnet/tx/0b1cbf785983857c182efe31e22f8bc2de665b59170652281e9b2ab000743c61) confirmed `SUCCESS` in ledger 5970752. The constructor configuration was independently read back and matched the requested token, members, amounts, and duration. The optimized Wasm SHA-256 is `8ac83f69b9b08edc9ca962f1f5f970e4690e4cdcbe1b53794980542a455d56c7`.

The [deployment record](deployments/demo-v2.json) contains only public information. Secret keys remain in the Ubuntu user's Stellar CLI identity store, outside the repository. These generated identities are local demonstration wallets, not the user's Freighter wallets.

The original deployment remains recorded in `deployments/testnet.json` as a legacy instance. The app now defaults to v2, which retains final contributions when payout is blocked and supports permissionless retries, TTL maintenance and safe pending-payout expiry refunds. See [operations](../docs/OPERATIONS.md) for the worker.

## Current state and terms

- Status at deployment: `Forming`, zero joined members, zero contributions.
- Contribution: **1 test USDC** per round.
- Security deposit: **0.5 test USDC** per member.
- Missed-round penalty: **0.25 test USDC**.
- Duration: **24 hours** per round; the deployment also starts a 24-hour enrollment window.
- Enrollment closes **29 November 2026 at 15:50:04 Africa/Lagos**. After that deadline, this instance cannot accept joins; a fresh demonstration needs a new circle instance.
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
  --id CB4DCZTX7ZMZ42LHLXHUDTRPJ2LNBXSOC4M73AAU774BW26C7JAF7WUP \
  --send=yes -- join --member ajonova-demo-alice
```

Repeat for Bob and Carol using their aliases as both source and member. The last join starts round zero. Each member then calls `contribute --member ALIAS --round 0`, using the same command prefix. After all three contributions, Alice receives 3 test USDC and round one begins. Repeat with round arguments `1` and `2` for Bob's and Carol's payouts. On completion, each member calls `claim --member ALIAS` to recover its deposit.

To inspect state without sending a transaction:

```sh
stellar contract invoke --network testnet --source-account ajonova-demo-alice \
  --id CB4DCZTX7ZMZ42LHLXHUDTRPJ2LNBXSOC4M73AAU774BW26C7JAF7WUP \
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
