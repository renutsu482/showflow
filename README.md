# showflow

Lead and appointment platform for multi-location showrooms: capture, route and follow up every request, and connect store sales back to ad channels.

## Repository layout

```
apps/
  api/        Express API (Node.js, TypeScript)
  web/        React + Vite back-office app
  widget/     Embeddable loader script (vanilla TypeScript, single IIFE file)
packages/
  shared/     Shared types and zod schemas
  ui/         Design tokens and base components
```

pnpm workspaces monorepo, TypeScript strict everywhere.

## Requirements

- Node.js 26 (Active LTS, see `.nvmrc`)
- pnpm (version pinned in `package.json` → `packageManager`)
- Docker with Docker Compose (Postgres 16 and Mailpit for local development)

### Windows setup

1. **Node.js 26** – install the LTS build from <https://nodejs.org> or via
   [nvm-windows](https://github.com/coreybutler/nvm-windows):
   ```powershell
   nvm install 26
   nvm use 26
   ```
2. **pnpm**:
   ```powershell
   npm install -g pnpm
   ```
3. **Docker Desktop with WSL2**:
   - Enable WSL2: `wsl --install` in an elevated PowerShell, then reboot.
   - Install Docker Desktop from <https://www.docker.com/products/docker-desktop/> and keep
     "Use the WSL 2 based engine" enabled.
   - Check: `docker compose version`.
4. Git line endings are normalised to LF by `.gitattributes`; no extra Git setting is needed.

## Getting started

```sh
pnpm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
pnpm db:up                  # Postgres on :5432, Mailpit on :1025 / UI on :8025
pnpm dev                    # API on :3001, web on :5173
```

- API health check: <http://localhost:3001/health>
- Web app: <http://localhost:5173> (requests to `/api/*` are proxied to the API)
- Mailpit inbox: <http://localhost:8025>

> **Note:** `docker-compose.yml` is part of Phase 0 but has not been run yet. Docker Desktop will
> be installed and the compose setup verified before Phase 1 starts.

## Scripts (root)

| Script              | Description                                 |
| ------------------- | ------------------------------------------- |
| `pnpm dev`          | Run API (tsx watch) and web (Vite) together |
| `pnpm build`        | Build all workspaces                        |
| `pnpm typecheck`    | Type-check all workspaces                   |
| `pnpm test`         | Run Vitest in all workspaces                |
| `pnpm lint`         | ESLint over the repository                  |
| `pnpm format`       | Format with Prettier                        |
| `pnpm format:check` | Check formatting                            |
| `pnpm db:up`        | Start Postgres and Mailpit                  |
| `pnpm db:down`      | Stop them                                   |

## Configuration

All configuration comes from environment variables (12-factor). `.env.example` lists every
variable; copy it to `.env` (gitignored). The API validates its environment with zod on startup
and refuses to start on invalid values.

## Notes

- TypeScript is pinned to 6.0.x because `typescript-eslint` does not support TypeScript 7 yet.
- CI (GitHub Actions) runs format check, lint, build, typecheck and tests on every push to `main`
  and on pull requests.
