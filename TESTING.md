# TableFlow verification

The manual order reached checkout through the production restaurant request handlers on Node with SQLite. The first Compose milestone still needs a successful run against Wrangler and local D1. The Docker client could validate the configuration, but Windows denied access to the Docker engine pipe. This session also received EACCES from the npm registry when checking for dependencies.

## Executed checks

| Check | Result | Scope |
| --- | --- | --- |
| Database operations | 6 passed | Two open tables, additional tickets, seed replay, quantity and modifier validation, cancellation, tenant and role isolation, price snapshots, checkout and audit entries |
| Staff schema | 3 passed | Provisioning constraints, seed replay and cascading revocation |
| Concurrent writes | 1 passed | Independent SQLite connections retry the same ticket, then race checkout against a new order. Only one of those competing changes commits. |
| Request handlers and AI | 3 passed | Two dosas at ₹95 each produced one ₹190 receipt after a duplicate submission. Invalid confirmation and client prices were rejected. Disabled AI, invalid model fields and omitted multilingual phrases were tested. |
| Compose configuration | Passed | The default frontend and backend and the optional browser and load services resolved. |
| Source checks | Passed | Parsed 19 TypeScript/TSX files, checked relative imports and checked k6 script syntax. |

Earlier handler checks used explicit staff identities, Node Request and Response objects, Zod, and a SQLite implementation of the D1 batch interface. These notes predate the Wispr Flow transcription change; no Wispr API request, browser microphone flow, live D1 run, or updated test suite has been verified for this change.

### Scalability measurement

The Node 26.2.0 workload used eight independent connections to one SQLite database in WAL mode. It exercised 100 restaurants with two tables each. The 1,400 mutations included repeated confirmation and checkout calls. The assertions verified 200 tickets, 200 receipts, 1,000 audit entries and a combined total of 3,800,000 paise (₹38,000).

| Elapsed | Throughput | Error rate | Median | p95 | p99 | Maximum |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.475 s | 948.8 mutations/s | 0/1,400 | 0.772 ms | 1.252 ms | 3.049 ms | 1,203.961 ms |

Latency measures the database mutation. Throughput includes worker startup and snapshot reads. Network time, sign-in, browser polling and Cloudflare infrastructure are outside this measurement.

## Reproduce

The following checks run from the repository root with Node 24.3+ or Node 26.

```sh
node --test backend/tests/native.mjs backend/tests/contention.mjs backend/scripts/check-staff-schema.mjs
node backend/tests/scale-native.mjs
# Requires backend npm dependencies.
node --test backend/tests/boundaries.mjs
```

Use a disposable local Compose project for acceptance. The browser tests create real tickets and receipts in the seeded restaurant. If a development instance already occupies the two localhost ports, stop it first with `docker compose down`. Start the test project, run the suites and inspect the outcomes before treating the milestone as complete.

```sh
docker compose -p tableflow-acceptance up --build --wait backend frontend
docker compose -p tableflow-acceptance exec -T backend npm test
docker compose -p tableflow-acceptance exec -T backend npm run typecheck
docker compose -p tableflow-acceptance exec -T backend npm run lint
docker compose -p tableflow-acceptance exec -T frontend npm run lint
docker compose -p tableflow-acceptance exec -T frontend npm run build
docker compose -p tableflow-acceptance --profile test run --build --rm e2e
docker compose -p tableflow-acceptance exec -T backend node scripts/seed-load.mjs
docker compose -p tableflow-acceptance --profile test run --rm load
docker compose -p tableflow-acceptance down
```

The Vitest, Playwright and k6 suites cover API handlers, staff flows, retries and bill consistency. They have not been rerun for the Wispr Flow change. Frontend and backend builds/type checks, lint, live Wispr transcription and Cloudflare deployment also remain unverified. Registry access is needed to regenerate dependency lockfiles.
