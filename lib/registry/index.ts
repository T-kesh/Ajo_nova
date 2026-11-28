import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createClient } from '@libsql/client/web';
import { RegistryStore, type CircleRecord } from './store';
import { RemoteRegistry } from './remote';
import { ReadOnlyRegistry } from './readonly';
import { ApiError } from '../stellar/transaction';
import deployment from '../../contracts/deployments/testnet.json';
import demo from '../../contracts/deployments/demo-v2.json';

export const seedCircles: CircleRecord[] = [demo, {
  id: deployment.contract_id, name: 'The Lagos Collective (legacy demo)', creator: deployment.members[0].address,
  members: deployment.members.map(value => value.address), terms: { ...deployment.terms, round_seconds: Number(deployment.terms.round_seconds) },
  wasmHash: deployment.wasm_sha256, transactionHash: deployment.deployment_transaction.hash, createdAt: Date.parse(deployment.deployed_at), legacy: true,
}];
export function createRegistry(environment: NodeJS.ProcessEnv = process.env) {
  if (environment.TURSO_DATABASE_URL) {
    if (!/^(libsql|https):\/\//.test(environment.TURSO_DATABASE_URL)) throw new ApiError(503, 'INVALID_STORAGE_CONFIG', 'TURSO_DATABASE_URL must point to a hosted libSQL database.');
    if (!environment.TURSO_AUTH_TOKEN) throw new ApiError(503, 'INVALID_STORAGE_CONFIG', 'Set TURSO_AUTH_TOKEN on the server to connect the shared circle database.');
    return new RemoteRegistry(createClient({ url: environment.TURSO_DATABASE_URL, authToken: environment.TURSO_AUTH_TOKEN }), seedCircles);
  }
  // Neither /tmp nor the deployment directory can hold durable Vercel records.
  if (environment.VERCEL || environment.AJONOVA_READONLY_REGISTRY === '1') return new ReadOnlyRegistry(seedCircles);
  const directory = resolve(/* turbopackIgnore: true */ environment.AJONOVA_DATA_DIR || '.data');
  mkdirSync(directory, { recursive: true });
  const local = new RegistryStore(join(directory, 'ajonova.sqlite'));
  for (const circle of [...seedCircles].reverse()) local.put(circle);
  return local;
}
let instance: ReturnType<typeof createRegistry> | undefined;
export function registry() { return instance ??= createRegistry(); }
export function requireWritableRegistry() {
  const store = registry();
  if (!store.writable) throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'Circle creation is temporarily unavailable. Configure a shared database for this deployment before creating a new circle.');
  return store;
}
