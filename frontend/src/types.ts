export type AuthState = "ONLINE_AUTHED" | "OFFLINE_CACHED_IDENTITY" | "REAUTH_REQUIRED" | "UNKNOWN";

export type OpKind = "EDIT" | "RESOLUTION" | "RESTORE" | "UI";

export type OutboxState =
  | "created"
  | "pending"
  | "in_flight"
  | "acked"
  | "conflict"
  | "rejected"
  | "resolved"
  | "superseded"
  | "discarded";

export type FieldValue = string | boolean | number | null;

export type DocumentState = {
  schemaVersion: number;
  fields: Record<string, FieldValue>;
};

export type UiState = {
  activeStep: number;
  activeTab: "details" | "statement" | "review";
  filters: { status: string };
};

export type LocalSession = {
  id: string;
  name: string;
  status: "ACTIVE" | "ARCHIVED";
  serverVersion: number;
  serverState: DocumentState;
  localState: DocumentState;
  uiState: UiState;
  lastCloudSyncAt: string | null;
  recoveryStatus: "OK" | "NEEDS_ATTENTION" | "PENDING";
};

export type OutboxOp = {
  operationId: string;
  sessionId: string;
  kind: OpKind;
  state: OutboxState;
  attempts: number;
  nextAttemptAt: number;
  baseVersion: number;
  payload: unknown;
  payloadHash: string;
  supersedes?: string | null;
  createdAt: number;
  lastError?: string;
  conflictId?: string;
  rejectCode?: string;
};

export type OpLogEntry = {
  operationId: string;
  sessionId: string;
  kind: OpKind;
  history: { status: string; at: number; detail?: string }[];
  createdAt: number;
};

export type Identity = {
  userId: number;
  email: string;
  displayName: string;
  lastAuthAt: string;
};

export type MetricRow = {
  id?: number;
  ts: number;
  type: string;
  value: number;
};
