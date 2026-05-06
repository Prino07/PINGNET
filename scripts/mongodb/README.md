# MongoDB (Local, Windows) — portable setup (no admin install)

Your PINGO app currently uses **SQLite** (`src-tauri/src/db.rs`). Use this only if you *specifically* need MongoDB for another part of your project.

## Why the normal install failed
- `C:` has very low free space (MongoDB MSI needs ~1.6 GB on `C:` for Windows Installer cache/temp).
- The MongoDB **Server** MSI is a machine install and requires Administrator privileges to install as a Windows Service.

This portable method avoids the “install as service” part and runs `mongod` manually from `D:\MongoDB`.

## 1) Download installers (one time)
Run in a normal PowerShell:

```powershell
winget download --id MongoDB.Server -e --source winget --download-directory .\.installers\mongodb\winget
winget download --id MongoDB.Shell  -e --source winget --download-directory .\.installers\mongodb\winget
```

## 2) Extract (portable install)
Run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\extract-portable.ps1 -Root D:\MongoDB
```

If you want a different location, change `-Root ...` or set `PINGO_MONGO_ROOT`.

## 3) Start MongoDB
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\start.ps1 -Root D:\MongoDB
```

## 4) Create your database + user
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\init-db.ps1 -Root D:\MongoDB -DbName pingo
```

It prints a connection string you can use in your backend/app.

## Stop MongoDB
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\mongodb\stop.ps1
```
