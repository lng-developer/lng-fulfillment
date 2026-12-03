import { AppError } from "@/shared/errors";

export type RestoreInput = { tenantId: string; carrierAccountId: string; credentialId: string; expectedActiveId: string; actorUserId: string };
export type RestoreTransaction = {
  findTarget: () => Promise<{ id: string; status: string; expiresAt: Date | null; encryptedPayload: unknown } | null>;
  findActive: () => Promise<Array<{ id: string }>>;
  rotateActive: () => Promise<number>;
  activateTarget: () => Promise<number>;
  audit: () => Promise<void>;
};

export async function restoreCredentialInTransaction(input: RestoreInput, tx: RestoreTransaction, verify: (payload: unknown) => void) {
  const target = await tx.findTarget();
  if (!target || target.status !== "ROTATED" || !target.encryptedPayload || (target.expiresAt && target.expiresAt <= new Date())) {
    throw new AppError("VALIDATION_ERROR", "Credential cannot be restored.", 400);
  }
  try { verify(target.encryptedPayload); } catch {
    throw new AppError("VALIDATION_ERROR", "Credential cannot be decrypted by this deployment.", 400);
  }
  const active = await tx.findActive();
  if (active.length !== 1 || active[0].id !== input.expectedActiveId || target.id === input.expectedActiveId) {
    throw new AppError("VALIDATION_ERROR", "Active credential changed; refresh before restoring.", 409);
  }
  if (await tx.rotateActive() !== 1 || await tx.activateTarget() !== 1) {
    throw new AppError("VALIDATION_ERROR", "Credential changed; refresh before restoring.", 409);
  }
  await tx.audit();
}
