# Vendored p5 (not bundled in MVP)

F300 ships the **path contract** only. Generative mode expects:

```
plugin/skills/canvas-arwen/vendor/p5/p5.min.js
```

## How to vendor (when you need generative output)

1. Download a **single-file** build from [p5.js releases](https://github.com/processing/p5.js/releases)
   (e.g. `p5.min.js`).
2. Place it at this path. Do not commit multi-megabyte trees unless a ticket
   explicitly vendors them.
3. Record version and date in [UPSTREAM.md](../../UPSTREAM.md) under the p5 row.
4. Open [templates/viewer.html](../../templates/viewer.html) and confirm the
   script loads with no CDN.

p5.js is LGPL-2.1; skillator keeps the library file and upstream notice as
required when you add the binary.