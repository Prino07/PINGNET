# PingNet logo / icons

## Apply a new logo everywhere
1. Save your logo image as a **square PNG** (recommended: `1024x1024`).
2. Run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\branding\apply-logo.ps1 -LogoPath .\path\to\pingnet-logo.png
```

This will:
- Replace the web app icon at `public/icon.png`
- Regenerate Tauri bundle icons in `src-tauri/icons/` using `tauri icon`

## Run the app
```powershell
npm run tauri dev
```

