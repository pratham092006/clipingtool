import { createClient } from "@supabase/supabase-js";
import { assertPublicKey } from "../shared/public-key.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
assertPublicKey(key);
if (Boolean(url) !== Boolean(key))
  throw new Error("Set both public Supabase settings.");
export const managedAuth = Boolean(url && key);
export const supabase = managedAuth
  ? createClient(url, key, {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;
const backend = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
export const browserProcessing =
  import.meta.env.VITE_PROCESSING_MODE === "browser" ||
  (import.meta.env.PROD && !backend);
if (backend) {
  const parsed = new URL(backend);
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !["http:", "https:"].includes(parsed.protocol) ||
    (import.meta.env.PROD && parsed.protocol !== "https:") ||
    parsed.pathname !== "/"
  )
    throw new Error(
      "VITE_API_BASE_URL must be a worker origin without a path, password, or query.",
    );
}
export const apiUrl = (route) =>
  route.startsWith("blob:") ? route : backend + route;
export async function authProviders() {
  if (!supabase) return { google: false };
  const response = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: key },
  });
  if (!response.ok) throw new Error("Sign-in settings could not be loaded.");
  const settings = await response.json();
  return { google: settings.external?.google === true };
}
export async function authHeaders() {
  if (!supabase) return {};
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}
export async function apiFetch(route, options = {}) {
  if (browserProcessing && /^\/api\/projects(?:\/|$)/.test(route)) {
    const { browserResponse } = await import("./browser-projects.js");
    return browserResponse(route, options, await currentAccount());
  }
  return fetch(apiUrl(route), {
    ...options,
    credentials: backend ? "omit" : "same-origin",
    headers: { ...(await authHeaders()), ...options.headers },
  });
}
export async function api(route, options = {}) {
  let response;
  try {
    response = await apiFetch(route, {
      ...options,
      headers: {
        ...(!(options.body instanceof FormData) && options.body
          ? { "Content-Type": "application/json" }
          : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(
      browserProcessing
        ? "The website service is unreachable. Check your connection and try again."
        : "The video worker is unreachable. Check the worker URL and hosting status.",
    );
  }
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      browserProcessing
        ? "The website service returned an unexpected response. Refresh and try again."
        : "The video worker is not connected to this website yet. Complete the deployment setup first.",
    );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Please try again.");
  return result;
}
export async function downloadFile(route, filename) {
  const response = await apiFetch(route);
  if (!response.ok) {
    let message = "The download could not be prepared.";
    try {
      message = (await response.json()).error || message;
    } catch {}
    throw new Error(message);
  }
  const objectUrl = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
}
let cachedAccount;
export async function currentAccount({ refresh = false } = {}) {
  async function decorate(account) {
    if (!account || !browserProcessing) return account;
    const { localUsage } = await import("./browser-projects.js");
    const used = await localUsage(account.id);
    const limit = account.active ? 150 : 30;
    return {
      ...account,
      minutesUsed: used,
      minutesLimit: limit,
      canProcess: used < limit,
      processingMode: "browser",
    };
  }
  if (!supabase) return decorate(await api("/api/me"));
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    cachedAccount = null;
    return null;
  }
  if (
    !refresh &&
    cachedAccount?.value.id === session.user.id &&
    cachedAccount.expires > Date.now()
  )
    return decorate(cachedAccount.value);
  try {
    const value = await api("/api/me");
    cachedAccount = { value, expires: Date.now() + 60000 };
    return await decorate(value);
  } catch (e) {
    return decorate({
      id: session.user.id,
      email: session.user.email,
      active: false,
      development: false,
      minutesUsed: 0,
      minutesLimit: 30,
      identityOnly: true,
      connectionError: e.message,
    });
  }
}
let bootstrap;
export function initializeIdentity() {
  if (bootstrap) return bootstrap;
  bootstrap = (async () => {
    if (!supabase)
      return {
        user: await currentAccount().catch(() => null),
        recovery: false,
      };
    const query = new URLSearchParams(location.search);
    const code = query.get("code");
    const recovery = query.get("auth") === "recovery";
    if (query.has("error")) {
      const message = "Sign-in could not be completed. Please try again.";
      history.replaceState(null, "", location.pathname);
      throw new Error(message);
    }
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      history.replaceState(null, "", location.pathname);
      if (error)
        throw new Error(
          "This sign-in link is invalid, expired, or was opened in a different browser. Please request a new link.",
        );
    }
    return { user: await currentAccount(), recovery: !!code && recovery };
  })();
  return bootstrap;
}
export async function signOut() {
  cachedAccount = null;
  if (supabase) {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  } else await api("/api/auth/logout", { method: "POST", body: "{}" });
}
