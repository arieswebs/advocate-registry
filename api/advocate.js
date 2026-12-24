import app from "../server/index.js";

export default function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const matchedPath = url.searchParams.get("__path");
  if (matchedPath && matchedPath.startsWith("/api/")) {
    url.searchParams.delete("__path");
    const qs = url.searchParams.toString();
    req.url = matchedPath + (qs ? `?${qs}` : "");
  }
  return app(req, res);
}
