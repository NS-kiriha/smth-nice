import Fastify, { type FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { registerAuthRoutes } from "./auth-routes.js";
import { registerOwnerAuthRoutes } from "./owner-auth-routes.js";
import { registerOwnerNoticeRoutes } from "./owner-notice-routes.js";
import { registerOwnerChargeRoutes } from "./owner-charge-routes.js";
import { registerNoticeRoutes } from "./notice-routes.js";
import { registerRentRoutes } from "./rent-routes.js";
import { registerMaintenanceRoutes } from "./maintenance-routes.js";

export function buildApp(
  db: DatabaseConnection,
  options: { logger?: boolean } = {},
): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? true });

  app.get("/api/v1/health", async () => ({
    status: "ok",
    database: db.open,
  }));

  app.addHook("onClose", async () => {
    db.close();
  });

  registerAuthRoutes(app, db); // Register the authentication routes
  registerOwnerAuthRoutes(app, db);
  registerOwnerNoticeRoutes(app, db);
  registerOwnerChargeRoutes(app, db);
  registerNoticeRoutes(app, db);
  registerRentRoutes(app, db);
  registerMaintenanceRoutes(app, db);

  return app;
}
