import { useCallback, useEffect, useState, type FormEvent } from "react";
import { tenantMeSchema, type TenantMe } from "@smth-nice/shared";

type Page = "checking" | "login" | "home";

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
      setPage("home");
    } catch {
      setTenant(null);
      setMessage("Unable to reach the server. Please try again.");
      setPage("login");
    }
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

  if (page === "home" && tenant) {
    return <Home tenant={tenant} onLogout={logOut} />;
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
