import { test, expect, type Page } from '@playwright/test';
import { Account, Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { stellarConfig as config } from '../../lib/stellar/config';
import { buildCreation, contractIdFor, creationMemo, parseCreateInput } from '../../lib/stellar/creation';
import { buildInvocation, type PrepareInput } from '../../lib/stellar/transaction';

const key = Keypair.random();
const address = key.publicKey();
const other = Keypair.random().publicKey();
const secondId = Keypair.random().publicKey(); // Only used to derive a valid second C-address below.
const invitedId = contractIdFor(secondId, new Uint8Array(32));
const initial = { id: config.contractId, name: 'Weekend savers', creator: address, members: [address, other], terms: { amount: '10000000', deposit: '5000000', penalty: '2500000', round_seconds: 86400 }, wasmHash: config.wasmHash, transactionHash: 'a'.repeat(64), createdAt: Date.now() };

async function setup(page: Page, options: { connected?: boolean; brokenCircle?: boolean; rejectSign?: boolean; wrongNetwork?: boolean; pending?: boolean; delayedPreparation?: boolean; state?: 'Forming' | 'Active' | 'PayoutPending' | 'Cancelled'; expired?: boolean; actionError?: string } = {}) {
  const records = [initial, { ...initial, id: invitedId, name: 'Invited circle' }];
  const attempts: unknown[] = [];
  const state = { status: options.state || 'Forming', joined: [] as string[], paid: [] as string[], round: 0, claims: (options.state === 'Cancelled' ? { [address]: '5000000' } : {}) as Record<string, string>, deadline: String(Math.floor(Date.now() / 1000) + (options.expired ? -60 : 86400)) };
  let action: PrepareInput | undefined;
  await page.exposeFunction('testSign', (xdr: string) => { const tx = TransactionBuilder.fromXDR(xdr, config.networkPassphrase); tx.sign(key); return tx.toXDR(); });
  await page.addInitScript(({ address, passphrase, connected, rejectSign, pending, contractId }) => {
    if (connected) localStorage.setItem('ajonova.varial.connected', 'true');
    if (pending) localStorage.setItem('ajonova.testnet.transactions.v2', JSON.stringify([{ hash: 'a'.repeat(64), method: 'contribute', source: address, contractId, sequence: '42', submittedAt: Date.now(), expiresAt: Math.floor(Date.now() / 1000) + 120, status: 'PENDING' }]));
    Object.assign(window, { freighter: true });
    window.addEventListener('message', async event => {
      if (event.data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
      const { type, messageId, transactionXdr } = event.data;
      let result: Record<string, unknown> = {};
      if (type === 'REQUEST_ACCESS' || type === 'REQUEST_PUBLIC_KEY') result = { publicKey: address };
      if (type === 'REQUEST_ALLOWED_STATUS') result = { isAllowed: true };
      if (type === 'REQUEST_NETWORK_DETAILS') result = { networkDetails: { network: 'TESTNET', networkPassphrase: passphrase } };
      if (type === 'SUBMIT_TRANSACTION') result = rejectSign ? { apiError: { message: 'User declined transaction' } } : { signedTransaction: await (window as unknown as { testSign(xdr: string): Promise<string> }).testSign(transactionXdr), signerAddress: address };
      window.postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: messageId, ...result }, window.location.origin);
    });
  }, { address, passphrase: options.wrongNetwork ? 'Public Global Stellar Network ; September 2015' : config.networkPassphrase, connected: options.connected, rejectSign: options.rejectSign, pending: options.pending, contractId: config.contractId });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/config') return route.fulfill({ json: config });
    if (path === '/api/circles') return route.fulfill({ json: { circles: records } });
    if (path.endsWith('/activity')) return route.fulfill({ json: { events: [] } });
    if (path === '/api/circles/prepare') {
      const form = route.request().postDataJSON(); attempts.push(form);
      if (options.delayedPreparation) await new Promise(resolve => setTimeout(resolve, 1500));
      const nonce = '1'.repeat(64); const input = parseCreateInput(form); const salt = creationMemo(input, nonce);
      const tx = buildCreation(new Account(address, '10'), input, config.wasmHash, salt, '100');
      const id = contractIdFor(address, salt);
      records.unshift({ ...initial, id, name: form.name, members: form.members });
      return route.fulfill({ json: { unsignedXdr: tx.toXDR(), source: address, contractId: id, networkPassphrase: config.networkPassphrase, expiresAt: Number(tx.timeBounds!.maxTime), salt: Buffer.from(salt).toString('hex'), nonce, intentId: '12345678-1234-1234-1234-123456789abc' } });
    }
    if (path === '/api/circles/register') return route.fulfill({ json: { circle: records[0] } });
    if (path.startsWith('/api/transactions/')) {
      if (action?.method === 'join') state.joined.push(address);
      if (action?.method === 'contribute') state.paid.push(address);
      if (action?.method === 'claim') state.claims[address] = '0';
      if (action?.method === 'retry_payout') { state.status = 'Active'; state.round = 1; }
      if (action?.method === 'cancel_expired') { state.status = 'Cancelled'; state.claims[address] = '5000000'; }
      action = undefined;
      return route.fulfill({ json: { status: 'SUCCESS' } });
    }
    if (path.startsWith('/api/circles/') && path.endsWith('/prepare')) {
      if (options.actionError) return route.fulfill({ status: 409, json: { error: { code: 'INSUFFICIENT_TOKEN', message: options.actionError } } });
      action = route.request().postDataJSON(); attempts.push(action);
      const tx = buildInvocation(new Account(address, '10'), action!, '100', path.split('/')[3]);
      return route.fulfill({ json: { unsignedXdr: tx.toXDR(), source: address, contractId: path.split('/')[3], networkPassphrase: config.networkPassphrase, expiresAt: Number(tx.timeBounds!.maxTime) } });
    }
    if (path.startsWith('/api/circles/')) {
      if (options.brokenCircle && path.endsWith(config.contractId)) return route.fulfill({ status: 503, json: { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'Circle RPC temporarily unavailable.' } } });
      const metadata = records.find(record => record.id === path.split('/').at(-1)) || initial;
      return route.fulfill({ json: { metadata, ledger: 100, circle: { ...metadata.terms, members: metadata.members, missed: [], ...state } } });
    }
    return route.fulfill({ status: 404, json: { error: { message: 'Unexpected test request' } } });
  });
  await page.route(config.rpcUrl + '/**', route => route.fulfill({ json: { jsonrpc: '2.0', id: route.request().postDataJSON().id, result: { status: 'PENDING', hash: 'a'.repeat(64), latestLedger: 100, latestLedgerCloseTime: String(Math.floor(Date.now() / 1000)) } } }));
  return { attempts, records };
}
async function launch(page: Page) { await page.goto('/'); await page.getByRole('button', { name: 'Launch app', exact: true }).first().click(); }

test('invitation URL opens its circle directly', async ({ page }) => {
  await setup(page); await page.goto(`/?circle=${invitedId}`);
  await expect(page.getByRole('heading', { name: 'Invited circle', exact: true })).toBeVisible();
});
test('create dialog lets a disconnected member connect without losing their form', async ({ page }) => {
  await setup(page); await launch(page); await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle');
  await page.getByRole('button', { name: 'Connect wallet first' }).click();
  await expect(page.getByLabel('Circle name')).toHaveValue('Family circle');
  await expect(page.getByLabel(/^Members/)).toHaveValue(address);
  await expect(page.getByRole('button', { name: 'Create circle', exact: true }).last()).toBeEnabled();
});
test('circle list remains usable when the selected circle cannot load', async ({ page }) => {
  await setup(page, { connected: true, brokenCircle: true }); await launch(page);
  await page.getByRole('button', { name: 'My circles', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Invited circle' })).toBeVisible();
});
test('viewing the selected circle does not reset it to a blank loading state', async ({ page }) => {
  await setup(page, { connected: true }); await launch(page);
  await expect(page.getByRole('heading', { name: 'Weekend savers' })).toBeVisible();
  await page.getByRole('button', { name: 'My circles', exact: true }).first().click();
  await page.locator('.circle-list-card').filter({ hasText: 'Weekend savers' }).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('heading', { name: 'Weekend savers' })).toBeVisible({ timeout: 3000 });
});
test('connected creator signs and opens a newly deployed circle', async ({ page }) => {
  const { attempts } = await setup(page, { connected: true }); await launch(page);
  await expect(page.locator('.app-profile')).toContainText(address.slice(0, 5));
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle'); await page.getByLabel(/^Members/).fill(`${address}\n${other}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 12000 });
  await expect(page.getByRole('heading', { name: 'Family circle' })).toBeVisible();
  expect(attempts).toHaveLength(1);
});

test('rejects an invalid penalty before preparing or asking for a signature', async ({ page }) => {
  const { attempts } = await setup(page, { connected: true }); await launch(page);
  await expect(page.locator('.app-profile')).toContainText(address.slice(0, 5));
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle'); await page.getByLabel(/^Members/).fill(`${address}\n${other}`);
  await page.getByLabel('Missed-round penalty').fill('1');
  await page.getByRole('dialog').getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('cannot exceed');
  expect(attempts).toHaveLength(0);
});

test('wallet rejection leaves the draft editable and does not create a pending payment', async ({ page }) => {
  await setup(page, { connected: true, rejectSign: true }); await launch(page);
  await expect(page.locator('.app-profile')).toContainText(address.slice(0, 5));
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle'); await page.getByLabel(/^Members/).fill(`${address}\n${other}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('User declined');
  await expect(page.getByLabel('Circle name')).toBeEnabled();
  expect(await page.evaluate(() => localStorage.getItem('ajonova.testnet.transactions.v2'))).toBeNull();
});

test('pending receipt has an actionable recovery button before another deployment', async ({ page }) => {
  const { attempts } = await setup(page, { connected: true, pending: true }); await launch(page);
  await expect(page.locator('.app-profile')).toContainText(address.slice(0, 5));
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByRole('button', { name: 'Check pending transaction' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Create circle', exact: true })).toBeEnabled();
  expect(attempts).toHaveLength(0);
});

test('wrong-network connection reports a recoverable error without discarding the draft', async ({ page }) => {
  await setup(page, { wrongNetwork: true }); await launch(page);
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle');
  await page.getByRole('button', { name: 'Connect wallet first' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Switch Varial to Stellar Testnet');
  await expect(page.getByLabel('Circle name')).toHaveValue('Family circle');
});

test('creation cannot be dismissed or edited while preparing and submits only once', async ({ page }) => {
  const { attempts } = await setup(page, { connected: true, delayedPreparation: true }); await launch(page);
  await expect(page.locator('.app-profile')).toContainText(address.slice(0, 5));
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await page.getByLabel('Circle name').fill('Family circle'); await page.getByLabel(/^Members/).fill(`${address}\n${other}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByLabel('Circle name')).toBeDisabled(); await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 12000 }); expect(attempts).toHaveLength(1);
});

test('mobile create form stays within the viewport and scrolls to its actions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 680 }); await setup(page); await launch(page);
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  const dialog = page.getByRole('dialog'); const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390); expect(box!.height).toBeLessThanOrEqual(680);
  await page.getByRole('button', { name: 'Connect wallet first' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Connect wallet first' })).toBeVisible();
  await page.screenshot({ path: 'test-results/create-circle-mobile.png' });
});

for (const scenario of [
  { state: 'Forming' as const, button: /^Join · deposit/, after: 'Waiting for members', method: 'join' },
  { state: 'Active' as const, button: /^Contribute /, after: 'Contribution confirmed', method: 'contribute' },
  { state: 'Cancelled' as const, button: /^Claim /, after: 'Cancelled', method: 'claim' },
  { state: 'PayoutPending' as const, button: /^Retry round/, after: 'Contribute 1 USDC', method: 'retry_payout' },
]) test(`${scenario.method} signs the expected action and refreshes on confirmation`, async ({ page }) => {
  const { attempts } = await setup(page, { connected: true, state: scenario.state }); await launch(page);
  await page.getByRole('button', { name: scenario.button }).click();
  await expect(page.getByRole('button', { name: scenario.after, exact: true })).toBeVisible();
  expect(attempts).toHaveLength(1); expect(attempts[0]).toMatchObject({ source: address, method: scenario.method });
});

test('expiry settlement makes the refund claim available', async ({ page }) => {
  const { attempts } = await setup(page, { connected: true, expired: true }); await launch(page);
  await page.getByRole('button', { name: 'Settle expired circle' }).click();
  await expect(page.getByRole('button', { name: 'Claim 0.5 USDC' })).toBeEnabled();
  expect(attempts[0]).toMatchObject({ method: 'cancel_expired' });
});

test('insufficient token balance is surfaced and leaves the action available for retry', async ({ page }) => {
  await setup(page, { connected: true, actionError: 'Insufficient testnet USDC. Fund your token balance first.' }); await launch(page);
  await page.getByRole('button', { name: /^Join · deposit/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Insufficient testnet USDC' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Join · deposit/ })).toBeEnabled();
});

test('browser back returns to the previously selected circle', async ({ page }) => {
  await setup(page, { connected: true }); await launch(page);
  await expect(page.getByRole('heading', { name: 'Weekend savers' })).toBeVisible();
  await page.getByRole('button', { name: 'My circles', exact: true }).first().click();
  await page.locator('.circle-list-card').filter({ hasText: 'Invited circle' }).getByRole('button', { name: 'View' }).click();
  await expect(page.getByRole('heading', { name: 'Invited circle' })).toBeVisible();
  await page.goBack(); await expect(page.getByRole('heading', { name: 'Weekend savers' })).toBeVisible();
});

test('blocked clipboard offers a selectable invitation link', async ({ page }) => {
  await setup(page, { connected: true });
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('Clipboard blocked')) } }); });
  await launch(page); await page.getByRole('button', { name: 'My circles', exact: true }).first().click();
  await page.locator('.circle-list-card').filter({ hasText: 'Invited circle' }).getByRole('button', { name: 'Copy invitation' }).click();
  await expect(page.getByLabel('Copy this invitation link')).toHaveValue(new RegExp(`circle=${invitedId}`));
});

for (const width of [390, 1440]) test(`refined workspace fits a ${width}px viewport across all tabs`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 }); await setup(page, { connected: true }); await launch(page);
  await expect(page.getByRole('heading', { name: 'Weekend savers' })).toBeVisible();
  for (const tab of ['Overview', 'My circles', 'Activity']) {
    await page.getByRole('button', { name: tab, exact: true }).first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `test-results/ui-${width}-${tab.replace(' ', '-').toLowerCase()}.png`, fullPage: true });
  }
});

for (const preference of ['reduce', 'no-preference'] as const) test(`motion preference ${preference} is respected by views and dialogs`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: preference }); await setup(page); await launch(page);
  await expect(page.locator('.workspace-view')).toHaveCSS('animation-name', preference === 'reduce' ? 'none' : 'view-enter');
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('animation-name', preference === 'reduce' ? 'none' : 'dialog-enter');
  await page.getByLabel('Circle name').fill('Motion review');
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
});
