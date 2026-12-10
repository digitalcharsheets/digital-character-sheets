# SheetJS browser bundle

`xlsx.mini.min.js` is **generated** from the installed `xlsx@0.20.3` npm
package (`node_modules/xlsx/dist/xlsx.mini.min.js`). It is not committed: the
source of truth is `vendor/xlsx-0.20.3.tgz` plus the `file:` dependency in
`package.json`.

```bash
npm run vendor:xlsx          # regenerate
npm run vendor:xlsx -- --check
```

Pinned SHA-256:
`0cb353f830d7288385492c83d277b058ddeac664ca51cf1393aa1fd3e2b70939`.

The classic export worker loads this file with `importScripts` because
Turbopack does not bundle classic worker modules. Mini contains exactly the
APIs the worker needs (`utils.aoa_to_sheet`, `utils.book_new`,
`utils.book_append_sheet`, `write`), so the browser has one SheetJS copy and
no full-bundle fallback. SheetJS is Apache-2.0; see the package license in
`vendor/xlsx-0.20.3.tgz`.
