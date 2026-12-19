# t-cellar.app

A web app to manage a pipe-tobacco cellar and a pipe collection.
**[t-cellar.app](https://t-cellar.app)** — formerly « Ma Cave à Tabac ».

No account, no server: everything is stored in the browser. The app installs
on the home screen (PWA) and works offline.

Available in French, English, Spanish, German, Italian and Portuguese.

## What it does

- **Tobaccos and lots** — each tobacco holds one or more lots (a tin, a jar),
  with their weight, price, location and dates. The cycle is cellar → jar →
  finished, and the weight smoked is deducted automatically.
- **Maturity** — each cellar lot shows its ageing band (young, optimal, near
  its peak, too old), based on its family or on the duration you set.
- **Pipes** — detailed records, a maintenance log, maintenance reminders based
  on the number of sessions, resting time.
- **Journal and tasting** — a session is logged afterwards or timed live, with
  the aroma wheel, the rating and the place.
- **Statistics** — consumption, spending, rating by tobacco age, taste profile,
  session calendar.
- **Wishlist, accessories, shopping list, 30-day trash.**

## The reference base is yours

The app **ships no reference base**. Everyone loads their own CSV file from
Settings → Data, starting from the downloadable template, and can check it,
export it or remove it. A loaded reference base is used to pre-fill a record,
compare blends and browse what you do not own yet.

## Your data

It stays on the device (`localStorage` for the cellar, IndexedDB for photos).
Nothing is sent anywhere without an explicit action on your part:

- **Backup** — JSON / CSV / ZIP export, or backup to **Google Drive** or
  **Dropbox** if you connect an account. Encrypting cloud backups (AES-GCM,
  passphrase) is optional.
- **AI assistant** — auto-filling a record calls a provider (Anthropic, OpenAI
  or Google) only if you have entered your own API key.
- **Session location** — geolocation and the place name are requested only
  when you capture them.
- **Hosting** — the site is served by GitHub Pages, through Cloudflare. No
  cookie or measurement script is added to the app.

Details are in the [privacy policy](public/privacy.html), and the
[security policy](SECURITY.md) explains how to report a vulnerability.

## Development

Vite 8 (Rolldown) · React 19 · TypeScript 6 in strict mode. No runtime
dependency other than React.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # → dist/
```

The safeguards, all run on every build and before deployment:

```bash
npm run typecheck  # tsc --noEmit (strict)
npm run lint       # eslint (including the in-house tabac-local/* rules)
npm test           # vitest
npm run prune      # knip — dead code
npm run doc:check  # versions, i18n, label contracts, documentation
npm run size:check # initial-load budget (after build)
```

Three checks need a browser (`npm i --no-save playwright-core`):
`npm run i18n:layout` renders the app in every language to catch text
overflow, `npm run theme:contrast` measures the contrast of the six palettes,
and `npm run offline:check` verifies that the app starts offline. They also
run in the deployment's browser jobs (`.github/workflows/deploy.yml`) and
block it if they fail.

`CLAUDE.md` documents the architecture, the invariants and the design
decisions.

## Forking — running your own copy

**1. Edit [`.env`](.env)** — the four owner-specific values the app reads:
the site URL, the contact address, the Google OAuth client id and the Dropbox
app key. They are public identifiers, not secrets (never put a secret there:
the file is committed and bundled; `.env.local` overrides it locally). The
build refuses to run while one of the four is empty. Then run `npm test`:
`src/__tests__/forkConfig.test.ts` checks every file that cannot read `.env`
and names each one that still carries the old value — `CNAME`,
`public/CNAME`, `workers/contact/wrangler.jsonc` (route, zone, sender),
`workers/contact/src/index.js` (defaults), the `mailto:` links and the links
to the site itself in `public/*.html`, and `public/.well-known/security.txt`.

**2. Outside the repository** (consoles no file can configure):

- **Google Cloud** — an OAuth client of type *Web application*, scope
  `drive.appdata`, with your site origin as authorised JavaScript origin AND
  redirect URI (`https://your.domain/`), and a consent screen pointing at your
  privacy page.
- **Dropbox** — an app with *Scoped access / App folder*, redirect URI
  `https://your.domain/`.
- **Cloudflare** (optional, only for the contact form) — Email Routing with a
  verified destination, the Worker deployed from `workers/contact/` with the
  secret `CONTACT_TO` and your own KV namespace id in `wrangler.jsonc`. Without
  it the form answers « unavailable » and offers the contact address. The
  anti-framing response headers are a Cloudflare Transform Rule too
  (`frame-ancestors 'none'`, `X-Frame-Options: DENY`).
- **GitHub Pages** — deployment from `.github/workflows/deploy.yml`. The build
  assumes the site is served at the ROOT of a domain (`base: '/'`).

**3. By hand, if you rebrand** (not checked by any test): the app name
« t-cellar.app » in the `app_name` dictionary key, `index.html`,
`public/manifest.json`, the frame-guard strings in `src/main.jsx` and the
public pages; the publisher identity in `public/privacy.html` (a legal text —
rewrite it, do not just substitute); the GitHub links in `SECURITY.md`,
`public/.well-known/security.txt` and `public/licenses.html`.

**Do NOT change** the `t-cellar-` backup file prefix, the `pipe-cellar-v6`
storage key or the service-worker cache name: they are data formats and
identifiers, not branding — changing them strands existing backups and data.

## License

MIT — see [LICENSE](LICENSE), which also carries the licenses of the
redistributed third-party libraries and fonts.
