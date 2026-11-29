import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Campus-zone management (owner/admin only). Zones have only a public
// SELECT policy, so every write goes through the service-role client
// here. Reads also come through this route so the page can show how
// many defects and members each zone is linked to.
const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional(),
  zone_area_factor: z.number().min(0).max(100).optional(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

async function requireManager() {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "You must be signed in.", status: 401 as const };

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!isAdminOrOwner(profile?.role ?? null)) {
    return { error: "Only owners and admins can manage campus zones.", status: 403 as const };
  }

  return { user };
}

export async function GET() {
  const auth = await requireManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data: zones, error } = await admin
      .from("campus_zones")
      .select("id, name, description, zone_area_factor")
      .order("name", { ascending: true });

    if (error) {
      console.error("List zones: failed to load zones.");
      return NextResponse.json({ error: "Could not load campus zones." }, { status: 500 });
    }

    // Reference counts, so delete can be blocked with a clear reason.
    const [defects, members] = await Promise.all([
      admin.from("defects").select("campus_zone_id").not("campus_zone_id", "is", null),
      admin.from("users").select("zone_id").not("zone_id", "is", null),
    ]);

    if (defects.error || members.error) {
      console.error("List zones: failed to count references.");
      return NextResponse.json({ error: "Could not load campus zones." }, { status: 500 });
    }

    const defectCounts = new Map<string, number>();
    for (const row of defects.data ?? []) {
      const zoneId = (row as { campus_zone_id: string | null }).campus_zone_id;
      if (zoneId) defectCounts.set(zoneId, (defectCounts.get(zoneId) ?? 0) + 1);
    }
    const memberCounts = new Map<string, number>();
    for (const row of members.data ?? []) {
      const zoneId = (row as { zone_id: string | null }).zone_id;
      if (zoneId) memberCounts.set(zoneId, (memberCounts.get(zoneId) ?? 0) + 1);
    }

    return NextResponse.json({
      zones: (zones ?? []).map((zone) => ({
        ...zone,
        defects_count: defectCounts.get(zone.id) ?? 0,
        members_count: memberCounts.get(zone.id) ?? 0,
      })),
    });
  } catch {
    console.error("List zones API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`zones-create:${ip}`, 20, 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid zone payload." }, { status: 400 });
  }

  const auth = await requireManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("campus_zones")
      .insert({
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        zone_area_factor: parsed.data.zone_area_factor ?? 1,
      })
      .select("id, name, description, zone_area_factor")
      .single();

    if (error) {
      // Zone names are UNIQUE — a duplicate is a plain 409, not a 500.
      if (/duplicate key|unique constraint/i.test(error.message ?? "")) {
        return NextResponse.json(
          { error: "A zone with that name already exists." },
          { status: 409 }
        );
      }
      console.error("Create zone: failed to insert.");
      return NextResponse.json({ error: "Could not create the zone." }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      zone: { ...data, defects_count: 0, members_count: 0 },
    });
  } catch {
    console.error("Create zone API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
