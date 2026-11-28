import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { RegistryStore } from './store';
import deployment from '../../contracts/deployments/testnet.json';
import demo from '../../contracts/deployments/demo-v2.json';

let instance: RegistryStore | undefined;
export function registry() {
  if (!instance) {
    const directory = resolve(/* turbopackIgnore: true */ process.env.AJONOVA_DATA_DIR || '.data');
    mkdirSync(directory, { recursive: true });
    instance = new RegistryStore(join(directory, 'ajonova.sqlite'));
    instance.put({ id: deployment.contract_id, name: 'The Lagos Collective (legacy demo)', creator: deployment.members[0].address,
      members: deployment.members.map(value => value.address), terms: { ...deployment.terms, round_seconds: Number(deployment.terms.round_seconds) },
      wasmHash: deployment.wasm_sha256, transactionHash: deployment.deployment_transaction.hash, createdAt: Date.parse(deployment.deployed_at), legacy: true });
    instance.put(demo);
  }
  return instance;
}
