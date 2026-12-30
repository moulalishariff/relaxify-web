# relaxify web

Serve this directory at the site root over HTTPS or localhost. No frontend build is required.

- `index.html` loads classic scripts in dependency order. Keep the vendor files before the app and features scripts.
- `scripts/` contains the app and browser features. `styles/` contains their stylesheets.
- `assets/images/` holds the app icon, wordmark, artwork and timeline kitten.
- `vendor/` contains third-party scripts and license notices.
- `api/` holds the server-side playlist handler.
- `archive/feature.js` preserves an inactive variant. The active file is `scripts/features.js`.
- `sw.js` stays at the root for offline access. Keep the cache list in sync with local assets. Vercel runs `npm run build` to generate a unique worker and HTML release ID in `dist/`. The source marker stays unchanged.

## Checks

Run `npm ci` with Node 22, then `npm test` for asset checks and `npm run test:browser` for the Chrome smoke test. The browser test uses installed Google Chrome, an isolated profile, a loopback server, mocked HTTPS requests and silent audio.

Keep credentials in local environment settings. Never commit environment files or pairing codes.
