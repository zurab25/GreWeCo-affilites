import type { NextRequest } from "next/server";

/**
 * Trusted client IP for Cloud Run / Firebase Hosting.
 * Prefer platform-set headers; never trust the leftmost X-Forwarded-For hop
 * (spoofable). Cloud Run appends the connecting IP as the rightmost value.
 */
export function getTrustedClientIp(request: NextRequest): string {
  const fastlyClientIp = request.headers.get("fastly-client-ip");
  if (fastlyClientIp) return fastlyClientIp.trim();

  const cfConnectingIp = request.headers.get("cf-connecting-ip");
  if (cfConnectingIp) return cfConnectingIp.trim();

  const xClientIp = request.headers.get("x-client-ip");
  if (xClientIp) return xClientIp.trim();

  const xForwardedFor = request.headers.get("x-forwarded-for");
  if (xForwardedFor) {
    const parts = xForwardedFor
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** In-memory and per instance: state is not shared across Cloud Run instances. */
export function checkRateLimit(
  map: Map<string, { count: number; windowStart: number }>,
  key: string,
  windowMs: number,
  max: number
): boolean {
  const now = Date.now();
  const entry = map.get(key);

  if (!entry || now - entry.windowStart > windowMs) {
    map.set(key, { count: 1, windowStart: now });
    return true;
  }

  if (entry.count >= max) {
    return false;
  }

  entry.count++;
  return true;
}
