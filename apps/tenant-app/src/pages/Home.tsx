import { useState } from "react";
import type { TenantMe } from "@smth-nice/shared";

export default function Home({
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
