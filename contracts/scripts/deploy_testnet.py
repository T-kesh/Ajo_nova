"""Prepare demo wallets and optionally deploy AjoNova, exclusively to Stellar testnet.

No secrets are read into this script or written to the repository. Stellar CLI stores
demo identities in the Ubuntu user's ~/.config/stellar directory.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import urllib.error
import urllib.request

from check_testnet import check

ROOT = Path(__file__).resolve().parents[1]
CONFIG = Path.home() / ".config" / "stellar"
MANIFEST = ROOT / "deployments" / "testnet.json"
ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"
ASSET = "USDC:" + ISSUER
ALIASES = ["ajonova-demo-alice", "ajonova-demo-bob", "ajonova-demo-carol"]
STELLAR = shutil.which("stellar") or str(Path.home() / ".local" / "bin" / "stellar")


def cli(*args, optional=False):
    result = subprocess.run(
        [STELLAR, *args, "--config-dir", str(CONFIG)] if "--" not in args else
        [STELLAR, "--config-dir", str(CONFIG), *args],
        cwd=ROOT, text=True, capture_output=True, timeout=180,
    )
    if result.returncode:
        if optional:
            return None
        raise RuntimeError(result.stderr.strip() or result.stdout.strip())
    if result.stderr.strip():
        print(result.stderr.strip(), flush=True)
    return result.stdout.strip()


def account(address):
    request = urllib.request.Request(
        "https://horizon-testnet.stellar.org/accounts/" + address,
        headers={"User-Agent": "AjoNova/0.1", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return None
        raise


def save(manifest):
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--deploy", action="store_true", help="Submit the contract deployment after preparation")
    args = parser.parse_args()
    if not Path(STELLAR).exists():
        raise RuntimeError("Add ~/.local/bin to PATH to locate Stellar CLI")
    print("Checking testnet health and protocol...", flush=True)
    network = check()
    print(f"Healthy testnet; protocol {network['network']['protocolVersion']}", flush=True)
    if MANIFEST.exists():
        prior = json.loads(MANIFEST.read_text())
        if prior.get("contract_id"):
            print(f"Existing deployment: {prior['contract_id']}. Refusing to deploy a duplicate.")
            return

    wallets = []
    for alias in ALIASES:
        address = cli("keys", "address", alias, optional=True)
        if address is None:
            print(f"Generating local demo identity {alias}...", flush=True)
            cli("keys", "generate", alias)
            address = cli("keys", "address", alias)
        if not re.fullmatch(r"G[A-Z2-7]{55}", address):
            raise RuntimeError("Unexpected public address from Stellar CLI")
        info = account(address)
        if info is None:
            print(f"Funding test XLM for {alias}: {address}", flush=True)
            cli("keys", "fund", alias, "--network", "testnet")
            info = account(address)
        if not info:
            raise RuntimeError(f"Testnet account not found after funding: {address}")
        trusted = any(b.get("asset_code") == "USDC" and b.get("asset_issuer") == ISSUER for b in info["balances"])
        if not trusted:
            print(f"Creating test-USDC trustline for {alias}...", flush=True)
            cli("tx", "new", "change-trust", "--source-account", alias,
                "--network", "testnet", "--line", ASSET)
            info = account(address)
        balance = next((b["balance"] for b in info["balances"]
                        if b.get("asset_code") == "USDC" and b.get("asset_issuer") == ISSUER), "0")
        wallets.append({"alias": alias, "address": address, "usdc_balance": balance})

    token = cli("contract", "id", "asset", "--asset", ASSET, "--network", "testnet")
    if not re.fullmatch(r"C[A-Z2-7]{55}", token):
        raise RuntimeError("Unexpected token contract ID")
    # Verify the issuer-bound SAC exists and uses seven decimal places.
    decimals = cli("contract", "invoke", "--id", token, "--source-account", ALIASES[0],
                   "--network", "testnet", "--send=no", "--", "decimals")
    if int(json.loads(decimals)) != 7:
        raise RuntimeError("Unexpected USDC decimal precision")
    manifest = {
        "network": "testnet", "rpc": network["rpc"],
        "network_passphrase": network["network"]["passphrase"],
        "protocol_version": network["network"]["protocolVersion"],
        "prepared_at": datetime.now(timezone.utc).isoformat(),
        "token": {"code": "USDC", "issuer": ISSUER, "contract_id": token, "decimals": 7},
        "members": wallets,
        "terms": {"amount": "10000000", "deposit": "5000000", "penalty": "2500000", "round_seconds": 86400},
        "status": "prepared",
    }
    save(manifest)
    print(json.dumps(manifest, indent=2), flush=True)
    if not args.deploy:
        print("Prepared. Add --deploy to submit the contract deployment.")
        return

    target = Path.home() / ".cache" / "ajonova-target"
    wasm = target / "wasm32v1-none" / "release" / "ajonova_savings_circle.wasm"
    if not wasm.exists():
        raise RuntimeError(f"Build the contract first with CARGO_TARGET_DIR={target} stellar contract build")
    print("Deploying three-member testnet circle...", flush=True)
    members = json.dumps([w["address"] for w in wallets])
    contract_id = cli("contract", "deploy", "--wasm", str(wasm), "--source-account", ALIASES[0],
                      "--network", "testnet", "--", "--token", token, "--members", members,
                      "--amount", "10000000", "--round_seconds", "86400", "--deposit", "5000000", "--penalty", "2500000")
    if not re.fullmatch(r"C[A-Z2-7]{55}", contract_id):
        raise RuntimeError(f"Unexpected deployment result: {contract_id}")
    # Persist the ID immediately, so a failed verification never causes a duplicate deployment.
    manifest.update(contract_id=contract_id, status="deployed_unverified",
                    wasm_sha256=hashlib.sha256(wasm.read_bytes()).hexdigest(),
                    deployed_at=datetime.now(timezone.utc).isoformat())
    save(manifest)
    state = json.loads(cli("contract", "invoke", "--id", contract_id, "--source-account", ALIASES[0],
                           "--network", "testnet", "--send=no", "--", "get_circle"))
    # i128/u64 may be JSON strings depending on the CLI's XDR conversion.
    for key, value in manifest["terms"].items():
        if int(state[key]) != int(value):
            raise RuntimeError(f"Deployed {key} differs from requested configuration")
    if state["token"] != token or state["members"] != [w["address"] for w in wallets]:
        raise RuntimeError("Deployed token or members differ from requested configuration")
    manifest.update(status="deployed_verified", initial_state=state)
    save(manifest)
    print(f"Verified deployment: {contract_id}", flush=True)


if __name__ == "__main__":
    main()
