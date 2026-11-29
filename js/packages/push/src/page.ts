/*
 * Lemu web push page helper (push.js). lemu.js loads it the first time the
 * site calls one of:
 *
 *   lemu("push.supported")    -> Promise<boolean>
 *   lemu("push.status")       -> Promise<"subscribed" | "default" | "denied" | "unsupported" | "off">
 *   lemu("push.subscribe")    -> Promise<{ status, reason? }>   (call it from a click)
 *   lemu("push.unsubscribe")  -> Promise<boolean>
 *
 * The workspace's Settings → Push says, per website, where the service
 * worker lives: on the site itself ("own": /lemu-sw.js, the Shopify app
 * proxy, or the site's existing worker), or on a Lemu page domain ("lemu"),
 * where a small window asks for permission.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;

export interface PushConfig {
  enabled: boolean;
  key?: string;
  mode?: "own" | "lemu";
  sw?: string;
  scope?: string;
  worker?: "lemu" | "existing";
  subscribe_url?: string;
}

export type PushStatus = "subscribed" | "default" | "denied" | "unsupported" | "off";

export interface SubscribeResult {
  status: PushStatus | "blocked" | "dismissed" | "error";
  reason?: string;
}

const FLAG = "_lemu_push";

export function urlBase64ToUint8Array(value: string): Uint8Array {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = window.atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function client(): any {
  return window.lemu && window.lemu.client;
}

function host(): string {
  const c = client();
  return ((c && c.host) || "https://app.lemuai.com").replace(/\/+$/, "");
}

function allowedToTrack(): boolean {
  const c = client();
  if (!c || !c.writeKey) return false;
  // Consent required and not given, or opted out: no push either.
  return c.consent !== false && !c.out;
}

export function supported(): boolean {
  const nav = window.navigator;
  return !!(
    window.isSecureContext !== false &&
    nav &&
    "serviceWorker" in nav &&
    "PushManager" in window &&
    "Notification" in window
  );
}

let configPromise: Promise<PushConfig> | null = null;
let loaded: PushConfig | null = null;

/** The site's push setup. lemu.js passes it in with the onsite config it
 * already fetches (window.__lemuPushConfig), so a click can ask for
 * permission straight away (Safari only allows that inside the click). */
export function known(): PushConfig | null {
  return loaded || window.__lemuPushConfig || null;
}

export function config(): Promise<PushConfig> {
  const ready = known();
  if (ready) return Promise.resolve(ready);
  if (!configPromise) {
    const c = client();
    const key = c && c.writeKey;
    if (!key) return Promise.resolve({ enabled: false });
    configPromise = window
      .fetch(host() + "/api/v1/pixel/push/config?k=" + encodeURIComponent(key), { credentials: "omit" })
      .then((r: any) => (r.ok ? r.json() : { enabled: false }))
      .catch(() => ({ enabled: false }))
      .then((cfg: PushConfig) => {
        loaded = cfg;
        return cfg;
      });
  }
  return configPromise as Promise<PushConfig>;
}

function flag(value?: string | null): string | null {
  try {
    if (value === undefined) return window.localStorage.getItem(FLAG);
    if (value === null) window.localStorage.removeItem(FLAG);
    else window.localStorage.setItem(FLAG, value);
  } catch (e) {
    /* storage blocked */
  }
  return null;
}

function workerUrl(cfg: PushConfig): string {
  const path = cfg.sw || "/lemu-sw.js";
  return path + (path.indexOf("?") >= 0 ? "&" : "?") + "lemu=1&api=" + encodeURIComponent(host());
}

function activated(reg: any): Promise<any> {
  if (reg.active) return Promise.resolve(reg);
  const worker = reg.installing || reg.waiting;
  if (!worker) return Promise.resolve(reg);
  return new Promise((resolve) => {
    const done = () => {
      if (worker.state === "activated") resolve(reg);
    };
    worker.addEventListener("statechange", done);
    setTimeout(() => resolve(reg), 10000);
  });
}

function registration(cfg: PushConfig): Promise<any> {
  const sw = window.navigator.serviceWorker;
  if (cfg.worker === "existing") return sw.ready;
  return sw.register(workerUrl(cfg), { scope: cfg.scope || "/lemu-push/" }).then(activated);
}

function existing(cfg: PushConfig): Promise<any> {
  const sw = window.navigator.serviceWorker;
  if (cfg.worker === "existing") return sw.getRegistration();
  return sw.getRegistration(cfg.scope || "/lemu-push/");
}

function browserName(ua: string): string {
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\//.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Browser";
}

export function save(subscription: any, extra?: Record<string, unknown>): Promise<boolean> {
  const c = client();
  const ua = (window.navigator && window.navigator.userAgent) || "";
  const body = {
    writeKey: c.writeKey,
    anonymousId: c.anonymousId && c.anonymousId(),
    userId: (c.userId && c.userId()) || undefined,
    platform: "web",
    subscription: subscription && subscription.toJSON ? subscription.toJSON() : subscription,
    browser: browserName(ua),
    userAgent: ua,
    ...(extra || {}),
  };
  return window
    .fetch(host() + "/api/v1/pixel/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(body),
      credentials: "omit",
    })
    .then((r: any) => !!r.ok)
    .catch(() => false);
}

export function status(): Promise<PushStatus> {
  if (!supported()) return Promise.resolve("unsupported");
  return config().then((cfg) => {
    if (!cfg.enabled) return "off";
    if (cfg.mode === "lemu") return flag() ? "subscribed" : "default";
    const permission = window.Notification.permission;
    if (permission === "denied") return "denied";
    if (permission !== "granted") return "default";
    return existing(cfg)
      .then((reg: any) => (reg && reg.pushManager ? reg.pushManager.getSubscription() : null))
      .then((sub: any) => (sub ? "subscribed" : "default"))
      .catch(() => "default");
  });
}

function subscribeHere(cfg: PushConfig): Promise<SubscribeResult> {
  // Asked first, before anything async, so it stays inside the click.
  return Promise.resolve(window.Notification.requestPermission()).then((permission: string): Promise<SubscribeResult> | SubscribeResult => {
    if (permission === "denied") return { status: "denied" };
    if (permission !== "granted") return { status: "dismissed" };
    return registration(cfg)
      .then((reg: any) =>
        reg.pushManager.getSubscription().then(
          (sub: any) =>
            sub ||
            reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.key || "") }),
        ),
      )
      .then((sub: any) => save(sub))
      .then((ok: boolean): SubscribeResult => {
        if (ok) flag("1");
        return ok ? { status: "subscribed" } : { status: "error", reason: "Lemu didn't accept the subscription" };
      })
      .catch((e: any): SubscribeResult => ({ status: "error", reason: String((e && e.message) || e) }));
  });
}

function subscribeInWindow(cfg: PushConfig): Promise<SubscribeResult> {
  const c = client();
  const target = cfg.subscribe_url || "";
  const params =
    "?k=" +
    encodeURIComponent(c.writeKey) +
    "&aid=" +
    encodeURIComponent((c.anonymousId && c.anonymousId()) || "") +
    "&uid=" +
    encodeURIComponent((c.userId && c.userId()) || "") +
    "&o=" +
    encodeURIComponent(window.location.origin);
  const popup = window.open(target + params, "lemu-push", "width=440,height=520,menubar=no,toolbar=no");
  if (!popup) return Promise.resolve({ status: "blocked" });
  let origin = "";
  try {
    origin = new URL(target).origin;
  } catch (e) {
    origin = "";
  }
  return new Promise((resolve) => {
    let finished = false;
    const finish = (result: SubscribeResult) => {
      if (finished) return;
      finished = true;
      window.removeEventListener("message", onMessage);
      clearInterval(timer);
      if (result.status === "subscribed") flag("1");
      resolve(result);
    };
    const onMessage = (event: any) => {
      if (event.origin !== origin || !event.data || !event.data.lemuPush) return;
      finish({ status: event.data.lemuPush });
    };
    window.addEventListener("message", onMessage);
    const timer = setInterval(() => {
      if (popup.closed) finish({ status: "dismissed" });
    }, 500);
  });
}

export function subscribe(): Promise<SubscribeResult> {
  if (!supported()) return Promise.resolve({ status: "unsupported" });
  if (!allowedToTrack()) return Promise.resolve({ status: "error", reason: "No consent" });
  const go = (cfg: PushConfig): Promise<SubscribeResult> => {
    if (!cfg.enabled || !cfg.key) return Promise.resolve({ status: "off" });
    return cfg.mode === "lemu" ? subscribeInWindow(cfg) : subscribeHere(cfg);
  };
  // In memory: no await before the prompt or the window.
  const ready = known();
  return ready ? go(ready) : config().then(go);
}

export function unsubscribe(): Promise<boolean> {
  if (!supported()) return Promise.resolve(false);
  return config().then((cfg) => {
    flag(null);
    if (cfg.mode === "lemu") return true;
    return existing(cfg)
      .then((reg: any) => (reg && reg.pushManager ? reg.pushManager.getSubscription() : null))
      .then((sub: any) => {
        if (!sub) return false;
        const endpoint = sub.endpoint;
        return sub.unsubscribe().then(() =>
          window
            .fetch(host() + "/api/v1/pixel/push/unsubscribe", {
              method: "POST",
              headers: { "Content-Type": "text/plain" },
              body: JSON.stringify({ writeKey: client().writeKey, endpoint }),
              credentials: "omit",
            })
            .then(() => true)
            .catch(() => true),
        );
      })
      .catch(() => false);
  });
}

export const runtime = {
  supported: () => Promise.resolve(supported()),
  status,
  subscribe,
  unsubscribe,
};

if (typeof window !== "undefined" && window && !window.__lemuPush) {
  window.__lemuPush = runtime;
  const queue: any[] = window.__lemuPushQ || [];
  window.__lemuPushQ = [];
  for (let i = 0; i < queue.length; i++) {
    const [name, args, resolve] = queue[i];
    const fn = (runtime as any)[name];
    const out = typeof fn === "function" ? fn.apply(runtime, args || []) : Promise.resolve(undefined);
    if (typeof resolve === "function") Promise.resolve(out).then(resolve, () => resolve(undefined));
  }
}
