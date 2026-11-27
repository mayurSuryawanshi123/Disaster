import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

  const routes = [
    "/public",
    "/public/map",
    "/public/risk",
    "/public/shelters",
    "/public/alerts",
    "/public/safety",
    "/public/sos",
  ];

  const now = new Date();
  return routes.map((route) => ({
    url: `${siteUrl}${route}`,
    lastModified: now,
    changeFrequency: "hourly",
    priority: route === "/public" ? 1 : 0.8,
  }));
}
