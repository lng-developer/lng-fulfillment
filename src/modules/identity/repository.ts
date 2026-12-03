import type { MembershipStatus, TenantRole, UserStatus } from "@prisma/client";
import { getDatabaseSchemaIdentifier, prisma, withShipmentQueryClient } from "@/shared/db";

export async function findUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      status: true,
    },
  });
}

export async function findUserById(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
    },
  });
}

export async function findUserWithPasswordById(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      passwordHash: true,
      status: true,
    },
  });
}

export async function updateUserPasswordHash(userId: string, passwordHash: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
    select: { id: true },
  });
}

export async function createSession(
  userId: string,
  tokenHash: string,
  expiresAt: Date,
) {
  return prisma.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });
}

export async function findSessionByTokenHash(tokenHash: string) {
  return prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      lastUsedAt: true,
      createdAt: true,
    },
  });
}

export async function findSessionContextByTokenHash(tokenHash: string) {
  return prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          status: true,
          memberships: {
            orderBy: {
              createdAt: "asc",
            },
            select: {
              tenantId: true,
              role: true,
              status: true,
              tenant: {
                select: {
                  name: true,
                  slug: true,
                  status: true,
                },
              },
            },
          },
          platformAdmin: {
            select: {
              role: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

export async function findTenantAccessSessionByTokenHash(tokenHash: string) {
  return prisma.session.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      expiresAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          status: true,
          memberships: {
            where: {
              status: "ACTIVE",
              tenant: {
                status: "ACTIVE",
              },
            },
            orderBy: {
              createdAt: "asc",
            },
            take: 1,
            select: {
              tenantId: true,
              role: true,
              status: true,
            },
          },
        },
      },
    },
  });
}

type TenantAccessSessionRow = {
  id: string;
  expiresAt: Date;
  lastUsedAt: Date | null;
  userId: string;
  userStatus: UserStatus;
  membershipTenantId: string | null;
  membershipRole: TenantRole | null;
  membershipStatus: MembershipStatus | null;
  membershipTieCount: bigint | null;
};

// Resolve the same session and first active membership in one database trip.
// Tenant selection is identity resolution; business data is still tenant-scoped.
export async function findTenantAccessSessionByTokenHashSingleQuery(tokenHash: string) {
  const schema = getDatabaseSchemaIdentifier();
  const rows = await withShipmentQueryClient((client) => client.$queryRaw<TenantAccessSessionRow[]>`
    SELECT s."id", s."expiresAt", s."lastUsedAt",
      u."id" AS "userId", u."status"::text AS "userStatus",
      m."tenantId" AS "membershipTenantId", m."role"::text AS "membershipRole",
      m."status"::text AS "membershipStatus", m."tieCount" AS "membershipTieCount"
    FROM ${schema}."Session" s
    JOIN ${schema}."User" u ON u."id" = s."userId"
    LEFT JOIN LATERAL (
      SELECT membership."tenantId", membership."role", membership."status",
        COUNT(*) OVER (PARTITION BY membership."createdAt") AS "tieCount"
      FROM ${schema}."TenantMembership" membership
      JOIN ${schema}."Tenant" tenant ON tenant."id" = membership."tenantId"
      WHERE membership."userId" = u."id"
        AND membership."status" = 'ACTIVE'
        AND tenant."status" = 'ACTIVE'
      ORDER BY membership."createdAt" ASC
      LIMIT 1
    ) m ON TRUE
    WHERE s."tokenHash" = ${tokenHash}
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return null;
  // The existing Prisma lookup does not define a tie-breaker. Preserve its
  // selection rather than choosing a potentially different tenant or role.
  if (Number(row.membershipTieCount ?? 0) > 1) {
    return findTenantAccessSessionByTokenHash(tokenHash);
  }
  const memberships = row.membershipTenantId && row.membershipRole && row.membershipStatus
    ? [{ tenantId: row.membershipTenantId, role: row.membershipRole, status: row.membershipStatus }]
    : [];
  return {
    id: row.id,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    user: { id: row.userId, status: row.userStatus, memberships },
  };
}

export async function deleteSessionByTokenHash(tokenHash: string) {
  await prisma.session.deleteMany({
    where: { tokenHash },
  });
}

export async function updateSessionLastUsed(tokenHash: string, useShipmentPool = false) {
  const args = {
    where: { tokenHash },
    data: { lastUsedAt: new Date() },
  };
  if (useShipmentPool) {
    await withShipmentQueryClient((client) => client.session.updateMany(args));
  } else {
    await prisma.session.updateMany(args);
  }
}

export async function getUserTenantMemberships(userId: string) {
  return prisma.tenantMembership.findMany({
    where: { userId },
    select: {
      tenantId: true,
      role: true,
      status: true,
      tenant: {
        select: {
          name: true,
          slug: true,
          status: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
}

export async function getUserPlatformAdmin(userId: string) {
  return prisma.platformAdmin.findUnique({
    where: { userId },
    select: {
      role: true,
      status: true,
    },
  });
}
