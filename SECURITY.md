# Security Policy

## Supported versions

t-cellar.app is a continuously-delivered PWA: only the latest version deployed at https://t-cellar.app is supported. Security fixes ship from the `main` branch and are deployed automatically via GitHub Pages.

The current version number is visible in ⚙️ Settings → App and in [`public/version.json`](public/version.json).

## Reporting a vulnerability

**Do not open a public issue for a security vulnerability.** Use the private GitHub channel:

➡️ **[Open a private Security Advisory](https://github.com/yokyok71/Tabac/security/advisories/new)**

This channel is private, visible only to maintainers, and lets us coordinate a fix and responsible disclosure before any public report.

A helpful report includes:

- A clear description of the vulnerability and its concrete impact.
- Reproduction steps (URL, action sequence, payload).
- The affected app version (build number shown in ⚙️ Settings).
- Platform and browser (iOS Safari, Android Chrome, desktop…).
- A proof of concept if possible — kept proportionate, no need to exfiltrate real data.

## Response time

This is a personal project maintained in spare time, so no contractual SLA. Best-effort commitment:

- **Acknowledgement** within 7 days.
- **Initial assessment** (severity + reproducibility) within 14 days.
- **Fix deployed** depending on severity: critical within a few days, moderate within a few weeks, low bundled into the next release.

## Scope

**In scope:**

- This PWA's source code (`src/`, `public/`, `index.html`, `vite.config.js`, the service worker `public/sw.js`).
- The CI pipeline (`.github/workflows/`).
- The CSP policy, XSS controls, SSRF protections (`isSafeExternalUrl`), import validation (`isPlausibleBackup` + `_imageData` filtering), the OAuth CSRF guards (Google **and** Dropbox).

**Out of scope:**

- Vulnerabilities in third-party services we depend on (Google OAuth, Google Drive API, Dropbox API, Anthropic / OpenAI / Gemini, OpenStreetMap / Nominatim, cdnjs.cloudflare.com, GitHub Pages). Please report those directly to the vendor.
- Documented accepted risks (see section below).
- Vulnerabilities requiring physical access to the victim's device, or an independently compromised Google account / device.
- The absence of SRI on Google's dynamic scripts (`gsi/client`) — intentionally so: Google updates that file frequently and any SRI hash would break authentication at their next patch.

## Known accepted risks

A few architectural trade-offs are documented inline in the code and flagged by CodeQL. They are considered accepted for lack of an alternative compatible with the "static PWA, no backend" architecture:

- **Clear-text storage of the Google OAuth token** (`src/hooks/useGdriveAuth.ts` `tkSet`) — `localStorage` on iOS standalone, `sessionStorage` elsewhere. The app has no backend to hold a refresh token server-side; the token must live on the device to call `googleapis.com` directly. The CSP (`script-src` without `unsafe-inline`, with an explicit allow-list) is the primary XSS defense.
- **Clear-text storage of the Dropbox tokens** (`src/hooks/useDropboxAuth.ts`) — `dropbox-tk` (short-lived access token, ~4 h) and notably `dropbox-rt`, a **long-lived refresh token** in `localStorage`, which enables silent token renewal on every platform (including iOS standalone). Same reasoning as Google: no backend, the app calls `api.dropboxapi.com` / `content.dropboxapi.com` directly. Access is confined to the dedicated app folder (`Apps/T-cellar`, "App folder" access — formerly `Apps/Ma Cave à Tabac`; Dropbox renamed the folder itself after the app was renamed, observed 13 Dec 2026); the permissions are set in the Dropbox app console, and the authorization URL requests none. The refresh token is cleared on explicit disconnect or when Dropbox returns `invalid_grant` (app revoked by the user). Same XSS defense as above (strict CSP).
- **Clear-text storage of the AI provider API key** (`src/hooks/useAiAutoFill.ts` `saveApiKey`) — same reasoning: the app calls `api.anthropic.com` / `api.openai.com` / `generativelanguage.googleapis.com` directly with no server relay. By default the key is **excluded from exports and cloud backups (Google Drive or Dropbox)** (`cave-exclude-apikey` is opt-out).
- **OAuth implicit grant (`response_type=token`) on iOS standalone** — the only flow compatible with a Google "Web Application" OAuth client without a server-side `client_secret`, inside a PWA webview that does not tolerate popups. CSRF protection relies on a random `state` (generated via `pkceGenerateVerifier()` reused as a nonce) validated strictly (`!st || !expectedSt || st !== expectedSt`).

## Disclosure policy

Coordinated disclosure. For confirmed vulnerabilities:

1. Fix prepared in the GitHub security advisory's temporary private fork.
2. Release deployed to GitHub Pages.
3. Public note added to `public/changelog.html`, under the "Important" sub-heading (enough description to convey impact, no exploit details that would burn users slow to update).
4. GitHub advisory published with credit to the reporter, unless they request otherwise.

Indicative time-to-public-disclosure: **90 days** after the initial report, or earlier if a fix is deployed and most users are up to date.

## No bug bounty program

This is a non-commercial personal project: no financial reward. Credit in the advisory and the changelog is offered with your consent.
