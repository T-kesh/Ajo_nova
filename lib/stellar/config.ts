import deployment from '../../contracts/deployments/testnet.json';
import release from '../../contracts/deployments/contract-v2.json';
import demo from '../../contracts/deployments/demo-v2.json';

// Public deployment metadata only. Chain state is always fetched from RPC.
export const stellarConfig = {
  network: 'testnet',
  networkPassphrase: deployment.network_passphrase,
  rpcUrl: deployment.rpc,
  contractId: demo.id,
  wasmHash: release.wasm_hash,
  token: deployment.token,
  members: deployment.members.map(({ address }) => address),
  deploymentTerms: deployment.terms,
  explorerUrl: `https://stellar.expert/explorer/testnet/contract/${demo.id}`,
} as const;
