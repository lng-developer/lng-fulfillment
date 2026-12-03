import { prisma } from '@/shared/db';
import { resolveCarrierRuntimeCredentials } from '@/modules/carrier';
import { lookupViettelPostOrderShipments } from '@/integrations/viettel-post/adapter';
import { listVpReconciliationOrders, saveVpReplacement } from '@/modules/shipment/viettel-reconciliation.repository';
import { safeLabelUrl } from '@/shared/label-url';
import { readVpSubmission } from '@/shared/vp-submission';

async function main() {
  const [tenantId, orderId, shipmentCode, action] = process.argv.slice(2);
  if (!tenantId || !orderId || !shipmentCode || action !== '--apply') throw new Error('Expected tenant ID, order ID, VP shipment code and --apply.');
  const [order] = await listVpReconciliationOrders(tenantId, [orderId]);
  if (!order) throw new Error('Order is not eligible for reconciliation.');
  const accountId = readVpSubmission(order.metadata)?.carrierAccountId ?? order.shipments[0]?.carrierAccountId;
  if (!accountId) throw new Error('Cannot establish the VP account.');
  const credentials = await resolveCarrierRuntimeCredentials(tenantId, 'VIETTEL_POST', accountId);
  const remote = await lookupViettelPostOrderShipments({ tenantId, credentials }, orderId, fetch, true);
  const active = remote.filter(s => [0, 1, 2, 3].includes(s.status));
  if (active.length !== 1 || active[0].shipmentCode !== shipmentCode) throw new Error('Selected shipment is not the unique active VP shipment.');
  const candidate = { ...active[0], labelUrl: safeLabelUrl(active[0].labelUrl) };
  const shipment = await saveVpReplacement({ tenantId, accountId, order, selection: { candidate, verified: [] }, selectedCarrierShipmentId: shipmentCode, actor: { actorType: 'SYSTEM', actorId: 'operator-selected-vp-sync' } });
  console.log(JSON.stringify({ orderId, shipmentCode, shipmentId: shipment.id }));
}

main().catch(error => { console.error(error instanceof Error ? error.message : 'VP reconciliation failed.'); process.exitCode = 1; }).finally(() => prisma.$disconnect());
