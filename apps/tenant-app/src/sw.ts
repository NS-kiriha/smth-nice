import { matchPrecache, precacheAndRoute, type PrecacheEntry } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { NetworkOnly } from "workbox-strategies";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<PrecacheEntry>;
};

precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
  ({ url }) => url.pathname === "/api" || url.pathname.startsWith("/api/"),
  new NetworkOnly(),
);

registerRoute(
  ({ request }) => request.mode === "navigate",
  new NetworkOnly({
    plugins: [
      {
        handlerDidError: async () => {
          const offlinePage = await matchPrecache("/offline.html");
          return offlinePage ?? Response.error();
        },
      },
    ],
  }),
);
