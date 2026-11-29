/** Push token registration and taps (plans/push-notifications.md in the Lemu repo). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createLemu, isLemuPush, type LemuReactNative } from "../src/index";
import { storageMock } from "./mocks/async-storage";

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));

describe("push", () => {
  let posts: Array<{ url: string; body: Record<string, unknown> }>;
  let clients: LemuReactNative[];

  beforeEach(() => {
    posts = [];
    clients = [];
    void storageMock;
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: { body?: string }) => {
        if (String(url).includes("/api/v1/pixel/push/")) posts.push({ url: String(url), body: JSON.parse(init.body || "{}") });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }),
    );
  });

  afterEach(() => {
    for (const c of clients) c.shutdown();
    vi.unstubAllGlobals();
  });

  async function make(requireConsent = false): Promise<LemuReactNative> {
    const c = createLemu();
    clients.push(c);
    c.init("pk_rn", {
      apiHost: "https://api.lemu.test",
      flushInterval: 60000,
      trackLifecycle: false,
      trackDeepLinks: false,
      deviceInfo: null,
      inAppMessages: false,
      appNamespace: "com.brand.app",
      requireConsent,
    });
    await c.ready();
    await wait();
    return c;
  }

  it("registers the token, then removes it", async () => {
    const c = await make();
    c.setPushToken("fcm-1");
    await wait();
    const register = posts.filter((p) => p.url.endsWith("/api/v1/pixel/push/app/register"));
    expect(register).toHaveLength(1);
    expect(register[0].body).toMatchObject({ writeKey: "pk_rn", token: "fcm-1", platform: "ios", app: "com.brand.app", enabled: true });
    c.setPushToken(null);
    await wait();
    const last = posts.filter((p) => p.url.endsWith("/app/register")).pop();
    expect(last?.body).toMatchObject({ token: "fcm-1", enabled: false });
  });

  it("sends nothing without consent", async () => {
    const c = await make(true);
    c.setPushToken("t");
    await wait();
    expect(posts).toHaveLength(0);
  });

  it("reports a tap and returns the link", async () => {
    const c = await make();
    const data = {
      lemu: "1",
      mid: "42",
      sig: "abc",
      api: "https://api.lemu.test",
      url: "https://brand.test/sale",
      actions: '[{"action":"b0","title":"Shop","url":"https://brand.test/shop"}]',
    };
    expect(isLemuPush(data)).toBe(true);
    expect(c.trackPushOpened(data)).toBe("https://brand.test/sale");
    expect(c.trackPushOpened(data, "b0")).toBe("https://brand.test/shop");
    expect(c.trackPushOpened({ title: "Not ours" })).toBeNull();
    await wait();
    const events = posts.filter((p) => p.url.endsWith("/api/v1/pixel/push/event"));
    expect(events).toHaveLength(2);
    expect(events[0].body).toEqual({ mid: 42, sig: "abc", event: "clicked" });
    expect(events[1].body.action).toBe("b0");
  });
});
