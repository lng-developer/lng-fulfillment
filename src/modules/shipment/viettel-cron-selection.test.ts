import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectLatestViettelRecord } from './viettel-cron-selection';

test('selects newest by creation time regardless of response order', () => {
  const old = { orderId: 'a', dateCreate: '2026-01-01T00:00:00Z' };
  const newest = { orderId: 'a', dateCreate: '2026-01-03T00:00:00Z' };
  assert.equal(selectLatestViettelRecord([old, newest]), newest);
  assert.equal(selectLatestViettelRecord([newest, old]), newest);
});
test('does not guess latest when multiple dates are missing or tied', () => {
  assert.equal(selectLatestViettelRecord([{ dateCreate: null }, { dateCreate: '2026-01-01' }]), null);
  assert.equal(selectLatestViettelRecord([{ dateCreate: '2026-01-01' }, { dateCreate: '2026-01-01' }]), null);
  assert.notEqual(selectLatestViettelRecord([{ dateCreate: null }]), null);
});
