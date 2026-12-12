export async function apiFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  onUnauthorized?: () => void,
): Promise<Response> {
  const response = await fetch(input, {
    ...init,
    credentials: "include",
  });

  if (response.status === 401) {
    onUnauthorized?.();
  }

  return response;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
