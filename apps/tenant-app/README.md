# Tenant app

Mobile-first React and TypeScript app for tenants. It uses the gateway API and
does not send tenant data to the public internet. This app does not yet include
a PWA manifest or service worker.

## Development

From the monorepo root, install dependencies and start the gateway on port 3000.
Build the shared package, then start the app:

```bash
pnpm --filter @smth-nice/shared build
pnpm --filter @smth-nice/tenant-app dev
```

Vite proxies `/api` requests to `http://127.0.0.1:3000`. To create a production
build, run `pnpm --filter @smth-nice/tenant-app build`.
