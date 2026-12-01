# Viettel Post Tracking Account Selection Design

## Intent

Allow an operator to choose which active Viettel Post carrier account is used
for a bulk tracking sync. This prevents the sync from always using the tenant's
default Viettel Post account.

## Scope

- Add an account selector to the Viettel Post shipment tab.
- Load the tenant's safe carrier-account summaries already used by Settings and
  shipment creation; no credentials are sent to the browser.
- Pass an optional `carrierAccountId` through the existing bulk-sync client,
  route, and shipment service.
- Resolve credentials and the Viettel Post shipment-list request with that
  selected account.
- Keep the current default-account behavior when no account is selected.

## Non-goals

- Changing which account is marked default.
- Saving a per-user or per-shipment selection.
- Changing Etsy or YunExpress synchronization.
- Creating, updating, or exposing carrier credentials.

## Chosen Approach

Use a dropdown containing active `VIETTEL_POST` account display names on the
Viettel Post tab. Selecting one is a one-run choice. The server receives its
opaque account ID and validates that it belongs to the current tenant, has the
Viettel Post carrier code, and is active before resolving credentials.

Other considered approaches:

- Require changing the default account before sync: rejected because it changes
  shared tenant configuration and does not support staging/production switching
  per run.
- Auto-sync every account: rejected because it expands carrier API traffic and
  introduces account-to-order matching rules beyond this request.

## Behaviour

1. With no selection, the UI calls the current endpoint unchanged and it uses
   the default active Viettel Post account.
2. With a selection, the UI calls the same endpoint with
   `carrierAccountId=<opaque ID>`.
3. The route validates the account ID format and forwards it to
   `syncTrackingBatch`.
4. The service resolves the selected account for both the OAuth token and the
   Viettel Post order-list request. A different-tenant, disabled, or non-Viettel
   account returns the existing safe validation/carrier error and makes no
   carrier request.
5. The success toast identifies the selected account, so the operator can tell
   which environment was queried.

## Files Expected to Change

- `src/components/shipments/ShipmentsTable.tsx` — selector and selection-aware
  sync action.
- `src/lib/api/shipments.ts` — optional account ID request parameter.
- `src/app/api/shipments/tracking/batch/route.ts` — parse and validate the
  optional account ID.
- `src/modules/shipment/service.ts` — propagate account choice through the
  Viettel Post bulk sync and credential resolution.
- Focused tests beside the affected service/UI pattern.

## Verification

- A failing test proves a selected account is propagated to the Viettel Post
  resolver instead of default resolution.
- A failing test proves a missing selection preserves default behavior.
- A focused UI/API test proves the selected opaque ID is included in the
  request, without rendering credentials.
- Run the repository's applicable typecheck and focused test commands. No live
  carrier API is called by automated tests.
