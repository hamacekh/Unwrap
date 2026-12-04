// Thin client for the Rozbal API. Every blob it sends or receives is already encrypted.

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
  maxFiles: number;
  maxTotalBytes: number;
  maxUnlockDays: number;
  giftTtlDays: number;
  maxUnwraps: number;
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

async function failure(response: Response): Promise<ApiError> {
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  return new ApiError(response.status, typeof body.error === 'string' ? body.error : 'error', body);
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, { cache: 'no-store', ...init });
  if (!response.ok) throw await failure(response);
  return response;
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
  /** Uses XHR because fetch can't report upload progress. */
  create(form: FormData, onProgress: (fraction: number) => void): Promise<Created> {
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
        else reject(new ApiError(xhr.status, typeof body.error === 'string' ? body.error : 'error', body));
      };
      xhr.onerror = () => reject(new ApiError(0, 'network'));
      xhr.send(form);
    });
  },
};
