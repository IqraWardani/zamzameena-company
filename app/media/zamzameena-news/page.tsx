import type { Metadata } from "next";
import Link from "next/link";
import { NewsArticleCard } from "@/components/media/news-article-card";
import { LatestNewsHeroSlideshow } from "@/components/media/news-hero-slideshow";
import styles from "@/components/media/news.module.css";
import {
  countPublishedMedia,
  listActiveMediaCategories,
  listLatestPublishedMedia,
  listPublishedMedia,
} from "@/lib/media/queries";

const NEWS_PATH = "/media/zamzameena-news";
const SITE_ORIGIN = "https://zamzameena.com";
const PAGE_SIZE = 9;
const DESCRIPTION =
  "Company news, activities, and perspectives from across the Zamzameena ecosystem.";

export const metadata: Metadata = {
  title: { absolute: "Zamzameena News" },
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_ORIGIN}${NEWS_PATH}` },
  openGraph: {
    type: "website",
    url: `${SITE_ORIGIN}${NEWS_PATH}`,
    siteName: "Zamzameena News",
    title: "Zamzameena News",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title: "Zamzameena News",
    description: DESCRIPTION,
  },
};

type NewsPageProps = {
  searchParams: Promise<{ category?: string; page?: string }>;
};

function parsePageNumber(value?: string): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
}

function pageHref(page: number, categorySlug?: string): string {
  const params = new URLSearchParams();
  if (categorySlug) params.set("category", categorySlug);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${NEWS_PATH}?${query}` : NEWS_PATH;
}

export default async function ZamzameenaNewsPage({ searchParams }: NewsPageProps) {
  const [query, categories] = await Promise.all([
    searchParams,
    listActiveMediaCategories(),
  ]);
  const selectedCategory = categories.find((item) => item.slug === query.category);
  const categorySlug = selectedCategory?.slug;
  const now = new Date();
  const heroArticles = await listLatestPublishedMedia({ categorySlug, now });
  const totalArticles = await countPublishedMedia({
    categorySlug,
    now,
  });
  const totalPages = Math.max(1, Math.ceil(totalArticles / PAGE_SIZE));
  const page = Math.min(parsePageNumber(query.page), totalPages);
  const articles = await listPublishedMedia({
    categorySlug,
    limit: PAGE_SIZE,
    page,
    now,
  });

  const firstVisiblePage = Math.max(1, page - 2);
  const lastVisiblePage = Math.min(totalPages, page + 2);

  return (
    <main className={styles.newsPage} id="main-content">
      <header className={styles.newsMasthead}>
        <LatestNewsHeroSlideshow
          articles={heroArticles}
          autoplayIntervalMs={3_000}
          pauseOnInteraction={false}
          showArrowNavigation={false}
        />
      </header>

      <div className={styles.newsContent}>
        <nav aria-label="Filter news by category" className={styles.categoryFilters}>
          <Link
            aria-current={!categorySlug ? "page" : undefined}
            href={NEWS_PATH}
          >
            All stories
          </Link>
          {categories.map((category) => (
            <Link
              aria-current={categorySlug === category.slug ? "page" : undefined}
              href={pageHref(1, category.slug)}
              key={category.id}
            >
              {category.name}
            </Link>
          ))}
        </nav>

        {articles.length > 0 ? (
          <section aria-label="Published news articles" className={styles.articleGrid}>
            {articles.map((article) => (
              <NewsArticleCard article={article} key={article.slug} />
            ))}
          </section>
        ) : heroArticles.length === 0 ? (
          <section aria-live="polite" className={styles.emptyState}>
            <h2>{selectedCategory ? "No stories in this category yet" : "No stories yet"}</h2>
            <p>
              {selectedCategory
                ? `There are no published stories in ${selectedCategory.name} yet.`
                : "New Zamzameena stories will appear here as they are published."}
            </p>
            {selectedCategory && (
              <Link className={styles.textLink} href={NEWS_PATH}>
                View all stories <span aria-hidden="true">→</span>
              </Link>
            )}
          </section>
        ) : null}

        {totalPages > 1 && (
          <nav aria-label="News pagination" className={styles.pagination}>
            {page > 1 && (
              <Link href={pageHref(page - 1, categorySlug)} rel="prev">
                Previous
              </Link>
            )}
            {Array.from(
              { length: lastVisiblePage - firstVisiblePage + 1 },
              (_, index) => firstVisiblePage + index,
            ).map((pageNumber) => (
              <Link
                aria-current={pageNumber === page ? "page" : undefined}
                href={pageHref(pageNumber, categorySlug)}
                key={pageNumber}
              >
                {pageNumber}
              </Link>
            ))}
            {page < totalPages && (
              <Link href={pageHref(page + 1, categorySlug)} rel="next">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </main>
  );
}
