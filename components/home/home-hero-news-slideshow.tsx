"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { LatestNewsHeroSlideshow } from "@/components/media/news-hero-slideshow";
import type { NewsHeroArticle } from "@/components/media/news-hero-slideshow";
import styles from "./home-hero-news-slideshow.module.css";

type HomeHeroNewsSlideshowProps = {
  children: ReactNode;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseArticles(value: unknown): NewsHeroArticle[] {
  if (!isRecord(value) || !Array.isArray(value.articles)) {
    throw new Error("The latest news response has an invalid shape.");
  }

  return value.articles.map((item): NewsHeroArticle => {
    if (
      !isRecord(item) ||
      typeof item.title !== "string" ||
      typeof item.slug !== "string" ||
      !(typeof item.excerpt === "string" || item.excerpt === null) ||
      !(typeof item.coverObjectKey === "string" || item.coverObjectKey === null) ||
      !(typeof item.publishedAt === "string" || item.publishedAt === null) ||
      !isRecord(item.category) ||
      typeof item.category.slug !== "string" ||
      typeof item.category.name !== "string"
    ) {
      throw new Error("The latest news response contains an invalid article.");
    }

    const publishedAt = item.publishedAt
      ? new Date(item.publishedAt)
      : null;
    if (publishedAt && Number.isNaN(publishedAt.getTime())) {
      throw new Error("The latest news response contains an invalid date.");
    }

    return {
      title: item.title,
      slug: item.slug,
      excerpt: item.excerpt,
      publishedAt,
      coverObjectKey: item.coverObjectKey,
      category: {
        slug: item.category.slug,
        name: item.category.name,
      },
    };
  });
}

export function HomeHeroNewsSlideshow({
  children,
}: HomeHeroNewsSlideshowProps) {
  const [articles, setArticles] = useState<NewsHeroArticle[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadLatestArticles() {
      try {
        const response = await fetch("/api/public/media/latest", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Latest news request failed with status ${response.status}.`);
        }
        setArticles(parseArticles(await response.json()));
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Could not load the latest public news for the homepage.", error);
        setArticles([]);
      }
    }

    void loadLatestArticles();
    return () => controller.abort();
  }, []);

  return (
    <div className={styles.carousel}>
      <LatestNewsHeroSlideshow
        articles={articles ?? []}
        autoplayIntervalMs={5_000}
        crossfade
        introLabel="Zamzameena Ainsa Synergy"
        introSlide={children}
        pauseWhenHidden
        showAllArticles
      />
    </div>
  );
}
