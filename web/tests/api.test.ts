import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, retryWhileWaking, WAKE_DELAYS_MS } from '../src/api';

const noWait = () => Promise.resolve();

describe('retryWhileWaking', () => {
  it('retries network errors and bare gateway errors, then succeeds', async () => {
    const attempt = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new ApiError(0, 'network'))
      .mockRejectedValueOnce(new ApiError(502, 'unavailable'))
      .mockResolvedValue('ok');
    await expect(retryWhileWaking(attempt, WAKE_DELAYS_MS, noWait)).resolves.toBe('ok');
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it('does not retry the server’s own errors', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(new ApiError(403, 'wrong_proof'));
    await expect(retryWhileWaking(attempt, WAKE_DELAYS_MS, noWait)).rejects.toMatchObject({ code: 'wrong_proof' });
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('gives up after the last delay', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(new ApiError(503, 'unavailable'));
    await expect(retryWhileWaking(attempt, [1, 2], noWait)).rejects.toMatchObject({ code: 'unavailable' });
    expect(attempt).toHaveBeenCalledTimes(3);
  });
});

describe('api over fetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('waits out a sleeping server', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('<html>Application failed to respond</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValue(Response.json({ abuseContact: '', maxFiles: 5 }));
    vi.stubGlobal('fetch', fetch);
    const config = api.config();
    await vi.runAllTimersAsync();
    await expect(config).resolves.toMatchObject({ maxFiles: 5 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('passes JSON errors from the server straight through', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ error: 'not_found' }, { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.gift('abc')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('treats a JSON 503 from the app as a real answer', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ error: 'busy' }, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.gift('abc')).rejects.toMatchObject({ status: 503, code: 'busy' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
