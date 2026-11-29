import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://imat-futa.vercel.app").replace(/\/$/, "");

  return {
    rules: {
      userAgent: "*",
      // /portal/analytics is public (proxy carve-out), so it is allowed
      // explicitly — the longest-match rule wins over the /portal disallow
      // below. The /portal landing itself stays login-gated and disallowed.
      allow: ["/", "/portal/analytics"],
      disallow: [
        "/dashboard",
        "/portal",
        "/api/",
        "/auth",
        "/login",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
