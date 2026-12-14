import request from 'supertest';

export interface Res {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Record<string, string>;
  text: string;
}

export type Api = ReturnType<typeof makeApi>;

/**
 * Small request helper. `ip` is sent as X-Forwarded-For so each test file gets
 * its own rate-limit bucket.
 */
export function makeApi(baseUrl: string, ip: string) {
  const send = async (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, token?: string | null, body?: unknown): Promise<Res> => {
    let req = request(baseUrl)[method](path).set('X-Forwarded-For', ip);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    if (body !== undefined) req = req.send(body as object);
    const res = await req;
    return { status: res.status, body: res.body, headers: res.headers as Record<string, string>, text: res.text };
  };
  const upload = async (path: string, token: string | null, file: { name: string; type: string; data: Buffer }): Promise<Res> => {
    let req = request(baseUrl).post(path).set('X-Forwarded-For', ip);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    const res = await req.attach('file', file.data, { filename: file.name, contentType: file.type });
    return { status: res.status, body: res.body, headers: res.headers as Record<string, string>, text: res.text };
  };
  return {
    upload,
    get: (p: string, t?: string | null) => send('get', p, t),
    post: (p: string, t?: string | null, b?: unknown) => send('post', p, t, b ?? {}),
    patch: (p: string, t?: string | null, b?: unknown) => send('patch', p, t, b ?? {}),
    put: (p: string, t?: string | null, b?: unknown) => send('put', p, t, b ?? {}),
    delete: (p: string, t?: string | null) => send('delete', p, t),
  };
}

/** Polls until `fn` returns a truthy value (for work done after the response). */
export async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 5000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

export const uuid0 = '00000000-0000-4000-8000-000000000000';
