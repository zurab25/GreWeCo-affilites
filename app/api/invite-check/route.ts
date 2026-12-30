import { NextResponse, type NextRequest } from "next/server";

import { getAdminFirestore } from "@/lib/firebase-admin";
import { checkRateLimit, getTrustedClientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 10;
const rateLimitMap = new Map<string, { count: number; windowStart: number }>();

type InviteCheckPayload = {
  inviteCode: string;
};

function isValidPayload(body: unknown): body is InviteCheckPayload {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return typeof b.inviteCode === "string";
}

/**
 * Pre-flight invite check before creating an Auth user / sending verification.
 * Does not claim the invite.
 */
export async function POST(request: NextRequest) {
  // Unauthenticated, so limit how fast invite codes can be guessed.
  if (
    !checkRateLimit(
      rateLimitMap,
      getTrustedClientIp(request),
      RATE_LIMIT_WINDOW_MS,
      RATE_LIMIT_MAX
    )
  ) {
    return NextResponse.json(
      {
        valid: false,
        error: "Too many attempts. Please wait a minute and try again.",
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!isValidPayload(body)) {
    return NextResponse.json(
      { error: "Missing required field: inviteCode" },
      { status: 400 }
    );
  }

  const trimmedCode = body.inviteCode.trim();
  if (!trimmedCode) {
    return NextResponse.json(
      { error: "Invite code is required", code: "INVALID_INVITE", valid: false },
      { status: 400 }
    );
  }

  const db = getAdminFirestore();
  const inviteQuery = await db
    .collection("invites")
    .where("id", "==", trimmedCode)
    .limit(1)
    .get();

  if (inviteQuery.empty) {
    return NextResponse.json(
      {
        valid: false,
        error: "Invalid or expired invite code",
        code: "INVALID_INVITE",
      },
      { status: 400 }
    );
  }

  const inviteData = inviteQuery.docs[0].data();
  if (inviteData.used === true) {
    return NextResponse.json(
      {
        valid: false,
        error: "Invite code has already been used",
        code: "INVITE_USED",
      },
      { status: 400 }
    );
  }

  return NextResponse.json({ valid: true, code: "INVITE_OK" });
}
