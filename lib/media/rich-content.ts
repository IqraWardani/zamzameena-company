export const MEDIA_CONTENT_FORMAT = "zamzameena-block-content";
export const MEDIA_CONTENT_VERSION = 1;
export const MAX_MEDIA_CONTENT_CHARS = 100_000;
export const MIN_MEDIA_IMAGE_WIDTH = 80;
export const MAX_MEDIA_IMAGE_WIDTH = 2_000;

export const MEDIA_IMAGE_PRESET_WIDTHS = {
  small: 25,
  medium: 50,
  large: 75,
  full: 100,
} as const;

export type MediaImageAlignment = "left" | "center" | "right";
export type MediaImageSizePreset = keyof typeof MEDIA_IMAGE_PRESET_WIDTHS;
export type MediaImageSizeMode = "natural" | "preset" | "custom";
export type MediaImageWidthUnit = "px" | "percent";

export type MediaImagePresentation = {
  alignment: MediaImageAlignment;
  sizeMode: MediaImageSizeMode;
  sizePreset: MediaImageSizePreset | null;
  widthValue: number | null;
  widthUnit: MediaImageWidthUnit | null;
  cssWidth: string;
};

export type MediaImageRenderProps = {
  presentation: MediaImagePresentation;
  alt: string;
  caption: string;
  width: number;
  height: number;
};

export type MediaContentMark = {
  type: string;
  attrs?: Record<string, string>;
};

export type MediaContentNode = {
  type: string;
  attrs?: Record<string, string | number | number[]>;
  content?: MediaContentNode[];
  marks?: MediaContentMark[];
  text?: string;
};

export type MediaContentDocument = {
  type: "doc";
  content: MediaContentNode[];
};

type SanitizedDocumentResult =
  | { success: true; document: MediaContentDocument }
  | { success: false; error: string };

type NormalizedContentResult =
  | {
      success: true;
      content: string;
      document: MediaContentDocument;
      legacy: boolean;
    }
  | { success: false; error: string };

const MEDIA_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_COLOR_PATTERN = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;
const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_PATTERN = /^\d{5,12}$/;
const MAX_NODE_COUNT = 10_000;
const MAX_DOCUMENT_DEPTH = 32;

type SanitizerState = {
  allowedGalleryIds?: ReadonlySet<string>;
  count: number;
  textLength: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isSafeMediaLink(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2_000) return false;
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(value)) {
    try {
      const url = new URL(value);
      if (url.protocol === "http:" || url.protocol === "https:") {
        return Boolean(url.hostname) && !url.username && !url.password;
      }
      return url.protocol === "mailto:" || url.protocol === "tel:";
    } catch {
      return false;
    }
  }
  return (
    (!value.includes("\\") &&
      value.startsWith("/") &&
      !value.startsWith("//")) ||
    value.startsWith("#")
  );
}

function sanitizeMarks(
  value: unknown,
): MediaContentMark[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 16) return null;

  const marks: MediaContentMark[] = [];
  for (const candidate of value) {
    if (!isRecord(candidate) || typeof candidate.type !== "string") return null;
    const attrs = isRecord(candidate.attrs) ? candidate.attrs : {};
    switch (candidate.type) {
      case "bold":
      case "italic":
      case "strike":
      case "code":
      case "underline":
      case "subscript":
      case "superscript":
        marks.push({ type: candidate.type });
        break;
      case "link":
        {
          const href = attrs.href;
          if (!isSafeMediaLink(href)) return null;
          marks.push({ type: "link", attrs: { href } });
        }
        break;
      case "textStyle": {
        const safeAttrs: Record<string, string> = {};
        if (typeof attrs.color === "string" && HEX_COLOR_PATTERN.test(attrs.color)) {
          safeAttrs.color = attrs.color.toLowerCase();
        }
        if (
          typeof attrs.backgroundColor === "string" &&
          HEX_COLOR_PATTERN.test(attrs.backgroundColor)
        ) {
          safeAttrs.backgroundColor = attrs.backgroundColor.toLowerCase();
        }
        if (Object.keys(safeAttrs).length > 0) {
          marks.push({ type: candidate.type, attrs: safeAttrs });
        }
        break;
      }
      case "highlight": {
        const color = attrs.color;
        marks.push({
          type: candidate.type,
          ...(typeof color === "string" && HEX_COLOR_PATTERN.test(color)
            ? { attrs: { color: color.toLowerCase() } }
            : {}),
        });
        break;
      }
      default:
        return null;
    }
  }

  return marks;
}

function isMediaImageSizePreset(
  value: unknown,
): value is MediaImageSizePreset {
  return (
    typeof value === "string" &&
    Object.hasOwn(MEDIA_IMAGE_PRESET_WIDTHS, value)
  );
}

function sanitizeNode(
  value: unknown,
  state: SanitizerState,
  depth: number,
  parentType: string,
): MediaContentNode | null {
  if (
    !isRecord(value) ||
    typeof value.type !== "string" ||
    depth > MAX_DOCUMENT_DEPTH ||
    ++state.count > MAX_NODE_COUNT
  ) {
    return null;
  }

  const nodeType = value.type;
  const attrs = isRecord(value.attrs) ? value.attrs : {};
  const children = value.content;
  const childNodes = (
    allowedParents: readonly string[],
    allowEmpty = false,
  ): MediaContentNode[] | null => {
    if (allowEmpty && children === undefined) return [];
    if (!Array.isArray(children)) return null;
    const sanitized: MediaContentNode[] = [];
    for (const child of children) {
      if (!isRecord(child) || typeof child.type !== "string") return null;
      if (!allowedParents.includes(child.type)) return null;
      const node = sanitizeNode(child, state, depth + 1, nodeType);
      if (!node) return null;
      sanitized.push(node);
    }
    return sanitized;
  };
  const alignment =
    attrs.textAlign === "left" ||
    attrs.textAlign === "center" ||
    attrs.textAlign === "right" ||
    attrs.textAlign === "justify"
      ? attrs.textAlign
      : undefined;
  const alignedAttrs = alignment ? { textAlign: alignment } : undefined;

  switch (nodeType) {
    case "doc": {
      if (parentType !== "" || !Array.isArray(children)) return null;
      const content = childNodes([
        "paragraph",
        "heading",
        "bulletList",
        "orderedList",
        "blockquote",
        "codeBlock",
        "horizontalRule",
        "table",
        "galleryImage",
        "videoEmbed",
      ]);
      return content ? { type: "doc", content } : null;
    }
    case "paragraph":
    case "heading": {
      if (!["doc", "listItem", "blockquote", "tableCell", "tableHeader"].includes(parentType)) {
        return null;
      }
      const content = childNodes(["text", "hardBreak"], true);
      if (!content) return null;
      if (value.type === "heading") {
        const level = attrs.level;
        if (level !== 1 && level !== 2 && level !== 3) return null;
        return {
          type: value.type,
          attrs: { level, ...alignedAttrs },
          content,
        };
      }
      return {
        type: value.type,
        ...(alignedAttrs ? { attrs: alignedAttrs } : {}),
        content,
      };
    }
    case "text": {
      if (!["paragraph", "heading", "codeBlock"].includes(parentType)) return null;
      if (typeof value.text !== "string") return null;
      state.textLength += value.text.length;
      if (state.textLength > MAX_MEDIA_CONTENT_CHARS) return null;
      if (parentType === "codeBlock") {
        return { type: "text", text: value.text };
      }
      const marks = sanitizeMarks(value.marks);
      return marks
        ? { type: "text", text: value.text, ...(marks.length ? { marks } : {}) }
        : null;
    }
    case "hardBreak":
      return ["paragraph", "heading"].includes(parentType)
        ? { type: value.type }
        : null;
    case "bulletList": {
      if (!["doc", "listItem", "blockquote"].includes(parentType)) return null;
      const content = childNodes(["listItem"]);
      return content ? { type: value.type, content } : null;
    }
    case "orderedList": {
      if (!["doc", "listItem", "blockquote"].includes(parentType)) return null;
      const content = childNodes(["listItem"]);
      if (!content) return null;
      const start = attrs.start;
      return {
        type: value.type,
        ...(typeof start === "number" && Number.isInteger(start) && start >= 1 && start <= 999
          ? { attrs: { start } }
          : {}),
        content,
      };
    }
    case "listItem":
      if (!["bulletList", "orderedList"].includes(parentType)) return null;
      {
        const content = childNodes([
          "paragraph",
          "heading",
          "bulletList",
          "orderedList",
          "blockquote",
          "codeBlock",
        ]);
        return content ? { type: value.type, content } : null;
      }
    case "blockquote":
      if (!["doc", "listItem"].includes(parentType)) return null;
      {
        const content = childNodes([
          "paragraph",
          "heading",
          "bulletList",
          "orderedList",
          "codeBlock",
        ]);
        return content ? { type: value.type, content } : null;
      }
    case "codeBlock":
      if (!["doc", "listItem", "blockquote"].includes(parentType)) return null;
      {
        const content = childNodes(["text"], true);
        return content ? { type: value.type, content } : null;
      }
    case "horizontalRule":
      return ["doc", "listItem", "blockquote"].includes(parentType)
        ? { type: value.type }
        : null;
    case "table": {
      if (parentType !== "doc") return null;
      const content = childNodes(["tableRow"]);
      return content ? { type: value.type, content } : null;
    }
    case "tableRow": {
      if (parentType !== "table") return null;
      const content = childNodes(["tableCell", "tableHeader"]);
      return content && content.length > 0 ? { type: value.type, content } : null;
    }
    case "tableCell":
    case "tableHeader": {
      if (parentType !== "tableRow") return null;
      const content = childNodes([
        "paragraph",
        "heading",
        "bulletList",
        "orderedList",
        "blockquote",
        "codeBlock",
      ]);
      if (!content) return null;
      const cellAttrs: Record<string, number | number[]> = {};
      for (const key of ["colspan", "rowspan"] as const) {
        const attribute = attrs[key];
        if (
          typeof attribute === "number" &&
          Number.isInteger(attribute) &&
          attribute >= 1 &&
          attribute <= 10
        ) {
          cellAttrs[key] = attribute;
        }
      }
      if (Array.isArray(attrs.colwidth) && attrs.colwidth.length <= 10) {
        const widths = attrs.colwidth;
        if (
          widths.every(
            (width) =>
              typeof width === "number" &&
              Number.isInteger(width) &&
              width >= 25 &&
              width <= 2_000,
          )
        ) {
          cellAttrs.colwidth = widths;
        }
      }
      return {
        type: value.type,
        ...(Object.keys(cellAttrs).length ? { attrs: cellAttrs } : {}),
        content,
      };
    }
    case "galleryImage": {
      if (parentType !== "doc") return null;
      const galleryId = attrs.galleryId;
      const alt = typeof attrs.alt === "string" ? attrs.alt.slice(0, 300) : "";
      const caption = typeof attrs.caption === "string"
        ? attrs.caption.slice(0, 500)
        : "";
      const alignment: MediaImageAlignment =
        attrs.alignment === "left" ||
        attrs.alignment === "center" ||
        attrs.alignment === "right"
          ? attrs.alignment
          : "center";
      if (
        typeof galleryId !== "string" ||
        !MEDIA_UUID_PATTERN.test(galleryId) ||
        (state.allowedGalleryIds && !state.allowedGalleryIds.has(galleryId))
      ) {
        return null;
      }

      const commonAttrs = { galleryId, alt, caption, alignment };
      if (attrs.sizeMode === "natural") {
        return {
          type: value.type,
          attrs: { ...commonAttrs, sizeMode: "natural" },
        };
      }

      if (attrs.sizeMode === "custom") {
        if (attrs.widthUnit === "percent") {
          const widthPercent = attrs.widthPercent;
          if (
            typeof widthPercent !== "number" ||
            !Number.isInteger(widthPercent) ||
            widthPercent < 10 ||
            widthPercent > 100
          ) {
            return null;
          }
          return {
            type: value.type,
            attrs: {
              ...commonAttrs,
              sizeMode: "custom",
              widthUnit: "percent",
              widthPercent,
            },
          };
        }

        const width = attrs.width;
        const height = attrs.height;
        if (
          attrs.widthUnit !== "px" ||
          typeof width !== "number" ||
          !Number.isInteger(width) ||
          width < MIN_MEDIA_IMAGE_WIDTH ||
          width > MAX_MEDIA_IMAGE_WIDTH ||
          typeof height !== "number" ||
          !Number.isInteger(height) ||
          height < 1 ||
          height > 200_000
        ) {
          return null;
        }
        return {
          type: value.type,
          attrs: {
            ...commonAttrs,
            sizeMode: "custom",
            widthUnit: "px",
            width,
            height,
          },
        };
      }

      const sizePreset =
        attrs.sizeMode === "preset" &&
        isMediaImageSizePreset(attrs.sizePreset)
          ? attrs.sizePreset
          : "full";
      return {
        type: value.type,
        attrs: {
          ...commonAttrs,
          sizeMode: "preset",
          sizePreset,
        },
      };
    }
    case "videoEmbed": {
      if (parentType !== "doc") return null;
      const provider = attrs.provider;
      const videoId = attrs.videoId;
      if (
        (provider !== "youtube" && provider !== "vimeo") ||
        typeof videoId !== "string" ||
        !(provider === "youtube"
          ? YOUTUBE_ID_PATTERN.test(videoId)
          : VIMEO_ID_PATTERN.test(videoId))
      ) {
        return null;
      }
      return { type: value.type, attrs: { provider, videoId } };
    }
    default:
      return null;
  }
}

export function getMediaImagePresentation(
  attrs: Record<string, unknown> | undefined,
): MediaImagePresentation {
  const alignment: MediaImageAlignment =
    attrs?.alignment === "left" ||
    attrs?.alignment === "center" ||
    attrs?.alignment === "right"
      ? attrs.alignment
      : "center";

  if (attrs?.sizeMode === "natural") {
    return {
      alignment,
      sizeMode: "natural",
      sizePreset: null,
      widthValue: null,
      widthUnit: null,
      cssWidth: "fit-content",
    };
  }

  if (attrs?.sizeMode === "custom") {
    if (attrs.widthUnit === "percent" && typeof attrs.widthPercent === "number") {
      return {
        alignment,
        sizeMode: "custom",
        sizePreset: null,
        widthValue: attrs.widthPercent,
        widthUnit: "percent",
        cssWidth: `${attrs.widthPercent}%`,
      };
    }
    if (attrs.widthUnit === "px" && typeof attrs.width === "number") {
      return {
        alignment,
        sizeMode: "custom",
        sizePreset: null,
        widthValue: attrs.width,
        widthUnit: "px",
        cssWidth: `${attrs.width}px`,
      };
    }
  }

  const sizePreset =
    attrs?.sizeMode === "preset" &&
    isMediaImageSizePreset(attrs.sizePreset)
      ? attrs.sizePreset
      : "full";
  return {
    alignment,
    sizeMode: "preset",
    sizePreset,
    widthValue: MEDIA_IMAGE_PRESET_WIDTHS[sizePreset],
    widthUnit: "percent",
    cssWidth: `${MEDIA_IMAGE_PRESET_WIDTHS[sizePreset]}%`,
  };
}

export function getMediaImageRenderProps(
  attrs: Record<string, unknown> | undefined,
  galleryCaption?: string | null,
): MediaImageRenderProps {
  const imageCaption =
    typeof attrs?.caption === "string" && attrs.caption.trim()
      ? attrs.caption.trim()
      : galleryCaption?.trim() ?? "";
  return {
    presentation: getMediaImagePresentation(attrs),
    alt: typeof attrs?.alt === "string" ? attrs.alt : "",
    caption: imageCaption,
    width:
      typeof attrs?.width === "number" && attrs.width > 0
        ? attrs.width
        : 1200,
    height:
      typeof attrs?.height === "number" && attrs.height > 0
        ? attrs.height
        : 900,
  };
}

export function sanitizeMediaDocument(
  value: unknown,
  allowedGalleryIds?: ReadonlySet<string>,
): SanitizedDocumentResult {
  if (!isRecord(value) || value.type !== "doc") {
    return { success: false, error: "Struktur dokumen artikel tidak valid." };
  }
  const node = sanitizeNode(value, {
    allowedGalleryIds,
    count: 0,
    textLength: 0,
  }, 0, "");
  if (!node || node.type !== "doc" || !node.content) {
    return {
      success: false,
      error: "Artikel berisi blok atau format yang tidak didukung.",
    };
  }
  return { success: true, document: node as MediaContentDocument };
}

export function serializeMediaDocument(
  document: unknown,
): { success: true; content: string } | { success: false; error: string } {
  const sanitized = sanitizeMediaDocument(document);
  if (!sanitized.success) return sanitized;
  const content = JSON.stringify({
    type: MEDIA_CONTENT_FORMAT,
    version: MEDIA_CONTENT_VERSION,
    document: sanitized.document,
  });
  if (content.length > MAX_MEDIA_CONTENT_CHARS * 5) {
    return { success: false, error: "Konten artikel terlalu panjang." };
  }
  return { success: true, content };
}

export function getMediaDocumentText(document: MediaContentDocument): string {
  const collect = (node: MediaContentNode): string => {
    if (node.type === "text") return node.text ?? "";
    if (node.type === "hardBreak") return "\n";
    if (node.type === "galleryImage") return "";
    if (node.type === "videoEmbed") return "Video";
    return (node.content ?? [])
      .map(collect)
      .join(node.type === "paragraph" || node.type === "heading" ? "" : " ");
  };
  return document.content.map(collect).filter(Boolean).join("\n\n").trim();
}

function plainTextDocument(value: string): MediaContentDocument {
  const paragraphs = value
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph): MediaContentNode => ({
      type: "paragraph",
      content: paragraph
        .split("\n")
        .flatMap((line, index, lines) => [
          ...(line ? [{ type: "text", text: line } satisfies MediaContentNode] : []),
          ...(index < lines.length - 1
            ? [{ type: "hardBreak" } satisfies MediaContentNode]
            : []),
        ]),
    }));
  return { type: "doc", content: paragraphs };
}

export function normalizeSubmittedMediaContent(raw: string): NormalizedContentResult {
  const content = raw.trim();
  if (content.length > MAX_MEDIA_CONTENT_CHARS * 5) {
    return { success: false, error: "Konten artikel terlalu panjang." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    if (/"type"\s*:\s*"zamzameena-block-content"/.test(content)) {
      return { success: false, error: "Format dokumen artikel tidak valid." };
    }
    if (content.length > MAX_MEDIA_CONTENT_CHARS) {
      return { success: false, error: "Konten artikel terlalu panjang (maksimal 100.000 karakter)." };
    }
    return {
      success: true,
      content,
      document: plainTextDocument(content),
      legacy: true,
    };
  }

  if (!isRecord(parsed) || parsed.type !== MEDIA_CONTENT_FORMAT) {
    if (content.length > MAX_MEDIA_CONTENT_CHARS) {
      return { success: false, error: "Konten artikel terlalu panjang (maksimal 100.000 karakter)." };
    }
    return {
      success: true,
      content,
      document: plainTextDocument(content),
      legacy: true,
    };
  }
  if (parsed.version !== MEDIA_CONTENT_VERSION) {
    return { success: false, error: "Versi format artikel ini belum didukung." };
  }

  const sanitized = sanitizeMediaDocument(parsed.document);
  if (!sanitized.success) return sanitized;
  const serialized = serializeMediaDocument(sanitized.document);
  if (!serialized.success) return serialized;
  return {
    success: true,
    content: serialized.content,
    document: sanitized.document,
    legacy: false,
  };
}

export function getMediaDocumentImageIds(
  document: MediaContentDocument,
): string[] {
  const ids = new Set<string>();
  const visit = (node: MediaContentNode) => {
    if (node.type === "galleryImage" && typeof node.attrs?.galleryId === "string") {
      ids.add(node.attrs.galleryId);
    }
    node.content?.forEach(visit);
  };
  document.content.forEach(visit);
  return [...ids];
}

export function isMediaImageReferencedInline(
  content: string,
  galleryImageId: string,
): boolean {
  const normalized = normalizeSubmittedMediaContent(content);
  return (
    normalized.success &&
    getMediaDocumentImageIds(normalized.document).includes(galleryImageId)
  );
}

export function selectPublicMediaGalleryImages<
  T extends { id: string; showInPublicGallery: boolean },
>(content: string, galleryImages: readonly T[]): T[] {
  const normalized = normalizeSubmittedMediaContent(content);
  if (!normalized.success) return [];

  const inlineImageIds = new Set(
    getMediaDocumentImageIds(normalized.document),
  );
  const includedIds = new Set<string>();
  return galleryImages.filter((image) => {
    if (
      !image.showInPublicGallery ||
      inlineImageIds.has(image.id) ||
      includedIds.has(image.id)
    ) {
      return false;
    }
    includedIds.add(image.id);
    return true;
  });
}

export function mediaDocumentHasContent(document: MediaContentDocument): boolean {
  const hasContent = (node: MediaContentNode): boolean => {
    if (node.type === "galleryImage" || node.type === "videoEmbed") return true;
    if (node.type === "text" && node.text?.trim()) return true;
    return node.content?.some(hasContent) ?? false;
  };
  return document.content.some(hasContent);
}

export function parseMediaVideoUrl(
  input: string,
): { provider: "youtube" | "vimeo"; videoId: string } | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");

  if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(hostname)) {
    const videoId =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:embed|shorts)\/([a-zA-Z0-9_-]{11})\/?$/)?.[1];
    return videoId && YOUTUBE_ID_PATTERN.test(videoId)
      ? { provider: "youtube", videoId }
      : null;
  }
  if (hostname === "youtu.be") {
    const videoId = url.pathname.match(/^\/([a-zA-Z0-9_-]{11})\/?$/)?.[1];
    return videoId && YOUTUBE_ID_PATTERN.test(videoId)
      ? { provider: "youtube", videoId }
      : null;
  }
  if (hostname === "vimeo.com" || hostname === "player.vimeo.com") {
    const videoId = url.pathname.match(/^(?:\/video)?\/(\d{5,12})\/?$/)?.[1];
    return videoId && VIMEO_ID_PATTERN.test(videoId)
      ? { provider: "vimeo", videoId }
      : null;
  }
  return null;
}
