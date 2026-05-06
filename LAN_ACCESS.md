# LAN Access

PingNet is a Vite + React frontend with a Rust/Tauri backend. There is no Express API server: frontend-to-backend calls use Tauri IPC inside the desktop app, while LAN peer traffic uses UDP discovery/signaling and a tiny HTTP file server.

## Ports

- Frontend dev server: `1420`
- HTTP file server: preferred `18080`, falls back to an available port if busy
- UDP peer discovery: `15353`
- UDP signaling: preferred `45678`, falls back to an available port if busy

## Run On The Local Network

1. Find your LAN URL:

   ```powershell
   npm run lan:info
   ```

2. Start the frontend dev server:

   ```powershell
   npm run dev
   ```

3. From another device on the same Wi-Fi or hotspot, open:

   ```text
   http://<LOCAL_IP>:1420
   ```

Example:

```text
http://192.168.1.25:1420
```

## Environment

Copy `.env.example` to `.env.local` only when you need to override defaults:

```env
VITE_HOST=0.0.0.0
VITE_PORT=1420
VITE_HMR_HOST=192.168.1.25
VITE_API_URL=
```

`VITE_API_URL` is intentionally empty because this app does not use a standalone HTTP API. If a future Node/Express API is added, set it to `http://<LOCAL_IP>:<API_PORT>`.

## Firewall

On Windows, allow access when prompted by Defender Firewall. If no prompt appears, allow these manually:

- TCP `1420` for the frontend
- TCP `18080` for file serving, plus any fallback file-server port shown in logs
- UDP `15353` for discovery
- UDP `45678` for signaling, plus any fallback signaling port shown in logs

PowerShell checks:

```powershell
Test-NetConnection <LOCAL_IP> -Port 1420
Test-NetConnection <LOCAL_IP> -Port 18080
```

From a browser on another device, test:

```text
http://<LOCAL_IP>:1420
http://<LOCAL_IP>:18080
```
