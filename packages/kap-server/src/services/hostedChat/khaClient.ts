const KHA_ORIGIN = 'https://api.moonshot.cn';
const KHA_VERSION = '2026-09-01-beta';

export class KhaRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export class KhaClient {
  private readonly key: string;

  constructor(key: string | undefined = process.env['KIMI_HOSTED_AGENTS_API_KEY']) {
    if (!key?.trim()) throw new KhaRequestError(503, 'KIMI_HOSTED_AGENTS_API_KEY is not configured');
    this.key = key.trim();
  }

  async request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.key}`);
    headers.set('kimi-api-version', KHA_VERSION);
    const response = await fetch(new URL(path, KHA_ORIGIN), {
      ...init,
      headers,
    });
    if (response.ok) return response;
    const error = await response.json().catch(() => undefined) as { error?: { message?: string } } | undefined;
    throw new KhaRequestError(response.status, error?.error?.message ?? `KHA request failed (${response.status})`);
  }

  async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.request(path, init);
    return response.json() as Promise<T>;
  }

  async send<T>(path: string, method: 'POST' | 'PATCH', body: unknown, idempotencyKey?: string): Promise<T> {
    const response = await this.request(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  }
}
