import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  maintenanceRequestSchema,
  noticeSchema,
  rentChargeSchema,
  rentPaymentSchema,
  tenantMeSchema,
  type MaintenanceRequest,
  type Notice,
  type RentCharge,
  type RentPayment,
  type TenantMe,
} from "@smth-nice/shared";

type Page = "checking" | "login" | "app";
type Tab = "home" | "notices" | "rent" | "maintenance";

const noticesResponseSchema = noticeSchema.array();
const maintenanceResponseSchema = maintenanceRequestSchema.array();
const rentResponseSchema = rentChargeSchema.extend({
  payments: rentPaymentSchema.array(),
}).array();

type RentChargeWithPayments = RentCharge & { payments: RentPayment[] };
type ApiSchema<T> = { parse(value: unknown): T };

async function getCurrentTenant(): Promise<TenantMe | null> {
  const response = await fetch("/api/v1/me", { credentials: "include" });
  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error("Unable to load your account. Please try again.");
  }

  return tenantMeSchema.parse(await response.json());
}

export default function App() {
  const [page, setPage] = useState<Page>("checking");
  const [tenant, setTenant] = useState<TenantMe | null>(null);
  const [message, setMessage] = useState("");
  const [tab, setTab] = useState<Tab>("home");

  const refreshSession = useCallback(async () => {
    setPage("checking");
    setMessage("");
    try {
      const currentTenant = await getCurrentTenant();
      if (!currentTenant) {
        setTenant(null);
        setPage("login");
        return;
      }

      setTenant(currentTenant);
      setTab("home");
      setPage("app");
    } catch {
      setTenant(null);
      setMessage("Unable to reach the server. Please try again.");
      setPage("login");
    }
  }, []);

  const redirectToLogin = useCallback(() => {
    setTenant(null);
    setMessage("");
    setTab("home");
    setPage("login");
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const logOut = async () => {
    const response = await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      throw new Error("Unable to log out. Please try again.");
    }

    setTenant(null);
    setMessage("");
    setPage("login");
  };

  if (page === "checking") {
    return (
      <main className="page-shell">
        <p className="status-message" role="status">Checking your session…</p>
      </main>
    );
  }

  if (page === "app" && tenant) {
    return (
      <main className="app-shell">
        <div className="app-content">
          {tab === "home" && <Home tenant={tenant} onLogout={logOut} />}
          {tab === "notices" && <Notices onUnauthorized={redirectToLogin} />}
          {tab === "rent" && <Rent onUnauthorized={redirectToLogin} />}
          {tab === "maintenance" && <Maintenance onUnauthorized={redirectToLogin} />}
        </div>
        <nav className="bottom-nav" aria-label="Main navigation">
          <button
            type="button"
            aria-current={tab === "home" ? "page" : undefined}
            onClick={() => setTab("home")}
          >
            Home
          </button>
          <button
            type="button"
            aria-current={tab === "notices" ? "page" : undefined}
            onClick={() => setTab("notices")}
          >
            Notices
          </button>
          <button
            type="button"
            aria-current={tab === "rent" ? "page" : undefined}
            onClick={() => setTab("rent")}
          >
            Rent
          </button>
          <button
            type="button"
            aria-current={tab === "maintenance" ? "page" : undefined}
            onClick={() => setTab("maintenance")}
          >
            Maintenance
          </button>
        </nav>
      </main>
    );
  }

  return (
    <Login
      initialMessage={message}
      onSignedIn={refreshSession}
    />
  );
}

function Login({
  initialMessage,
  onSignedIn,
}: {
  initialMessage: string;
  onSignedIn: () => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialMessage);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => setError(initialMessage), [initialMessage]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (response.status === 401) {
        setError("Incorrect username or password.");
        return;
      }
      if (!response.ok) {
        setError("Unable to sign in. Please try again.");
        return;
      }

      await onSignedIn();
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page-shell">
      <section className="card login-card" aria-labelledby="login-title">
        <p className="eyebrow">TENANT PORTAL</p>
        <h1 id="login-title">Welcome home</h1>
        <p className="intro">Sign in to view your account.</p>
        <form onSubmit={submit}>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            name="username"
            autoComplete="username"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />

          {error && <p className="error-message" role="alert">{error}</p>}

          <button type="submit" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}

function Home({
  tenant,
  onLogout,
}: {
  tenant: TenantMe;
  onLogout: () => Promise<void>;
}) {
  const [error, setError] = useState("");

  const logout = async () => {
    setError("");
    try {
      await onLogout();
    } catch {
      setError("Unable to log out. Please try again.");
    }
  };

  return (
    <main className="page-shell">
      <section className="card home-card" aria-labelledby="home-title">
        <p className="eyebrow">TENANT PORTAL</p>
        <h1 id="home-title">Hello, {tenant.name}</h1>
        <div className="unit-panel">
          <span className="unit-caption">YOUR UNIT</span>
          <strong>{tenant.unit?.label ?? "No unit assigned"}</strong>
        </div>
        {error && <p className="error-message" role="alert">{error}</p>}
        <button className="secondary-button" type="button" onClick={logout}>
          Log out
        </button>
      </section>
    </main>
  );
}

function useApiData<T>(
  url: string,
  schema: ApiSchema<T>,
  onUnauthorized: () => void,
  errorMessage: string,
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(url, { credentials: "include" });
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        if (!response.ok) {
          throw new Error(errorMessage);
        }

        const parsed = schema.parse(await response.json());
        if (active) setData(parsed);
      } catch {
        if (active) setError(errorMessage);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [errorMessage, onUnauthorized, schema, url]);

  return { data, loading, error };
}

function Notices({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { data: notices, loading, error } = useApiData<Notice[]>(
    "/api/v1/notices",
    noticesResponseSchema,
    onUnauthorized,
    "Unable to load notices. Please try again.",
  );

  return (
    <section aria-labelledby="notices-title">
      <p className="eyebrow">TENANT PORTAL</p>
      <h1 id="notices-title">Notices</h1>
      {loading && <p className="status-message" role="status">Loading notices…</p>}
      {!loading && error && <p className="error-message" role="alert">{error}</p>}
      {!loading && !error && notices?.length === 0 && (
        <p className="empty-state" role="status">There are no notices at the moment.</p>
      )}
      {!loading && !error && notices && notices.length > 0 && (
        <div className="content-list">
          {notices.map((notice) => (
            <article className="card notice-card" key={notice.id}>
              <h2>{notice.title}</h2>
              <p className="notice-body">{notice.body}</p>
              <p className="item-date">
                Published{" "}
                <time dateTime={notice.publishedAt}>{formatDateTime(notice.publishedAt)}</time>
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Rent({ onUnauthorized }: { onUnauthorized: () => void }) {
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

function Maintenance({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [requests, setRequests] = useState<MaintenanceRequest[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;

    const load = async () => {
      setLoading(true);
      setLoadError("");

      try {
        const response = await fetch("/api/v1/maintenance", { credentials: "include" });
        if (response.status === 401) {
          onUnauthorized();
          return;
        }
        if (!response.ok) {
          throw new Error("Unable to load maintenance requests. Please try again.");
        }

        const parsed = maintenanceResponseSchema.parse(await response.json());
        if (active) {
          setRequests(parsed.sort(
            (first, second) =>
              new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime(),
          ));
        }
      } catch {
        if (active) {
          setLoadError("Unable to load maintenance requests. Please try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [onUnauthorized, refreshKey]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError("");

    if (body.trim().length < 1 || body.length > 5_000) {
      setSubmitError("Enter a description between 1 and 5,000 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/maintenance", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });

      if (response.status === 401) {
        onUnauthorized();
        return;
      }
      if (!response.ok) {
        throw new Error("Unable to submit your maintenance request. Please try again.");
      }

      maintenanceRequestSchema.parse(await response.json());
      setBody("");
      setRefreshKey((key) => key + 1);
    } catch {
      setSubmitError("Unable to submit your maintenance request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="maintenance-title">
      <p className="eyebrow">TENANT PORTAL</p>
      <h1 id="maintenance-title">Maintenance</h1>
      <form className="card maintenance-form" onSubmit={submit}>
        <label htmlFor="maintenance-body">Describe the issue</label>
        <textarea
          id="maintenance-body"
          name="body"
          required
          maxLength={5_000}
          aria-describedby="maintenance-character-count"
          aria-invalid={Boolean(submitError)}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        <p className="character-count" id="maintenance-character-count" aria-live="polite">
          {body.length} / 5,000 characters
        </p>
        {submitError && <p className="error-message" role="alert">{submitError}</p>}
        <button type="submit" disabled={submitting || body.trim().length === 0}>
          {submitting ? "Sending…" : "Submit request"}
        </button>
      </form>

      <h2 className="maintenance-list-title">Your requests</h2>
      {loading && (
        <p className="status-message" role="status">Loading maintenance requests…</p>
      )}
      {!loading && loadError && <p className="error-message" role="alert">{loadError}</p>}
      {!loading && !loadError && requests?.length === 0 && (
        <p className="empty-state" role="status">You have no maintenance requests.</p>
      )}
      {!loading && !loadError && requests && requests.length > 0 && (
        <div className="content-list">
          {requests.map((request) => (
            <article className="card maintenance-card" key={request.id}>
              <div className="rent-heading">
                <span className={`status-badge status-${request.status}`}>
                  {request.status.replace("_", " ")}
                </span>
              </div>
              <p className="maintenance-body">{request.body}</p>
              <p className="item-date">
                Created{" "}
                <time dateTime={request.createdAt}>{formatDateTime(request.createdAt)}</time>
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function formatCurrency(amountCents: number, currency: string): string {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
  }).format(amountCents / 100);
}

function formatDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
