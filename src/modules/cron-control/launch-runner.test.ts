import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { launchTrackingRunner } from './launch-runner';

test('starts existing runner with same lock and control directory', async () => {
  const child = new EventEmitter() as EventEmitter & { unref: () => void };
  let unref = false;
  child.unref = () => { unref = true; };
  let call: unknown[] = [];
  const spawn = (...args: unknown[]) => { call = args; process.nextTick(() => child.emit('spawn')); return child; };
  await launchTrackingRunner('/control', '/app', spawn as never);
  assert.equal(call[0], '/usr/bin/flock');
  assert.deepEqual((call[1] as string[]).slice(0, 3), ['-w', '240', join('/control', 'tracking-cron.lock')]);
  assert.equal((call[2] as { env: Record<string, string> }).env.TRACKING_CRON_APP_DIR, '/app');
  assert.equal(unref, true);
});
test('reports startup failure', async () => {
  const child = new EventEmitter();
  const spawn = () => { process.nextTick(() => child.emit('error', new Error('missing flock'))); return child; };
  await assert.rejects(launchTrackingRunner('/control', '/app', spawn as never));
});
