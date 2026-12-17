# Bitcoin Codex
## The interactive Bitcoin learning app

Bitcoin Codex is a Progressive Web App for people wanting to learn more about Bitcoin and self-custody. It features:

* A self-custodial multi-rail (onchain + Arkade + Bark) wallet usable on Mainnet, Testnet4, Signet, Mutinynet, Regtest, and the integrated Labnet
* The Lab: an integrated micro-blockchain simulator
* The Library: A collection of articles explaining Bitcoin and related concepts
* Guides: Practical step by step instructions for various tasks

## Warning

```
The integrated wallet is mainly for testing and spending small amounts.

It is still in early beta, so security might be suboptimal.

⚠️₿⚠️ Do not store more than you can afford to lose on it! ⚠️₿⚠️
```

## 🌍 Live Deployment 🌍

This app is currently deployed via Vercel under:

**[app.bitcoin-codex.com](https://app.bitcoin-codex.com)**

If you want to start through the landing page first, visit:

**[bitcoin-codex.com](https://bitcoin-codex)**

Version history and release notes: [Changelog on GitHub](https://github.com/Radivis/bitboard-pwa-wallet/blob/main/CHANGELOG.md).

## Security

To report a security vulnerability, use **GitHub private vulnerability reporting** as described in [SECURITY.md](SECURITY.md). Technical threat model and implementation details are documented in [doc/SECURITY.md](doc/SECURITY.md).

## Principles

**Please note that the features mentioned in this section are planned, but not fully implemented yet. They are mentioned to communicate the spirit and direction of this app. Not every principle can be achieved fully - they are meant as aspirational ideals.**

### Simplicity First
Start with the absolute basics and unlock additional features deliberately, as you understand the technology better.

### Transparency
No hidden magic. You can inspect what is going on - if you want to.

### Depth in Detail
Learn about the intricacies of Bitcoin and Lightning as you go. Use advanced features like multiple accounts per wallet, coin control, and UTXO labeling.

### Full Control
You decide how this wallet works. Don't like the default behavior? Then change the settings accordingly.

### Upgradeable Security
A hot wallet is faced with certain risks inherently. Use a hardware wallet for better security and manage your funds with Bitcoin Codex. Or couple Bitcoin Codex with an external always-on Lightning wallet to never miss a payment.

## Technology
Bitcoin Codex is a PWA using React for the frontend. All genuine "crypto" operations are performed in a separate web worker using WASM. A second web worker is responsible for encrypting and decrypting secrets only. The WASM code is generated using Rust as the source language. A third web worker (via Kysely) deals with persisting the data in an in-browser SQLite database using the OPFS storage. Keys and other sensitive data are encrypted by the encryption web worker using AES-256-GCM and Argon2id before they are stored.

This approach enables adequate performance and security for a web / PWA wallet. For even better security, please choose one of the supported upgrade paths when available.

For the full tech stack, see the [architecture documentation](doc/ARCHITECTURE.md). Frontend code layout conventions: [frontend/docs/FRONTEND_STRUCTURE.md](frontend/docs/FRONTEND_STRUCTURE.md). The visual system for the redesign is [DESIGN.md](DESIGN.md), with color tokens in [design/tokens](design/tokens).

## Roadmap

- RBF boost for transactions, including for emergency exits in Arkade and Bark
- Lightning via Bark
- Use of global state for forms, so switching pages does not reset them
- Raw hex transaction data inspector
- Support for BIP-39 passphrase ("25th word")
- An event history browser for curious users
- UTXO labeling
- Additional wallet accounts
- Arkade server simulator in the Lab
- Connecting with hardware wallets in "gateway mode"
- Integrating with mobile device functionality via Capacitor rather than using web-only tech

## Development
### Requirements
- Node.js (>=24.0.0)
- npm
- Rust
- C / Clang (for the bitcoin Rust crate)
- Optional, but suggested: Go and lefthook for the Git hooks

### Build and Run

The project consists of a Rust crypto library compiled to WASM and a React frontend. The WASM build must complete before the frontend can run.

#### 1. Install Rust and the WASM target

```bash
rustup target add wasm32-unknown-unknown
```

#### 2. Install wasm-pack

The crypto crate is built to WASM using [wasm-pack](https://rustwasm.github.io/wasm-pack/installer/):

```bash
cargo install wasm-pack
```

#### 3. Build the WASM modules

From the project root:

```bash
cd bitcoin-codex-crypto && wasm-pack build --target bundler --out-dir ../frontend/src/wasm-pkg
cd bitcoin-codex-encryption && wasm-pack build --target bundler --out-dir ../frontend/src/wasm-pkg/bitcoin_codex_encryption
```

Or from the frontend directory (builds both crates):

```bash
cd frontend && npm run build:wasm
```

The output goes to `frontend/src/wasm-pkg/` (crypto) and `frontend/src/wasm-pkg/bitcoin_codex_encryption/` (encryption; gitignored with the parent). You need to run this at least once before starting the dev server, and again whenever you change the Rust code in `bitcoin-codex-crypto/` or `bitcoin-codex-encryption/`.

#### 4. Install frontend dependencies and run

```bash
cd frontend
npm install
npm run dev
```

The dev server will be available at the URL shown (typically `http://localhost:5173`).

#### Full production build

From the project root:

```bash
cd frontend && npm run build
```

This runs the WASM build, TypeScript compilation, and Vite build in sequence.

### Initialization

#### Git hooks
For CD there is a lefthook.yml file. You need to run

`lefthook install`

for the Git hooks to actually work.
The same commands also updates the hooks, if you update the config file lefthook.yml.

If you don't have lefthook installed, you need to install it first.
I've tried Rust-based alternatives, but they are still a far cry from the simplicity of lefthook.

When you perform a commit, it is suggested to do so in a console in which you can see the output.

### Coding Guidelines
Both humans and agents should adhere to `.cursor/rules`. The file `.cursor/rules/coding-codex.mdc` is the canonical starting point.

### Testing

See **[TESTING.md](TESTING.md)** for the full strategy, command reference, and Arkade regtest notes.

Quick start:

```bash
# Rust (all workspace crates; nextest is preferred when installed)
cargo test
# cargo nextest run

# Frontend component tests (from frontend/)
cd frontend && npm run test:unit

# E2E (from frontend/; requires browsers via playwright install)
npm run test:e2e

# E2E in the background with a desktop notification on finish (Linux)
./scripts/run-e2e-background.sh
```

## Deployment (Vercel)

The **canonical** production path is **GitHub Actions → `vercel build` on the runner → `vercel deploy --prebuilt`**; Vercel hosts the static output. The **wallet** ([`deploy-vercel.yml`](.github/workflows/deploy-vercel.yml)) and **landing page** ([`deploy-vercel-landing.yml`](.github/workflows/deploy-vercel-landing.yml)) are separate Vercel projects. See **[docs/deploy-vercel.md](docs/deploy-vercel.md)** for setup (secrets, including `VERCEL_LANDING_PROJECT_ID` for the landing site, and optional Vercel-native builds).

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.