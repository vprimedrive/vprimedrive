import type { Prisma } from '@prisma/client';
import type { Tx } from './prisma';

export interface AuditInput {
  actorType: 'user' | 'admin' | 'system' | 'provider';
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  meta?: Prisma.InputJsonValue;
  ip?: string | null;
}

/** Writes an audit row. Pass the transaction client so the row commits (or rolls back) with the change it records. */
export function audit(db: Tx, a: AuditInput) {
  return db.auditLog.create({ data: { ...a, actorId: a.actorId ?? null, ip: a.ip ?? null } });
}
