# Backend Setup

PingNet uses a Rust/Tauri backend embedded in the desktop app. There is no active Node, Express, or MongoDB backend in the current application path.

## Architecture

- Frontend: React + Vite.
- Backend: Rust + Tauri 2.
- Frontend/backend bridge: Tauri IPC through `@tauri-apps/api/core.invoke`.
- Database: SQLite via `rusqlite`, stored in the user local app data directory as `pingo.db`.
- File server: tiny HTTP server, preferred TCP port `18080`, fallback random port.
- LAN discovery: UDP port `15353`.
- Signaling: preferred UDP port `45678`, fallback random port.

`npm run dev` starts the Vite frontend and can run in a normal browser with mock backend fallbacks. Use `npm run tauri:dev` for the real backend-connected app.

## Prerequisites

- Node.js and npm.
- Rust and Cargo from rustup.
- Microsoft Visual Studio C++ Build Tools on Windows.
- Microsoft WebView2 Runtime on Windows.
- Project dependencies installed with `npm install`.

MongoDB scripts under `scripts/mongodb/` are not used by the current backend. Do not configure MongoDB unless the app is intentionally migrated away from SQLite later.

## Commands

```powershell
npm install
cargo check --manifest-path src-tauri\Cargo.toml
npm run build
npm run tauri:dev
npm run lan:info
```

Use `npm run tauri:dev` as the normal development command when backend behavior matters.

## Backend Health

The backend exposes `get_backend_health` through Tauri IPC. The Settings page shows:

- Backend mode: `tauri` or `mock`.
- Device ID.
- SQLite database path.
- LAN IP.
- File server port.
- Signaling port.
- Discovery state.

Healthy Tauri mode means:

- `init_app` returned a device ID.
- File server port is non-zero.
- Signaling port is non-zero.
- SQLite DB path is present.
- Discovery is running after a username exists, or deferred before first profile setup.

## Verification Checklist

- `cargo check --manifest-path src-tauri\Cargo.toml` passes.
- `npm run build` passes.
- Tauri app opens through `npm run tauri:dev`.
- Settings reports backend mode `tauri`.
- SQLite DB path exists.
- File server shows TCP `18080` or a fallback port.
- Signaling shows UDP `45678` or a fallback port.
- Discovery starts after the local profile has a username.
- `npm run lan:info` prints the LAN URL for same-network device testing.

## LAN Firewall

Allow these when testing across devices:

- TCP `1420` for the Vite frontend.
- TCP `18080` or the file-server fallback port.
- UDP `15353` for discovery.
- UDP `45678` or the signaling fallback port.
