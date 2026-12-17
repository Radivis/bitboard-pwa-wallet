# Bitcoin Codex — landing page

Static marketing site for [Bitcoin Codex](https://github.com/Radivis/bitcoin-codex), built with Vite and React.

## Run locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Start the dev server: `npm run dev` (listens on port 2800 by default)
3. Production build: `npm run build` — output in `dist/`

## Configuration

Outbound URLs (blog, website, GitHub, etc.) live in [`src/landing-page-links.ts`](src/landing-page-links.ts). The Open App destination is chosen in [`src/landing-app-origin.ts`](src/landing-app-origin.ts): `bitboard-wallet.com` still opens `app.bitboard-wallet.com`, and `bitcoin-codex.com` opens `app.bitcoin-codex.com`.
