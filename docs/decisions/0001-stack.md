# 1. Stack and what Phase 1 leaves out

**Decision.** Python everywhere behind the web app: FastAPI, Temporal workers, Postgres, S3-compatible
storage. One language means the EDL schema and compiler exist once, shared by the API and the workers.

- **Uploads and media links go straight between browser and storage** through signed, expiring URLs.
  The API never carries video bytes.
- **SeaweedFS** stands in for S3 locally. Any S3-compatible service works in production.
- **No Redis yet.** Job state is one Postgres row. The SSE endpoint reads that row and sends the whole
  state on each change, so a reconnecting browser needs no replay. Add Redis when polling costs matter.
- **Three worker queues** (`general`, `speech`, `render`) so GPU and CPU pools scale separately.
  Locally, one process serves all three.
- **Temporal's dev server** runs in Compose. Production needs a real Temporal cluster or Temporal Cloud.

**Development-only parts.** There is one seeded workspace. The web server holds its API token and adds it
to requests, refusing cross-site ones. Anyone who can open the web app is that user. A managed sign-in
provider must replace this before the app is put on a network.
