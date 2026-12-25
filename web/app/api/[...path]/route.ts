// Forwards browser requests to the API and adds the token, which stays on this server.
// Phase 1 has a single development workspace; a sign-in provider replaces this later.

const API = process.env.OFFCUT_API_URL ?? "http://localhost:8000";

async function forward(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  // The token is added for every caller, so other websites must not be able to call this.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return Response.json({ detail: "cross-site requests are not allowed" }, { status: 403 });
  }
  const { path } = await params;
  const url = `${API}/${path.map(encodeURIComponent).join("/")}${new URL(request.url).search}`;
  try {
    const upstream = await fetch(url, {
      method: request.method,
      headers: {
        authorization: `Bearer ${process.env.OFFCUT_API_TOKEN ?? ""}`,
        "content-type": request.headers.get("content-type") ?? "application/json",
      },
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      signal: request.signal,
      cache: "no-store",
    });
    return new Response(upstream.status === 204 ? null : upstream.body, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store, no-transform",
        ...(upstream.headers.has("content-disposition") && {
          "content-disposition": upstream.headers.get("content-disposition")!,
        }),
      },
    });
  } catch {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return Response.json({ detail: "The Offcut API is not reachable." }, { status: 502 });
  }
}

export {
  forward as DELETE,
  forward as GET,
  forward as PATCH,
  forward as POST,
  forward as PUT,
};
export const dynamic = "force-dynamic";
