import {afterEach, describe, expect, it, vi} from 'vitest';

import {fetchRange} from '@/lib/range-fetch';

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

describe('fetchRange', () => {
  it('sends an explicit byte range and parses the 206 Content-Range', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Range')).toBe('bytes=10-29');
      return new Response(new Uint8Array(20), {
        status: 206,
        headers: {'Content-Range': 'bytes 10-29/100'},
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await fetchRange('https://x/obj', {offset: 10, length: 20});

    expect(result.partial).toBe(true);
    expect(result.totalSize).toBe(100);
    expect(result.data.byteLength).toBe(20);
  });

  it('sends an open-ended range when length is omitted', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('Range')).toBe('bytes=90-');
      return new Response(new Uint8Array(10), {
        status: 206,
        headers: {'Content-Range': 'bytes 90-99/100'},
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await fetchRange('https://x/obj', {offset: 90});
    expect(result.totalSize).toBe(100);
    expect(result.data.byteLength).toBe(10);
  });

  it('merges caller headers (e.g. Authorization) with the Range header', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer tok');
      expect(headers.get('Range')).toBe('bytes=0-3');
      return new Response(new Uint8Array(4), {
        status: 206,
        headers: {'Content-Range': 'bytes 0-3/4'},
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await fetchRange(
      'https://x/obj',
      {offset: 0, length: 4},
      {headers: {Authorization: 'Bearer tok'}}
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('slices client-side when the server ignores Range and returns 200', async () => {
    const full = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    globalThis.fetch = vi.fn(
      async () => new Response(full, {status: 200})
    ) as unknown as typeof fetch;

    const result = await fetchRange('https://x/obj', {offset: 2, length: 3});

    expect(result.partial).toBe(false);
    expect(result.totalSize).toBe(10);
    expect(new Uint8Array(result.data)).toEqual(new Uint8Array([2, 3, 4]));
  });

  it('throws on an error status', async () => {
    globalThis.fetch = vi.fn(
      async () => new Response(null, {status: 404})
    ) as unknown as typeof fetch;

    await expect(fetchRange('https://x/obj', {offset: 0, length: 4})).rejects.toThrow(
      'Range fetch failed: 404'
    );
  });
});
