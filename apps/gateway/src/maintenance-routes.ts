import { randomUUID } from "node:crypto";
import { maintenanceRequestSchema } from "@smth-nice/shared";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { getTenantFromRequest } from "./auth.js";

const maintenanceBodySchema = maintenanceRequestSchema.pick({ body: true });

export function registerMaintenanceRoutes(
  app: FastifyInstance,
  db: DatabaseConnection,
): void {
  app.post("/api/v1/maintenance", async (request, reply) => {
    const tenant = await getTenantFromRequest(db, request);
    if (!tenant) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid tenant session is required" },
      });
    }

    const parsedBody = maintenanceBodySchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid maintenance request",
          issues: parsedBody.error.issues.map((issue) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })),
        },
      });
    }

    if (!tenant.unit) {
      return reply.code(409).send({
        error: {
          code: "TENANT_UNIT_REQUIRED",
          message: "A unit assignment is required to create a maintenance request",
        },
      });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const maintenanceRequest = {
      id,
      tenantId: tenant.id,
      unitId: tenant.unit.id,
      body: parsedBody.data.body,
      photoPath: null,
      status: "open" as const,
      createdAt: now,
      updatedAt: now,
    };

    db.prepare(`
      INSERT INTO maintenance_requests
        (id, tenant_id, unit_id, body, photo_path, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, NULL, 'open', ?, ?)
    `).run(
      maintenanceRequest.id,
      maintenanceRequest.tenantId,
      maintenanceRequest.unitId,
      maintenanceRequest.body,
      maintenanceRequest.createdAt,
      maintenanceRequest.updatedAt,
    );

    return maintenanceRequestSchema.parse(maintenanceRequest);
  });

  app.get("/api/v1/maintenance", async (request, reply) => {
    const tenant = await getTenantFromRequest(db, request);
    if (!tenant) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid tenant session is required" },
      });
    }

    const requests = db.prepare(`
      SELECT id, tenant_id AS tenantId, unit_id AS unitId, body,
             photo_path AS photoPath, status,
             strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt,
             strftime('%Y-%m-%dT%H:%M:%fZ', updated_at) AS updatedAt
      FROM maintenance_requests
      WHERE tenant_id = ?
      ORDER BY datetime(created_at) DESC, id DESC
    `).all(tenant.id);

    return maintenanceRequestSchema.array().parse(requests);
  });
}
