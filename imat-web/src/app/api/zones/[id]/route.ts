import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Rename / edit a zone, or delete it. Deleting is blocked while any
// defect or member still references the zone — renaming is always safe
// because defects link by id, not by name.
const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    zone_area_factor: z.number().min(0).max(100).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const paramsSchema = z.object({
  id: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

async function requireManager(request: NextRequest, key: string) {
  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`${key}:${ip}`, 20, 60 * 1000);
  if (!rateLimit.allowed) {
    return {
      error: "Too many requests. Please wait and try again.",
      status: 429 as const,
      retryAfter: rateLimit.retryAfterSeconds,
    };
  }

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

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const parsedParams = paramsSchema.safeParse({ id });
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid zone id." }, { status: 400 });
  }
  const zoneId = parsedParams.data.id;

  const auth = await requireManager(request, "zones-update");
  if ("error" in auth) {
    return NextResponse.json(
      { error: auth.error },
      {
        status: auth.status,
        ...(auth.status === 429 && auth.retryAfter
          ? { headers: { "Retry-After": String(auth.retryAfter) } }
          : {}),
      }
    );
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid zone payload." }, { status: 400 });
  }

  try {
    const admin = createSupabaseAdminClient();

    const { data: existing, error: existingError } = await admin
      .from("campus_zones")
      .select("id")
      .eq("id", zoneId)
      .single();

    if (existingError || !existing) {
      return NextResponse.json({ error: "Zone not found." }, { status: 404 });
    }

    const { data, error } = await admin
      .from("campus_zones")
      .update(parsed.data)
      .eq("id", zoneId)
      .select("id, name, description, zone_area_factor")
      .single();

    if (error) {
      if (/duplicate key|unique constraint/i.test(error.message ?? "")) {
        return NextResponse.json(
          { error: "A zone with that name already exists." },
          { status: 409 }
        );
      }
      console.error("Update zone: failed to update.");
      return NextResponse.json({ error: "Could not update the zone." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, zone: data });
  } catch {
    console.error("Update zone API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const parsedParams = paramsSchema.safeParse({ id });
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid zone id." }, { status: 400 });
  }
  const zoneId = parsedParams.data.id;

  const auth = await requireManager(request, "zones-delete");
  if ("error" in auth) {
    return NextResponse.json(
      { error: auth.error },
      {
        status: auth.status,
        ...(auth.status === 429 && auth.retryAfter
          ? { headers: { "Retry-After": String(auth.retryAfter) } }
          : {}),
      }
    );
  }

  try {
    const admin = createSupabaseAdminClient();

    const { data: existing, error: existingError } = await admin
      .from("campus_zones")
      .select("id, name")
      .eq("id", zoneId)
      .single();

    if (existingError || !existing) {
      return NextResponse.json({ error: "Zone not found." }, { status: 404 });
    }

    // A zone in use cannot be deleted: defects and members link to it
    // by id, and deleting would orphan them. Rename it instead, or move
    // the defects first.
    const [{ count: defectCount }, { count: memberCount }] = await Promise.all([
      admin
        .from("defects")
        .select("id", { count: "exact", head: true })
        .eq("campus_zone_id", zoneId),
      admin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("zone_id", zoneId),
    ]);

    const defects = defectCount ?? 0;
    const members = memberCount ?? 0;
    if (defects > 0 || members > 0) {
      const parts: string[] = [];
      if (defects > 0) parts.push(`${defects} defect${defects === 1 ? "" : "s"}`);
      if (members > 0) parts.push(`${members} member${members === 1 ? "" : "s"}`);
      return NextResponse.json(
        {
          error: `Cannot delete "${existing.name}": it is still linked to ${parts.join(" and ")}. Move those records to another zone first, or rename this zone instead.`,
        },
        { status: 409 }
      );
    }

    const { error } = await admin.from("campus_zones").delete().eq("id", zoneId);

    if (error) {
      console.error("Delete zone: failed to delete.");
      return NextResponse.json({ error: "Could not delete the zone." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    console.error("Delete zone API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
