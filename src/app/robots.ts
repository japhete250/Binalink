import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://binalink-qt33.vercel.app";

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/dashboard", "/groups/", "/invite/", "/profile"],
    },
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
  };
}
