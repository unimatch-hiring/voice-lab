const ALLOWED_OPS = new Set([
  "health",
  "list_facts",
  "clear_facts",
  "delete_fact",
  "delete_batch",
  "utterance",
  "cors_rejected",
  "not_found",
  "options",
  "unknown",
]);

const ALLOWED_ERROR_CODES = new Set([
  "invalid_json",
  "invalid_request",
  "invalid_url",
  "invalid_fact_id",
  "payload_too_large",
  "storage_unavailable",
  "internal_error",
]);

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9-]{1,64}$/;

function sanitizeRequestId(value) {
  return typeof value === "string" && SAFE_REQUEST_ID_RE.test(value) ? value : "unknown";
}

function sanitizeOp(value) {
  return typeof value === "string" && ALLOWED_OPS.has(value) ? value : "unknown";
}

function sanitizeStatus(value) {
  return Number.isInteger(value) && value >= 100 && value <= 599 ? value : 500;
}

function sanitizeLatencyMs(value) {
  return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

function sanitizeCount(value) {
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function sanitizeErrorCode(value) {
  return typeof value === "string" && ALLOWED_ERROR_CODES.has(value) ? value : "internal_error";
}

/**
 * @typedef {Object} TelemetrySink
 * @property {(event: {requestId?: string, op?: string, status?: number, latencyMs?: number, addedCount?: number, deletedCount?: number}) => void} recordRequest
 *
 * Vendor-free, non-buffering telemetry sink emitting one single-line JSON record
 * per HTTP request using only bounded operational metadata (zero PII or tokens).
 * @returns {TelemetrySink}
 */
export function createTelemetrySink({ sink = (line) => console.log(line) } = {}) {
  const write = typeof sink === "function" ? sink : (line) => console.log(line);

  return {
    recordRequest({ requestId, op, status, latencyMs, addedCount, deletedCount } = {}) {
      const safeAdded = sanitizeCount(addedCount);
      const safeDeleted = sanitizeCount(deletedCount);
      write(
        JSON.stringify({
          event: "memory_api_request",
          requestId: sanitizeRequestId(requestId),
          op: sanitizeOp(op),
          status: sanitizeStatus(status),
          latencyMs: sanitizeLatencyMs(latencyMs),
          ...(safeAdded > 0 ? { addedCount: safeAdded } : {}),
          ...(safeDeleted > 0 ? { deletedCount: safeDeleted } : {}),
        }),
      );
    },
  };
}

/**
 * @typedef {Object} ErrorReporter
 * @property {(event: {requestId?: string, op?: string, status?: number, code?: string}) => void} reportError
 *
 * Vendor-free error reporter emitting bounded single-line JSON records without
 * raw exception messages, stack traces, query strings, or credentials.
 * @returns {ErrorReporter}
 */
export function createErrorReporter({ sink = (line) => console.error(line) } = {}) {
  const write = typeof sink === "function" ? sink : (line) => console.error(line);

  return {
    reportError({ requestId, op, status, code } = {}) {
      write(
        JSON.stringify({
          event: "memory_server_error",
          requestId: sanitizeRequestId(requestId),
          op: sanitizeOp(op),
          status: sanitizeStatus(status),
          code: sanitizeErrorCode(code),
        }),
      );
    },
  };
}
