import { useEffect, useState } from "react";
import { apiFetch, isAbortError } from "./api.js";

type ApiSchema<T> = { parse(value: unknown): T };

export function useApiData<T>(
  url: string,
  schema: ApiSchema<T>,
  onUnauthorized: () => void,
  errorMessage: string,
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const load = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await apiFetch(
          url,
          { signal: controller.signal },
          onUnauthorized,
        );
        if (response.status === 401) return;
        if (!response.ok) {
          throw new Error(errorMessage);
        }

        const parsed = schema.parse(await response.json());
        if (active) setData(parsed);
      } catch (error) {
        if (isAbortError(error)) return;
        if (active) setError(errorMessage);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [errorMessage, onUnauthorized, schema, url]);

  return { data, loading, error };
}
