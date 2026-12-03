/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins for this CommonJS script. */
const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
/* eslint-enable @typescript-eslint/no-require-imports */

test('runner executes only when due or explicitly requested and records real response', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'tracking-cron-test-'));
  const app = path.join(root, 'app');
  const mod = path.join(app, 'node_modules', '@next', 'env');
  mkdirSync(mod, { recursive: true });
  writeFileSync(path.join(mod, 'index.js'), 'exports.loadEnvConfig=()=>({});');
  const preload = path.join(root, 'fetch.cjs');
  writeFileSync(preload, 'global.fetch=async()=>({ok:true,status:200,json:async()=>({success:true,data:{attempted:3,synced:1,failed:1,matched:2,updated:1,created:0,source:"batch",unprocessedRecords:[{orderId:"ORDER-1",shipmentCode:"VTP-1",reason:"not found",secret:"omit"}],reconciliation:{failedAccounts:1,reviewRequired:2}}})});');
  const env = { ...process.env, TRACKING_CRON_CONTROL_DIR: root, TRACKING_CRON_APP_DIR: app, CRON_SECRET: 'test-only' };
  const script = path.join(__dirname, 'tracking-cron-runner.cjs');
  const run = () => spawnSync(process.execPath, ['--require', preload, script], { env, encoding: 'utf8' });
  const configPath = path.join(root, 'tracking-config.json');
  writeFileSync(configPath, JSON.stringify({ enabled: true, intervalMinutes: 60 }));
  assert.equal(run().status, 0);
  const initial = JSON.parse(readFileSync(path.join(root, 'tracking-status.json'), 'utf8'));
  assert.deepEqual([initial.outcome, initial.httpStatus, initial.attempted, initial.synced, initial.failed], ['success', 200, 3, 1, 1]);
  assert.deepEqual([initial.matched, initial.updated, initial.created, initial.source, initial.failedAccounts, initial.reviewRequired, initial.metricsVersion], [2, 1, 0, "batch", 1, 2, 2]);
  assert.deepEqual(initial.unprocessedRecords, [{orderId:"ORDER-1",shipmentCode:"VTP-1",reason:"not found"}]);
  assert.equal(run().status, 0);
  assert.equal(JSON.parse(readFileSync(path.join(root, 'tracking-status.json'), 'utf8')).startedAt, initial.startedAt);
  writeFileSync(configPath, JSON.stringify({ enabled: true, intervalMinutes: 60, runRequestedAt: new Date(Date.now() + 1000).toISOString() }));
  assert.equal(run().status, 0);
  assert.notEqual(JSON.parse(readFileSync(path.join(root, 'tracking-status.json'), 'utf8')).startedAt, initial.startedAt);
  writeFileSync(configPath, JSON.stringify({ enabled: true, intervalMinutes: 1 }));
  assert.notEqual(run().status, 0);
});
