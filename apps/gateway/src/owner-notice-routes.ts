import { randomUUID } from "node:crypto";
import { createNoticeRequestSchema, noticeSchema } from "@smth-nice/shared";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { getOwnerFromRequest } from "./owner-auth.js";

export function registerOwnerNoticeRoutes(
  app: FastifyInstance,
  db: DatabaseConnection,
): void {
  app.post("/api/v1/owner/notices", async (request, reply) => {
    const owner = await getOwnerFromRequest(db, request);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }

    const parsed = createNoticeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid notice request",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })),
        },
      });
    }

    const notice = {
      id: randomUUID(),
      title: parsed.data.title,
      body: parsed.data.body,
      publishedAt: new Date().toISOString(),
      expiresAt: parsed.data.expiresAt ?? null,
    };

    db.prepare(`
      INSERT INTO notices (id, title, body, published_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      notice.id,
      notice.title,
      notice.body,
      notice.publishedAt,
      notice.expiresAt,
    );

    return reply.code(201).send(noticeSchema.parse(notice));
  });

  app.get("/api/v1/owner/notices", async (request, reply) => {
    const owner = await getOwnerFromRequest(db, request);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }

    const notices = db.prepare(`
      SELECT id, title, body,
             published_at AS publishedAt,
             expires_at AS expiresAt
      FROM notices
      ORDER BY datetime(published_at) DESC, id DESC
    `).all();

    return noticeSchema.array().parse(notices);
  });

  app.delete<{ Params: { id: string } }>("/api/v1/owner/notices/:id", async (request, reply) => {
    const owner = await getOwnerFromRequest(db, request);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }

    const result = db.prepare("DELETE FROM notices WHERE id = ?").run(request.params.id);
    if (result.changes === 0) {
      return reply.code(404).send({
        error: { code: "NOT_FOUND", message: "Notice not found" },
      });
    }

    return reply.code(204).send();
  });
}
