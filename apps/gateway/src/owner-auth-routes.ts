import type { FastifyInstance } from "fastify";
import { loginRequestSchema } from "@smth-nice/shared";
import type { DatabaseConnection } from "./db.js";
import {
  buildOwnerCookie,
  getOwnerFromRequest,
  loginOwner,
  revokeOwnerSession,
} from "./owner-auth.js";

export function registerOwnerAuthRoutes(
  app: FastifyInstance,
  db: DatabaseConnection,
): void {
  app.post("/api/v1/owner/auth/login", async (request, reply) => {
    const parsed = loginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid login request",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })),
        },
      });
    }

    const owner = await loginOwner(db, parsed.data.username, parsed.data.password, reply);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid username or password" },
      });
    }

    return owner;
  });

  app.get("/api/v1/owner/me", async (request, reply) => {
    const owner = await getOwnerFromRequest(db, request);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }

    return owner;
  });

  app.post("/api/v1/owner/auth/logout", async (request, reply) => {
    await revokeOwnerSession(db, request);
    reply.header("set-cookie", buildOwnerCookie("", 0));
    return { ok: true };
  });
}
