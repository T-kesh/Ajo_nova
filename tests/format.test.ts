import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPreview, formatToken, isPositiveAmount, scaleUnits } from '../lib/format';

test('formats base units without floating-point conversion', () => {
  assert.equal(formatToken('150000000', 7, 'USDC'), '15 USDC');
  assert.equal(formatToken('10000000', 7, 'USDC'), '1 USDC');
  assert.equal(formatToken('123456789012345678', 7, 'USDC'), '12,345,678,901.23 USDC');
  assert.equal(formatToken('0', 7, 'USDC'), '0 USDC');
});

test('never renders a non-zero balance as zero', () => {
  assert.equal(formatToken('1', 7, 'USDC'), '<0.01 USDC');
  assert.equal(formatToken('10000001', 7, 'USDC'), '1.00 USDC');
  assert.equal(formatToken('5000000', 7, 'USDC'), '0.5 USDC');
});

test('scales base units by whole counts exactly', () => {
  assert.equal(scaleUnits('10000000', 3), '30000000');
  assert.equal(scaleUnits('170141183460469231731687303715884105727', 2), '340282366920938463463374607431768211454');
  assert.equal(scaleUnits('10000000', 0), '0');
  assert.equal(scaleUnits('not-a-number', 3), '0');
});

test('detects positive claim amounts safely', () => {
  assert.equal(isPositiveAmount('1'), true);
  assert.equal(isPositiveAmount('0'), false);
  assert.equal(isPositiveAmount('garbage'), false);
});

test('keeps the preview estimate bounded to two decimals', () => {
  assert.equal(formatPreview(150), '150');
  assert.equal(formatPreview(149.999), '150');
  assert.equal(formatPreview(Number.NaN), '0');
});
