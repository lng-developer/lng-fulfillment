# GKE Logistics shipment and batch design

## Scope

The first integration covers shipment creation, label retrieval, and tracking for one internal shipment. Batch work should use the same carrier adapter and tenant credential resolver as the single-shipment flow.

The current GKE OpenAPI documentation describes `order/create/`, `label/print/`, and `query/track/` for individual orders. It does not describe a bulk-create endpoint. Treat a batch as orchestration over individual internal shipments; do not invent a carrier bulk endpoint.

## Batch create behavior

- Accept existing tenant-scoped shipment IDs and validate that each shipment is eligible before any carrier call.
- Execute each shipment through the registered `GKE_LOGISTICS` adapter. Reuse the existing confirmation and live-enabled guard.
- Return one result per shipment: internal shipment ID, outcome, carrier order number, tracking number, and a safe error code/message. Never return credentials or raw vendor responses.
- Allow partial success. A failed shipment must not erase successful carrier order numbers from other items.
- Use bounded concurrency and a conservative batch size. Start sequentially until GKE confirms rate limits and duplicate handling.
- The current GKE adapter maps one internal shipment to one GKE parcel. Reject `packageCount > 1` until the platform has explicit per-parcel item allocation; do not duplicate item declarations across parcels.
- Persist each successful carrier order number immediately. On retry, skip already-created shipments unless an explicit reconciliation action confirms the remote order is absent; never blindly re-submit an ambiguous timeout.
- Keep labels as a separate per-shipment action after creation. Label failure must not trigger a second create-order request.

## Batch label and tracking

- Batch label retrieval is a client-side/server orchestration over the existing per-shipment label action, with independent success/failure results. Provide a downloadable archive only after format, size, and retention policy are agreed.
- Tracking uses the existing batch tracking workflow with `carrierCode=GKE_LOGISTICS`; each shipment is queried by GKE `order_num` and normalized to the platform tracking model.
- Preserve tenant scoping for every shipment lookup and credential resolution.

## Operational gates

- Confirm service-code, sender address, parcel fields/units, duplicate behavior, rate limits, and label format with GKE before enabling live credentials.
- Validate against an approved sandbox or vendor test account using mocked tests first; production credentials and live calls are out of scope for local implementation.
- Add a batch endpoint and UI only after its request/result contract and idempotency behavior are approved. The initial integration does not add that batch-create surface.
