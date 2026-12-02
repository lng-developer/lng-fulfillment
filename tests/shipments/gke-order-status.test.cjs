/* eslint-disable @typescript-eslint/no-require-imports -- Intercept the database module before loading the repository. */
const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');
require('tsx/cjs');

const shipment = { id: 'shipment', orderId: 'order', carrierCode: 'GKE_LOGISTICS', carrierShipmentId: 'gke-order', order: {}, items: [] };
const execution = { tenantId: 'tenant', shipmentId: 'shipment', carrierCode: 'GKE_LOGISTICS', actorType: 'USER' };
const load = Module._load;
let tx;
Module._load = function (name, ...args) {
  if (name === '@/shared/db') return { prisma: { $transaction: (run) => run(tx) } };
  return load.call(this, name, ...args);
};
const { updateShipmentExecutionStarted, updateShipmentExecutionSucceeded, updateShipmentTrackingSyncResult } = require('../../src/modules/shipment/repository.ts');
Module._load = load;

test('a successful GKE shipment persists the order transition and history', async () => {
  const history = [];
  tx = {
    shipment: { update: async () => shipment },
    order: { updateMany: async ({ where, data }) => {
      assert.equal(where.tenantId, 'tenant');
      assert.equal(where.id, 'order');
      assert.deepEqual(where.status.in, ['READY_TO_SHIP', 'FULFILLED']);
      assert.equal(data.status, 'IN_PROCESSING');
      return { count: 1 };
    } },
    orderStatusHistory: { create: async ({ data }) => history.push(data.status) },
  };
  await updateShipmentExecutionSucceeded({ ...execution, status: 'TRACKING_PENDING', carrierShipmentId: 'gke-order' });
  assert.deepEqual(history, ['IN_PROCESSING']);
});

test('GKE execution rejects an existing active shipment before another carrier call', async () => {
  tx = {
    order: { updateMany: async () => ({ count: 1 }) },
    shipment: {
      findFirst: async ({ where }) => {
        assert.equal(where.tenantId, 'tenant');
        if (where.id === 'shipment') return shipment;
        assert.equal(where.orderId, 'order');
        assert.equal(where.status.not, 'CANCELLED');
        return { id: 'existing' };
      },
      update: async () => assert.fail('should not start another shipment'),
    },
  };
  await assert.rejects(updateShipmentExecutionStarted(execution), { code: 'CONFLICT' });
});

test('tracking sync repairs an older GKE order only while it is still ready to ship', async () => {
  let status = 'READY_TO_SHIP';
  const history = [];
  tx = {
    shipment: { update: async () => shipment },
    order: { updateMany: async ({ where, data }) => {
      if (!where.status.in.includes(status)) return { count: 0 };
      status = data.status;
      return { count: 1 };
    } },
    orderStatusHistory: { create: async ({ data }) => history.push(data.status) },
  };
  await updateShipmentTrackingSyncResult({ ...execution, status: 'TRACKING_PENDING', statusChanged: false });
  assert.equal(status, 'IN_PROCESSING');
  status = 'SHIPPED';
  await updateShipmentTrackingSyncResult({ ...execution, status: 'DELIVERED', statusChanged: false });
  assert.equal(status, 'SHIPPED');
  assert.deepEqual(history, ['IN_PROCESSING']);
});
