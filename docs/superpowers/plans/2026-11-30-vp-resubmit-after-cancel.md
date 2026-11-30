# VP resubmission after cancellation — implementation plan

Goal: resend a cancelled VP shipment without changing the marketplace order ID or losing shipment history.
Architecture: keep VP orderId equal to the marketplace order ID; use persisted orderReferenceId BASE-R2/R3 for replacement attempts. Reuse order/shipment JSON metadata, existing shipping claim, carrier verification and UI. No schema changes.

Evidence: supplied EPACKET API document says orderReferenceId is a String and enforces duplicate prevention; orderId is a String (max 30 chars) without duplicate checking. Check suffix acceptance on staging with synthetic data; never infer production success from a mock.

- [x] Atomic claim/reserve: derive next reference only from verified cancelled shipments; reuse pending reference after failure; prevent account changes during an ambiguous attempt. Persist before network call. Keep old identifiers/history.
- [x] Adapter: send original orderId and separate reference; reconcile exact reference before resending; reject ambiguous/active other attempts. Preserve reference in success/failure metadata; bounded calls.
- [x] API/UI: expose reference/attempt in order detail; explain reset and show replacement reference in single/batch forms and history. Keep original order search/webhooks unchanged because orderId stays original.
- [x] Tests: cancellation gates, attempts, concurrency, failed retry reuse, account boundaries, reference recovery/no duplicate POST, unchanged original orderId, UI; typecheck/lint/build.
- [x] Report evidence and limits; no production migrations or unrequested deployment.


## Verification and boundaries
- Provider document confirms orderReferenceId is a String with duplicate prevention; orderId is not duplicate checked. Read-only production detail confirmed the cancelled shipment stores the same original value in both fields.
- Staging OAuth worked, but shipment-list and merchandise endpoints failed before any create POST. Suffix acceptance has not been proven with a live creation. User selected code/UI only; no production shipment or mapping was changed.
- Added stable per-account reservation and a 120-second overall carrier deadline. Fresh in-flight reservations block reset and background recovery. After 10 minutes, exact-reference/account recovery can restore active or cancelled interrupted attempts; unknown remote attempts must be synchronized before reset.
- Preserve original orderId for callbacks; webhook accepts an exact persisted reference as an alternative identifier, never suffix stripping. Generic VP draft execution redirects to the guarded order workflow.
- Local mocked tests cover references, reservation tenant/cancellation gates, timeout/retry without a second create, stale detail status, reset, recovery, webhook and search. UI covers single/batch reference display. No schema migration.
