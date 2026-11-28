"""Publish the corrected contract code on testnet; never replace the legacy deployment record."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

from check_testnet import check
from deploy_testnet import cli

check()
wasm = Path.home() / '.cache/ajonova-target/wasm32v1-none/release/ajonova_savings_circle.wasm'
expected = hashlib.sha256(wasm.read_bytes()).hexdigest()
actual = cli('contract', 'upload', '--wasm', str(wasm), '--source-account', 'ajonova-demo-alice', '--network', 'testnet')
if actual != expected:
    raise RuntimeError('Uploaded code hash does not match the built artifact')
output = Path(__file__).resolve().parents[1] / 'deployments/contract-v2.json'
output.write_text(json.dumps({'wasm_hash': actual, 'version': 2, 'network': 'testnet', 'published_at': datetime.now(timezone.utc).isoformat()}, indent=2) + '\n')
print('Verified v2 code hash:', actual)
