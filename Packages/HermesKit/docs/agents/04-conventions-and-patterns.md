# HermesKit: conventions and ownership

## Implemented today

Transport and HTTP interfaces permit test fakes. Keep gateway wire protocol in Gateway/Transport, auth in Auth, state orchestration in Stores and domain behavior in Chat/Rooms/Routines. Cache data can be purged; it is not the gateway source of truth.

Preserve the source patterns at the anchors below. Treat placeholder/sample data as such; do not convert it to a product guarantee. Keep secrets out of client bundles and documentation.

`Trace` (`Diagnostics/Trace.swift`) logs every field public, so its callers pass only durations,
sizes, counts, method names, random IDs, `Trace.tag`s and `Trace.reason` codes. Never words, names,
paths, a gateway's error message or `AppModel.describe`, which can quote the gateway. `Trace.tag`
must stay the same hash as the plugin's `push.tag` (`tests/test_push_trace.py` and `TraceTests` pin
it to one value): it's how one chat is matched across devices and the gateway's log.

`Trace` also keeps its last 400 lines in memory for Report a Problem, which passes each through
`ReportRedaction.traceLine`. That keeps only fields it lists (`keptFields`) with plain values, and
lines whose first word it lists (`keptEvents`): a new field or a new first word stays out of reports
until it's added there, and `chat`, `device` and `id` never go in. An error the UI shows gets a
stable `ErrorCode`; a new code needs a row in `docs/guides/error-codes.md` (`ErrorCodeTests` checks
the fixed ones).

While Record diagnostics is on, `Diagnostics` also appends each `Trace` line to a JSON-lines file
(`DiagnosticsLine` turns it into fields). `Trace.verbose` lines go to that file only, never the
system log or the ring a problem report reads. `DiagnosticsLine.isPlain` is the one filter for
words: no spaces, slashes, quotes, `@` or `:`, at most 40 characters, no run of 20 letters and
digits mixing both (a key or hash), and dots only in a decimal, an event name or a gateway method
(two dots only there, first word from `ReportRedaction.keptMethods`), so no sentence, path, token,
dotted host or IPv4/IPv6 address gets in; a single plain word still does, a host name without dots
included, so Trace's rule for callers is what keeps names out of the file. The turn `id` is the
submission ID the gateway also logs, left as is on purpose so a recording lines up with its log. `Trace.tag` stays
unsalted (the plugin's `push.tag` pins it), so the recorder hashes `chat`, `from` and `device` tags
again with a per-install key kept beside the folder (`DiagnosticsKey`), never in an export. Spans
ended with `logging: false` are written to the file anyway, so every gateway call is timed there.
Off means no file, no buffer and no timers; `scripts/diagnostics-summary` reads an export. The last
run's phase lives in `DiagnosticsRun` beside the folder, written only while recording.

## Maintenance rule

Changes belong in their existing owning module. Add a top-level abstraction only when the current structure cannot clearly own the behavior; update this KB in the same turn.

Source anchors: `Package.swift`, `Sources/HermesKit/Stores/AppModel.swift`, `Sources/HermesKit/Stores/OfflineCache.swift`, `Sources/HermesKit/Auth/TokenStore.swift`, `Sources/HermesKit/Transport/GatewayConnection.swift`, `Sources/HermesKit/Transport/JSONRPCChannel.swift`, `Sources/HermesKit/Gateway/GatewayAddress.swift`.
