// Explicit testnet smoke test. Uses the existing local CLI demo identity, never
// reads its secret, and persists only public deployment receipts.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import { rpc, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig } from '../lib/stellar/config';
import { validatePreparedCreation, validateSignedTransaction } from '../lib/wallet/client';

async function main() {
  const base = process.env.AJONOVA_APP_URL || 'http://localhost:3001';
  const form = { source: stellarConfig.members[0], name: 'AjoNova v2 demo', members: stellarConfig.members,
    amount: '1', deposit: '0.5', penalty: '0.25', roundSeconds: 86400 };
  const response = await fetch(`${base}/api/circles/prepare`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
  const prepared = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(prepared));
  validatePreparedCreation(prepared, form);
  const { stdout } = await promisify(execFile)('wsl.exe', ['-d', 'Ubuntu-24.04', '--', '/home/joseph/.local/bin/stellar', 'tx', 'sign', '--sign-with-key', 'ajonova-demo-alice', '--network', 'testnet', prepared.unsignedXdr], { timeout: 30000, windowsHide: true });
  const signed = validateSignedTransaction(prepared, stdout.trim(), prepared.contractId);
  const server = new rpc.Server(stellarConfig.rpcUrl, { timeout: 15000, headers: { 'User-Agent': 'AjoNova/0.2' } });
  const hash = Buffer.from(signed.hash()).toString('hex');
  console.log('Deploying:', prepared.contractId, 'transaction:', hash);
  const sent = await server.sendTransaction(TransactionBuilder.fromXDR(signed.toXDR(), stellarConfig.networkPassphrase));
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') throw new Error(`Submission rejected: ${sent.status}`);
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = await server.getTransaction(hash);
    if (result.status === 'FAILED') throw new Error('Deployment failed on-chain.');
    if (result.status === 'SUCCESS') {
      const registration = await fetch(`${base}/api/circles/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ intentId: prepared.intentId, transactionHash: hash }) });
      const record = await registration.json();
      if (!registration.ok) throw new Error(JSON.stringify(record));
      await writeFile('contracts/deployments/demo-v2.json', JSON.stringify(record.circle, null, 2) + '\n');
      console.log('Registered:', JSON.stringify(record.circle)); return;
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  throw new Error(`Receipt still pending: ${hash}. The maintenance worker can finish registration.`);
}
void main().catch(error => { console.error(error.message); process.exitCode = 1; });
