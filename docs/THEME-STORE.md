# The Fermo theme store

Fermo can list and install themes from a static **store**, it's a single `store.json` file hosted anywhere over HTTPS, plus the `.css` files it points at. Store-hosted themes are also kept up to date automatically (see [Automatic updates](#automatic-updates)).

## `store.json`

The manifest is a JSON object with one `themes` array. Each entry needs a `name` and an `url`; `author` and `description` are optional but recommended:

```json
{
	"themes": [
		{
			"name": "Midnight",
			"author": "someone",
			"description": "A dark blue theme with a compact sidebar.",
			"url": "https://fermo-theme.sbar.fyi/midnight.css"
		},
		{
			"name": "Paper",
			"author": "someone-else",
			"url": "https://fermo-theme.sbar.fyi/paper.css"
		}
	]
}
```

Rules of the manifest:

- `name` must be a non-empty string.
- `url` must start with `https://`, for both the download target and the theme's update URL.
- `author` and `description` must be strings if present.

An empty `themes` array is valid ("no themes")

## The theme CSS files

Each `url` need to points at a plain CSS file. 
Give it a header comment so Fermo can show its metadata (same format as manual imports)!

```css
/*!
 * Name: Midnight
 * Author: someone
 * Description: A dark blue theme with a compact sidebar.
 * Fermo: 1.1.0
 * Update: https://fermo-theme.sbar.fyi/midnight.css
 */
```

- `Name`, `Author`, `Description` shown in the theme list.
- `Fermo` the Fermo version the theme was made for.
- `Update` another update URL. (for store themes the manifest `url` wins)

## Hosting a store

1. Put `store.json` at the root of your site (Fermo requests `${THEME_STORE_URL}/store.json`).
2. Host the `.css` files referenced by `url`.
3. Serve everything over **HTTPS**.
4. Send CORS headers:

```json
Access-Control-Allow-Origin: *
```

## Configuring the store address

The store address is a **build-time** variable, `THEME_STORE_URL`. It defaults to `https://fermo-theme.sbar.fyi`:

```sh
THEME_STORE_URL=https://themes.example.com npm run build
# or
docker build --build-arg THEME_STORE_URL=https://themes.example.com -t fermo .
```

Set it to an **empty string to disable the store entirely**.

```sh
THEME_STORE_URL="" npm run build
docker build --build-arg THEME_STORE_URL="" -t fermo .
```

On Forgejo CI, set the `THEME_STORE_URL` repository variable (unset variable keeps the default).

## Automatic updates

On every startup Fermo checks installed themes whose update URL starts with the store address, **even when "Automatically check for theme updates" is off**. Themes from anywhere else only update when that preference is enabled, or when you press "Check theme updates" manually.
