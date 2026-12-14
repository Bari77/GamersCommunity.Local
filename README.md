# GamersCommunity — local stack (Podman)

Shared infra for game teams: **RabbitMQ**, **SQL Server**.

Server deployment (staging and prod) lives in [`deploy/`](deploy/README.md).

## Prerequisites

- [Podman](https://podman.io/) (+ Compose provider — e.g. `winget install Docker.DockerCompose`)
- Sibling repos at the same level:

```text
repos/
  GamersCommunity.Local/     ← this repo
  GamersCommunity.Core/
  GamersCommunity.Gateway/
  GamersCommunity.Platform/  ← backend + Platform.Front (shell)
  GamersCommunity.DevKit/     ← optional (leads); game teams use @bari77/gc-create-game
  GamersCommunity.Games.*/    ← optional per team
```

### Windows (Podman) — required once

On Windows, published container ports often bind on the WSL VM IP only. Apps must keep using **`127.0.0.1`** — run the setup script **as Administrator** after installing Podman (and after recreating the machine):

```powershell
cd GamersCommunity.Local
./scripts/Setup-PodmanWindows.ps1
```

Details, troubleshooting (`pids` cgroup, stale containers, mirrored networking): [`docs/PODMAN_WINDOWS.md`](docs/PODMAN_WINDOWS.md).

## Start infra

```powershell
cd GamersCommunity.Local
Copy-Item .env.example .env   # once
./scripts/up.ps1              # or: podman compose up -d
```

| Service | URL / port |
|---------|------------|
| RabbitMQ | `127.0.0.1:5672` (AMQP), management http://127.0.0.1:15672 (`admin` / `admin`) |
| SQL Server | `127.0.0.1,14333` (sa / `Your_password123`, Trust server certificate) |
| Aspire dashboard | http://127.0.0.1:18888 (logs, traces, metrics) |
| Health board | http://127.0.0.1:18950 |
| OTLP | gRPC `127.0.0.1:4317`, HTTP `127.0.0.1:4318` (collector, then Aspire) |

> Port **14333** (not 1433) avoids conflict with a local Windows SQL Server. Prefer `127.0.0.1` over `localhost` under Podman/Windows (IPv6/`localhost` quirks). Never put the WSL `172.x` IP into appsettings — refresh portproxy instead (`./scripts/Sync-LocalhostPorts.ps1`).

## Accounts

Accounts are local: Platform stores them (ASP.NET Identity) and the Gateway signs the sessions
(`GamersCommunity.Gateway/docs/AUTHENTICATION.md`). Players sign up with an email and a password, or with Google.

### Administrator

The Platform consumer creates `admin@gamerscommunity.local` at startup, with the password of the `ADMIN_PASSWORD`
environment variable (8 characters at least). Set it once:

```powershell
[Environment]::SetEnvironmentVariable("ADMIN_PASSWORD", "<your password>", "User")
```

Programs that are already open do not see it: open a new terminal, or restart VS Code when its terminal is used.

Without the variable, no administrator is created. An existing account keeps its password. The variable is read by
`dotnet run`, not by compose: do not put it in `.env`.

### Google (optional)

1. Google Cloud Console → OAuth client (Web), with the authorized JavaScript origins `http://localhost` and
   `http://localhost:4200`. There is no redirect URI and no secret.
2. Give the client id to the Gateway (`AppSettings__Auth__GoogleClientId` environment variable) and to the front
   (`googleClientId` in `Platform.Front/src/environments/environment.ts`). The button is hidden while it is empty.

### Coming from Authentik

```powershell
podman compose up -d --remove-orphans
podman volume rm gamerscommunity_gc-authentik-pg gamerscommunity_gc-authentik-media gamerscommunity_gc-authentik-templates
```

Former Authentik accounts are not migrated: players sign up again. Only the profile of `admin@gamerscommunity.local` is
taken over by the seeded administrator.

## Canonical local ports (platform mode)

Do **not** run a game-full compose (WoW/Template) at the same time as this stack — Rabbit `5672` and SQL `14333` collide.

| App | How | URL |
|-----|-----|-----|
| Gateway | `cd Gateway && dotnet run` | http://127.0.0.1:5000 |
| Platform consumer | `cd Platform.Consumer && dotnet run` | (worker; applies EF migrations on start) |
| Front (shell) | `cd GamersCommunity.Platform/Platform.Front && npm start` | http://localhost:4200 → API `http://127.0.0.1:5000/api` |
| WoW Front (remote) | `cd WorldOfWarcraft.Front && npm start` | http://127.0.0.1:4201 → API `http://127.0.0.1:5000/api` |
| LoL Front (remote) | `cd LeagueOfLegends.Front && npm start` | http://127.0.0.1:4202 → API `http://127.0.0.1:5000/api` |
| WoW consumer (optional) | `cd WorldOfWarcraft.Consumer && dotnet run` | uses Local Rabbit + SQL |

Development configs already use:

- SQL `127.0.0.1,14333` / `Your_password123`
- Rabbit `127.0.0.1` / `admin` / `admin`

## Run apps (outside compose)

```powershell
# Gateway
cd GamersCommunity.Gateway/Gateway
dotnet run

# Platform
cd GamersCommunity.Platform/Platform.Consumer
dotnet run

# Front
cd GamersCommunity.Platform/Platform.Front
npm start
```

Login page: http://localhost:4200/users/login. Use `localhost` in the browser, not `127.0.0.1`: the session cookie belongs
to the same site as the API (`http://localhost:5000`).

Smoke checks:

```powershell
# Gateway health (aggregates Platform / WoW consumers over Rabbit)
Invoke-RestMethod http://localhost:5000/api/health
```

## AuthZ

Access tokens only say **who** calls. Site / game / group roles live in the **Platform** database (EF models + seed). The Gateway propagates `Caller` (subject, email) on every `BusMessage`.

## Core NuGet (GitHub Packages)

Consumers depend on published packages only (`GamersCommunity.Core`, etc.) — never on a sibling checkout path.

Authenticate once (PAT with `read:packages`):

```powershell
dotnet nuget update source github `
  --source https://nuget.pkg.github.com/Bari77/index.json `
  --username YOUR_GITHUB_USER `
  --password ghp_xxx `
  --store-password-in-clear-text
```

Each game / Gateway / Platform repo already has a `nuget.config` that lists the `github` source and maps `GamersCommunity.*` to it (`packageSourceMapping`). Without credentials, restore falls back to nuget.org and fails for `>= 9.4.0`.

If your user `%AppData%\NuGet\NuGet.Config` already uses `packageSourceMapping` (e.g. Azure DevOps feeds), add:

```xml
<packageSource key="github">
  <package pattern="GamersCommunity.*" />
</packageSource>
```

Otherwise NuGet ignores the GitHub feed even with a valid PAT (« versions de github n'ont pas été prises en compte »).
