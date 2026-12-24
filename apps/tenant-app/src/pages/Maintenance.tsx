import { useEffect, useState, type FormEvent } from "react";
import {
  maintenanceRequestSchema,
  type MaintenanceRequest,
} from "@smth-nice/shared";
import { apiFetch, isAbortError } from "../lib/api.js";
import { formatDateTime } from "../lib/format.js";

const maintenanceResponseSchema = maintenanceRequestSchema.array();

export default function Maintenance({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [requests, setRequests] = useState<MaintenanceRequest[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const load = async () => {
      setLoading(true);
      setLoadError("");

      try {
        const response = await apiFetch(
          "/api/v1/maintenance",
          { signal: controller.signal },
          onUnauthorized,
        );
        if (response.status === 401) return;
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
      } catch (error) {
        if (isAbortError(error)) return;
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
      controller.abort();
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
      const response = await apiFetch("/api/v1/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      }, onUnauthorized);

      if (response.status === 401) return;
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
