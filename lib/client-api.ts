/**
 * Pembungkus fetch API JSON untuk sisi klien.
 * Menyamakan header, serialisasi body, parsing respons, dan ekstraksi pesan error
 * agar tiap komponen tidak mengulang boilerplate yang sama.
 */
export type ApiResponse<T = Record<string, unknown>> = {
  response: Response;
  status: number;
  ok: boolean;
  data: T;
  /** Pesan error dari server, atau `fallbackError` bila respons tidak OK tanpa pesan. */
  error: string | null;
};

export async function apiFetch<T = Record<string, unknown>>(
  url: string,
  options: Omit<RequestInit, "body"> & { json?: unknown } = {},
  fallbackError = "Permintaan gagal.",
): Promise<ApiResponse<T>> {
  const { json, headers, ...init } = options;
  const mergedHeaders = new Headers(headers);
  if (json !== undefined && !mergedHeaders.has("Content-Type")) {
    mergedHeaders.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...init,
    headers: mergedHeaders,
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: unknown };
  const serverError = typeof data?.error === "string" && data.error.trim() ? data.error : "";
  return {
    response,
    status: response.status,
    ok: response.ok,
    data,
    error: response.ok ? null : serverError || fallbackError,
  };
}
