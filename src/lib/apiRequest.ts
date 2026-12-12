export class ApiHttpError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Yama-Request': '1',
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let data: Record<string, unknown>;

  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(
      `Le serveur ne renvoie pas du JSON. HTTP ${response.status}: ${text.slice(0, 150)}`
    );
  }

  if (!response.ok) {
    const message =
      (typeof data.message === 'string' && data.message) ||
      (typeof data.error === 'string' && data.error) ||
      'Erreur serveur';
    throw new ApiHttpError(message, response.status, data);
  }

  return data as T;
}
