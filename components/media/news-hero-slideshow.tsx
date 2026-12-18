"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { NewsImage } from "@/components/media/news-image";
import styles from "@/components/media/news.module.css";
import { DEFAULT_TIMEZONE } from "@/lib/shared/date-time";

export type NewsHeroArticle = {
  title: string;
  slug: string;
  excerpt: string | null;
  publishedAt: Date | null;
  coverObjectKey: string | null;
  category: { slug: string; name: string };
};

type LatestNewsHeroSlideshowProps = {
  articles: NewsHeroArticle[];
  autoplayIntervalMs?: number;
  crossfade?: boolean;
  pauseOnInteraction?: boolean;
  pauseWhenHidden?: boolean;
  showArrowNavigation?: boolean;
  introSlide?: ReactNode;
  introLabel?: string;
  showAllArticles?: boolean;
};

type HomepageSlideshowSlide =
  | { kind: "intro"; key: string; content: ReactNode }
  | { kind: "article"; key: string; article: NewsHeroArticle };

function formatPublicationDate(date: Date | null): string | null {
  if (!date) return null;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: DEFAULT_TIMEZONE,
  }).format(date);
}

export function LatestNewsHeroSlideshow({
  articles,
  autoplayIntervalMs = 6_000,
  crossfade = false,
  pauseOnInteraction = true,
  pauseWhenHidden = false,
  showArrowNavigation = true,
  introSlide,
  introLabel = "Home",
  showAllArticles = false,
}: LatestNewsHeroSlideshowProps) {
  const articleSlides = showAllArticles ? articles : articles.slice(0, 5);
  const hasIntroSlide = introSlide !== undefined;
  const homeSlides: HomepageSlideshowSlide[] =
    introSlide === undefined
      ? []
      : [
          { kind: "intro", key: "home-hero", content: introSlide },
          ...articleSlides.map((article) => ({
            kind: "article" as const,
            key: article.slug,
            article,
          })),
        ];
  const slideCount = hasIntroSlide ? homeSlides.length : articleSlides.length;
  const canAdvanceIntro = hasIntroSlide && slideCount > 1;
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoplayResetVersion, setAutoplayResetVersion] = useState(0);
  const [initialIntroElapsed, setInitialIntroElapsed] = useState(false);
  const [initialIntroComplete, setInitialIntroComplete] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean | null>(
    null,
  );
  const [isDocumentVisible, setIsDocumentVisible] = useState(true);
  const pointerStartX = useRef<number | null>(null);
  const mastheadContentRef = useRef<HTMLDivElement>(null);
  const currentIndex = slideCount > 0 ? activeIndex % slideCount : 0;
  const activeHomeSlide = hasIntroSlide ? homeSlides[currentIndex] : undefined;
  const activeArticle = hasIntroSlide
    ? activeHomeSlide?.kind === "article"
      ? activeHomeSlide.article
      : undefined
    : articleSlides[currentIndex];
  const interactionTargetIndex = hasIntroSlide ? currentIndex : 0;
  const shouldPauseForInteraction =
    !hasIntroSlide && pauseOnInteraction && (isHovered || hasFocus);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setPrefersReducedMotion(mediaQuery.matches);
    updatePreference();
    mediaQuery.addEventListener("change", updatePreference);
    return () => mediaQuery.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (!pauseWhenHidden) return;
    const updateVisibility = () => setIsDocumentVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, [pauseWhenHidden]);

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
  }, [interactionTargetIndex, slideCount]);

  useEffect(() => {
    if (
      !canAdvanceIntro ||
      initialIntroElapsed ||
      initialIntroComplete ||
      shouldPauseForInteraction ||
      (pauseWhenHidden && !isDocumentVisible) ||
      prefersReducedMotion !== false
    ) {
      return;
    }

    const timer = window.setTimeout(
      () => setInitialIntroElapsed(true),
      autoplayIntervalMs,
    );
    return () => window.clearTimeout(timer);
  }, [
    autoplayIntervalMs,
    autoplayResetVersion,
    canAdvanceIntro,
    initialIntroComplete,
    initialIntroElapsed,
    isDocumentVisible,
    pauseWhenHidden,
    prefersReducedMotion,
    shouldPauseForInteraction,
  ]);

  useEffect(() => {
    if (
      !hasIntroSlide ||
      !initialIntroElapsed ||
      initialIntroComplete ||
      slideCount < 2 ||
      currentIndex !== 0
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setActiveIndex(1);
      setInitialIntroComplete(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    currentIndex,
    hasIntroSlide,
    initialIntroComplete,
    initialIntroElapsed,
    slideCount,
  ]);

  useEffect(() => {
    if (
      slideCount < 2 ||
      (hasIntroSlide && !initialIntroComplete) ||
      shouldPauseForInteraction ||
      (pauseWhenHidden && !isDocumentVisible) ||
      prefersReducedMotion !== false
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      setActiveIndex((index) => (index + 1) % slideCount);
    }, autoplayIntervalMs);
    return () => window.clearTimeout(timer);
  }, [
    autoplayIntervalMs,
    autoplayResetVersion,
    currentIndex,
    hasIntroSlide,
    initialIntroComplete,
    isDocumentVisible,
    pauseWhenHidden,
    prefersReducedMotion,
    shouldPauseForInteraction,
    slideCount,
  ]);

  function renderControls() {
    if (slideCount < 2) return null;

    const controlsClassName = [
      styles.newsMastheadControls,
      hasIntroSlide ? styles.homeSlideshowControls : "",
      !hasIntroSlide && !showArrowNavigation
        ? styles.newsMastheadControlsDotsOnly
        : "",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div
        aria-label="Slideshow controls"
        className={controlsClassName}
        onKeyDown={hasIntroSlide ? handleKeyDown : undefined}
        role="group"
      >
        <div className={styles.heroIndicators}>
          {Array.from({ length: slideCount }, (_, index) => {
            const homeSlide = hasIntroSlide ? homeSlides[index] : undefined;
            const title =
              homeSlide?.kind === "intro"
                ? introLabel
                : homeSlide?.kind === "article"
                  ? homeSlide.article.title
                  : articleSlides[index]?.title ?? "";
            return (
              <button
                aria-current={index === currentIndex ? "true" : undefined}
                aria-label={`Show slide ${index + 1}: ${title}`}
                className={styles.heroIndicator}
                key={`${index}-${title}`}
                onClick={() => showSlide(index)}
                type="button"
              />
            );
          })}
        </div>
        {!hasIntroSlide && showArrowNavigation && (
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
        )}
      </div>
    );
  }

  function renderArticle(article: NewsHeroArticle, homeSlide = false) {
    return (
      <>
        <div aria-hidden="true" className={styles.newsMastheadMedia}>
          {article.coverObjectKey && (
            <NewsImage
              alt=""
              className={`${styles.newsMastheadImage} ${crossfade ? styles.newsMastheadImageFade : ""}`}
              fallbackClassName={styles.newsMastheadImageFallback}
              height={900}
              key={article.slug}
              preload={currentIndex === Number(hasIntroSlide)}
              sizes="100vw"
              src={`/api/public/media/image?slug=${encodeURIComponent(article.slug)}`}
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
          <div
            className={`${styles.newsMastheadText} ${crossfade ? styles.newsMastheadTextFade : ""}`}
            key={article.slug}
          >
            <div className={styles.newsMastheadMeta}>
              <p className={styles.newsEyebrow}>{article.category.name}</p>
              {article.publishedAt && (
                <time
                  className={styles.newsMastheadDate}
                  dateTime={article.publishedAt.toISOString()}
                >
                  {formatPublicationDate(article.publishedAt)}
                </time>
              )}
            </div>
            <h1>{article.title}</h1>
            {article.excerpt?.trim() && (
              <p className={styles.newsIntro}>{article.excerpt.trim()}</p>
            )}
            <Link
              className={styles.newsMastheadReadMore}
              href={`/media/zamzameena-news/${encodeURIComponent(article.slug)}`}
            >
              {homeSlide ? "Baca Selengkapnya" : "Read More"}{" "}
              <span aria-hidden="true">→</span>
            </Link>
          </div>
          {!homeSlide && showArrowNavigation && renderControls()}
        </div>
        {!homeSlide && !showArrowNavigation && renderControls()}
      </>
    );
  }

  if (hasIntroSlide) {
    return (
      <>
        {homeSlides.map((slide, index) => {
          const isActive = index === currentIndex;
          const inactiveClass = isActive ? "" : ` ${styles.homeSlideInactive}`;
          const slideLabel =
            slide.kind === "intro" ? introLabel : slide.article.title;

          if (slide.kind === "intro") {
            return (
              <div
                aria-hidden={!isActive}
                className={`${styles.homeHeroSlide}${inactiveClass}`}
                inert={!isActive}
                key={slide.key}
                onBlurCapture={handleBlurCapture}
                onFocusCapture={() => setHasFocus(true)}
                onKeyDown={handleKeyDown}
                onMouseEnter={() => setIsHovered(true)}
                onMouseLeave={() => setIsHovered(false)}
                role="group"
                aria-label={`${slideLabel}, slide ${index + 1} of ${slideCount}`}
                aria-roledescription="slide"
              >
                {slide.content}
              </div>
            );
          }

          return (
            <div
              aria-hidden={!isActive}
              className={`${styles.newsMasthead} ${styles.homeNewsMasthead} ${styles.homeNewsSlide}${inactiveClass}`}
              data-home-news-slide=""
              inert={!isActive}
              key={slide.key}
              onBlurCapture={handleBlurCapture}
              onFocusCapture={() => setHasFocus(true)}
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              role="group"
              aria-label={`${slideLabel}, slide ${index + 1} of ${slideCount}`}
              aria-roledescription="slide"
            >
              {isActive ? renderArticle(slide.article, true) : null}
            </div>
          );
        })}
        {renderControls()}
      </>
    );
  }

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
    const nextIndex = (index + slideCount) % slideCount;
    if (hasIntroSlide) {
      setAutoplayResetVersion((version) => version + 1);
      if (nextIndex !== 0) setInitialIntroComplete(true);
    }
    setActiveIndex(nextIndex);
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

  return renderArticle(activeArticle);
}
