# Tenant app

Mobile-first React and TypeScript app for tenants. It uses the gateway API and
does not send tenant data to the public internet. The production build includes
a PWA manifest and service worker. The worker precaches only the app shell,
uses network-only requests for `/api/`, and shows an offline page for failed
navigation requests.

## Development

From the monorepo root, install dependencies and start the gateway on port 3000.
Build the shared package, then start the app:

```bash
pnpm --filter @smth-nice/shared build
pnpm --filter @smth-nice/tenant-app dev
```

Vite proxies `/api` requests to `http://127.0.0.1:3000`. To create a production
build and test PWA installation, run:

```bash
pnpm --filter @smth-nice/tenant-app build
pnpm --filter @smth-nice/tenant-app preview
```

The service worker is disabled in development; verify installation with the
production build served by `preview`.
