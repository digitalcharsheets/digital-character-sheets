# Vendored dependencies

## xlsx 0.20.3

- **File:** `xlsx-0.20.3.tgz`
- **Source:** <https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz>
- **SHA-256:** `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8`
- **Why:** `npm ci` and the production build must not depend on
  `cdn.sheetjs.com` (DEP-7). `package.json` points at this file, and the
  lockfile records the same integrity.
- **Updating:** download the new tarball from SheetJS, replace the file, update
  the SHA above, change the path in `package.json`, then run
  `npm install --package-lock-only --ignore-scripts`.

The tarball keeps SheetJS's own `LICENSE` file. The runtime browser copy in
`public/vendor/xlsx/` is separate; it exists because the classic export worker
loads it with `importScripts` (see `src/lib/excel-export.worker.js`).
