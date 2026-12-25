import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Offline verification for Tenurely signed audit exports.
 *
 * Each event is hashed over a canonical JSON form that includes the previous
 * event hash, forming a hash chain that starts at "genesis". Checkpoints and
 * the bundle itself carry HMAC-SHA256 signatures. Signature checks use the
 * signing secret from AUDIT_SIGNING_SECRET; when it is unset, the local
 * development default is used.
 */

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function hmacSha256Hex(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    const out: Record<string, unknown> = {};
    for (const [key, nested] of entries) out[key] = sortValue(nested);
    return out;
  }
  return value;
}

export const LOCAL_AUDIT_SIGNING_SECRET = "tenurely-local-audit-signing-secret";

export function auditSigningSecret(): string {
  return process.env.AUDIT_SIGNING_SECRET?.trim() || LOCAL_AUDIT_SIGNING_SECRET;
}

export type CanonicalAuditEvent = {
  orgId: string;
  seq: number;
  type: string;
  actorType: string;
  actorId: string | null;
  agentId: string | null;
  subjectType: string | null;
  subjectId: string | null;
  payload: Record<string, unknown>;
  occurredAt: string;
  prevHash: string;
};

export function hashAuditEvent(input: CanonicalAuditEvent): string {
  return sha256Hex(
    stableStringify({
      org_id: input.orgId,
      seq: input.seq,
      type: input.type,
      actor_type: input.actorType,
      actor_id: input.actorId,
      agent_id: input.agentId,
      subject_type: input.subjectType,
      subject_id: input.subjectId,
      payload: input.payload,
      occurred_at: input.occurredAt,
      prev_hash: input.prevHash,
    }),
  );
}

export function signCheckpoint(input: { orgId: string; fromSeq: number; toSeq: number; headHash: string }): string {
  return hmacSha256Hex(
    auditSigningSecret(),
    stableStringify({
      org_id: input.orgId,
      from_seq: input.fromSeq,
      to_seq: input.toSeq,
      head_hash: input.headHash,
    }),
  );
}

export type AuditVerificationResult = {
  valid: boolean;
  checkedEvents: number;
  firstBadSeq: number | null;
  signatureValid: boolean;
};

export function verifyAuditExport(bundle: unknown): AuditVerificationResult {
  if (!bundle || typeof bundle !== "object") {
    return { valid: false, checkedEvents: 0, firstBadSeq: null, signatureValid: false };
  }
  const value = bundle as {
    orgId?: string;
    events?: Array<Record<string, unknown>>;
    checkpoints?: Array<Record<string, unknown>>;
    signature?: string;
    bundle?: Record<string, unknown>;
  };
  const root = (value.bundle ?? value) as typeof value;
  const events = Array.isArray(root.events) ? root.events : [];
  let prev = "genesis";
  let firstBadSeq: number | null = null;
  for (const event of events) {
    const seq = Number(event.seq);
    const prevHash = String(event.prevHash ?? event.prev_hash ?? "");
    const eventHash = String(event.eventHash ?? event.hash ?? event.event_hash ?? "");
    if (prevHash !== prev) {
      firstBadSeq = seq;
      break;
    }
    const expected = hashAuditEvent({
      orgId: String(event.orgId ?? event.org_id ?? root.orgId ?? ""),
      seq,
      type: String(event.type ?? ""),
      actorType: String(event.actorType ?? event.actor_type ?? ""),
      actorId: (event.actorId ?? event.actor_id ?? null) as string | null,
      agentId: (event.agentId ?? event.agent_id ?? null) as string | null,
      subjectType: (event.subjectType ?? event.subject_type ?? null) as string | null,
      subjectId: (event.subjectId ?? event.subject_id ?? null) as string | null,
      payload: ((event.payload ?? {}) as Record<string, unknown>) ?? {},
      occurredAt: String(event.occurredAt ?? event.occurred_at ?? ""),
      prevHash,
    });
    if (expected !== eventHash) {
      firstBadSeq = seq;
      break;
    }
    prev = eventHash;
  }

  const checkpoints = Array.isArray(root.checkpoints) ? root.checkpoints : [];
  const checkpointsValid = checkpoints.every((checkpoint) => {
    const expected = signCheckpoint({
      orgId: String(root.orgId ?? ""),
      fromSeq: Number(checkpoint.fromSeq ?? checkpoint.from_seq),
      toSeq: Number(checkpoint.toSeq ?? checkpoint.to_seq),
      headHash: String(checkpoint.headHash ?? checkpoint.head_hash ?? ""),
    });
    return safeEqualHex(expected, String(checkpoint.signature ?? ""));
  });

  let signatureValid = true;
  if (typeof root.signature === "string") {
    const { signature: _ignored, ...unsigned } = root;
    signatureValid = safeEqualHex(hmacSha256Hex(auditSigningSecret(), stableStringify(unsigned)), root.signature);
  }

  return {
    valid: firstBadSeq == null && checkpointsValid && signatureValid,
    checkedEvents: events.length,
    firstBadSeq,
    signatureValid,
  };
}
