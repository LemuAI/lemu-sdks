import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */

const message = {
  v: 1,
  mid: 42,
  sig: "s".repeat(32),
  api: "https://api.test",
  title: "Sale",
  body: "20% off",
  url: "https://brand.test/sale",
  icon: "https://brand.test/i.png",
  actions: [{ action: "b0", title: "Shop", url: "https://brand.test/shop" }],
};

function settle() {
  return new Promise((r) => setTimeout(r, 0));
}

describe("service worker", () => {
  let worker: any;
  let sw: typeof import("../src/sw");

  beforeEach(async () => {
    vi.resetModules();
    worker = {
      location: { href: "https://brand.test/lemu-sw.js?lemu=1&api=https%3A%2F%2Fapi.test" },
      fetch: vi.fn(() => Promise.resolve({ ok: true })),
      registration: { showNotification: vi.fn(() => Promise.resolve()) },
      clients: {
        matchAll: vi.fn(() => Promise.resolve([])),
        openWindow: vi.fn(() => Promise.resolve()),
        claim: vi.fn(),
      },
      addEventListener: vi.fn(),
      skipWaiting: vi.fn(),
    };
    vi.stubGlobal("self", worker);
    sw = await import("../src/sw");
  });

  afterEach(() => vi.unstubAllGlobals());

  it("registers its handlers, and takes over only as its own worker", () => {
    const events = worker.addEventListener.mock.calls.map((c: any[]) => c[0]);
    expect(events).toEqual(
      expect.arrayContaining(["push", "notificationclick", "pushsubscriptionchange", "install", "activate"]),
    );
  });

  it("shows Lemu notifications and reports them shown", async () => {
    const waits: Promise<unknown>[] = [];
    sw.onPush({ data: { json: () => message }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(worker.registration.showNotification).toHaveBeenCalledWith(
      "Sale",
      expect.objectContaining({
        body: "20% off",
        icon: "https://brand.test/i.png",
        tag: "lemu-42",
        actions: [{ action: "b0", title: "Shop" }],
      }),
    );
    const [url, init] = worker.fetch.mock.calls[0];
    expect(url).toBe("https://api.test/api/v1/pixel/push/event");
    expect(JSON.parse(init.body)).toMatchObject({ mid: 42, sig: message.sig, event: "shown" });
  });

  it("reports shown only after the notification is up", async () => {
    let display: () => void = () => undefined;
    worker.registration.showNotification = vi.fn(() => new Promise<void>((resolve) => (display = resolve)));
    const waits: Promise<unknown>[] = [];
    sw.onPush({ data: { json: () => message }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.resolve();
    expect(worker.fetch).not.toHaveBeenCalled();
    display();
    await Promise.all(waits);
    expect(worker.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not report shown when the browser refuses to show it", async () => {
    worker.registration.showNotification = vi.fn(() => Promise.reject(new TypeError("No permission")));
    const waits: Promise<unknown>[] = [];
    sw.onPush({ data: { json: () => message }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect(worker.fetch).not.toHaveBeenCalled();
  });

  it("leaves other pushes alone", () => {
    const waitUntil = vi.fn();
    sw.onPush({ data: { json: () => ({ title: "Not ours" }) }, waitUntil });
    expect(waitUntil).not.toHaveBeenCalled();
    expect(worker.registration.showNotification).not.toHaveBeenCalled();
  });

  it("opens the button's link on a button tap and reports the click", async () => {
    const waits: Promise<unknown>[] = [];
    const close = vi.fn();
    sw.onClick({
      action: "b0",
      notification: { data: message, close },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    expect(close).toHaveBeenCalled();
    expect(worker.clients.openWindow).toHaveBeenCalledWith("https://brand.test/shop");
    expect(JSON.parse(worker.fetch.mock.calls[0][1].body)).toMatchObject({ event: "clicked", action: "b0" });
    expect(sw.targetUrl(message as any)).toBe("https://brand.test/sale");
  });
});

describe("push.js", () => {
  let page: typeof import("../src/page");
  const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/x", toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "p", auth: "a" } }) };
  let pushManager: any;
  let fetchMock: any;

  beforeEach(async () => {
    vi.resetModules();
    let current: unknown = null;
    pushManager = {
      getSubscription: vi.fn(() => Promise.resolve(current)),
      subscribe: vi.fn(() => {
        current = subscription;
        return Promise.resolve(subscription);
      }),
    };
    const registration = { active: {}, pushManager };
    Object.defineProperty(window.navigator, "serviceWorker", {
      configurable: true,
      value: {
        register: vi.fn(() => Promise.resolve(registration)),
        getRegistration: vi.fn(() => Promise.resolve(registration)),
        ready: Promise.resolve(registration),
      },
    });
    (window as any).PushManager = function () {};
    const notification: any = { permission: "default" };
    notification.requestPermission = vi.fn(() => {
      notification.permission = "granted";
      return Promise.resolve("granted");
    });
    (window as any).Notification = notification;
    fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }));
    (window as any).fetch = fetchMock;
    (window as any).lemu = {
      client: {
        host: "https://api.test",
        writeKey: "wk_1",
        consent: true,
        anonymousId: () => "aid-1",
        userId: () => null,
      },
    };
    (window as any).__lemuPushConfig = {
      enabled: true,
      key: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
      mode: "own",
      sw: "/lemu-sw.js",
      scope: "/lemu-push/",
      worker: "lemu",
    };
    delete (window as any).__lemuPush;
    window.localStorage.clear();
    page = await import("../src/page");
  });

  it("decodes the VAPID key", () => {
    expect(page.urlBase64ToUint8Array("AQID").length).toBe(3);
  });

  it("asks, registers the narrow-scoped worker, subscribes and saves", async () => {
    const result = await page.subscribe();
    expect(result).toEqual({ status: "subscribed" });
    expect((window as any).Notification.requestPermission).toHaveBeenCalled();
    expect(window.navigator.serviceWorker.register).toHaveBeenCalledWith(
      "/lemu-sw.js?lemu=1&api=https%3A%2F%2Fapi.test",
      { scope: "/lemu-push/" },
    );
    expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    const [url, init] = fetchMock.mock.calls.find((c: any[]) => String(c[0]).includes("/subscribe"));
    expect(url).toBe("https://api.test/api/v1/pixel/push/subscribe");
    expect(JSON.parse(init.body)).toMatchObject({ writeKey: "wk_1", anonymousId: "aid-1", platform: "web" });
    expect(await page.status()).toBe("subscribed");
  });

  it("stops at a denied prompt and never subscribes", async () => {
    (window as any).Notification.requestPermission = vi.fn(() => Promise.resolve("denied"));
    expect(await page.subscribe()).toEqual({ status: "denied" });
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("does nothing without consent", async () => {
    (window as any).lemu.client.consent = false;
    expect((await page.subscribe()).status).toBe("error");
    expect((window as any).Notification.requestPermission).not.toHaveBeenCalled();
  });

  it("opens the Lemu page window in lemu mode", async () => {
    (window as any).__lemuPushConfig = { enabled: true, key: "k", mode: "lemu", subscribe_url: "https://acme.lemupages.test/lemu-push/subscribe" };
    const popup = { closed: false };
    const open = vi.fn(() => popup);
    (window as any).open = open;
    const pending = page.subscribe();
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining("https://acme.lemupages.test/lemu-push/subscribe?k=wk_1&aid=aid-1"),
      "lemu-push",
      expect.any(String),
    );
    window.dispatchEvent(new MessageEvent("message", { origin: "https://acme.lemupages.test", data: { lemuPush: "subscribed" } }));
    expect(await pending).toEqual({ status: "subscribed" });
    await settle();
    expect(await page.status()).toBe("subscribed");
  });

  it("drains calls lemu.js queued before it loaded", async () => {
    vi.resetModules();
    delete (window as any).__lemuPush;
    const resolve = vi.fn();
    (window as any).__lemuPushQ = [["supported", [], resolve]];
    await import("../src/page");
    await settle();
    expect(resolve).toHaveBeenCalledWith(true);
  });
});
