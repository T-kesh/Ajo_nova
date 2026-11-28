"""Read-only network preflight; refuses a non-testnet network or incompatible protocol."""
import json
import urllib.request

RPC = "https://soroban-testnet.stellar.org"
PASSPHRASE = "Test SDF Network ; September 2015"


def rpc(method, params=None):
    data = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}).encode()
    request = urllib.request.Request(RPC, data=data, headers={"Content-Type": "application/json", "User-Agent": "AjoNova/0.1", "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=30) as response:
        result = json.load(response)
    if "error" in result:
        raise RuntimeError(result["error"])
    return result["result"]


def check():
    network = rpc("getNetwork")
    if network.get("passphrase") != PASSPHRASE:
        raise RuntimeError("RPC is not Stellar testnet")
    if int(network.get("protocolVersion", 0)) < 28:
        raise RuntimeError(f"SDK 28 requires protocol >=28; network reports {network.get('protocolVersion')}")
    health = rpc("getHealth")
    if health.get("status") != "healthy":
        raise RuntimeError(f"Testnet RPC is not healthy: {health}")
    return {"rpc": RPC, "network": network, "health": health}


if __name__ == "__main__":
    print(json.dumps(check(), indent=2))
