import { authEndpoint, actorFor } from "./auth";
import { ai, aiEnabled, type Env } from "./ai";
import { domain } from "./domain";

const jsonError = (error: string, status: number) => Response.json({error},{status});

async function bounded(request: Request, max: number): Promise<Request | Response> {
  const tooLarge = () => jsonError("Request is too large",413);
  if (Number(request.headers.get("content-length")) > max) return tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return request;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.length;
    if (size > max) { await reader.cancel(); return tooLarge(); }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length; }
  return new Request(request.url,{method:request.method,headers:request.headers,body:bytes});
}

async function route(request: Request, env: Env) {
  const {pathname} = new URL(request.url);
  if (request.method === "GET" && pathname === "/api/health") {
    await env.DB.prepare("SELECT id FROM restaurants LIMIT 1").first();
    return Response.json({ok:true});
  }
  if (!pathname.startsWith("/api/")) return jsonError("Unknown endpoint",404);
  if (!["GET","POST"].includes(request.method)) return jsonError("Method not supported",405);
  if (request.method === "POST") {
    if (request.headers.get("origin") !== env.APP_ORIGIN) return jsonError("Origin rejected",403);
    if (pathname !== "/api/transcribe" && request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return jsonError("JSON required",415);
    }
  }
  if (pathname.startsWith("/api/auth/")) {
    const input = await bounded(request,8192);
    return input instanceof Response ? input : authEndpoint(input,env);
  }
  const user = await actorFor(request,env);
  const development = env.APP_ENV === "development";
  if (!user) return Response.json({error:"Sign in to continue",development},{status:401});
  if (request.method === "POST") {
    const input = await bounded(request,pathname === "/api/transcribe" ? 2*1024*1024 : 32768);
    if (input instanceof Response) return input;
    request = input;
  }
  if (pathname === "/api/me" && request.method === "GET") return Response.json({user,development,aiEnabled:aiEnabled(env)});
  if (["/api/interpret","/api/transcribe"].includes(pathname) && request.method === "POST") return ai(request,env,user);
  return domain(request,env,user);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try { response = await route(request,env); }
    catch { response = jsonError("Unable to complete request. Refresh and verify before retrying.",500); }
    response.headers.set("cache-control","no-store");
    response.headers.set("x-content-type-options","nosniff");
    return response;
  }
};
