# Agent guidelines — Local workspace

Multi-root GamersCommunity workspace hub.

**Shared module:** [`AgentKit/`](AgentKit/) (submodule → [GamersCommunity.AgentKit](https://github.com/Bari77/GamersCommunity.AgentKit))

| Doc | Path |
|-----|------|
| Engineering standards | [`AgentKit/ENGINEERING_STANDARDS.md`](AgentKit/ENGINEERING_STANDARDS.md) |
| Shared agent base | [`AgentKit/AGENTS.base.md`](AgentKit/AGENTS.base.md) |
| Override policy | [`AgentKit/POLICY.md`](AgentKit/POLICY.md) |
| Lint every repo (one command) | `./scripts/Lint-Workspace.ps1` (`-Fix`, `-Only <Name>`) — rules in ENGINEERING_STANDARDS §4.7 / §5.10 |
| Podman on Windows (`127.0.0.1`) | [`docs/PODMAN_WINDOWS.md`](docs/PODMAN_WINDOWS.md) |
| AgentKit adoption | [`docs/SPEC_AGENTKIT.md`](docs/SPEC_AGENTKIT.md) |
| Tech pause | [`docs/SPEC_TECH_PAUSE.md`](docs/SPEC_TECH_PAUSE.md) |
| Tech evolution | [`docs/SPEC_TECH_EVOLUTION.md`](docs/SPEC_TECH_EVOLUTION.md) |

## Always

- Follow **`AgentKit/AGENTS.base.md`** and **`AgentKit/ENGINEERING_STANDARDS.md`**.
- Prefer each product repo’s thin `AGENTS.md` when working inside that repo.
- Reply to each developer in the language they write in (English or French); everything committed, AI rules included, stays in **English**.

## Repo-specific

- Orchestration docs and Compose live here; do not put package architecture that belongs in DevKit.
- Windows Podman: keep apps on `127.0.0.1`; use `scripts/Setup-PodmanWindows.ps1` / `Sync-LocalhostPorts.ps1` (see `docs/PODMAN_WINDOWS.md`). Never bake WSL `172.x` IPs into appsettings.
- After updating AgentKit upstream: `git submodule update --remote AgentKit` then `node AgentKit/scripts/sync-claude.mjs` in each repo.

## Optional overrides

`AGENTS.override.md` at this root only for Local-specific exceptions (`AgentKit/POLICY.md`).
