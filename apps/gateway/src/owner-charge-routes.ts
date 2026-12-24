import { randomUUID } from "node:crypto";
import {
  createChargeRequestSchema,
  rentChargeSchema,
  rentPaymentSchema,
} from "@smth-nice/shared";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { getOwnerFromRequest } from "./owner-auth.js";

const ownerRentResponseSchema = rentChargeSchema.extend({
  periodLabel: createChargeRequestSchema.shape.periodLabel,
  payments: rentPaymentSchema.array(),
});

interface OwnerRentRow {
  id: string;
  tenantId: string;
  unitId: string;
  amountCents: number;
  currency: string;
  dueDate: string;
  periodLabel: string;
  status: string;
  paymentId: string | null;
  paymentChargeId: string | null;
  paymentTenantId: string | null;
  paymentAmountCents: number | null;
  paymentCurrency: string | null;
  paidAt: string | null;
  note: string | null;
  recordedBy: string | null;
}

interface TenantChargeRow {
  unitId: string | null;
  active: number;
}

export function registerOwnerChargeRoutes(
  app: FastifyInstance,
  db: DatabaseConnection,
): void {
  app.post("/api/v1/owner/charges", async (request, reply) => {
    const owner = await getOwnerFromRequest(db, request);
    if (!owner) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
      });
    }

    const parsed = createChargeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid rent charge request",
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.map(String).join("."),
            message: issue.message,
          })),
        },
      });
    }

    const id = randomUUID();
    const createCharge = db.transaction(() => {
      const tenant = db.prepare(`
        SELECT unit_id AS unitId, active
        FROM tenants
        WHERE id = ?
      `).get(parsed.data.tenantId) as TenantChargeRow | undefined;

      if (!tenant) return { kind: "not_found" as const };
      if (tenant.active !== 1 || !tenant.unitId) return { kind: "conflict" as const };

      const duplicate = db.prepare(`
        SELECT 1
        FROM rent_charges
        WHERE tenant_id = ? AND period_label = ?
      `).get(parsed.data.tenantId, parsed.data.periodLabel);
      if (duplicate) return { kind: "duplicate" as const };

      const charge = {
        id,
        tenantId: parsed.data.tenantId,
        unitId: tenant.unitId,
        amountCents: parsed.data.amountCents,
        currency: parsed.data.currency,
        dueDate: parsed.data.dueDate,
        periodLabel: parsed.data.periodLabel,
        status: "pending" as const,
      };

      db.prepare(`
        INSERT INTO rent_charges
          (id, tenant_id, unit_id, amount_cents, currency, due_date, period_label, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
      `).run(
        charge.id,
        charge.tenantId,
        charge.unitId,
        charge.amountCents,
        charge.currency,
        charge.dueDate,
        charge.periodLabel,
      );

      return { kind: "created" as const, charge };
    });

    const result = createCharge.immediate();
    if (result.kind === "not_found") {
      return reply.code(404).send({
        error: { code: "NOT_FOUND", message: "Tenant not found" },
      });
    }
    if (result.kind === "conflict") {
      return reply.code(409).send({
        error: { code: "CONFLICT", message: "Tenant is inactive or has no unit" },
      });
    }
    if (result.kind === "duplicate") {
      return reply.code(409).send({
        error: { code: "CONFLICT", message: "A charge already exists for this period" },
      });
    }

    return reply.code(201).send(
      ownerRentResponseSchema.parse({ ...result.charge, payments: [] }),
    );
  });

  app.get<{ Querystring: { tenantId?: string } }>(
    "/api/v1/owner/charges",
    async (request, reply) => {
      const owner = await getOwnerFromRequest(db, request);
      if (!owner) {
        return reply.code(401).send({
          error: { code: "UNAUTHENTICATED", message: "A valid owner session is required" },
        });
      }

      const tenantFilter = request.query.tenantId;
      const rows = db.prepare(`
        SELECT c.id, c.tenant_id AS tenantId, c.unit_id AS unitId,
               c.amount_cents AS amountCents, c.currency, c.due_date AS dueDate,
               c.period_label AS periodLabel, c.status,
               p.id AS paymentId, p.charge_id AS paymentChargeId,
               p.tenant_id AS paymentTenantId,
               p.amount_cents AS paymentAmountCents,
               p.currency AS paymentCurrency, p.paid_at AS paidAt,
               p.note, p.recorded_by AS recordedBy
        FROM rent_charges c
        LEFT JOIN rent_payments p
          ON p.charge_id = c.id AND p.tenant_id = c.tenant_id
        ${tenantFilter === undefined ? "" : "WHERE c.tenant_id = ?"}
        ORDER BY c.due_date DESC, c.id DESC, p.paid_at ASC, p.id ASC
      `).all(...(tenantFilter === undefined ? [] : [tenantFilter])) as OwnerRentRow[];

      const charges = new Map<string, {
        id: string;
        tenantId: string;
        unitId: string;
        amountCents: number;
        currency: string;
        dueDate: string;
        periodLabel: string;
        status: string;
        payments: Array<{
          id: string;
          chargeId: string;
          tenantId: string;
          amountCents: number;
          currency: string;
          paidAt: string;
          note: string | null;
          recordedBy: string;
        }>;
      }>();

      for (const row of rows) {
        let charge = charges.get(row.id);
        if (!charge) {
          charge = {
            id: row.id,
            tenantId: row.tenantId,
            unitId: row.unitId,
            amountCents: row.amountCents,
            currency: row.currency,
            dueDate: row.dueDate,
            periodLabel: row.periodLabel,
            status: row.status,
            payments: [],
          };
          charges.set(row.id, charge);
        }

        if (row.paymentId !== null) {
          if (
            row.paymentChargeId === null
            || row.paymentTenantId === null
            || row.paymentAmountCents === null
            || row.paymentCurrency === null
            || row.paidAt === null
            || row.recordedBy === null
          ) {
            throw new Error(`Rent payment ${row.paymentId} is missing required fields`);
          }

          charge.payments.push({
            id: row.paymentId,
            chargeId: row.paymentChargeId,
            tenantId: row.paymentTenantId,
            amountCents: row.paymentAmountCents,
            currency: row.paymentCurrency,
            paidAt: row.paidAt,
            note: row.note,
            recordedBy: row.recordedBy,
          });
        }
      }

      return ownerRentResponseSchema.array().parse([...charges.values()]);
    },
  );
}
