import { NextResponse } from "next/server";
import { publishDueBroadcasts } from "@/lib/announcements/scheduled";

// Publishes every scheduled broadcast whose time has arrived.
//
// Called by the publish-scheduled GitHub Actions cron (every 15 minutes).
// Authenticated with a shared secret so a random visitor cannot force a
// publish: set the same random value as the CRON_SECRET env var in Vercel
// and as the IMAT_CRON_SECRET secret on the GitHub repo
// (e.g. `openssl rand -hex 32`). Without CRON_SECRET configured the
// endpoint refuses (503) — the news-manager page load sweep still covers
// publishing while an admin is online.

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on the server." },
      { status: 503 },
    );
  }

  const auth = request.headers.get("authorization") ?? "";
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const result = await publishDueBroadcasts();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.warn("Scheduled publish failed.", error);
    return NextResponse.json({ error: "Scheduled publish failed." }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json(
    { error: "Use POST with the cron secret." },
    { status: 405 },
  );
}
