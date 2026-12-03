import assert from "node:assert/strict";
import test from "node:test";
import { parseLifecycleHoldList } from "./selection-policy";

test("limits hold mode to one tenant and excludes exactly the saved event ids", () => {
  assert.deepEqual(parseLifecycleHoldList('{"tenantId":"tenant-a","ids":["old-1","old-2"]}', "tenant-a"), ["old-1", "old-2"]);
});

test("fails closed for a different tenant, malformed file, or invalid entries", () => {
  assert.throws(() => parseLifecycleHoldList('{"tenantId":"tenant-b","ids":["old-1"]}', "tenant-a"));
  assert.throws(() => parseLifecycleHoldList('invalid', "tenant-a"));
  assert.throws(() => parseLifecycleHoldList('{"tenantId":"tenant-a","ids":[null]}', "tenant-a"));
});
