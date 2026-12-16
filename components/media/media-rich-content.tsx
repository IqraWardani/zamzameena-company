import type { CSSProperties, ReactNode } from "react";
import { NewsImage } from "@/components/media/news-image";
import {
  getMediaDocumentText,
  getMediaImageRenderProps,
  mediaDocumentHasContent,
  normalizeSubmittedMediaContent,
  type MediaContentMark,
  type MediaContentNode,
} from "@/lib/media/rich-content";
import styles from "@/components/media/news.module.css";

type MediaRichContentProps = {
  content: string;
  slug: string;
  galleryImages: readonly {
    id: string;
    caption: string | null;
  }[];
};

function renderTextMarks(
  text: string,
  marks: MediaContentMark[] | undefined,
  key: string,
): ReactNode {
  return (marks ?? []).reduce<ReactNode>((child, mark, index) => {
    const markKey = `${key}-mark-${index}`;
    switch (mark.type) {
      case "bold":
        return <strong key={markKey}>{child}</strong>;
      case "italic":
        return <em key={markKey}>{child}</em>;
      case "strike":
        return <s key={markKey}>{child}</s>;
      case "underline":
        return <u key={markKey}>{child}</u>;
      case "code":
        return <code key={markKey}>{child}</code>;
      case "subscript":
        return <sub key={markKey}>{child}</sub>;
      case "superscript":
        return <sup key={markKey}>{child}</sup>;
      case "link": {
        const href = mark.attrs?.href;
        return href ? (
          <a href={href} key={markKey} rel="noreferrer noopener" target="_blank">
            {child}
          </a>
        ) : (
          child
        );
      }
      case "textStyle": {
        const style: CSSProperties = {};
        if (mark.attrs?.color) style.color = mark.attrs.color;
        if (mark.attrs?.backgroundColor) {
          style.backgroundColor = mark.attrs.backgroundColor;
        }
        return Object.keys(style).length ? (
          <span key={markKey} style={style}>
            {child}
          </span>
        ) : (
          child
        );
      }
      case "highlight":
        return (
          <mark
            key={markKey}
            style={
              mark.attrs?.color
                ? { backgroundColor: mark.attrs.color }
                : undefined
            }
          >
            {child}
          </mark>
        );
      default:
        return child;
    }
  }, text);
}

function renderNode(
  node: MediaContentNode,
  key: string,
  slug: string,
  galleryIds: ReadonlySet<string>,
  galleryCaptions: ReadonlyMap<string, string | null>,
): ReactNode {
  const children = (node.content ?? []).map((child, index) =>
    renderNode(child, `${key}-${index}`, slug, galleryIds, galleryCaptions),
  );
  const alignment = node.attrs?.textAlign;
  const style: CSSProperties | undefined =
    alignment === "center" ||
    alignment === "right" ||
    alignment === "justify" ||
    alignment === "left"
      ? { textAlign: alignment }
      : undefined;

  switch (node.type) {
    case "text":
      return renderTextMarks(node.text ?? "", node.marks, key);
    case "paragraph":
      return (
        <p key={key} style={style}>
          {children}
        </p>
      );
    case "heading": {
      const level = node.attrs?.level;
      if (level === 1) return <h2 key={key} style={style}>{children}</h2>;
      if (level === 2) return <h3 key={key} style={style}>{children}</h3>;
      return <h4 key={key} style={style}>{children}</h4>;
    }
    case "hardBreak":
      return <br key={key} />;
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return (
        <ol
          key={key}
          start={typeof node.attrs?.start === "number" ? node.attrs.start : undefined}
        >
          {children}
        </ol>
      );
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "codeBlock":
      return (
        <pre key={key}>
          <code>{children}</code>
        </pre>
      );
    case "horizontalRule":
      return <hr key={key} />;
    case "table":
      return (
        <div className={styles.articleTableWrap} key={key}>
          <table>
            <tbody>{children}</tbody>
          </table>
        </div>
      );
    case "tableRow":
      return <tr key={key}>{children}</tr>;
    case "tableCell":
      return <td key={key}>{children}</td>;
    case "tableHeader":
      return <th key={key} scope="col">{children}</th>;
    case "galleryImage": {
      const galleryId = node.attrs?.galleryId;
      if (typeof galleryId !== "string" || !galleryIds.has(galleryId)) return null;
      const image = getMediaImageRenderProps(
        node.attrs,
        galleryCaptions.get(galleryId),
      );
      const { presentation } = image;
      return (
        <figure
          className={styles.articleInlineImageFrame}
          key={key}
          style={{
            alignItems:
              presentation.alignment === "left"
                ? "flex-start"
                : presentation.alignment === "right"
                  ? "flex-end"
                  : "center",
          }}
        >
          <div
            className={styles.articleInlineImageContent}
            style={{ width: presentation.cssWidth, maxWidth: "100%" }}
          >
            <NewsImage
              alt={image.alt}
              className={styles.articleInlineImage}
              fallbackClassName={styles.imageFallback}
              height={image.height}
              sizes="100vw"
              src={`/api/public/media/image?slug=${encodeURIComponent(slug)}&galleryId=${encodeURIComponent(galleryId)}`}
              width={image.width}
            />
          </div>
          {image.caption && (
            <figcaption
              className={styles.articleInlineImageCaption}
              style={{ width: presentation.cssWidth, maxWidth: "100%" }}
            >
              {image.caption}
            </figcaption>
          )}
        </figure>
      );
    }
    case "videoEmbed": {
      const provider = node.attrs?.provider;
      const videoId = node.attrs?.videoId;
      if (typeof videoId !== "string") return null;
      const src =
        provider === "youtube"
          ? `https://www.youtube-nocookie.com/embed/${videoId}`
          : provider === "vimeo"
            ? `https://player.vimeo.com/video/${videoId}`
            : null;
      return src ? (
        <div className={styles.articleVideoFrame} key={key}>
          <iframe
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            src={src}
            title="Embedded article video"
          />
        </div>
      ) : null;
    }
    default:
      return null;
  }
}

export function getMediaContentDescription(content: string): string {
  const normalized = normalizeSubmittedMediaContent(content);
  if (!normalized.success) return "News and activities from Zamzameena.";
  return getMediaDocumentText(normalized.document).slice(0, 180) ||
    "News and activities from Zamzameena.";
}

export function MediaRichContent({
  content,
  slug,
  galleryImages,
}: MediaRichContentProps) {
  const normalized = normalizeSubmittedMediaContent(content);
  if (!normalized.success || !mediaDocumentHasContent(normalized.document)) {
    return <p>Article content is not available.</p>;
  }
  const allowedGalleryIds = new Set(galleryImages.map((image) => image.id));
  const galleryCaptions = new Map(
    galleryImages.map((image) => [image.id, image.caption]),
  );
  return normalized.document.content.map((node, index) =>
    renderNode(
      node,
      `media-node-${index}`,
      slug,
      allowedGalleryIds,
      galleryCaptions,
    ),
  );
}
