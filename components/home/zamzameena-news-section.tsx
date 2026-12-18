import Link from "next/link";
import { connection } from "next/server";
import { NewsArticleCard } from "@/components/media/news-article-card";
import styles from "@/components/media/news.module.css";
import { listPublishedMedia } from "@/lib/media/queries";

const NEWS_HREF = "/media/zamzameena-news";

export async function ZamzameenaNewsSection() {
  await connection();
  const articles = await listPublishedMedia({ page: 1, limit: 3 });

  return (
    <section aria-labelledby="home-news-title" className={styles.homeNewsSection}>
      <div className={styles.homeNewsInner}>
        <header className={styles.homeNewsHeading}>
          <div>
            <p className={styles.sectionEyebrow}>Stories & updates</p>
            <h2 id="home-news-title">Zamzameena News</h2>
            <p>Company news, activities, and perspectives from across our ecosystem.</p>
          </div>
          <Link className={styles.textLink} href={NEWS_HREF}>
            Explore all news <span aria-hidden="true">→</span>
          </Link>
        </header>

        {articles.length > 0 ? (
          <div className={styles.articleGrid}>
            {articles.map((article) => (
              <NewsArticleCard
                article={article}
                key={article.slug}
                variant="compact"
              />
            ))}
          </div>
        ) : (
          <p className={styles.homeNewsEmpty}>
            New stories will appear here as they are published.
          </p>
        )}
      </div>
    </section>
  );
}
