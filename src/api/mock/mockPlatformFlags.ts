/** One public flag seed for both management and product capabilities. */
export const DEFAULT_MOCK_FLAGS: Record<string, unknown>[] = [
  { key: "OWNER_PAUSE", type: "BOOLEAN", booleanValue: true, defaultBooleanValue: true },
  { key: "EXPORT", type: "BOOLEAN", booleanValue: true, defaultBooleanValue: true },
  { key: "UNPAID_CREATION_WINDOW_SECONDS", type: "DURATION_SECONDS", integerValue: "2592000", defaultIntegerValue: "2592000", minimumValue: "1", maximumValue: "31536000" },
  { key: "WIRE_RECONCILIATION_TARGET_SECONDS", type: "DURATION_SECONDS", integerValue: "86400", defaultIntegerValue: "86400", minimumValue: "1", maximumValue: "31536000" },
  { key: "INVITATION_TTL_SECONDS", type: "DURATION_SECONDS", integerValue: "604800", defaultIntegerValue: "604800", minimumValue: "60", maximumValue: "2592000" },
].map(flag => ({ ...flag, version: "1", effectiveAt: "2026-01-01T00:00:00.000Z", owner: flag.key === "EXPORT" ? "issue-service" : flag.key === "WIRE_RECONCILIATION_TARGET_SECONDS" ? "billing-service" : "tenant-service" }));
