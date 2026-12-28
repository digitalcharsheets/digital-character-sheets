/**
 * ─── LANDMARK: PARTY LOAD METRICS ───────────────────────────────────────────
 * Небольшой измеритель для сценариев, которым не подходит autocannon:
 * периодические GET разных клиентов, SSE-инвалидации и PATCH-и ведения.
 * Считает только явно переданные запросы; 304 — успешный ответ, а не
 * non-2xx, потому что условный GET — штатный путь стола и ТВ.
 */

function latencyOf(durations) {
  const sorted = [...durations].sort((left, right) => left - right);
  return {
    p50: round(percentile(sorted, 0.5), 3),
    p95: round(percentile(sorted, 0.95), 3),
    p97_5: round(percentile(sorted, 0.975), 3),
    p99: round(percentile(sorted, 0.99), 3),
    max: round(sorted[sorted.length - 1] ?? 0, 3),
  };
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Линейная интерполяция квантиля по возрастающему массиву. */
export function percentile(sorted, quantile) {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * quantile;
  const lower = Math.floor(position);
  const upper = Math.min(sorted.length - 1, lower + 1);
  const rest = position - lower;
  return sorted[lower] + (sorted[upper] - sorted[lower]) * rest;
}

export class RequestMetrics {
  constructor() {
    this.total = 0;
    this.bytes = 0;
    this.errors = 0;
    this.non2xx = 0;
    this.timeouts = 0;
    this.durations = [];
    this.statuses = new Map();
    this.kinds = new Map();
  }

  kind(name) {
    let entry = this.kinds.get(name);
    if (!entry) {
      entry = {
        requests: 0,
        bytes: 0,
        errors: 0,
        non2xx: 0,
        durations: [],
      };
      this.kinds.set(name, entry);
    }
    return entry;
  }

  record({ kind, status, ms, bytes = 0 }) {
    this.total += 1;
    this.bytes += bytes;
    this.durations.push(ms);
    this.statuses.set(
      String(status),
      (this.statuses.get(String(status)) ?? 0) + 1,
    );
    const entry = this.kind(kind);
    entry.requests += 1;
    entry.bytes += bytes;
    entry.durations.push(ms);
    if (status >= 400) {
      this.non2xx += 1;
      entry.non2xx += 1;
    }
  }

  recordError({ kind, ms: _ms, timeout = false }) {
    this.total += 1;
    this.errors += 1;
    if (timeout) this.timeouts += 1;
    const entry = this.kind(kind);
    entry.requests += 1;
    entry.errors += 1;
  }

  latency() {
    return latencyOf(this.durations);
  }

  statusCodeStats() {
    return Object.fromEntries(
      [...this.statuses.entries()].map(([code, count]) => [code, { count }]),
    );
  }

  kindSummary() {
    return Object.fromEntries(
      [...this.kinds.entries()].map(([name, entry]) => [
        name,
        {
          requests: entry.requests,
          bytes: entry.bytes,
          errors: entry.errors,
          non2xx: entry.non2xx,
          latencyMs: latencyOf(entry.durations),
        },
      ]),
    );
  }

  summary() {
    return {
      requests: { total: this.total },
      latency: this.latency(),
      errors: this.errors,
      non2xx: this.non2xx,
      timeouts: this.timeouts,
      statuses: Object.fromEntries(this.statuses.entries()),
      bytes: this.bytes,
    };
  }
}

export { round };
