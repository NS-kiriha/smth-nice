import { useCallback, useEffect, useState } from "react";
import { tenantMeSchema, type TenantMe } from "@smth-nice/shared";
import { apiFetch } from "./lib/api.js";
import Home from "./pages/Home.js";
import Login from "./pages/Login.js";
import Maintenance from "./pages/Maintenance.js";
import Notices from "./pages/Notices.js";
import Rent from "./pages/Rent.js";

type Page = "checking" | "login" | "app";
type Tab = "home" | "notices" | "rent" | "maintenance";

async function getCurrentTenant(signal?: AbortSignal): Promise<TenantMe | null> {
  const response = await apiFetch("/api/v1/me", { signal });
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

  const refreshSession = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    setPage("checking");
    setMessage("");
    try {
      const currentTenant = await getCurrentTenant(signal);
      if (signal?.aborted) return;
      if (!currentTenant) {
        setTenant(null);
        setPage("login");
        return;
      }

      setTenant(currentTenant);
      setTab("home");
      setPage("app");
    } catch {
      if (signal?.aborted) return;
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
    const controller = new AbortController();
    void refreshSession(controller.signal);
    return () => controller.abort();
  }, [refreshSession]);

  const logOut = async () => {
    const response = await apiFetch("/api/v1/auth/logout", {
      method: "POST",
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
      onSignedIn={() => refreshSession()}
    />
  );
}
