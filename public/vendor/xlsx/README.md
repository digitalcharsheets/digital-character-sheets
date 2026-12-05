# SheetJS browser bundle

`xlsx.full.min.js` is **generated** from the installed `xlsx@0.20.3` npm
package (`node_modules/xlsx/dist/xlsx.full.min.js`). It is not committed: the
source of truth is `vendor/xlsx-0.20.3.tgz` plus the `file:` dependency in
`package.json`.

```bash
npm run vendor:xlsx          # regenerate
npm run vendor:xlsx -- --check
```

Pinned SHA-256:
`cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41`.

The classic export worker loads this file with `importScripts` because
Turbopack does not bundle classic worker modules; the main thread keeps the
npm package as a fallback. SheetJS is Apache-2.0; see the package license in
`vendor/xlsx-0.20.3.tgz`.
