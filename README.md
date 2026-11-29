# TableFlow

TableFlow lets a waiter take an order in the guest’s language, check it against the restaurant’s menu and send a confirmed ticket to the kitchen. The cashier can follow the live bill and print a receipt at checkout. Each staff account belongs to one restaurant.

## Hackathon quick start

The repository is public. With Docker Desktop running, use `docker compose up --build` and open **http://localhost:5173**. No `.env` file or external API key is required for manual ordering. Development sign-in details are below. Voice API transcription requires a Wispr key and is optional.

## Run locally

Start Docker Desktop in Linux container mode, or run Docker Engine with the Compose plugin. From the directory containing `docker-compose.yml`, run:

```sh
docker compose up --build
```

The initial build downloads images and npm packages. Startup applies the D1 migrations, seeds two restaurants with six tables each, provisions staff accounts and starts Wrangler. Vite waits for the API health check. Open [TableFlow on localhost](http://localhost:5173). Use the hostname `localhost` throughout so that the origin matches the session configuration. The API health endpoint is [localhost:8787/api/health](http://localhost:8787/api/health). Local manual service requires no external account or key.

| Role | Malabar House login | Deccan Canteen login |
| --- | --- | --- |
| Waiter | waiter@tableflow.test | waiter2@tableflow.test |
| Kitchen | kitchen@tableflow.test | kitchen2@tableflow.test |
| Cashier | cashier@tableflow.test | cashier2@tableflow.test |
| Manager | manager@tableflow.test | manager2@tableflow.test |

All eight **development accounts** use `TableFlow-Local1!`. The live system requires individually provisioned accounts. [Staff provisioning and revocation](backend/STAFF.md)

### Take the first order

1. Sign in as the Malabar House waiter. Select **Table 01**, open it, add one masala dosa and one masala chai, and select **Review order**. Quantities and modifications are editable before confirmation.
2. Open the kitchen in a separate browser profile, or sign out and switch accounts between steps. A draft stays with the waiter. Select **Confirm and send to kitchen**. The kitchen view polls for confirmed tickets.
3. In the kitchen, select **Start preparing**, then **Mark ready**. To test simultaneous service, open Table 02 and submit a different order while Table 01 is open. Additional tickets can be confirmed against the original table session.
4. As cashier, select Table 01. The example bill is ₹130 at the seeded prices. After all billable tickets are ready, select **Review checkout**, **Confirm checkout**, then **Print receipt**. Table 02 keeps its own session and bill.
5. For a correction after confirmation, the manager cancels the incorrect ticket and records a reason before checkout. The waiter confirms a replacement ticket. The cancellation and both confirmations remain in the audit history.

## Dictation and Wispr Flow

Install Wispr Flow on the waiter’s host device, sign in, select languages and grant the microphone and accessibility permissions requested by its installer. Focus **Order transcript** and use the shortcut shown in Flow to dictate. Flow inserts text into that field. The waiter can edit it or use it to select menu items manually. [Wispr installation and shortcut setup](https://docs.wisprflow.ai/articles/3152211871)

For server transcription, obtain a Wispr Flow API key from the Wispr Flow developer program or hackathon organizers. Copy `.env.example` to `.env`, set `AI_ENABLED=true` and `WISPRFLOW_API_KEY` to your key, then recreate the backend with `docker compose up -d --force-recreate backend`. The key stays on the backend and is never sent to Vite. **Record order** starts microphone capture; click **Stop recording** to send the temporary recording to Wispr Flow. The transcript appears in **Order transcript**. Review it, select **Match menu for review**, resolve unmatched phrases, and confirm the order explicitly. Audio and transcripts are not stored in D1. Without an API key, manual typing and Wispr Flow host-device dictation remain available.

Menu matching is deterministic and only suggests exact available menu-name matches. It does not infer prices or confirm orders. All quantities, menu choices and unmatched words must be reviewed before confirmation. Microphone permission is requested only when the waiter clicks Record order.

## Architecture and operations

React, Vite, TypeScript, Tailwind and shadcn/ui implement the staff screens. Browser requests use relative `/api` URLs. In Compose, Vite proxies to the backend service. In production, a Worker route handles that path on the Pages hostname. The Worker contains authentication, restaurant operations and optional AI calls. Wrangler supplies local D1. A named volume preserves D1 under `/state/d1` and the generated development session secret across restarts.

Better Auth verifies the session. The server loads its restaurant and role from D1. Zod checks incoming requests and model output. Confirmation joins requested items to that restaurant’s current menu and snapshots prices as integer paise. The server checks the active session, idempotency key and submitted payload before accepting a retry. Checkout verifies the total against the priced tickets and closes the session atomically. A printable receipt records the sale. Payment collection is handled by the restaurant outside TableFlow.

Source files mounted from `frontend/src` and `backend/src` support hot reload. Rebuild after changing installed dependencies, build configuration or Dockerfiles.

| Task | Command from repository root |
| --- | --- |
| Start in background | `docker compose up --build -d` |
| Check service health | `docker compose ps` |
| Follow application logs | `docker compose logs -f` |
| Apply new local migrations | `docker compose exec backend npm run migrate` |
| Reapply local restaurant fixtures | `docker compose exec backend npm run seed` |
| Run backend Vitest against the running local stack | `docker compose exec backend npm test` |
| Lint | `docker compose exec frontend npm run lint` and `docker compose exec backend npm run lint` |
| Type-check | `docker compose exec frontend npm run typecheck` and `docker compose exec backend npm run typecheck` |
| Build the frontend | `docker compose exec frontend npm run build` |
| Run Playwright | `docker compose --profile test run --rm --build e2e` |
| Prepare local k6 fixtures | `docker compose exec backend node scripts/seed-load.mjs` |
| Run k6 against the local API | `docker compose --profile test run --rm load` |
| Stop and retain data | `docker compose down` |

Use a disposable development database for testing. To deliberately erase this Compose project's local orders, receipts, staff, generated secret and Vite cache, run `docker compose down --volumes`, then `docker compose up --build`. A normal shutdown retains those volumes. For executed checks, measurements and outstanding runtime verification, see [testing results](TESTING.md).

## Configuration

Compose passes selected root environment values to the backend only. Its startup script writes the Worker’s local `.dev.vars` inside the container. For direct host Wrangler development, copy `backend/.dev.vars.example` to `backend/.dev.vars` and fill in the local session secret. Treat both environment files as private. Wrangler resolves local secrets relative to its configuration file. [Worker secrets and local development](https://developers.cloudflare.com/workers/configuration/secrets/)

| Value | How to obtain or choose it |
| --- | --- |
| `APP_ENV` | Use `development` for Compose. Select `staging` or `production` when generating the remote config. |
| `APP_ORIGIN` | Compose sets `http://localhost:5173`. For deployment use the full HTTPS Pages custom origin with no trailing slash. |
| `AI_ENABLED` | Defaults to `false`. Set the literal `true` to enable Wispr Flow transcription when a key is present. |
| `WISPRFLOW_API_KEY` | Obtain an API key from the Wispr Flow developer program or your hackathon organizers. Use `YOUR_WISPRFLOW_API_KEY_HERE` only as an example placeholder. Set the real key in the private root `.env` for local Compose, or use `npx wrangler secret put WISPRFLOW_API_KEY` for production. |
| `AUTH_SECRET` | Compose generates a random local secret on first boot. For each remote environment, independently generate a 48-byte random value with a password manager or `node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('base64url'))"` in a private terminal. Store it in a secret manager and install it as a Worker Secret. |
| `CLOUDFLARE_ACCOUNT_ID` | Open Workers & Pages in the Cloudflare dashboard and copy Account ID from Account details. Set it in the deploying shell or CI. [Find account IDs](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/) |
| `CLOUDFLARE_API_TOKEN` | In My Profile → API Tokens, create a custom deployment token scoped to the target account and zone. For the commands below grant account-level Workers Scripts Edit, D1 Edit and Cloudflare Pages Edit, plus Zone Read and Workers Routes Edit for the target zone. Configure DNS/custom-domain ownership in the dashboard. Save the token in the deployment secret store. [Create scoped API tokens](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) |
| `D1_DATABASE_ID` | Copy the UUID returned by `wrangler d1 create` for the intended remote database. The remote config generator binds it as `DB`. [D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/) |
| `CLOUDFLARE_ZONE_NAME` | Set this to the Cloudflare DNS zone, e.g. `example.com` for the custom hostname `service.example.com`. |

Deployment credentials belong in the deploying process. Keep secrets out of frontend variables, source files and image build arguments. Avoid printing resolved Compose environments when filing a bug.

## Deploy to Cloudflare

Use a separate database, Worker, Pages project, hostname and secrets per environment. The following commands use a POSIX shell with Node 24 and npm. Start at the repository root with the deployment credentials already supplied by your shell or CI secret store. Choose your actual custom hostname and zone in place of the examples.

```sh
export APP_ENV=staging
export APP_ORIGIN=https://service-staging.example.com
export CLOUDFLARE_ZONE_NAME=example.com
export AI_ENABLED=false
npm --prefix backend install
npm --prefix frontend install
npm --prefix frontend run build
cd backend
npx wrangler d1 create "tableflow-$APP_ENV"
```

On first creation, decline any prompt to modify the local Wrangler configuration. Set `D1_DATABASE_ID` to the returned UUID in this shell. For an existing database, reuse its UUID and skip creation. Generate the remote configuration and migrate the selected binding.

```sh
node scripts/remote-config.mjs
npx wrangler d1 migrations apply DB --remote --config wrangler.remote.json
```

Load the restaurant’s own menu and tables with a reviewed SQL file using the schema in `migrations/0002_domain.sql`. Insert the restaurant first, then its tables and available menu items. Prices are integer paise. Modifiers are JSON arrays of strings. Use `npx wrangler d1 execute DB --remote --config wrangler.remote.json --file /path/to/restaurant.sql`. Provision named staff with [the staff guide](backend/STAFF.md). The demo and load fixtures are exclusive to local development.

From `backend/`, create the Pages project once and publish the built assets. If the suggested project name is taken, choose an available Pages project name. The commands invoke Wrangler from the frontend directory so Pages uses the static output independently of the Worker configuration.

```sh
cd ../frontend
node ../backend/node_modules/wrangler/bin/wrangler.js pages project create "tableflow-$APP_ENV" --production-branch main
node ../backend/node_modules/wrangler/bin/wrangler.js pages deploy dist --project-name "tableflow-$APP_ENV" --branch main
cd ../backend
```

In Workers & Pages, open the Pages project, choose **Custom domains**, attach the hostname from `APP_ORIGIN`, and complete its DNS verification. The hostname must have a proxied DNS record in the selected active Cloudflare zone. Deploy the Worker with its generated `/api/*` route and enter the environment-specific secret at the hidden Wrangler prompt. [Pages direct upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [Worker routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)

```sh
npx wrangler deploy --config wrangler.remote.json
npx wrangler secret put AUTH_SECRET --config wrangler.remote.json
```

For Wispr transcription, set the `WISPRFLOW_API_KEY` Worker Secret with `npx wrangler secret put WISPRFLOW_API_KEY --config wrangler.remote.json`, set `AI_ENABLED=true` in the deploying shell, regenerate the config and redeploy the Worker. Authenticated operations require the session secret. Check `/api/health` on the custom hostname, then sign in there and exercise the manual order, kitchen update and printed receipt in staging. Repeat the setup for production using `APP_ENV=production` and its own resources. Later releases reuse existing Pages and D1 resources, apply pending migrations, rebuild Pages assets and deploy the new Worker.
