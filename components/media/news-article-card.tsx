import Link from "next/link";
import { DEFAULT_TIMEZONE } from "@/lib/shared/date-time";
import { NewsImage } from "@/components/media/news-image";
import type { PublicMediaListItem } from "@/lib/media/queries";
import styles from "@/components/media/news.module.css";

type NewsArticleCardProps = {
  article: Pick<
    PublicMediaListItem,
    "title" | "slug" | "excerpt" | "publishedAt" | "coverObjectKey" | "category"
  >;
  variant?: "standard" | "featured" | "compact";
};

function formatPublicationDate(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: DEFAULT_TIMEZONE,
  }).format(date);
}

export function NewsArticleCard({
  article,
  variant = "standard",
}: NewsArticleCardProps) {
  const articleHref = `/media/zamzameena-news/${encodeURIComponent(article.slug)}`;
  const dateLabel = formatPublicationDate(article.publishedAt);
  const className =
    variant === "featured"
      ? `${styles.articleCard} ${styles.featuredCard}`
      : variant === "compact"
        ? `${styles.articleCard} ${styles.compactCard}`
        : styles.articleCard;
  const imageSizes =
    variant === "featured"
      ? "(max-width: 760px) 100vw, 52vw"
      : variant === "compact"
        ? "(max-width: 700px) 100vw, 30vw"
        : "(max-width: 640px) 100vw, (max-width: 980px) 50vw, 30vw";

  return (
    <article className={className}>
      <Link
        aria-label={`Read article: ${article.title}`}
        className={styles.articleCardLink}
        href={articleHref}
      >
        <div className={styles.articleCardImage}>
          {article.coverObjectKey ? (
            <NewsImage
              alt={article.title}
              className={styles.articleImage}
              fallbackClassName={styles.imageFallback}
              height={720}
              sizes={imageSizes}
              src={`/api/public/media/image?slug=${encodeURIComponent(article.slug)}`}
              width={1080}
            />
          ) : (
            <div className={styles.imageFallback} role="img" aria-label="No article cover image">
              <span className={styles.fallbackBrand}>ZAMZAMEENA</span>
              <strong>News</strong>
            </div>
          )}
        </div>
        <div className={styles.articleCardBody}>
          <div className={styles.articleMeta}>
            {article.category?.name && <span>{article.category.name}</span>}
            {dateLabel && article.publishedAt && (
              <time dateTime={article.publishedAt.toISOString()}>{dateLabel}</time>
            )}
          </div>
          <h2 className={styles.articleCardTitle}>{article.title}</h2>
          {article.excerpt?.trim() && (
            <p className={styles.articleCardExcerpt}>{article.excerpt.trim()}</p>
          )}
          <span className={styles.readArticle}>Read story <span aria-hidden="true">→</span></span>
        </div>
      </Link>
    </article>
  );
}
