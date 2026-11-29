import { betterAuth } from "better-auth";
import { z } from "zod";

export type Role = "waiter" | "kitchen" | "cashier" | "manager";
export type Actor = { id: string; name: string; email: string; restaurantId: string; role: Role };
export interface AuthEnv {
  DB: D1Database;
  APP_ENV: string;
  APP_ORIGIN: string;
  AUTH_SECRET: string;
}

function auth(env: AuthEnv) {
  const local = env.APP_ENV === "development";
  const url = new URL(env.APP_ORIGIN);
  if (!env.AUTH_SECRET || env.AUTH_SECRET.length < 32 || url.origin !== env.APP_ORIGIN ||
      (!local && url.protocol !== "https:")) {
    throw new Error("Invalid staff authentication configuration");
  }
  return betterAuth({
    appName: "TableFlow",
    baseURL: url.origin,
    basePath: "/api/auth",
    secret: env.AUTH_SECRET,
    trustedOrigins: [url.origin],
    database: env.DB,
    emailAndPassword: { enabled: true, disableSignUp: true },
    session: { expiresIn: 12 * 3600, disableSessionRefresh: true, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: !local, storage: "database",
      customRules: { "/sign-in/email": { window: 60, max: 10 } },
    },
    advanced: {
      cookiePrefix: "tableflow",
      useSecureCookies: url.protocol === "https:",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    logger: { disabled: true },
  });
}

const loginSchema = z.strictObject({ email: z.email().max(254), password: z.string().min(1).max(256) });
export async function authEndpoint(request: Request, env: AuthEnv): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (request.method !== "POST" || !["/api/auth/sign-in/email", "/api/auth/sign-out"].includes(path)) {
    return Response.json({ error: "Unknown authentication endpoint" }, { status: 404 });
  }
  if (request.headers.get("origin") !== env.APP_ORIGIN) {
    return Response.json({ error: "Origin rejected" }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "JSON required" }, { status: 415 });
  }
  const value: unknown = await request.json().catch(() => null);
  const data = path.endsWith("/sign-out") ? z.strictObject({}).safeParse(value) : loginSchema.safeParse(value);
  if (!data.success) return Response.json({ error: "Invalid staff credentials or request" }, { status: 400 });
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const result = await auth(env).handler(new Request(env.APP_ORIGIN + path, {
    method: "POST", headers, body: JSON.stringify(data.data),
  }));
  const responseHeaders = new Headers();
  for (const cookie of result.headers.getAll("Set-Cookie")) responseHeaders.append("set-cookie", cookie);
  responseHeaders.set("cache-control", "no-store");
  if (result.status === 429) responseHeaders.set("retry-after", result.headers.get("x-retry-after") ?? "60");
  return Response.json(result.ok ? { ok: true } : { error: result.status === 429 ? "Try again shortly" : "Authentication failed" },
    { status: result.status, headers: responseHeaders });
}

export async function actorFor(request: Request, env: AuthEnv): Promise<Actor | null> {
  if (!request.headers.get("cookie")) return null;
  const session = await auth(env).api.getSession({ headers: request.headers });
  if (!session) return null;
  const staff = await env.DB.prepare("SELECT restaurantId, role FROM staff WHERE userId = ?")
    .bind(session.user.id).first<{ restaurantId: string; role: Role }>();
  if (!staff) return null;
  return { id: session.user.id, name: session.user.name, email: session.user.email, ...staff };
}
