import { test, expect } from '@playwright/test';
import { stellarConfig } from '../../lib/stellar/config';

test.skip(process.env.AJONOVA_READONLY_REGISTRY !== '1', 'Run with AJONOVA_READONLY_REGISTRY=1 to exercise the serverless fallback.');

test('serverless API serves circles and config without a writable data directory', async ({ request }) => {
  const response = await request.get('/api/circles'); expect(response.status()).toBe(200);
  const body = await response.json(); expect(body.storage).toEqual({ mode: 'readonly', writable: false });
  expect(body.circles).toHaveLength(2); expect(body.circles[0].id).toBe(stellarConfig.contractId);
  const config = await request.get('/api/config'); expect(config.status()).toBe(200);
  expect((await config.json()).storage.writable).toBe(false);
  const activity = await request.get(`/api/circles/${stellarConfig.contractId}/activity`);
  expect(activity.status()).toBe(200); expect((await activity.json()).indexed).toBe(false);
});
test('serverless creation fails clearly before constructing or signing a deployment', async ({ request }) => {
  const response = await request.post('/api/circles/prepare', { data: { source: stellarConfig.members[0], name: 'Hosted circle', members: stellarConfig.members, amount: '1', deposit: '0.5', penalty: '0.25', roundSeconds: 86400 } });
  expect(response.status()).toBe(503); expect((await response.json()).error.code).toBe('STORAGE_NOT_CONFIGURED');
});
test('circle list works in the browser and read-only creation is explained', async ({ page }) => {
  await page.route(`**/api/circles/${stellarConfig.contractId}`, route => route.fulfill({ json: { ledger: 100, circle: { status: 'Forming', amount: '10000000', deposit: '5000000', penalty: '2500000', members: stellarConfig.members, joined: [], paid: [], claims: {}, round: 0, deadline: String(Math.floor(Date.now() / 1000) + 86400) }, metadata: { name: 'AjoNova v2 demo' } } }));
  await page.goto('/'); await page.getByRole('button', { name: 'Launch app', exact: true }).first().click();
  await page.getByRole('button', { name: 'My circles', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'AjoNova v2 demo', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Create circle', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Circle creation unavailable' })).toBeDisabled();
  await expect(page.getByRole('dialog')).toContainText('currently read-only');
});
