"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { NewsImage } from "@/components/media/news-image";
import styles from "@/components/media/news.module.css";
import { DEFAULT_TIMEZONE } from "@/lib/shared/date-time";

type NewsHeroArticle = {
  title: string;
  slug: string;
  excerpt: string | null;
  publishedAt: Date | null;
  coverObjectKey: string | null;
  category: { slug: string; name: string };
};

type LatestNewsHeroSlideshowProps = {
  articles: NewsHeroArticle[];
};

function formatPublicationDate(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: DEFAULT_TIMEZONE,
  }).format(date);
}

export function LatestNewsHeroSlideshow({
  articles,
}: LatestNewsHeroSlideshowProps) {
  const slides = articles.slice(0, 5);
  const slideCount = slides.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean | null>(
    null,
  );
  const pointerStartX = useRef<number | null>(null);
  const mastheadContentRef = useRef<HTMLDivElement>(null);
  const currentIndex = slideCount > 0 ? activeIndex % slideCount : 0;
  const activeArticle = slides[currentIndex];

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);
    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    const masthead = mastheadContentRef.current?.parentElement;
    if (!masthead) return;

    const onMouseEnter = () => setIsHovered(true);
    const onMouseLeave = () => setIsHovered(false);
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      if (event.target instanceof Element && event.target.closest("a, button")) return;
      pointerStartX.current = event.clientX;
    };
    const onPointerUp = (event: PointerEvent) => {
      const startX = pointerStartX.current;
      pointerStartX.current = null;
      if (startX === null || slideCount < 2) return;

      const distance = event.clientX - startX;
      if (Math.abs(distance) < 48) return;
      const direction = distance < 0 ? 1 : -1;
      setActiveIndex((index) => (index + direction + slideCount) % slideCount);
    };
    const onPointerCancel = () => {
      pointerStartX.current = null;
    };

    masthead.addEventListener("mouseenter", onMouseEnter);
    masthead.addEventListener("mouseleave", onMouseLeave);
    masthead.addEventListener("pointerdown", onPointerDown);
    masthead.addEventListener("pointerup", onPointerUp);
    masthead.addEventListener("pointercancel", onPointerCancel);
    return () => {
      masthead.removeEventListener("mouseenter", onMouseEnter);
      masthead.removeEventListener("mouseleave", onMouseLeave);
      masthead.removeEventListener("pointerdown", onPointerDown);
      masthead.removeEventListener("pointerup", onPointerUp);
      masthead.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [slideCount]);

  useEffect(() => {
    if (
      slideCount < 2 ||
      isHovered ||
      hasFocus ||
      prefersReducedMotion !== false
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % slideCount);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [
    currentIndex,
    hasFocus,
    isHovered,
    prefersReducedMotion,
    slideCount,
  ]);

  if (!activeArticle) {
    return (
      <div className={styles.newsMastheadInner}>
        <p className={styles.newsEyebrow}>Stories &amp; updates</p>
        <h1>Zamzameena News</h1>
        <p className={styles.newsIntro}>
          Company news, activities, and perspectives from across our ecosystem.
        </p>
      </div>
    );
  }

  function showSlide(index: number) {
    if (slideCount < 2) return;
    setActiveIndex((index + slideCount) % slideCount);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (slideCount < 2 || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      showSlide(currentIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showSlide(currentIndex + 1);
    }
  }

  function handleBlurCapture(event: React.FocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
      setHasFocus(false);
    }
  }

  return (
    <>
      <div aria-hidden="true" className={styles.newsMastheadMedia}>
        {activeArticle.coverObjectKey && (
          <NewsImage
            alt=""
            className={styles.newsMastheadImage}
            fallbackClassName={styles.newsMastheadImageFallback}
            height={900}
            key={activeArticle.slug}
            preload={currentIndex === 0}
            sizes="100vw"
            src={`/api/public/media/image?slug=${encodeURIComponent(activeArticle.slug)}`}
            width={1600}
          />
        )}
      </div>
      <div aria-hidden="true" className={styles.newsMastheadOverlay} />

      <div
        aria-label="Latest news"
        aria-roledescription="carousel"
        className={styles.newsMastheadInner}
        onBlurCapture={handleBlurCapture}
        onFocusCapture={() => setHasFocus(true)}
        onKeyDown={handleKeyDown}
        ref={mastheadContentRef}
        role="region"
      >
        <div className={styles.newsMastheadText}>
          <div className={styles.newsMastheadMeta}>
            <p className={styles.newsEyebrow}>{activeArticle.category.name}</p>
            {activeArticle.publishedAt && (
              <time
                className={styles.newsMastheadDate}
                dateTime={activeArticle.publishedAt.toISOString()}
              >
                {formatPublicationDate(activeArticle.publishedAt)}
              </time>
            )}
          </div>
          <h1>{activeArticle.title}</h1>
          {activeArticle.excerpt?.trim() && (
            <p className={styles.newsIntro}>{activeArticle.excerpt.trim()}</p>
          )}
          <Link
            className={styles.newsMastheadReadMore}
            href={`/media/zamzameena-news/${encodeURIComponent(activeArticle.slug)}`}
          >
            Read More <span aria-hidden="true">→</span>
          </Link>
        </div>

        {slideCount > 1 && (
          <div
            aria-label="Slideshow controls"
            className={styles.newsMastheadControls}
            role="group"
          >
            <div className={styles.heroIndicators}>
              {slides.map((slide, index) => (
                <button
                  aria-current={index === currentIndex ? "true" : undefined}
                  aria-label={`Show slide ${index + 1}: ${slide.title}`}
                  className={styles.heroIndicator}
                  key={slide.slug}
                  onClick={() => showSlide(index)}
                  type="button"
                />
              ))}
            </div>
            <div className={styles.heroNavigation}>
              <button
                aria-label="Previous news article"
                className={styles.heroNavButton}
                onClick={() => showSlide(currentIndex - 1)}
                type="button"
              >
                <span aria-hidden="true">←</span>
              </button>
              <button
                aria-label="Next news article"
                className={styles.heroNavButton}
                onClick={() => showSlide(currentIndex + 1)}
                type="button"
              >
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
