---
title: "Live system"
description: "Shared server SSE transport: hubs, connections, invalidation events, framing, heartbeat, active-connection limits and cleanup"
---

# Live system

The `live` system is the process-local transport behind long-lived SSE
invalidation streams. It owns hubs, active connections, one change-bus
subscription per hub, SSE framing, heartbeat/retry timing, active-connection
limits and cleanup. It does not read files, resolve tokens, check membership or
choose what a subscriber may see: those decisions belong to the adapter that
owns the hub ([display](display.md) for the public TV).

The transport is in-memory. A hub exists while at least one connection uses it;
closing the last connection removes its listener and timer. A restarted process
has no connections and a client reconnects with a snapshot GET.

## Hubs and connections

An adapter opens a stream with a `hubKey` and tags:

- the first open creates the hub by calling the adapter's `createHub()` hook;
- later opens with the same key reuse that hub, its bus listener and its
  heartbeat timer;
- each connection has an adapter-supplied `meta` value and the tags used for
  the aggregate limits (`ip`, `userId`, `partyId`, `token`).

The hub context exposes its connections and the operations `broadcastChanged`,
`broadcastPing`, `closeAll`, and per-connection `sendChanged`/`close`. This
lets an adapter fan out an invalidation or address one connection without the
transport understanding the domain. The TV adapter currently uses one hub per
display token, while the token-specific checks, relevance and `gone` logic stay
in display.

The core subscribes to the in-process change bus once per hub. It forwards each
bus event to the adapter's `onEvent`; the adapter decides whether to re-read,
broadcast or close. The core serialises only invalidation data supplied by the
adapter—it never serialises a party, roster, scene or character record.

## Event stream

Each accepted connection receives `retry: 3000` and `event: ready` with `{}`.
After that the transport can send:

- `changed` with adapter-supplied invalidation data (the TV sends `{}`);
- `ping` from the 20-second heartbeat (the adapter may revalidate first);
- `gone` before a connection or hub is closed because access was lost.

The default heartbeat broadcasts `ping`; an adapter that needs revalidation,
such as display, supplies `onHeartbeat` and decides whether to ping or close
the hub with `gone`. The response headers are the SSE content type,
`Cache-Control: no-store, no-transform` and `X-Accel-Buffering: no`, combined
with adapter headers such as the TV's security headers.

## Limits and cleanup

`src/lib/live/limits.ts` holds the active-connection policy. The core checks the
total and the present tag dimensions before creating a stream; a dimension that
the adapter did not supply is not counted. `getLiveLimits` reads the validated
`DCS_LIVE_MAX_*` variables and defaults to 1000 active connections per process,
64 per IP, 4 per public token, 8 per account and 24 per table.
Opening-rate limits remain with the adapters (display uses 30 opens per minute
per IP; the table stream uses 30 per minute per IP+user), so the two layers stay
independent: an open-rate refusal happens before the live limit check, and a
live-limit refusal allocates no hub, listener or timer.

The active counters and hubs live on `globalThis` so route chunks and HMR copies
share one registry. A request abort, a stream cancel or a failed write closes
that connection immediately; the same cleanup is idempotent. Removing the last
connection unsubscribes the hub from the change bus and clears its heartbeat.
No listener, timer or connection is left behind.

## Current files

| File                                        | Lines | Responsibility                                                                                                                                    |
| ------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`server.ts`](../../src/lib/live/server.ts) | 356   | Hubs, connection registry, bus subscription, per-connection delivery, SSE framing, heartbeat/retry, active limits and cleanup; `globalThis` state |
| [`types.ts`](../../src/lib/live/types.ts)   | 57    | Public tags, connection, hub, handler and stream option types                                                                                     |
| [`limits.ts`](../../src/lib/live/limits.ts) | 48    | The single active-connection limit policy consumed by the core                                                                                    |
| [`index.ts`](../../src/lib/live/index.ts)   | 14    | The public entry of the system                                                                                                                    |

The transport is imported by display's TV adapter and parties' table adapter (`src/lib/parties/live.ts`). The system declares
`mayDependOn: ["kernel"]` and imports only the kernel's change bus and types;
it must not import storage or a domain system. The live system is registered in
[systems.md](../systems.md) and checked by `npm run systems:check`.

## Related

- [architecture.md](../architecture.md#change-events), [systems.md](../systems.md), [display.md](display.md), [kernel.md](kernel.md), [api.md](../api.md), [decisions.md](../decisions.md), [testing.md](../testing.md)
