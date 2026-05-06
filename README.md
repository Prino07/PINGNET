# PingNet

PingNet is a local-first peer-to-peer desktop messaging app built with React, Vite, Tauri 2, Rust, UDP LAN discovery/signaling, WebRTC helpers, and SQLite. The active backend is embedded in the Tauri app; there is no Node/Express/MongoDB runtime in the current application path.

This README is the project map for future developers and AI agents. Start here before changing architecture, storage, networking, or IPC.

## Tech Stack

- Frontend: React 19, React Router, Vite 7, custom CSS, `react-icons`.
- Desktop shell: Tauri 2 with opener, notification, autostart, shell, tray, and window APIs.
- Backend: Rust 2021, Tauri commands, SQLite through `rusqlite`, UDP networking, local HTTP file serving.
- Database: SQLite database `pingo.db` in the user local app data directory. WAL mode and indexes are configured in Rust migrations.
- Networking: UDP LAN discovery on `15353`, UDP signaling on preferred `45678`, HTTP file server on preferred `18080`.
- Crypto: X25519 key agreement, AES-GCM message encryption helpers, SHA-256 checksums.
- Real-time media: Browser WebRTC APIs for direct peer connections, meetings, audio, data channels, and screen sharing; Rust provides signaling transport and native screen capture commands.
- Build tooling: npm/pnpm scripts, Vite, Cargo, Tauri CLI.

## Architecture

```text
React UI
  -> src/lib/api.js
  -> Tauri IPC invoke/listen
  -> Rust commands in src-tauri/src/commands.rs
  -> Rust services: db, discovery, signaling, crypto, file server, file transfer, tray, capture
  -> SQLite / LAN UDP / HTTP file server / local filesystem
```

The frontend should not call Rust commands directly outside `src/lib/api.js`. That file is the stable JavaScript boundary for IPC commands and Tauri event subscriptions.

`src/hooks/useApp.js` is the main orchestration layer. It initializes the app, loads the local profile, starts file serving and signaling, defers discovery until a username exists, listens for backend events, maintains peer/message state, handles auto-download behavior, and exposes feature hooks through `AppContext`.

`src-tauri/src/lib.rs` is the Rust app entry point. It creates `AppState`, initializes the tray/window behavior, registers every Tauri command, and wires the Rust modules into one backend.

## Data Flow

### Startup

1. `src/main.jsx` mounts `AppProvider` and `App`.
2. `useApp()` calls `api.initApp()`.
3. Rust `init_app` creates or loads the device ID, ensures a crypto keypair, creates the local user row if needed, starts the HTTP file server, and returns paths/ports.
4. The frontend starts UDP signaling on `45678` or fallback.
5. LAN discovery starts only after the local user has a non-empty username.

### Direct Message Lifecycle

1. User sends a message from `src/pages/chat.jsx`.
2. The page calls hook actions from `useApp.js`, which call `src/lib/api.js`.
3. Rust stores the local message in SQLite through `db.rs`.
4. For online LAN peers, the frontend/Rust path relays a `ChatMessage` through UDP signaling.
5. The receiver's Rust signaling server emits `chat-message-received`.
6. The receiver frontend updates state, stores or displays the message, and may emit delivery/read acknowledgements.
7. Message history, unread counts, last-message summaries, and shared media are read from SQLite.

### File Message Lifecycle

1. The sender stores or prepares the file through Rust file commands.
2. `file_server.rs` exposes shared files over a tiny local HTTP server.
3. The message content carries file metadata such as `fileId`, file name, type, and serving port.
4. The receiver resolves the sender IP from peer state and downloads from `http://<peer-ip>:<file-port>/file/<fileId>`.
5. Downloads are saved under the user's Downloads/Pingo folder and progress is emitted through `file-download-progress`.
6. `file_transfer.rs` also contains chunked transfer primitives for transfer metadata/chunks/progress; the current chat UI primarily uses HTTP file serving for shared files.

### Meeting / WebRTC Flow

1. `src/pages/meetings.jsx` manages lobby, meeting state, invites, participants, chat, audio, and screen sharing UI.
2. `src/lib/meeting_rtc_api.js` wraps meeting-specific signaling messages.
3. `src/lib/meeting_rtc_webrtc.js` owns `RTCPeerConnection`, media tracks, data channels, ICE queues, and reconnect behavior.
4. Rust signaling transports meeting offers, answers, ICE candidates, invite responses, chat fallback, leave/end, and screen-share status.

## Network Model

- LAN discovery is UDP broadcast/subnet broadcast on port `15353`. Peers announce `device_id`, username, public key, and signaling port every few seconds.
- Signaling is UDP peer-to-peer. It exchanges WebRTC SDP/ICE payloads, chat relays, delivery/read acks, typing state, profile updates, group events, and meeting events.
- File serving is HTTP from each desktop instance. The file server prefers port `18080` and falls back if busy.
- WebRTC is browser-native and uses STUN servers for NAT traversal. LAN and same-network usage is the most mature path.
- Browser-only `npm run dev` can boot with mock IPC fallbacks from `src/lib/api.js`; real backend behavior requires Tauri.

## Database

SQLite is owned by `src-tauri/src/db.rs`. The path is:

```text
<local-app-data>/Pingo/pingo.db
```

If `PINGO_INSTANCE` is set, data is isolated under `Pingo_<instance>`.

Tables:

- `users`: local and discovered peer profiles, public keys, avatars, status, bio/designation, working-mode fields.
- `messages`: direct messages, file metadata payloads, read/delivered flags, timestamps.
- `files`: file transfer records, paths, sizes, checksums, completion state.
- `settings`: key/value app settings, including persisted `device_id` and public key.
- `peers`: cached discovered peers with IP, port, public key, trust flag, last seen.
- `notes`: local notes with color, pinned state, category, timestamps.
- `groups`: local group definitions.
- `group_members`: group membership and roles.
- `group_messages`: group chat history.

Migrations are currently simple `CREATE TABLE IF NOT EXISTS` statements plus additive `ALTER TABLE` calls in `run_migrations()`. Keep future schema changes additive unless you also write explicit data migration/backfill logic.

## Module Breakdown

### Root

- `package.json`: frontend scripts and JavaScript dependencies.
- `vite.config.js`: Vite/Tauri dev server config, fixed default port `1420`, LAN host support, ignores `src-tauri` from Vite watch.
- `src-tauri/Cargo.toml`: Rust dependencies and Tauri crate configuration.
- `src-tauri/tauri.conf.json`: product metadata, window config, dev/build commands, bundle icons.
- `src-tauri/capabilities/default.json`: Tauri permissions for the main window.
- `BACKEND_SETUP.md`: backend setup and health checklist.
- `LAN_ACCESS.md`: LAN testing ports and workflow.
- `scripts/mongodb/*`: optional portable MongoDB helper scripts. Not used by the active app runtime.
- `scripts/run-tauri*.ps1`: Windows helpers for Tauri development.
- `scripts/show-lan-url.ps1`: prints the LAN URL for browser testing.

### Frontend

- `src/main.jsx`: React root, HashRouter, AppProvider.
- `src/App.jsx`: app shell, setup/loading/error screens, routes to Chat, Meetings, Notes, Settings.
- `src/App.css`: global design system and page styling.
- `src/context/AppContext.jsx`: exposes `useApp` state and feature hooks.
- `src/hooks/useApp.js`: central frontend state, bootstrap, event listeners, peer/message/group/note/file actions.
- `src/lib/api.js`: canonical IPC wrapper and browser mock fallback.
- `src/lib/webrtc.js`: direct peer WebRTC manager for data channels, screen share streams, and peer connections.
- `src/lib/meeting_rtc_api.js`: meeting signaling helper API.
- `src/lib/meeting_rtc_webrtc.js`: meeting WebRTC manager for audio, screen sharing, data channels, ICE, reconnects.
- `src/lib/screenShare.js`: screen-share session state and invite handling helpers.
- `src/lib/notifications.js`: notification permission/history and desktop notification helpers.
- `src/lib/chatLogger.js`: local chat diagnostic logging toggle/export helpers.
- `src/lib/avatarCache.js`, `src/lib/avatarUtils.js`: avatar storage, compression, cache utilities.
- `src/lib/workbench.js`: development/workbench utilities.
- `src/pages/chat.jsx`: direct messages, groups, files/media, typing, profile panels, search, screenshots.
- `src/pages/meetings.jsx`: meeting lobby/session UI, WebRTC meeting controls, meeting chat, logs.
- `src/pages/notes.jsx`: local notes UI.
- `src/pages/settings.jsx`: settings, backend diagnostics, storage stats, users, chat logs, notification controls.
- `src/components/*`: reusable sidebar, profile, avatars, image lightbox, notification center, screenshot crop UI.
- `public/*`: static icons, fonts, Vite assets.

### Rust Backend

- `src-tauri/src/main.rs`: calls `pingo_lib::run()`.
- `src-tauri/src/lib.rs`: Tauri builder, app setup, state registration, command registration, integration test.
- `src-tauri/src/commands.rs`: all IPC command handlers and event emission bridge.
- `src-tauri/src/db.rs`: SQLite models, migrations, CRUD/query methods, path resolution.
- `src-tauri/src/discovery.rs`: UDP LAN discovery, peer registry, online/offline events.
- `src-tauri/src/signaling.rs`: UDP signaling server/client, signaling message enum, peer registration, event queue.
- `src-tauri/src/crypto.rs`: device ID generation, key management, X25519/AES-GCM encryption helpers, checksums.
- `src-tauri/src/file_server.rs`: tiny HTTP server for shared files and avatar/file lookup.
- `src-tauri/src/file_transfer.rs`: chunked file transfer state, metadata, checksums, receive/send helpers.
- `src-tauri/src/screen_capture.rs`: native screen capture commands returning PNG data URLs.
- `src-tauri/src/tray.rs`: system tray, mute state, blink/show/hide integration.

## Current Capabilities

Stable or primary paths:

- First-run profile setup and persisted device identity.
- Local SQLite persistence for users, messages, notes, groups, settings, and file records.
- LAN peer discovery and online/offline events.
- UDP signaling between discovered peers.
- Direct text chat with local persistence, unread counts, last-message lists, delivery/read ack support.
- Profile sharing, avatar caching, working-mode metadata.
- HTTP-backed image/video/file sharing with auto-download and local file management.
- Notes page.
- Settings diagnostics, storage stats, notification mute, tray minimize/show.

Implemented but more sensitive to environment:

- WebRTC direct peer and meeting flows.
- Audio/screen sharing and meeting reconnection.
- Native screen capture.
- Chunked file transfer API.
- Browser mock mode for UI development outside Tauri.

## Limitations And Gaps

- The app is LAN-first. Internet-scale operation needs stronger NAT traversal, TURN support, identity verification, and relay/fallback strategy.
- UDP discovery/signaling has no central coordination, durable queue, or conflict resolution across many devices.
- WebRTC support exists in frontend managers, but chat delivery currently relies heavily on UDP signaling and HTTP file serving rather than a fully unified WebRTC data-channel transport.
- SQLite migrations are additive and inline; there is no migration version table.
- No standalone backend service is active. `VITE_API_URL` is intentionally empty unless a future HTTP API is introduced.
- MongoDB scripts are auxiliary only and should not be treated as production storage.
- Browser mode is for UI development and uses mocks; it is not a feature-complete runtime.
- Automated test coverage appears limited to Rust backend simulation and manual app verification.
- Security hardening still needs formal key trust UX, replay handling, authenticated peer identity workflows, and encrypted-at-rest decisions.

## Migration & AI Context

Use this structure when extending or migrating:

1. Frontend feature UI lives in `src/pages`, reusable pieces in `src/components`, shared logic in `src/hooks/useApp.js` or a focused helper in `src/lib`.
2. All frontend-to-Rust calls must be added to `src/lib/api.js` first, then implemented as Tauri commands in `src-tauri/src/commands.rs`.
3. Durable data belongs in `src-tauri/src/db.rs`. Add model fields, migration SQL, indexes, and query methods together.
4. LAN presence changes belong in `discovery.rs`; direct peer message/event transport belongs in `signaling.rs`; large local file serving belongs in `file_server.rs`; chunked transfer state belongs in `file_transfer.rs`.
5. Emit backend-to-frontend changes with Tauri events and subscribe in `src/lib/api.js` plus `useApp.js`.
6. Keep browser mock behavior in `api.js` when a new command is needed for non-Tauri UI development.
7. Prefer additive database migrations and backward-compatible signaling payloads.

Key entry points:

- App bootstrap: `src/hooks/useApp.js` and Rust `init_app`.
- IPC contract: `src/lib/api.js` and `src-tauri/src/commands.rs`.
- Storage contract: `src-tauri/src/db.rs`.
- Network contract: `src-tauri/src/discovery.rs` and `src-tauri/src/signaling.rs`.
- Chat UI: `src/pages/chat.jsx`.
- Meeting UI: `src/pages/meetings.jsx`.
- Runtime diagnostics: `src/pages/settings.jsx`.

## Next Module Integration Guide

When adding a feature, decide which layers it touches:

- UI-only feature: add page/component state, CSS, and optional helpers. Avoid Rust changes.
- Persistent local feature: add UI, API wrapper, Rust command, database model/query/migration.
- Peer-to-peer event: add signaling enum variant, Rust send/receive handling, Tauri event emission, `api.js` listener/sender, `useApp.js` state handling.
- File feature: add file metadata in chat/UI, storage or transfer logic in Rust, and HTTP serving/download behavior if peers must fetch bytes.
- WebRTC feature: add or extend `meeting_rtc_webrtc.js`/`webrtc.js`, carry offers/answers/ICE over Rust signaling, and keep cleanup/reconnect paths explicit.
- Settings/diagnostics feature: store with `settings`, expose through Rust commands, and surface in `settings.jsx`.

Conventions:

- JavaScript files use ES modules and React hooks.
- Rust commands use snake_case names; `api.js` exports camelCase wrappers.
- Tauri event names are kebab-case, for example `peer-discovered` and `chat-message-received`.
- Device IDs are the stable peer identity across users, messages, discovery, and signaling.
- Keep ports configurable/fallback-friendly where possible.
- Keep new README changes factual and tied to source files.

## Development

Install dependencies:

```powershell
npm install
```

Run frontend-only browser mode with mock backend fallbacks:

```powershell
npm run dev
```

Run the real Tauri desktop app:

```powershell
npm run tauri:dev
```

Build frontend assets:

```powershell
npm run build
```

Check Rust backend:

```powershell
cargo check --manifest-path src-tauri\Cargo.toml
```

Show LAN URL:

```powershell
npm run lan:info
```

Important ports:

- `1420`: Vite frontend dev server.
- `15353/udp`: LAN discovery.
- `45678/udp`: preferred signaling port.
- `18080/tcp`: preferred file server port.

## Runtime Health

Use the Settings page Backend Diagnostics or call `get_backend_health` through IPC. A healthy Tauri session should report:

- backend mode `tauri`;
- stable device ID;
- valid SQLite DB path;
- non-zero file server port;
- non-zero signaling port;
- LAN IP;
- discovery running after local username setup, or deferred before setup.
