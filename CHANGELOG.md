# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

### Changed

### Fixed

### Security

## [0.4.0] - TBD

### Security

- The revealed descriptor shown is now actually the public descriptor - WARNING: Previously it was the private descriptor! If you have copied that private descriptor somewhere, you should create a new wallet with a new seed phrase, as the security of the prior wallet should be considered as compromised.
- New security architecture: The wallet is in watch-only mode by default. Private keys are derived from the stored mnemonic just in time whenever they are required. So, during sessions in which no private key or mnemonic lookups happen, they won't get exposed at all. This policy is effective on layer 1 (onchain), but not layer 2 (Arkade, Bark, Lightning). Those lookups are:
  - Signing an on-chain send
  - Signing a lab send
  - Deriving a descriptor wallet that is not stored yet, including the Arkade bumper wallet - this also happens just in time when switching to a combination of network and address type that was not used before
  - Showing the recovery phrase
  - Changing the app password
  - Checking an imported seed phrase against wallets already on this device - this happens when creating a new wallet
  - Opening an Arkade session
  - Opening a Bark session
  - Signing a Bark boarding funding transaction. Settling an Arkade boarding UTXO signs with the keys loaded when that Arkade session was opened
  - Signing a Bark emergency-exit fee bump. An Arkade unilateral-exit fee bump signs with the bumper wallet loaded for that session
- Moved a lot of operations requiring lookup of senstive data (e.g. password check and re-encryption of wallet secrets after password change) to the encryption worker
- On-chain wallets store public descriptors only. Signing decrypts the recovery phrase in the crypto worker for that signature only. Existing wallets are converted the next time they are unlocked.

### Added

- Network selector on the top bar for switching networks quickly without having to go to the "Settings" page (visible once a wallet exists)
- Wallet lock toggle button on the top bar (visible once a wallet exists)
- Almost always visible back button on the top bar
- New "Guides" area that can be visited via the hamburger menu
- There is a dedicated start page for the app that is shown when opening the app (instead of wallet setup or dashboard)
- In-app inbox accessible via the hamburger menu displaying security notes or announcements delivered via Nostr
- Privacy policy changes page that displays a brief summary of the changes and actual text changes generated via diff2html
- The receive page shows the number of receives for the current address
- The receive page shows the current address gap, if it is 2 or higher
- Confirmation modal for "Generate New Address" when the unused gap is 1–19 after a sync, and an opt-in once the gap reaches 20, including before the first sync
- Operator info page for Arkade that can be entered via the Arkade section of the wallet management page
- Library articles now have levels from Beginner to Specialist
- Filter by minimum level, maximum level, and bookmarks in the Library
- Sorting of articles in the Library by level or alphabetically
- New Library articles: "Address reuse and deanonymization", "Can Bitcoin transactions be dropped?", "Dust Limit", "Privacy in Ark", and "The gap limit"
- Esplora fallback settings – usable on Mainnet, Testnet4, and Signet – deactivated by default

### Changed
- Removed (previously merely unofficial) support for Testnet3: Trying to connect to Testnet3 in the Testnet4 network mode reads as network mismatch error causing a wipe of Testnet3-related chain data (handling this less destructively would have required adding official support for the already deprecated Testnet3)
- Changed the name of the app from "Bitboard Wallet" to "Bitcoin Codex" reflecting its broader focus as Bitcoin learning app
- Complete redesign of the app according to a new design system
- Removed network selector on the Settings page
- The theme switcher is now in the side drawer
- The bottom nav bar now only has one row at max; top level navigation now works through the side drawer
- Removed the Favorites page in the Library, since it has become redundant through the new filter switch
- Renamed favorites to bookmarks in the Library
- Renamed collaborative exit to offboard
- Removed the "unilateral exit prepared" badge, which indicated the existence of unilateral exit materials for an Arkade VTXO, because that has been standard since version 0.3.4
- Importing a seed phrase that another wallet already uses is now rejected during wallet creation
- Error toasts now remain visible until they are dismissed manually
- Removing a NWC connected Lightning wallet now requires confirmation within a modal
- A switch of the network can now be aborted mid-flight by selecting a different target network
- Bitcoin amounts are displayed as sats by default and denoted by a new "sat" icon from the Bitcoin Wallet UI Kit & Design System (see https://www.bitcoinuikit.com/)
- Importing a seed phrase now ignores the case of the entered words
- The pagination component is now usually positioned above the component it navigates through
- After wallet locking the user is redirected to the new start page, not the Library index page
- Toasts raised by tapping the infomode toggle only appear twice per browser session
- Used Rust Arkade SDK version bumped from 0.12.0 to 0.12.1


### Fixed
- An unfinished Arkade payment whose checkpoint does not match this wallet is reported after unlock, including its Ark transaction id. Those coins stay unspent until the operator clears the payment
- Flickering of on-chain boarding status on Arkade Board page is now gone
- Deleting the current wallet works more reliably now and doesn't wait on sync processes finishing

## [0.3.7] - 2026-11-11

### Added
- If VTXOs during emergency exit are swept or seized, the spending txid is now surfaced
- Implemented Bark dust VTXO consolidation
- 30 second timeout for Arkade and Bark session start

### Changed
- Bark VTXOs that are undergoing emergency exit are locked; spending, refreshing, or offboarding them requires the cancellation of the emergency exit
- If Bark seed-recovery on a new device fails, it can be retried and the Bark session won't be opened until that retry succeeds
- Used Rust Arkade SDK version bumped from 0.9.3 to 0.12.0
- Regular/incremental Arkade sync skips key discovery and checks for the last 60 receive addresses; background sync still does complete key discovery and sync
- Various performance improvements for Arkade sync
- Changed Arkade VTXO renewal policy: Additional to VTXOs in their last 10% of their expiry window, VTXOs with zero renewal fees get renewed
- Improved onchain address validation, including validation of legacy addresses

### Fixed
- Historical Mutinynet Arkade accounts that still pointed at the Signet operator proxy are rewritten to the Mutinynet proxy on upgrade
- On-chain wallets whose Signet or Mutinynet history got mixed by the v0.3.6 network split (all transactions stuck as pending) are repaired on unlock: affected Signet / Mutinynet descriptor wallets are reset and rescanned once from Esplora
- On-chain sync now stops with "Wrong Esplora network" when the Esplora server for Signet serves Mutinynet (or the other way around) instead of mixing both chains, and reports an Esplora chain mismatch, which Full rescan repairs, when the server's chain replaces the saved one down to genesis


## [0.3.6] - 2026-10-23

### Added

- Bark is now also a supported layer 2 rail that can be unlocked as feature

### Changed

- The networks Signet and Mutinynet are now properly separated rather than Signet pointing towards Mutinynet silently
- During a unilateral exit the coins icon on a tx node is replaced with a hourglass icon after the first confirmation; after the timelock has elapsed that is replaced by the "hand coins" icon

### Fixed

- Rails like Lightning, Arkade, and Bark are now loaded immediately after feature unlock
- NWC Lightning connections now are not overwritten when they failed to load into memory

## [0.3.5] - 2026-09-27

### Added

- The data for the Arkade boarding wallet is now persisted next to the already existing onchain wallet data enabling incremental syncs
- There are now dedicated loading and error components for Arkade that are displayed as long as the Arkade session is loading, or failed loading respectively

### Changed

- Arkade doesn't wait for the completion of onchain sync when starting a session
- The visible syncing with the Arkade operator is incremental by default now - full syncs happen in the background if the last full sync was more than 10 minutes ago
- Collaborative exists and the completion of unilateral exits now have dedicated pages instead of being displayed as modals
- Finishing a unilateral exit doesn't wait for a sync now
- New wallet naming scheme: The default wallet is called "Main Wallet" and additional wallets get a random name of the form "{adjective} {animal} Wallet"
- Creating and importing new wallets now doesn't wait for initial scan before switchting to the dashboard page

### Fixed

- The onchain wallet now does an incremental Esplora sync on unlock or network change, not a full scan
- Removed extra onchain wallet sync stemming from periodic sync firing once, even when deactivated
- Fixed some issues that followed immediately after adding or deleting a wallet


## [0.3.4] - 2026-09-18

### Added
- **Improved unilateral exit control page with exit graph visualization**
- The new autonomous mode persists per operator as a trust posture: the wallet does not contact that ASP until the user explicitly leaves that mode (including after unlock/reload)
- VTXO viewer for Arkade in wallet management
- Persist materials needed for unilateral exit in case Arkade operator actually goes down
- Actually check Arkade operator view when unolloing via post-unroll operator indexer poll with graceful timeout warning when on-chain unroll is confirmed but ASP `is_unrolled` lags; sticky `is_unrolled` merge during operator sync for in-list rows
- Explicit `unilateral_exit_watches` registry with post-sync reconcile; targeted operator lookups and Esplora probes per truth table; non-blocking `exitingVtxoWarning` on sync
- The app now checks for changes in the Arkade server info digest and displays a modal with the changes
- Arkade intents are persisted until they resolve; on banners for the respective waiting intent the user can cancel and retry them - the intent is properly deleted before retying

### Changed
- Renamed "spent" bucket internally to "unspendable" for more clarity (the original *spent()* and *.is_spent* were not the same, which caused a lot of confusion) - the unspendable bucket also covers swept and unrolled VTXOs
- Vercel Ark operator proxy streams Server-Sent Events (batch events, script subscriptions) instead of buffering long-lived responses; `maxDuration` raised to 300s
- Renamed "pending_recovery" to "pending_recovery_due_to_expired_signer" for maximum clarity
- Treating Arkade operator info changes like ToS changes that need to be explicity accepted by user
- Near-zero-security mode suppresses idle auto-lock
- Imports are now possible in near-zero-security mode, exports are still disabled

### Fixed
- Expired VTXOs undergoing unilateral exit that are unrolled are now classified as unspendable instead of recoverable, so that the coin recovery banner is not displayed inappropriately for those VTXOs
- Ark operator and preview-proxy failures now surface HTTP status and response body snippets in WASM error messages
- First-run wallet create/import no longer hits a blocking secrets-session error; going back to welcome without a wallet reverts the app-password / near-zero choice
- Factory reset no longer waits for an Arkade persistence flush making them more reliable with an active Arkade session
- Wallet backup import retries OPFS file removal after a successful manifest verify so a locked WAL/SHM file is less likely to fail the replace
- `throw redirect()` is no longer used in routing (it could blank the shell); `/lab` opens the blocks view and Settings data-backups uses in-tree navigation
- Near-zero-security mode does not ask for an app password when showing the seed phrase


## [0.3.3] - 2026-07-09

### Added
- Arkade balance can now also be displayed in fiat currency denomination

### Changed
- When fiat amounts are shown, breakdown detail amounts are now also displayed in fiat
- Split monolithic unilateral exit button in Arkade into "Start unilateral exit" and "Complete unilateral exit"
- Made unlock failure message friendlier
- Dismissing the unlock modal now redirects to the last visited non-wallet page, if one was visited during the current session, or the Library index otherwise
- VTXOs undergoing unilateral exit are excluded from recoverable bucket as to not trigger any recovery banner or misclassification, if they expire

### Fixed
- Addressed the possibility of false success of Arkade signer migration
- Fixed an issue with the unlock modal appearing after autolock timeout reloading immediately, even if the password was correct
- Fixed a double substraction bug for unilateral exit amounts affecting displayed Arkade balances

## [0.3.2] - 2026-07-02

### Added
- Sync can now be triggered for each rail (onchain / Lightning / Arkade) separately with the respective last sync time displayed close to the sync button
- Added banner for recovering recoverable Arkade VTXOs
- **Periodic sync** feature (Settings → Features): opt-in background polling per rail with configurable intervals on Settings → Main (default 300s, 30s–24h range)
- Write locks for wallet and lab databases now prevent concurrent writes in different browser tabs

### Changed
- Bumped Arkade Rust SDK from 0.9.2 to 0.9.3
- Strict wallet unlock requirement is limited to proper /wallet routes; special actions requiring wallet data will request wallet unlock otherwise
- Reworked wallet data hydration lifecycle with state machines handling loading, syncing, and saving for each rail (onchain / Lightning / Arkade) separately; that should make hydration much more reliable and easier to reason about
- Background rail polling is off by default; Lightning and Arkade no longer poll every 15–60s unless periodic sync is enabled
- Onchain sync error now blocks most operations except sync retry and switching to a different network (skipping saving a possibly broken state)
- Fixed Lightning dashboard save invalidating its own React Query caches, which caused repeated NWC sync every few seconds even with periodic sync disabled

### Fixed
- An Arkade signer key rotation won't completely block the Arkade rail now; key rotation should be handled gracefully now
- Bitcoin Codex now runs an automatic post-sync anchor+chain reconcile, if Esplora declares any transaction as confirmed, but BDK still classifies it as unconfirmed

## [0.3.1] - 2026-06-18
### Added
- Lightning send supports LNURL-pay (`lnurl1…`, `lightning:LNURL…`, and `lnurlp://…`); withdraw, auth, and channel LNURL tags show explicit unsupported errors; LNURL-pay falls back to same-origin `/api/lnurl/fetch` when direct browser fetch to the LNURL host is blocked (e.g. CORS)

### Changed
- Toast messages now appear below the app header
- Increased size of toast close button and moved it to the top right

### Fixed
- Made modals scrollable; this fixes content from being cut off on small screens
- The receive page should no longer show an error that there is no Lightning wallet for the current network, if there actually is one
- App now sends x-build-version header to satisfy arkd compatibility signaling when communicating to Arkade sever

### Security
- Hardened security for the Ark worker by routing secrets reliably through a secrets channel (which was already implemented for the onchain crypto worker), so that they don't leak to the main thread of the app
- Confined handling of app password to the encryption worker where possible

## [0.3.0] - 2026-06-09
### Added
- Arkade Support: enable under Settings → Features; separate balance, receive, send, and board-from-on-chain flows on mainnet, and signet (Mutinynet)
- Network-scoped default Fulmine delegator URLs (env-configurable) for background VTXO renewal
- Library articles "Arkade in Bitcoin Codex" and "VTXO expiry and renewal"; deploy notes in `docs/deploy/fulmine-delegator-vps.md`
- Arkade collaborative and unilateral exit from Management (per-VTXO unilateral flow with unroll progress)
- Arkade exit fee estimates: operator policy and satoshi preview for collaborative exit; unroll step count and bumper fee lower bound for unilateral exit

### Fixed
- Fixed certain edge cases that blocked a full data wipe.

## [0.2.0] - 2026-05-31
### Added
- Feature "UTXO selection" that allows to manually select the UTXOs to be used in a transaction
- Last successful Esplora sync time is now properly persisted in the wallet database
- PWA update banner: prompts to refresh when a new version is downloaded; checks for updates when the tab becomes visible again

### Changed
- Onchain balance and transactions for live networks are now loaded immediately from BDK chain data instead of waiting for an Esplora sync
- PWA service worker uses prompt-based updates instead of silent auto-reload
- Stricter no-store cache headers on `/sw.js`, `/workbox-*.js`, and `/manifest.webmanifest`
- Structured frontend/src/lib folder by domain 
- Improved variable naming in very many files
- Renamed "sub wallet" terminology to "descriptor wallet" for consistency
- Some other various refactoring

## [0.1.8] - 2026-05-23
### Added
- The "Review Transaction" page now also shows
  - Actual fees
  - Total deducted amount (sent + fees)
  - Balance remaining
  - Change
  - Immediately spendable balance remaining
  - Used UTXOs in a list toggled by a button (list not shown by default)
- The transaction list on the dashboard now uses pagination
- New Library article "Esplora Privacy"

### Changed
- Dashboard page: Sent on-chain and Lightning transactions show the net amount transferred (excluding fees) in the list; expanded details show fee and total including fee for sends
- Bitcoin amount units on live test networks (testnet, signet, regtest) now show a `t` prefix before the unit label; Lab mode amounts show a flask icon instead
- In Lab mode the wallet dashboard page shows clearer labels indicating that the wallet refers to the Lab, instead of any online blockchain
- Made the wording in the privacy policy regarding Esplora requests via Vercel / directly for custom Esplora endpoints more specific

### Fixed
- Pending transactions were not shown on the dashboard, if there were already 10 transactions in the list due to an issue with sorting

## [0.1.7] - 2026-05-19
### Changed
- Conversion between Bitcoin and fiat currencies now supports all currencies from the currently selected currency rate service

### Fixed
- Reset currently loaded network specific wallet balance and transaction data when switching networks to prevent balances or transactions from the wrong network being displayed
- Paths for open graph images are now hardcoded on the landing page, too.

## [0.1.6] - 2026-05-13
### Added
- Currency conversion between Bitcoin and USD, EUR, or GBP using Kraken, CoinGecko, or Blockchain.com - selectable in Settings
- Vercel preview build alias for the latest preview builds at https://bitboard-preview.vercel.app/

### Changed
- Fee rate buttons now wrap on small screens

### Fixed
- Fixed duplicate sync processes on startup
- All LaTeX formulas and symbols should now actually be displayed properly in production
- Paths for open graph images are now hardcoded to the assets on the landing page bypassing the unreliable domain injection during build

## [0.1.5] - 2026-05-09

### Added
- Fee rate estimates via Esplora API

### Changed
- Refactored pages to a new pages directory to align with Vite 8 best practices (addressing many warnings)

### Security
- Various updates of npm dependencies connected to Vercel, due to flagged vulnerabilities 


## [0.1.4] - 2026-05-08

### Changed
- Changed styling for two level nav to make it more intuitive that it's actually a two level nav

### Fixed
- Sending Lightning payments should not cause an insufficient balance error, if onchain balance is below the payment amount
- Fixed some display issues for small screens
- LaTeX formulas and symbols should now also be displayed properly in production
- Using absolute paths for open graph images as required by social media for open graph previews

## [0.1.3] - 2026-05-05

### Added
- Support for "amountless" (payer specified) Lightning payments via NWC

### Changed
- Privacy policy now includes mentions of the Vercel serverless handler for connecting to Esplora services and faucets in production

### Fixed
- In the case that the wallet should have persisted any chain state inconsistent with the Espolora service, the error is classified as BadLocalChainStateError. Using the "Full Scan" button on the wallet dashboard page retries the full scan with an empty chain as a convenient recovery path in that case.

## [0.1.2] - 2026-04-27

### Changed
- Reduced number of retries for initial full sync from 3 to 1 to make errors appear faster
- Using edge proxy server in productive app to eliminate CORS issues
- Using Vite proxy in development app to make Faucet availability check work there, too

## [0.1.1] - 2026-04-25

### Added

- Toggle button on landing page for stopping and resuming the Matrix background effect
- Extended the Future section of the landing page
- Added some new Library articles:
  - ECDSA (Elliptic Curve Digital Signature Algorithm)
  - Elliptic Curve Algebra
  - Finite Fields
  - Lightning Invoices
  - ML-DSA (Module Lattice Digital Signature Algorithm)
  - Schnorr signatures
  - UTXO Model vs. Account Model

### Changed

- Restructured all Library articles
- Using `nLockTime = 0` now instead of BDK's default in order to improve transaction broadcast stability

## [0.1.0] - 2026-04-23

### Added

- Full scan button on dashboard to deal with failures of initial full scan
- New presentation of Lab transactions as cards in mempool and block details
- Suppressed regular app actions during active infomode now trigger a toast message and a horizontal jitter of the lightbulb icon
- og:image tags for sharing landing page or app on social media

### Changed

- Switched from beta to stable `0.1.0` versioning for this release line.

### Fixed

- Initial Esplora full scan should be more stable now - if it still fails it raises a visible error
- Toasts now respect the currently selected light / dark theme
- Fixed undesired display of fractional sats, if sat was selected as Bitcoin display unit
