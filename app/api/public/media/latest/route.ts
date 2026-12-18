import { listLatestPublishedMedia } from "@/lib/media/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const articles = await listLatestPublishedMedia({ limit: null });

  return Response.json(
    {
      articles: articles.map((article) => ({
        ...article,
        publishedAt: article.publishedAt?.toISOString() ?? null,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
