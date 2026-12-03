'use strict';
/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins for this CommonJS script. */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
/* eslint-enable @typescript-eslint/no-require-imports */
const directory = process.env.TRACKING_CRON_CONTROL_DIR;
const appDir = process.env.TRACKING_CRON_APP_DIR;
if (!directory || !appDir) throw new Error('Tracking cron configuration missing');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Load Next.js from the configured app directory.
require(path.join(appDir, 'node_modules/@next/env')).loadEnvConfig(appDir);
const allowed = [15, 30, 60, 120, 360, 720, 1440];
const config = JSON.parse(fs.readFileSync(path.join(directory, 'tracking-config.json'), 'utf8'));
if (typeof config.enabled !== 'boolean' || !allowed.includes(config.intervalMinutes)) throw new Error('Invalid tracking cron configuration');
if (!config.enabled) process.exit(0);
let previous = null;
try { previous = JSON.parse(fs.readFileSync(path.join(directory, 'tracking-status.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const lastStart = Date.parse(previous?.startedAt || '');
const requested = Date.parse(config.runRequestedAt || '');
const now = Date.now();
if (Number.isFinite(lastStart) && now - lastStart < config.intervalMinutes * 60_000 && !(Number.isFinite(requested) && requested > lastStart)) process.exit(0);
if (!process.env.CRON_SECRET) throw new Error('Cron secret missing');
function saveStatus(status) {
  const temp = path.join(directory, `.tracking-status-${randomUUID()}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(status), { flag: 'wx', mode: 0o600 });
  fs.renameSync(temp, path.join(directory, 'tracking-status.json'));
}
const startedAt = new Date(now).toISOString();
saveStatus({ startedAt, outcome: 'running' });
fetch('http://127.0.0.1:3100/api/cron/viettel-post', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(240_000) })
  .then(async (response) => {
    const body = await response.json().catch(() => null);
    const data = body && typeof body.data === 'object' && body.data ? body.data : {};
    const counts = {};
    for (const key of ['attempted', 'synced', 'failed', 'matched', 'updated', 'created']) if (Number.isSafeInteger(data[key]) && data[key] >= 0) counts[key] = data[key];
    if (data.source === 'batch' || data.source === 'fallback') counts.source = data.source;
    if (data.reconciliation && Number.isSafeInteger(data.reconciliation.failedAccounts)) counts.failedAccounts = data.reconciliation.failedAccounts;
    if (data.reconciliation && Number.isSafeInteger(data.reconciliation.reviewRequired)) counts.reviewRequired = data.reconciliation.reviewRequired;
    if (counts.source) counts.metricsVersion = 2;
    if (data.selectionPolicy === 'latest_in_page') counts.selectionPolicy = data.selectionPolicy;
    if (Array.isArray(data.unprocessedRecords)) counts.unprocessedRecords = data.unprocessedRecords.slice(0, 200).filter(item => item && typeof item.orderId === 'string' && typeof item.shipmentCode === 'string' && typeof item.reason === 'string').map(({orderId, shipmentCode, reason}) => ({orderId: orderId.slice(0, 200), shipmentCode: shipmentCode.slice(0, 200), reason: reason.slice(0, 300)}));
    saveStatus({ startedAt, finishedAt: new Date().toISOString(), outcome: response.ok && body?.success === true ? 'success' : 'failed', httpStatus: response.status, ...counts });
    if (!response.ok || body?.success !== true) process.exitCode = 1;
  })
  .catch(() => { saveStatus({ startedAt, finishedAt: new Date().toISOString(), outcome: 'failed' }); process.exitCode = 1; });
