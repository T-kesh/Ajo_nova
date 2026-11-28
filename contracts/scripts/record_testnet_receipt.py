"""Record the public RPC confirmation for an existing deployment transaction."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import re
from zoneinfo import ZoneInfo

from check_testnet import rpc

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("transaction_hash")
args = parser.parse_args()
if not re.fullmatch(r"[0-9a-f]{64}", args.transaction_hash):
    raise SystemExit("Expected a transaction hash, not a secret key")
receipt = rpc("getTransaction", {"hash": args.transaction_hash})
if receipt["status"] != "SUCCESS":
    raise SystemExit(f"Deployment transaction status: {receipt['status']}")
path = Path(__file__).resolve().parents[1] / "deployments" / "testnet.json"
manifest = json.loads(path.read_text())
manifest["deployment_transaction"] = {
    "hash": args.transaction_hash, "status": receipt["status"], "ledger": receipt["ledger"],
    "explorer": "https://stellar.expert/explorer/testnet/tx/" + args.transaction_hash,
}
manifest["enrollment_deadline_lagos"] = datetime.fromtimestamp(
    int(manifest["initial_state"]["deadline"]), ZoneInfo("Africa/Lagos")
).isoformat()
path.write_text(json.dumps(manifest, indent=2) + "\n")
print(json.dumps(manifest["deployment_transaction"], indent=2))
print("Enrollment deadline (Lagos):", manifest["enrollment_deadline_lagos"])
