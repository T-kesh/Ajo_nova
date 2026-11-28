import deployment from '../../contracts/deployments/testnet.json';

// Public deployment metadata only. Chain state is always fetched from RPC.
export const stellarConfig = {
  network: 'testnet',
  networkPassphrase: deployment.network_passphrase,
  rpcUrl: deployment.rpc,
  contractId: deployment.contract_id,
  token: deployment.token,
  members: deployment.members.map(({ address }) => address),
  deploymentTerms: deployment.terms,
  explorerUrl: `https://stellar.expert/explorer/testnet/contract/${deployment.contract_id}`,
} as const;
