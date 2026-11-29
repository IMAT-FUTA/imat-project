import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://imat-futa.vercel.app").replace(/\/$/, "");

  return {
    rules: {
      userAgent: "*",
      // /portal and /portal/analytics are public (proxy carve-out), so
      // they are allowed explicitly. Other /portal sub-routes stay
      // login-gated and disallowed.
      allow: ["/", "/portal", "/portal/analytics"],
      disallow: [
        "/dashboard",
        "/api/",
        "/auth",
        "/login",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
