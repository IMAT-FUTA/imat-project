import { NextResponse } from "next/server";
import { sendApplicationDigest } from "@/lib/notifications/digest";

// Emails one hourly summary of new applications per opted-in reviewer
// ("N new applications waiting", latest few named), instead of one
// email per application. New applications still light up the bell
// instantly — this is only about the mail.
//
// Called by the publish-scheduled GitHub Actions cron (every hour) as a
// second step next to the news publish — one hourly job, no new
// schedule, no Supabase cron, no Vercel cron. Authenticated with the
// same shared CRON_SECRET as the publish route: set the same random
// value as the CRON_SECRET env var in Vercel and as the IMAT_CRON_SECRET
// secret on the GitHub repo. Without CRON_SECRET configured the
// endpoint refuses (503).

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
    const result = await sendApplicationDigest();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.warn("Application digest failed.", error);
    return NextResponse.json({ error: "Application digest failed." }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json(
    { error: "Use POST with the cron secret." },
    { status: 405 },
  );
}
