import { noticeSchema } from "@smth-nice/shared";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { getTenantFromRequest } from "./auth.js";

export function registerNoticeRoutes(app: FastifyInstance, db: DatabaseConnection): void {
  app.get("/api/v1/notices", async (request, reply) => {
    const tenant = await getTenantFromRequest(db, request);
    if (!tenant) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid tenant session is required" },
      });
    }

    const now = new Date().toISOString();
    const notices = db.prepare(`
      SELECT id, title, body,
             published_at AS publishedAt,
             expires_at AS expiresAt
      FROM notices
      WHERE datetime(published_at) <= datetime(?)
        AND (expires_at IS NULL OR datetime(expires_at) > datetime(?))
      ORDER BY datetime(published_at) DESC
    `).all(now, now);

    return noticeSchema.array().parse(notices);
  });
}
