import assert from "node:assert/strict";
import { restoreCredentialInTransaction } from "../../src/modules/carrier/credential-restore";

const input = { tenantId: "tenant-1", carrierAccountId: "account-1", credentialId: "old", expectedActiveId: "current", actorUserId: "admin" };

function fixture() {
  const calls: string[] = [];
  const target = { id: "old", status: "ROTATED", expiresAt: null, encryptedPayload: { value: "encrypted" } };
  const tx = {
    findTarget: async () => target,
    findActive: async () => [{ id: "current" }],
    rotateActive: async () => { calls.push("rotate"); return 1; },
    activateTarget: async () => { calls.push("activate"); return 1; },
    audit: async () => { calls.push("audit"); },
  };
  return { calls, target, tx };
}

async function main() {
  const good = fixture();
  await restoreCredentialInTransaction(input, good.tx, () => {});
  assert.deepEqual(good.calls, ["rotate", "activate", "audit"]);
  const wrongKey = fixture();
  await assert.rejects(() => restoreCredentialInTransaction(input, wrongKey.tx, () => { throw new Error("bad key"); }));
  assert.deepEqual(wrongKey.calls, []);
  const stale = fixture();
  stale.tx.findActive = async () => [{ id: "someone-else" }];
  await assert.rejects(() => restoreCredentialInTransaction(input, stale.tx, () => {}));
  assert.deepEqual(stale.calls, []);
  const expired = fixture();
  Object.assign(expired.target, { expiresAt: new Date(0) });
  await assert.rejects(() => restoreCredentialInTransaction(input, expired.tx, () => {}));
  const disabled = fixture();
  disabled.target.status = "DISABLED";
  await assert.rejects(() => restoreCredentialInTransaction(input, disabled.tx, () => {}));
  console.log("credential restore tests passed");
}
void main();
