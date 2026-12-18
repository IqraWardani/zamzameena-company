import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleShare } from "@/components/media/article-share";
import { NewsArticleCard } from "@/components/media/news-article-card";
import { NewsImage } from "@/components/media/news-image";
import {
  getMediaContentDescription,
  MediaRichContent,
} from "@/components/media/media-rich-content";
import { getKeyVisualImageMetadata } from "@/lib/key-visual/validation";
import styles from "@/components/media/news.module.css";
import { readMediaImageObject } from "@/lib/media/storage";
import { MAX_MEDIA_IMAGE_BYTES } from "@/lib/media/validation";
import { selectPublicMediaGalleryImages } from "@/lib/media/rich-content";
import {
  getPublishedMediaBySlug,
  listPublishedMedia,
} from "@/lib/media/queries";
import { DEFAULT_TIMEZONE } from "@/lib/shared/date-time";

const SITE_ORIGIN = "https://zamzameena.com";
const NEWS_PATH = "/media/zamzameena-news";
const getCachedPublishedArticle = cache(getPublishedMediaBySlug);
type PublishedArticle = NonNullable<
  Awaited<ReturnType<typeof getPublishedMediaBySlug>>
>;

function articleCanonicalUrl(slug: string): string {
  return new URL(
    `${NEWS_PATH}/${encodeURIComponent(slug)}`,
    SITE_ORIGIN,
  ).toString();
}

type NewsArticlePageProps = {
  params: Promise<{ slug: string }>;
};

function articleDescription(excerpt: string | null, content: string): string {
  const description = excerpt?.trim() || content;
  return description.slice(0, 180) || "News and activities from Zamzameena.";
}

async function articleSocialImage(article: PublishedArticle) {
  const imageUrl = article.coverObjectKey
    ? new URL(
        `/api/public/media/image?slug=${encodeURIComponent(article.slug)}`,
        SITE_ORIGIN,
      ).toString()
    : new URL("/images/figma/home-hero.webp", SITE_ORIGIN).toString();

  if (!article.coverObjectKey) {
    return {
      url: imageUrl,
      width: 2000,
      height: 1497,
      type: "image/webp",
      alt: article.title,
    };
  }

  if (!article.coverContentType || article.coverByteSize === null) {
    throw new Error("Published media cover metadata is incomplete.");
  }

  const bytes = await readMediaImageObject(
    article.coverObjectKey,
    MAX_MEDIA_IMAGE_BYTES,
  );
  if (bytes.byteLength !== Number(article.coverByteSize)) {
    throw new Error("Published media cover size does not match its metadata.");
  }

  const imageMetadata = getKeyVisualImageMetadata(bytes);
  if (!imageMetadata || imageMetadata.contentType !== article.coverContentType) {
    throw new Error("Published media cover format could not be verified.");
  }

  return {
    url: imageUrl,
    width: imageMetadata.width,
    height: imageMetadata.height,
    type: imageMetadata.contentType,
    alt: article.title,
  };
}

function formatPublicationDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: DEFAULT_TIMEZONE,
  }).format(date);
}

export async function generateMetadata({
  params,
}: NewsArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const article = await getCachedPublishedArticle(slug);
  if (!article) {
    return {
      title: "Zamzameena News",
      robots: { index: false, follow: false },
    };
  }

  const canonicalUrl = articleCanonicalUrl(article.slug);
  const description = articleDescription(
    article.excerpt,
    getMediaContentDescription(article.content),
  );
  const image = await articleSocialImage(article);

  return {
    title: { absolute: `${article.title} | Zamzameena News` },
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      type: "article",
      url: canonicalUrl,
      siteName: "Zamzameena News",
      title: article.title,
      description,
      ...(article.publishedAt
        ? { publishedTime: article.publishedAt.toISOString() }
        : {}),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description,
      images: [image],
    },
  };
}

export default async function ZamzameenaNewsArticlePage({
  params,
}: NewsArticlePageProps) {
  const { slug } = await params;
  const article = await getCachedPublishedArticle(slug);
  if (!article) notFound();

  const relatedArticles = await listPublishedMedia({
    categorySlug: article.category.slug,
    excludeSlug: article.slug,
    limit: 3,
    page: 1,
  });
  const publicGalleryImages = selectPublicMediaGalleryImages(
    article.content,
    article.galleryImages,
  );
  return (
    <main className={styles.detailPage} id="main-content">
      <article className={styles.detailInner}>
        <nav aria-label="Breadcrumb" className={styles.breadcrumbs}>
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <Link href={NEWS_PATH}>Zamzameena News</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">{article.title}</span>
        </nav>

        <header className={styles.detailHeader}>
          <div className={styles.detailMeta}>
            {article.category.name && <span>{article.category.name}</span>}
            {article.publishedAt && (
              <time dateTime={article.publishedAt.toISOString()}>
                {formatPublicationDate(article.publishedAt)}
              </time>
            )}
          </div>
          <h1>{article.title}</h1>
        </header>

        <ArticleShare
          articleTitle={article.title}
          articleUrl={articleCanonicalUrl(article.slug)}
        />

        <div className={styles.detailCover}>
          {article.coverObjectKey ? (
            <NewsImage
              alt={article.title}
              className={styles.detailImage}
              fallbackClassName={styles.imageFallback}
              height={1100}
              preload
              sizes="(max-width: 900px) 100vw, 900px"
              src={`/api/public/media/image?slug=${encodeURIComponent(article.slug)}`}
              width={1800}
            />
          ) : (
            <div className={styles.imageFallback} role="img" aria-label="No article cover image">
              <span className={styles.fallbackBrand}>ZAMZAMEENA</span>
              <strong>News</strong>
            </div>
          )}
        </div>

        <div className={styles.articleContent}>
          <MediaRichContent
            content={article.content}
            galleryImages={article.galleryImages.map((image) => ({
              id: image.id,
              caption: image.caption,
            }))}
            slug={article.slug}
          />
        </div>

        {publicGalleryImages.length > 0 && (
          <section aria-label="Article gallery" className={styles.articleGallery}>
            {publicGalleryImages.map((image) => (
              <figure className={styles.galleryItem} key={image.id}>
                <div className={styles.galleryImageFrame}>
                  <NewsImage
                    alt={image.caption?.trim() || "Article gallery image"}
                    className={styles.galleryImage}
                    fallbackClassName={styles.imageFallback}
                    height={720}
                    sizes="(max-width: 640px) 100vw, 50vw"
                    src={`/api/public/media/image?slug=${encodeURIComponent(article.slug)}&galleryId=${encodeURIComponent(image.id)}`}
                    width={960}
                  />
                </div>
                {image.caption?.trim() && (
                  <figcaption className={styles.galleryCaption}>
                    {image.caption.trim()}
                  </figcaption>
                )}
              </figure>
            ))}
          </section>
        )}

        <Link className={styles.textLink} href={NEWS_PATH}>
          <span aria-hidden="true">←</span> Back to Zamzameena News
        </Link>

        {relatedArticles.length > 0 && (
          <section aria-labelledby="related-news-heading" className={styles.relatedSection}>
            <h2 id="related-news-heading">More stories</h2>
            <div className={styles.articleGrid}>
              {relatedArticles.map((relatedArticle) => (
                <NewsArticleCard
                  article={relatedArticle}
                  key={relatedArticle.slug}
                />
              ))}
            </div>
          </section>
        )}
      </article>
    </main>
  );
}
