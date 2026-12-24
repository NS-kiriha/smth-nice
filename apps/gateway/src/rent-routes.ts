import {
  createChargeRequestSchema,
  rentChargeSchema,
  rentPaymentSchema,
} from "@smth-nice/shared";
import type { FastifyInstance } from "fastify";
import type { DatabaseConnection } from "./db.js";
import { getTenantFromRequest } from "./auth.js";

const rentResponseSchema = rentChargeSchema.extend({
  periodLabel: createChargeRequestSchema.shape.periodLabel,
  payments: rentPaymentSchema.array(),
});

interface RentRow {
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

export function registerRentRoutes(app: FastifyInstance, db: DatabaseConnection): void {
  app.get("/api/v1/rent", async (request, reply) => {
    const tenant = await getTenantFromRequest(db, request);
    if (!tenant) {
      return reply.code(401).send({
        error: { code: "UNAUTHENTICATED", message: "A valid tenant session is required" },
      });
    }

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
      WHERE c.tenant_id = ?
      ORDER BY c.due_date DESC, p.paid_at ASC, p.id ASC
    `).all(tenant.id) as RentRow[];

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

    return rentResponseSchema.array().parse([...charges.values()]);
  });
}
