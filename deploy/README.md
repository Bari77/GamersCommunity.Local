# Deployment (staging and prod)

Two environments run side by side on the server, each a Compose project behind the existing Traefik:

| Environment | Front                             | API                                   | Images     |
| ----------- | --------------------------------- | ------------------------------------- | ---------- |
| prod        | `https://gc.bariserv.net`         | `https://gc-api.bariserv.net`         | `:latest`  |
| staging     | `https://gc-staging.bariserv.net` | `https://gc-api-staging.bariserv.net` | `:staging` |

The server runs these stacks from VectorDock, as one self-contained Compose file per environment (games inline,
same variables): they are kept with the server configuration, beside Kert'App's, in `bariserv/opt/gc`. The files
here are the reference they follow.

## Release flow

Push a tag on the repository to deploy (Gateway, Platform or a game):

```sh
git tag staging/1.4.0 && git push origin staging/1.4.0   # → :1.4.0-staging and :staging
git tag release/1.4.0 && git push origin release/1.4.0   # → :1.4.0 and :latest
```

The repository's `cd.yml` calls the shared workflow of GamersCommunity.DevKit
(`.github/workflows/docker-release.yml`), which builds every image of the repository for that environment
and pushes it to `<REGISTRY>/gamerscommunity/<name>`. VectorDock follows `:staging` / `:latest` on the server and
replaces the container. Each repository needs the variable `REGISTRY` and the secrets `REGISTRY_USERNAME` and
`REGISTRY_PASSWORD` (Settings → Secrets and variables → Actions).

Front images differ per environment (the API URL is in the build), so staging pushes `x.y.z-staging`, never `x.y.z`.

## What runs

| Container                            | From                     | Reached by                                                                        |
| ------------------------------------ | ------------------------ | --------------------------------------------------------------------------------- |
| `gateway`                            | GamersCommunity.Gateway  | Traefik, `API_HOST` (REST `/api`, SignalR `/hubs`)                                |
| `platform-front`                     | GamersCommunity.Platform | Traefik, `FRONT_HOST` (the shell)                                                 |
| `platform-consumer`                  | GamersCommunity.Platform | RabbitMQ                                                                          |
| `<id>-front`                         | each game                | Traefik, `FRONT_HOST/games/<id>` (prefix stripped)                                |
| `<id>-consumer`                      | each game                | RabbitMQ                                                                          |
| `rabbitmq`                           | this file                | containers of the same environment only                                           |
| `otel-collector`, `aspire-dashboard` | this file                | services export to the collector; dashboard on `ASPIRE_HOST` (Aspire login token) |

SQL Server is the one of the Windows host (`host.docker.internal,1433`). Each service has its own database, suffixed
with `SQL_DB_SUFFIX` in staging (`GamersCommunity_Staging`, `WorldOfWarcraft_Staging`, …). Consumers apply their EF
migrations at startup.

Staging and prod never share a broker: a game announces itself on RabbitMQ, so a shared broker would list staging games
in prod.

## Server setup, once per environment

1. Copy `compose.yml`, `otel-collector.yaml` and `<env>.env.example` (as `<env>.env`) into the environment's folder,
   plus each game's `deploy/compose.yml` (as `<id>.yml`).
2. Fill the secrets in `<env>.env`, with different values for staging and prod:
    - `AUTH_SIGNING_KEY`: at least 32 bytes (`openssl rand -base64 48`).
    - `MESSAGE_ENCRYPTION_KEY`: 32 bytes in Base64 (`openssl rand -base64 32`). Never change it once messages exist.
    - `ADMIN_PASSWORD`: creates `admin@gamerscommunity.local` on first start.
    - `GOOGLE_CLIENT_ID`: optional; add `https://<FRONT_HOST>` to the client's authorized JavaScript origins.
    - Set `TRAEFIK_NETWORK`, `TRAEFIK_ENTRYPOINT` and `TRAEFIK_CERTRESOLVER` to what Traefik uses on the server.
3. Create the SQL login if `sa` is not used; the databases are created by the consumers.
4. Start it, listing one file per game:

```sh
docker compose -p gc-prod --env-file prod.env -f compose.yml -f worldofwarcraft.yml -f leagueoflegends.yml up -d
```

Adding a game = its repository's `deploy/compose.yml` with one more `-f`. Nothing in this folder changes.
