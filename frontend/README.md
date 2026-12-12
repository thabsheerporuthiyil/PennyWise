# PennyWise frontend

The Next.js App Router UI lives here. Repository architecture and local setup are documented in
the root [README](../README.md) and [architecture guide](../docs/architecture.md).

Styling uses Tailwind CSS v4 utilities. Shared PennyWise colors and font defaults are defined in
`src/app/globals.css` with Tailwind's `@theme` directive.

The frontend sends API requests through a same-origin Next.js rewrite at `/api/v1`. The rewrite
forwards them to `http://localhost:8000` by default, so the browser stores and sends the HttpOnly
refresh cookie for the frontend origin. Set `PENNYWISE_API_PROXY_TARGET` if the backend runs at a
different address, then restart the frontend dev server.
