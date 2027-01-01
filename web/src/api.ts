// Thin client for the Dárečky API. Every blob it sends or receives is already encrypted.

import { type Bytes } from './crypto';

export interface GiftInfo {
  giftId: string;
  unlockAt: string | null;
  expiresAt: string;
  hasPassword: boolean;
  salt: string;
  envelope: string;
  fileCount: number;
  unwrapsUsed: number;
  maxUnwraps: number;
  serverTime: string;
}

export interface Created {
  giftId: string;
  deleteToken: string;
  expiresAt: string;
}

export interface Unwrapped {
  unwrapToken: string;
  unwrapsLeft: number;
}

export interface PublicConfig {
  abuseContact: string;
  controllerName: string;
  maxFiles: number;
  maxTotalBytes: number;
  maxUnlockDays: number;
  giftTtlDays: number;
  maxUnwraps: number;
  serverTime: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(`${status} ${code}`);
    this.name = 'ApiError';
  }
}

/**
 * The server itself says the gift is expired, deleted or never existed. Checks the code, not just the
 * status: Railway's proxy answers 404 too when the service is down, and that must not delete anything.
 */
export function isGoneError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'not_found' || error.code === 'expired');
}

/**
 * The server sleeps when nobody uses it. While it wakes, Railway's proxy may answer with a bare
 * 502–504 or drop the connection. Our own errors are always JSON, so a gateway status without JSON,
 * or no answer at all, means "try again in a moment". About 20 seconds in total.
 */
export const WAKE_DELAYS_MS = [500, 1000, 2000, 3000, 4000, 4500, 5000];

export function isWakingError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'network' || error.code === 'unavailable');
}

function unavailable(status: number, contentType: string | null): boolean {
  return status >= 502 && status <= 504 && !(contentType ?? '').includes('application/json');
}

export async function retryWhileWaking<T>(
  attempt: () => Promise<T>,
  delays: readonly number[] = WAKE_DELAYS_MS,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt();
    } catch (error) {
      if (!isWakingError(error) || i >= delays.length) throw error;
      await wait(delays[i]!);
    }
  }
}

async function failure(response: Response): Promise<ApiError> {
  if (unavailable(response.status, response.headers.get('Content-Type'))) {
    return new ApiError(response.status, 'unavailable');
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  return new ApiError(response.status, typeof body.error === 'string' ? body.error : 'error', body);
}

function call(path: string, init?: RequestInit): Promise<Response> {
  return retryWhileWaking(async () => {
    let response: Response;
    try {
      response = await fetch(path, { cache: 'no-store', ...init });
    } catch {
      throw new ApiError(0, 'network');
    }
    if (!response.ok) throw await failure(response);
    return response;
  });
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const bytes = async (response: Response): Promise<Bytes> => new Uint8Array(await response.arrayBuffer());

export const api = {
  async config(): Promise<PublicConfig> {
    return (await call('/api/config')).json() as Promise<PublicConfig>;
  },
  async gift(id: string): Promise<GiftInfo> {
    return (await call(`/api/gifts/${encodeURIComponent(id)}`)).json() as Promise<GiftInfo>;
  },
  async unwrap(id: string, proof: string): Promise<Unwrapped> {
    const response = await call(`/api/gifts/${encodeURIComponent(id)}/unwrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof }),
    });
    return response.json() as Promise<Unwrapped>;
  },
  async manifest(id: string, token: string): Promise<Bytes> {
    return bytes(await call(`/api/gifts/${encodeURIComponent(id)}/manifest`, { headers: auth(token) }));
  },
  async file(id: string, index: number, token: string): Promise<Bytes> {
    return bytes(await call(`/api/gifts/${encodeURIComponent(id)}/files/${index}`, { headers: auth(token) }));
  },
  async remove(id: string, deleteToken: string): Promise<void> {
    await call(`/api/gifts/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth(deleteToken) });
  },
  /** Retries the whole upload if the server was asleep. */
  create(form: FormData, onProgress: (fraction: number) => void): Promise<Created> {
    return retryWhileWaking(() => upload(form, onProgress));
  },
};

/** Uses XHR because fetch can't report upload progress. */
function upload(form: FormData, onProgress: (fraction: number) => void): Promise<Created> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/gifts');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      const body = (xhr.response ?? {}) as Record<string, unknown>;
      if (xhr.status === 201) resolve(body as unknown as Created);
      else if (unavailable(xhr.status, xhr.getResponseHeader('Content-Type'))) {
        reject(new ApiError(xhr.status, 'unavailable'));
      } else reject(new ApiError(xhr.status, typeof body.error === 'string' ? body.error : 'error', body));
    };
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.send(form);
  });
}
