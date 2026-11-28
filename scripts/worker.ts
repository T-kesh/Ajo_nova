import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { scValToNative } from '@stellar/stellar-sdk';
import { registry } from '../lib/registry';
import { registerCreation } from '../lib/registry/creation-service';
import { nextAction } from '../lib/registry/maintenance';
import { readRegisteredCircle, server } from '../lib/stellar/chain';
import { ApiError, jsonSafe } from '../lib/stellar/transaction';
import { stellarConfig } from '../lib/stellar/config';
import type { CircleRecord } from '../lib/registry/store';
import type { CircleState } from '../lib/wallet/client';

const execute = promisify(execFile);
const dryRun = process.argv.includes('--dry-run');
const watch = process.argv.includes('--watch');
const store = registry();
const owner = randomUUID();
const alias = process.env.AJONOVA_KEEPER_ALIAS || 'ajonova-demo-alice';
let writes = 0;
async function cli(args: string[]) {
  if (dryRun) { console.log('Would run:', args.join(' ')); return; }
  if (++writes > 10) throw new Error('Worker write budget reached; remaining work resumes next run.');
  // execFile passes argument arrays directly. The CLI, outside the web server,
  // owns its signing key. No secrets or signed envelopes enter SQLite/logs.
  const command = process.platform === 'win32' ? 'wsl.exe' : (process.env.STELLAR_CLI || 'stellar');
  const prefix = process.platform === 'win32' ? ['-d', 'Ubuntu-24.04', '--', '/home/joseph/.local/bin/stellar'] : [];
  const { stdout } = await execute(command, [...prefix, ...args], { timeout: 90000, maxBuffer: 256000, windowsHide: true });
  console.log(stdout.trim().slice(0, 300));
}
async function index(record: CircleRecord) {
  const health = await server.getHealth();
  const checkpoint = await store.checkpoint(record.id);
  if (checkpoint.last_ledger >= health.latestLedger) return;
  let cursor = checkpoint.cursor;
  // RPC retains a limited event window; disclose gaps instead of pretending the
  // index contains events that disappeared while the worker was offline.
  if (checkpoint.last_ledger && checkpoint.last_ledger < health.oldestLedger) {
    await store.saveState(`gap:${record.id}`, { afterLedger: checkpoint.last_ledger, beforeLedger: health.oldestLedger, detectedAt: Date.now() }); cursor = null;
  }
  for (let page = 0; page < 20; page++) {
    const filters = [{ type: 'contract' as const, contractIds: [record.id] }];
    let result;
    try { result = await server.getEvents(cursor ? { filters, cursor, limit: 100 } : { filters, startLedger: Math.max(checkpoint.last_ledger + 1, health.oldestLedger), limit: 100 }); }
    catch (error) {
      // Retention may advance between getHealth and the first event request.
      // Do not discard a pagination cursor: it may point inside a ledger.
      if (cursor || typeof error !== 'object' || !error || !('code' in error) || error.code !== -32600) throw error;
      const fresh = await server.getHealth();
      const startLedger = Math.max(checkpoint.last_ledger + 1, fresh.oldestLedger);
      if (startLedger > fresh.latestLedger) return;
      if (checkpoint.last_ledger && checkpoint.last_ledger < fresh.oldestLedger) await store.saveState(`gap:${record.id}`, { afterLedger: checkpoint.last_ledger, beforeLedger: fresh.oldestLedger, detectedAt: Date.now() });
      result = await server.getEvents({ filters, startLedger, limit: 100 });
    }
    const events = result.events.filter(event => event.inSuccessfulContractCall !== false).map(event => {
      const topics = event.topic.map(value => jsonSafe(scValToNative(value)));
      return { id: event.id, contractId: record.id, ledger: event.ledger, transactionHash: event.txHash, kind: String(topics[0] || 'event'), topics, data: jsonSafe(scValToNative(event.value)) };
    });
    cursor = result.cursor;
    // A full page has not yet traversed through latestLedger.
    const ledger = result.events.length === 100 ? result.events.at(-1)!.ledger : result.latestLedger;
    await store.index(record.id, events, cursor, ledger);
    if (result.events.length < 100) break;
  }
}
async function settle(record: CircleRecord) {
  if (record.legacy || record.wasmHash !== stellarConfig.wasmHash) return;
  let current;
  try { current = await readRegisteredCircle(record); }
  catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'RESTORE_REQUIRED') throw error;
    await cli(['contract', 'restore', '--id', record.id, '--source-account', alias, '--network', 'testnet']);
    await cli(['contract', 'restore', '--wasm-hash', record.wasmHash, '--source-account', alias, '--network', 'testnet']);
    if (dryRun) return;
    current = await readRegisteredCircle(record);
  }
  const now = Math.floor(Date.now() / 1000);
  const action = nextAction(record, current.circle as CircleState, now);
  const key = `action:${record.id}`;
  if (action && now - (await store.state<number>(key) || 0) >= 300) {
    // Persist an attempt before sending, so repeated failures cannot spend
    // unlimited fees. Contract checks make permissionless calls idempotent.
    if (!dryRun) await store.saveState(key, now);
    await cli(['contract', 'invoke', '--id', record.id, '--source-account', alias, '--network', 'testnet', '--', action.method, ...('round' in action ? ['--round', String(action.round)] : [])]);
  }
  const ttlKey = `ttl:${record.id}`;
  if (now - (await store.state<number>(ttlKey) || 0) >= 86400) {
    await cli(['contract', 'invoke', '--id', record.id, '--source-account', alias, '--network', 'testnet', '--', 'maintain']);
    if (!dryRun) await store.saveState(ttlKey, now);
  }
}
async function run() {
  if (!store.writable) throw new Error('The worker requires a shared database or persistent local SQLite storage.');
  if (!await store.acquire('worker', owner, 300)) { console.log('Another worker holds the lease.'); return; }
  let leaseLost = false;
  const heartbeat = setInterval(async () => {
    try { if (!await store.renew('worker', owner)) leaseLost = true; }
    catch { leaseLost = true; }
  }, 30000);
  writes = 0;
  const errors: string[] = [];
  try {
    for (const intent of await store.pendingIntents()) {
      if (leaseLost) throw new Error('Keeper lease lost. Stopping before further actions.');
      try { if ((await server.getTransaction(intent.unsignedHash)).status === 'SUCCESS') await registerCreation(intent.intentId, intent.unsignedHash); }
      catch (error) { errors.push(`Registration ${intent.id}: ${error instanceof Error ? error.message : 'failed'}`); }
    }
    for (const record of await store.list()) {
      if (leaseLost) throw new Error('Keeper lease lost. Stopping before further actions.');
      try { await settle(record); } catch (error) { errors.push(`Maintenance ${record.id}: ${error instanceof Error ? error.message : 'failed'}`); }
      try { await index(record); } catch (error) { errors.push(`Index ${record.id}: ${error instanceof Error ? error.message : JSON.stringify(error).slice(0, 800)}`); }
    }
    await store.saveState('worker', { finishedAt: Date.now(), dryRun, errors, writes });
    console.log(JSON.stringify({ finishedAt: new Date().toISOString(), dryRun, errors, writes }));
  } finally { clearInterval(heartbeat); await store.release('worker', owner); }
}
async function main() { do { await run(); if (watch) await new Promise(resolve => setTimeout(resolve, 60000)); } while (watch); }
void main().catch(error => { console.error(error instanceof Error ? error.message : 'Worker failed'); process.exitCode = 1; });
