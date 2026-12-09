import {env} from "cloudflare:workers";
import {beforeAll, describe, it, expect, vi} from "vitest";
import {createApp} from "../src/index.js";
import {putSite, signUp, setStatus, get, post, NAV, BRAND, CONFIG} from "./helpers.js";

beforeAll(() => putSite(env, {"index.html": "<h1>home</h1>"}));

describe("logo", () => {
  it("the gate serves the Observatory logo to anyone, cached", async () => {
    const res = await get("/_obs/observatory.svg");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(await res.text()).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d ]+">.*<\/svg>$/s);
  });
  it("brand.logo shows above the title", async () => {
    const withLogo = createApp({...CONFIG, brand: {title: BRAND, logo: "/_obs/observatory.svg"}});
    const html = await (await withLogo.fetch(new Request("http://example.com/_obs/login", {headers: NAV}), env)).text();
    expect(html).toContain('<img class="logo" src="/_obs/observatory.svg" alt=""><h1>');
  });
  // Every site shows the Observatory logo unless it names its own or turns it off; configs
  // written before the default had logo: null, which still means the default.
  it("the Observatory logo is the default, for an unset or null brand.logo", async () => {
    for (const brand of [{title: BRAND}, {title: BRAND, logo: null}]) {
      const app = createApp({...CONFIG, brand});
      const html = await (await app.fetch(new Request("http://example.com/_obs/login", {headers: NAV}), env)).text();
      expect(html).toContain('<img class="logo" src="/_obs/observatory.svg" alt="">');
    }
  });
  it("brand.logo false shows no image, and a site's own logo replaces the default", async () => {
    const none = createApp({...CONFIG, brand: {title: BRAND, logo: false}});
    expect(await (await none.fetch(new Request("http://example.com/_obs/login", {headers: NAV}), env)).text()).not.toContain('class="logo"');
    const own = createApp({...CONFIG, brand: {title: BRAND, logo: "/brand.png"}});
    const html = await (await own.fetch(new Request("http://example.com/_obs/login", {headers: NAV}), env)).text();
    expect(html).toContain('<img class="logo" src="/brand.png" alt="">');
    expect(html).not.toContain("observatory.svg");
  });
});

describe("login page", () => {
  it("renders with brand title and the next field", async () => {
    const res = await get("/_obs/login?next=%2Fcoverage", NAV);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(BRAND);
    expect(html).toContain('name="next" value="/coverage"');
    expect(html).toContain('action="/_obs/magic"');
  });
  it("wrong password re-renders with an error, no cookie", async () => {
    await signUp("a@example.org");
    const res = await post("/_obs/login", {email: "a@example.org", password: "nope nope nope", next: "/"});
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/Invalid email or password/);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
  it("correct password sets the cookie and redirects to next", async () => {
    await signUp("b@example.org");
    const res = await post("/_obs/login", {email: "b@example.org", password: "correct horse battery", next: "/coverage"});
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/coverage");
    expect(res.headers.get("set-cookie")).toMatch(/better-auth\.session_token=/);
  });
  it("refuses an off-site next", async () => {
    await signUp("c@example.org");
    const res = await post("/_obs/login", {email: "c@example.org", password: "correct horse battery", next: "https://evil.example/x"});
    expect(res.headers.get("location")).toBe("/");
  });
  it("magic link form answers with a 'check your email' page and logs the link", async () => {
    await signUp("m@example.org");
    const res = await post("/_obs/magic", {email: "m@example.org", next: "/"});
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/Check your email/);
  });
  it("magic link for an unknown email mails nobody but says the same thing", async () => {
    const lines = [];
    const log = vi.spyOn(console, "log").mockImplementation((line) => void lines.push(String(line)));
    let res;
    try {
      res = await post("/_obs/magic", {email: "stranger@elsewhere.test", next: "/"});
    } finally {
      log.mockRestore();
    }
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/Check your email/);
    expect(lines.join("\n")).not.toMatch(/stranger@elsewhere\.test/);
  });
  it.each([["//evil.com"], ["/\\evil.com"], ["/%5Cevil.com"], ["/two\r\nlines"]])(
    "refuses %j as next and redirects to /", async (next) => {
      const email = `next${Math.random().toString(36).slice(2, 8)}@example.org`;
      await signUp(email);
      const res = await post("/_obs/login", {email, password: "correct horse battery", next});
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/");
    });
  it("signed-in active user visiting login is sent to next", async () => {
    const cookie = await signUp("d@example.org"); await setStatus("d@example.org", "active");
    const res = await get("/_obs/login?next=%2Fabout", {...NAV, cookie});
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/about");
  });
});

describe("signup and pending", () => {
  it("signup creates a pending user and redirects to /_obs/pending", async () => {
    const res = await post("/_obs/signup", {email: "new@example.org", password: "correct horse battery", name: "New"});
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/_obs/pending");
    const row = await env.DB.prepare("select status from user where email = ?").bind("new@example.org").first();
    expect(row.status).toBe("pending");
  });
  it("duplicate signup re-renders with an error", async () => {
    await signUp("dup@example.org");
    const res = await post("/_obs/signup", {email: "dup@example.org", password: "correct horse battery", name: "Dup"});
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/already/i);
  });
  it("pending page asks to confirm the address, then shows waiting text; sign-out works", async () => {
    const cookie = await signUp("w@example.org");
    let res = await get("/_obs/pending", {...NAV, cookie});
    expect(await res.text()).toMatch(/confirm your address/);
    await env.DB.prepare("update user set emailVerified = 1 where email = ?").bind("w@example.org").run();
    res = await get("/_obs/pending", {...NAV, cookie});
    expect(await res.text()).toMatch(/waiting for approval/);
    const out = await post("/_obs/signout", {}, {cookie});
    expect(out.status).toBe(302);
    expect(out.headers.get("location")).toBe("/_obs/login");
    expect(out.headers.get("set-cookie")).toMatch(/session_token=;|Max-Age=0/);
  });
  it("unknown /_obs path is 404", async () => {
    expect((await get("/_obs/whatever")).status).toBe(404);
  });
});
