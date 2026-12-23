# Hosting Fermo

There are three ways to host Fermo:

- **[Node](#hosting-with-node)**, just run the built-in server directly with `npm run start`
- **[Docker](#docker)**, the easiest containerized option
- **[Static hosting](#static-hosting)**, host `dist/webpage` on any static host (Netlify, Cloudflare Pages, nginx, ...)!

---

## Hosting with Node

The simplest self-hosted option!
Fermo have a small static file server (`server.js`) that handles the rewrites, caching, security headers and 404s for you ;D

### Quick start

```sh
git clone https://git.sovrahi.com/oh64/Fermo.git && cd Fermo
npm ci
npm run start
```

`npm run start` builds Fermo and then serves it!
Then open <http://localhost:8080>, it should work.

### Configuration

| Variable | Default   | Description                                                                   |
| -------- | --------- | ----------------------------------------------------------------------------- |
| `PORT`   | `8080`    | Port to listen on (can also be the first CLI argument: `node server.js 3000`) |
| `HOST`   | `0.0.0.0` | Address to bind to                                                            |

Example:

```sh
PORT=3000 npm run start
```

### Running in production

For production, build once and only serve afterwards (avoids rebuilding on every restart):

```sh
npm ci
npm run build
npm run serve   # just runs `node server.js`, without the rebuild
```

You can keep it running with a process manager such as [pm2](https://pm2.keymetrics.io/):

```sh
npm run build
pm2 start server.js --name fermo
```

Build-time environment variables (`VER`, `FORCELOCALINSTANCE`, `RM_SOVRAHI`, `VITE_*`) must be set when running `npm run build` — see [Build variables](#build-variables). Runtime variables (`PORT`, `HOST`) are read by `server.js` when it starts.

> Using Docker? This is essentially what the image does! see [Docker](#docker).

---

## Docker

An official image is available on Docker Hub: [`oh64chan/fermo`](https://hub.docker.com/r/oh64chan/fermo)

### Quick start

```sh
docker run -d --name fermo -p 8080:8080 oh64chan/fermo
```

Then open <http://localhost:8080>.

### Configuration

| Variable | Default   | Description                                       |
| -------- | --------- | ------------------------------------------------- |
| `PORT`   | `8080`    | Port the server listens on (inside the container) |
| `HOST`   | `0.0.0.0` | Address the server binds to                       |

Example serving on port 3000:

```sh
docker run -d -p 3000:3000 -e PORT=3000 oh64chan/fermo
```

> When changing `PORT`, remember to map the container port accordingly (`-p <host>:<container>`).

### Building the image yourself

```sh
docker build -t fermo .
docker run -d -p 8080:8080 fermo
```

To bake a local instance list into the image (see [below](#adding-instances-to-the-dropdown)):

```sh
docker build --build-arg FORCELOCALINSTANCE=1 -t fermo .
```

---

## Static hosting

### 1. Build Fermo

```sh
npm ci
npm run build
```

This produces the site in `./dist/webpage`, that is the only directory you need to host.

### 2. Configure rewrites

Fermo is a multi-page app with a few client-side routes. You need **rewrites** (serve a different file while keeping the URL), **not redirects**:

| Match         | Rewrite to       |
| ------------- | ---------------- |
| `/channels/*` | `/app.html`      |
| `/invite/*`   | `/invite.html`   |
| `/template/*` | `/template.html` |

Everything else is served as a plain static file.

> **How to check:** after deploying, visiting `/channels/@me` should return the contents of `app.html` with a `200` status and the URL unchanged in the address bar. A `301`/`302` means you used a redirect instead of a rewrite.

### 3. Extensionless URLs (optional)

The server also serves `/about` from `/about.html`. If your host doesn't do this automatically, either link to the `.html` version or add a rewrite rule for it.

### Platform notes

The build generates two helper files in `dist/webpage` that several platforms pick up automatically:

- **`_redirects`**, contains the three rewrites above (used by Netlify and Cloudflare Pages)
- **`_headers`**, security headers (also used by Netlify and Cloudflare Pages)

**Netlify / Cloudflare Pages**: works out of the box, deploy the repo or upload `dist/webpage`, with build command `npm run build` and output directory `dist/webpage` (a `wrangler.json` is included for Pages). Make sure your platform serves `_headers` if you want the security headers.

**nginx** example:

```nginx
root /var/www/fermo;

location /channels/ { try_files $uri /app.html; }
location /invite/   { try_files $uri /invite.html; }
location /template/ { try_files $uri /template.html; }

# Optional: extensionless URLs
location / {
	try_files $uri $uri.html $uri/ =404;
}
```

**Apache** (`.htaccess`):

```apache
FallbackResource /index.html

RewriteEngine On
RewriteRule ^channels(/.*)?$ /app.html [L]
RewriteRule ^invite(/.*)?$ /invite.html [L]
RewriteRule ^template(/.*)?$ /template.html [L]
```

**Caddy**:

```
try_files {path} {path}.html {path}/ /404.html
rewrite /channels/* /app.html
rewrite /invite/* /invite.html
rewrite /template/* /template.html
```

### A note on the service worker

Fermo ships a service worker that performs these rewrites client-side, so the app will _mostly_ work even without any server configuration, but deep links may briefly show a 404, and first-time visitors won't benefit. Configuring the rewrites properly is still recommended.

---

## Build variables

These are read at **build time** (`npm run build` or the Docker build), wherever you host the result:

| Variable                         | Description                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `VER`                            | Build version written to `getupdates` (defaults to the git commit)            |
| `FORCELOCALINSTANCE=1`           | Use the local `instances.json` instead of the Spacebar Explorer instance list |
| `RM_SOVRAHI=1`                   | Strip every Sovrahi integration from the build (see below)                    |
| `THEME_STORE_URL`                | Theme store address, empty string disables the store (see [THEME-STORE.md])   |
| `VITE_SENTRY_DSN`                | Enable Sentry error reporting                                                 |
| `VITE_SENTRY_TUNNEL`             | Sentry tunnel URL                                                             |
| `VITE_SENTRY_ENVIRONMENT`        | Sentry environment name                                                       |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` | Sentry traces sample rate                                                     |
| `VITE_OP_CLIENT_ID`              | OpenPanel client ID                                                           |
| `VITE_OP_API_URL`                | OpenPanel API URL                                                             |
| `VITE_OP_REPLAY_SAMPLE_RATE`     | OpenPanel replay sample rate                                                  |
| `VITE_OPENREPLAY_PROJECT_KEY`    | OpenReplay project key (required with `VITE_OPENREPLAY_INGEST_POINT`)         |
| `VITE_OPENREPLAY_INGEST_POINT`   | Self-hosted OpenReplay ingest URL (e.g. `https://openreplay.example/ingest`)  |
| `VITE_OPENREPLAY_SAMPLE_RATE`    | OpenReplay session replay sample rate (`0`-`1`, defaults to `1`)              |

Runtime variables (`PORT`, `HOST`) are only used by the [Node server](#hosting-with-node) and the [Docker image](#docker).

### `RM_SOVRAHI=1`

Removes everything that depends on Sovrahi services from the bundle: message auto-translation and its buttons, the Cap widget, OpenPanel analytics, OpenReplay session replay, Sentry reporting (source maps are disabled too). It only takes effect at build time.

```sh
RM_SOVRAHI=1 npm run build
# or
docker build --build-arg RM_SOVRAHI=1 -t fermo .
```

On Forgejo CI, set the `RM_SOVRAHI` repository variable to `1` (the GlitchTip source-map steps are skipped automatically).

> **Note:** OpenReplay runs in `privateMode: true` and only activates when the user's analytics mode is `Default`.

The theme store is **not** a Sovrahi integration: `RM_SOVRAHI=1` leaves it. Disable it with `THEME_STORE_URL=""` instead, see [THEME-STORE.md](THEME-STORE.md).

---

## Adding instances to the dropdown

By default, Fermo fetches its instance list from the [Spacebar Explorer](https://git.sovrahi.com/oh64/spacebar-explorer) instance list.

To use a local list instead, edit `src/public/instances.json`. Each entry must contain a `name`, an `icon` URL, and an instance `url`; the file can contain any number of entries:

```json
[
	{
		"name": "Spacebar",
		"url": "https://spacebar.chat",
		"icon": "https://example.com/icon.png"
	}
]
```

Then build with the local list enabled:

```sh
FORCELOCALINSTANCE=1 npm run build
```

Or with Docker:

```sh
docker build --build-arg FORCELOCALINSTANCE=1 -t fermo .
```
