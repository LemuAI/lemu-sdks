/*
 * Lemu push service worker (lemu-sw.js).
 *
 * Served from the brand's own origin (or a Lemu page domain) and registered
 * by push.js with a narrow scope, so it never replaces the site's own
 * service worker. Sites that already have one can add instead:
 *
 *   importScripts("https://app.lemuai.com/api/v1/pixel/push/sw.js");
 *
 * Only messages in Lemu's format (v: 1) are handled; anything else is left to
 * other code in the same worker.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const self: any;

interface LemuAction {
  action: string;
  title: string;
  url: string;
}

interface LemuPush {
  v: number;
  mid: number;
  sig: string;
  api: string;
  title: string;
  body?: string;
  url?: string;
  image?: string;
  icon?: string;
  actions?: LemuAction[];
}

function apiHost(): string {
  try {
    const fromUrl = new URL(self.location.href).searchParams.get("api");
    if (fromUrl) return fromUrl.replace(/\/+$/, "");
  } catch (e) {
    /* no URL support */
  }
  return (self.LEMU_API_HOST || "https://app.lemuai.com").replace(/\/+$/, "");
}

function isLemu(data: any): data is LemuPush {
  return !!data && data.v === 1 && typeof data.mid === "number" && typeof data.title === "string";
}

function post(url: string, body: unknown): Promise<unknown> {
  try {
    return self
      .fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify(body),
        credentials: "omit",
        keepalive: true,
      })
      .catch(() => undefined);
  } catch (e) {
    return Promise.resolve();
  }
}

export function report(data: LemuPush, event: "shown" | "clicked", action?: string): Promise<unknown> {
  const host = (data.api || apiHost()).replace(/\/+$/, "");
  return post(host + "/api/v1/pixel/push/event", { mid: data.mid, sig: data.sig, event, action: action || undefined });
}

export function targetUrl(data: LemuPush, action?: string): string | undefined {
  if (action && data.actions) {
    for (let i = 0; i < data.actions.length; i++) if (data.actions[i].action === action) return data.actions[i].url;
  }
  return data.url;
}

function open(url: string): Promise<unknown> {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list: any[]) => {
    for (let i = 0; i < list.length; i++) {
      if (list[i].url === url && "focus" in list[i]) return list[i].focus();
    }
    return self.clients.openWindow ? self.clients.openWindow(url) : undefined;
  });
}

function onPush(event: any): void {
  let data: any = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch (e) {
    data = null;
  }
  if (!isLemu(data)) return;
  const options: Record<string, unknown> = {
    body: data.body || "",
    data,
    tag: "lemu-" + data.mid,
  };
  if (data.icon) options.icon = data.icon;
  if (data.image) options.image = data.image;
  if (data.actions && data.actions.length) {
    options.actions = data.actions.map((a) => ({ action: a.action, title: a.title }));
  }
  // Report "shown" only once the browser has put it up: when the browser
  // refuses (permission taken back), Lemu keeps the message at "sent".
  // Banners the operating system hides can't be seen from here.
  event.waitUntil(
    self.registration.showNotification(data.title, options).then(
      () => report(data, "shown"),
      () => undefined,
    ),
  );
}

function onClick(event: any): void {
  const data = event.notification && event.notification.data;
  if (!isLemu(data)) return;
  event.notification.close();
  const url = targetUrl(data, event.action);
  event.waitUntil(Promise.all([report(data, "clicked", event.action), url ? open(url) : Promise.resolve()]));
}

function onChange(event: any): void {
  // The browser replaced the subscription: tell Lemu the new one, proving
  // we held the old endpoint (it is the secret part).
  const old = event.oldSubscription;
  const key = old && old.options && old.options.applicationServerKey;
  if (!old || !key) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey: key })
      .then((fresh: any) => post(apiHost() + "/api/v1/pixel/push/resubscribe", { old: old.endpoint, subscription: fresh.toJSON() }))
      .catch(() => undefined),
  );
}

if (typeof self !== "undefined" && self && typeof self.addEventListener === "function" && !self.__lemuPushWorker) {
  self.__lemuPushWorker = true;
  self.addEventListener("push", onPush);
  self.addEventListener("notificationclick", onClick);
  self.addEventListener("pushsubscriptionchange", onChange);
  // A lone Lemu worker (push.js registers it with ?lemu=1) takes over
  // straight away. Inside the site's own worker (importScripts) the site's
  // update rules stay as they are.
  if (ownWorker()) {
    self.addEventListener("install", () => self.skipWaiting && self.skipWaiting());
    self.addEventListener("activate", (event: any) => self.clients && self.clients.claim && event.waitUntil(self.clients.claim()));
  }
}

function ownWorker(): boolean {
  try {
    return new URL(self.location.href).searchParams.get("lemu") === "1";
  } catch (e) {
    return false;
  }
}

export { isLemu, onPush, onClick };
