# Architecture pattern library

Named layouts for boxes-and-arrows work. Pick one in
[architecture-diagram-mode](architecture-diagram-mode.md) phase S3, or mark
`custom` and justify in one line.

Patterns are **skillator-native** (ported from excalidraw / blueprint ideas, not
vendored skills).

| Id | Name | Use when | Box layout | Arrow habit |
|---|---|---|---|---|
| `layered` | Layers | Stack depends on stack (UI → API → data) | Horizontal bands, one row per layer | Down or right across layer boundary only |
| `request-flow` | Request flow | One user or job crosses services | Swimlanes by actor | Solid = sync call; dashed = async / queue |
| `pipeline` | Pipeline | Stages mutate the same artifact | Left-to-right stations | Single direction; label stage output |
| `publish-subscribe` | Pub/sub | Many consumers, one event source | Hub node centered | Fan-out from hub; label event name |
| `failover` | Failover | Primary and standby paths | Primary path on top, standby below | Dotted = standby-only; mark decision diamond |
| `deployment` | Deployment | Where code runs | Zones: dev, staging, prod as framed groups | No cross-environment arrows without label "promote" |
| `data-lineage` | Data lineage | Reports and sources | Sources left, transforms middle, sinks right | Label schema or file name on each hop |

## Applying a pattern

1. Copy the **Id** into your design sketch front matter or checklist JSON
   (`patternId`).
2. Draw only the boxes the source prose names; add **at most one** helper box
   for legend or scope if needed.
3. If no pattern fits, set `patternId` to `custom` and state the layout rule in
   one sentence (e.g. "radial around the broker").

## Extension (later tickets)

`blueprint-stark` may add more ids. Until then, extend this table in-repo and
record the upstream row in [UPSTREAM.md](../UPSTREAM.md).