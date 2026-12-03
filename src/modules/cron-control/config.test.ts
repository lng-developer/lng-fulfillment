import assert from "node:assert/strict";
import test from "node:test";
import { validateCronConfig } from "./config";

test("accepts only supported intervals and boolean enabled", () => {
  assert.deepEqual(validateCronConfig({ enabled: true, intervalMinutes: 60 }), { enabled: true, intervalMinutes: 60 });
  for (const value of [0, 1, 17, 999, "60", null]) assert.throws(() => validateCronConfig({ enabled: true, intervalMinutes: value }));
  assert.throws(() => validateCronConfig({ enabled: "false", intervalMinutes: 60 }));
  assert.throws(() => validateCronConfig({ enabled: true, intervalMinutes: 60, command: "malicious" }));
});
