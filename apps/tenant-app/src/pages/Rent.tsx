import {
  rentChargeSchema,
  rentPaymentSchema,
  type RentCharge,
  type RentPayment,
} from "@smth-nice/shared";
import { formatCurrency, formatDate, formatDateTime } from "../lib/format.js";
import { useApiData } from "../lib/useApiData.js";

const rentResponseSchema = rentChargeSchema.extend({
  payments: rentPaymentSchema.array(),
}).array();

type RentChargeWithPayments = RentCharge & { payments: RentPayment[] };

export default function Rent({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { data: charges, loading, error } = useApiData<RentChargeWithPayments[]>(
    "/api/v1/rent",
    rentResponseSchema,
    onUnauthorized,
    "Unable to load rent charges. Please try again.",
  );

  return (
    <section aria-labelledby="rent-title">
      <p className="eyebrow">TENANT PORTAL</p>
      <h1 id="rent-title">Rent</h1>
      {loading && <p className="status-message" role="status">Loading rent charges…</p>}
      {!loading && error && <p className="error-message" role="alert">{error}</p>}
      {!loading && !error && charges?.length === 0 && (
        <p className="empty-state" role="status">There are no rent charges to show.</p>
      )}
      {!loading && !error && charges && charges.length > 0 && (
        <div className="content-list">
          {charges.map((charge) => (
            <article className="card rent-card" key={charge.id}>
              <div className="rent-heading">
                <div>
                  <p className="eyebrow">RENT PERIOD</p>
                  <h2>{charge.periodLabel}</h2>
                </div>
                <span className={`status-badge status-${charge.status}`}>
                  {charge.status}
                </span>
              </div>
              <p className="rent-amount">
                {formatCurrency(charge.amountCents, charge.currency)}
              </p>
              <p className="item-date">
                Due <time dateTime={charge.dueDate}>{formatDate(charge.dueDate)}</time>
              </p>
              <div className="payments">
                <h3>Payments</h3>
                {charge.payments.length === 0 ? (
                  <p className="muted-copy">No payments recorded.</p>
                ) : (
                  <ul className="payment-list">
                    {charge.payments.map((payment) => (
                      <li className="payment-row" key={payment.id}>
                        <div>
                          <time dateTime={payment.paidAt}>
                            {formatDateTime(payment.paidAt)}
                          </time>
                          {payment.note && <p className="payment-note">{payment.note}</p>}
                        </div>
                        <strong>
                          {formatCurrency(payment.amountCents, payment.currency)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
