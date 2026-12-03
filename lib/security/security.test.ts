import { describe, expect, it, vi } from "vitest";
import type { LookupAddress } from "node:dns";
import { assertFetchableUrl, BlockedUrlError, isPublicIp, makeGuardedLookup } from "./ssrf";
import { safeFetch, type RawResponse, type Transport } from "./safe-fetch";

const UA = "test-agent";
const res = (status: number, headers: Record<string, string> = {}, body = ""): RawResponse => ({ status, headers, body, truncated: false });

/** A fake network: url → response. Records every request that was actually made. */
function fakeTransport(routes: Record<string, RawResponse>) {
  const calls: string[] = [];
  const transport: Transport = async (url) => {
    calls.push(url.toString());
    const r = routes[url.toString()];
    if (!r) throw new Error(`unexpected request ${url}`);
    return r;
  };
  return { calls, transport };
}

describe("SSRF guard: addresses", () => {
  it("blocks private, loopback, link-local, CGNAT, metadata and unique-local addresses", () => {
    for (const ip of ["10.0.0.1", "172.16.5.4", "172.31.255.255", "192.168.0.10", "127.0.0.1", "127.8.8.8", "169.254.169.254", "100.64.1.1", "0.0.0.0", "::1", "fc00::1", "fd12:3456::1", "fe80::abcd", "::ffff:10.0.0.1"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
  });
  it("allows public addresses, including the edges of private ranges", () => {
    for (const ip of ["8.8.8.8", "172.15.255.255", "172.32.0.1", "11.0.0.1", "2a00:1450:4001::200e"]) expect(isPublicIp(ip), ip).toBe(true);
  });
});

describe("SSRF guard: URLs", () => {
  it.each([
    ["ftp://shop.lk/", "Only http(s)"],
    ["file:///etc/passwd", "Only http(s)"],
    ["http://user:pw@shop.lk/", "credentials"],
    ["http://shop.lk:8080/", "Non-standard ports"],
    ["https://shop.lk:22/", "Non-standard ports"],
    ["http://127.0.0.1/", "Private address"],
    ["http://[::1]/", "Private address"],
    ["http://169.254.169.254/latest/meta-data/", "Private address"],
    ["http://localhost/", "Internal hostname"],
    ["http://intranet/", "Internal hostname"],
    ["http://db.internal/", "Internal hostname"],
  ])("refuses %s", (url, msg) => {
    expect(() => assertFetchableUrl(url)).toThrow(msg);
  });
  it("accepts normal websites on default ports", () => {
    expect(assertFetchableUrl("https://shop.lk:443/menu").toString()).toBe("https://shop.lk/menu");
  });
});

describe("SSRF guard: DNS answers checked at connect time", () => {
  const lookupWith = (addresses: LookupAddress[]) =>
    makeGuardedLookup((_host, _opts, cb) => cb(null, addresses));

  it("refuses a public-looking hostname that resolves to a private IP (DNS rebinding)", async () => {
    const lookup = lookupWith([{ address: "10.0.0.5", family: 4 }]);
    const err = await new Promise<Error | null>((resolve) => lookup("evil.example", {}, (e) => resolve(e)));
    expect(err).toBeInstanceOf(BlockedUrlError);
  });
  it("refuses when any of several answers is private", async () => {
    const lookup = lookupWith([{ address: "93.184.216.34", family: 4 }, { address: "::1", family: 6 }]);
    const err = await new Promise<Error | null>((resolve) => lookup("mixed.example", { all: true }, (e) => resolve(e)));
    expect(err).toBeInstanceOf(BlockedUrlError);
  });
  it("passes public answers through", async () => {
    const lookup = lookupWith([{ address: "93.184.216.34", family: 4 }]);
    const out = await new Promise<string>((resolve) => lookup("ok.example", {}, (_e, addr) => resolve(addr as string)));
    expect(out).toBe("93.184.216.34");
  });
});

describe("safeFetch redirects", () => {
  it("follows redirects and reports the chain", async () => {
    const { transport, calls } = fakeTransport({
      "http://shop.lk/": res(301, { location: "https://shop.lk/" }),
      "https://shop.lk/": res(302, { location: "/home" }),
      "https://shop.lk/home": res(200, { "content-type": "text/html" }, "<html></html>"),
    });
    const page = await safeFetch("http://shop.lk/", { userAgent: UA, transport });
    expect(page.url).toBe("https://shop.lk/home");
    expect(page.redirects).toEqual([
      { url: "http://shop.lk/", status: 301 },
      { url: "https://shop.lk/", status: 302 },
    ]);
    expect(calls).toHaveLength(3);
  });

  it.each([
    "http://127.0.0.1/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/",
    "http://[::1]/",
    "http://localhost:3000/",
    "file:///etc/passwd",
  ])("blocks a redirect to %s before requesting it", async (target) => {
    const { transport, calls } = fakeTransport({ "https://shop.lk/": res(302, { location: target }) });
    await expect(safeFetch("https://shop.lk/", { userAgent: UA, transport })).rejects.toBeInstanceOf(BlockedUrlError);
    expect(calls).toEqual(["https://shop.lk/"]);
  });

  it("caps the number of redirects (audit allows 5)", async () => {
    const routes: Record<string, RawResponse> = {};
    for (let i = 0; i < 7; i++) routes[`https://loop.lk/${i}`] = res(302, { location: `/${i + 1}` });
    const t1 = fakeTransport(routes);
    await expect(safeFetch("https://loop.lk/0", { userAgent: UA, transport: t1.transport })).rejects.toThrow("Too many redirects");
    expect(t1.calls).toHaveLength(4); // default: 3 redirects
    const t2 = fakeTransport(routes);
    await expect(safeFetch("https://loop.lk/0", { userAgent: UA, transport: t2.transport, maxRedirects: 5 })).rejects.toThrow("Too many redirects");
    expect(t2.calls).toHaveLength(6);
  });

  it("sends HEAD when asked", async () => {
    const transport = vi.fn<Transport>(async () => res(200, { "content-type": "text/html" }));
    await safeFetch("https://shop.lk/", { userAgent: UA, transport, method: "HEAD" });
    expect(transport.mock.calls[0][1].method).toBe("HEAD");
  });
});
