"use client";

import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Maximize,
  Minimize,
  Plus,
  Quote,
  Redo,
  Search,
  SeparatorHorizontal,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo,
  Video,
} from "lucide-react";
import { Node } from "@tiptap/core";
import type { Editor as TiptapEditor } from "@tiptap/core";
import { CharacterCount } from "@tiptap/extensions";
import DragHandle from "@tiptap/extension-drag-handle";
import Highlight from "@tiptap/extension-highlight";
import ImageExtension from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { NodeSelection } from "@tiptap/pm/state";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  BackgroundColor,
  Color,
  TextStyle,
} from "@tiptap/extension-text-style";
import { StarterKit } from "@tiptap/starter-kit";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  ButtonHTMLAttributes,
  KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  getMediaImagePresentation,
  isSafeMediaLink,
  MAX_MEDIA_IMAGE_WIDTH,
  MIN_MEDIA_IMAGE_WIDTH,
  MEDIA_IMAGE_PRESET_WIDTHS,
  parseMediaVideoUrl,
  serializeMediaDocument,
} from "@/lib/media/rich-content";
import type {
  MediaContentDocument,
  MediaContentNode,
  MediaImageAlignment,
  MediaImageSizePreset,
} from "@/lib/media/rich-content";
import { MAX_MEDIA_CONTENT_CHARS, normalizeSubmittedMediaContent } from "@/lib/media/rich-content";
import styles from "@/components/admin/media/media-block-editor.module.css";

type AvailableGalleryImage = {
  id: string;
  name: string;
  src: string;
  caption?: string | null;
};

type MediaBlockEditorProps = {
  initialContent: string;
  galleryImages: AvailableGalleryImage[];
  onRequestGalleryUpload: () => void;
  fieldError?: string;
};

const EMPTY_DOCUMENT: MediaContentDocument = {
  type: "doc",
  content: [{ type: "paragraph", content: [] }],
};

function EditorToolButton({
  label,
  tooltip = label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  tooltip?: string;
}) {
  return (
    <button
      aria-label={label}
      data-tooltip={tooltip}
      title={tooltip}
      {...props}
    />
  );
}

function createGalleryImageNodeView({
  node,
  editor,
  getPos,
}: {
  node: ProseMirrorNode;
  editor: TiptapEditor;
  getPos: () => number | undefined;
}) {
  const figure = document.createElement("figure");
  const group = document.createElement("div");
  const frame = document.createElement("div");
  const image = document.createElement("img");
  const caption = document.createElement("figcaption");
  const resizeHandles: HTMLButtonElement[] = [];
  figure.className = styles.imageNode;
  group.className = styles.imageGroup;
  frame.className = styles.imageFrame;
  image.className = styles.image;
  image.draggable = false;
  image.alt = "";
  caption.className = styles.imageCaption;
  figure.append(group);
  group.append(frame, caption);
  frame.append(image);

  const updateAttributes = (attrs: Record<string, string | number | null>) => {
    const position = getPos();
    if (position === undefined) return;
    editor
      .chain()
      .setNodeSelection(position)
      .updateAttributes("galleryImage", attrs)
      .run();
  };

  const updatePresentation = (updatedNode: ProseMirrorNode) => {
    const attrs = updatedNode.attrs as Record<string, unknown>;
    const presentation = getMediaImagePresentation(attrs);
    figure.dataset.alignment = presentation.alignment;
    figure.dataset.sizeMode = presentation.sizeMode;
    figure.style.width = "100%";
    figure.style.justifyContent =
      presentation.alignment === "left"
        ? "flex-start"
        : presentation.alignment === "right"
          ? "flex-end"
          : "center";
    group.style.width = presentation.cssWidth;
    group.style.maxWidth = "100%";
    frame.style.width = "100%";
    image.style.width = presentation.sizeMode === "natural" ? "auto" : "100%";
    image.style.height = "auto";
    image.style.maxWidth = "100%";
    image.alt = typeof attrs.alt === "string" ? attrs.alt : "";
    if (typeof attrs.src === "string" && attrs.src) {
      if (image.getAttribute("src") !== attrs.src) image.src = attrs.src;
    } else {
      image.removeAttribute("src");
    }
    caption.textContent = typeof attrs.caption === "string" ? attrs.caption : "";
    caption.hidden = !caption.textContent;
    caption.style.width = "100%";
  };

  const syncResizeHandleAvailability = () => {
    const ready = image.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
    figure.dataset.resizeReady = String(ready);
    resizeHandles.forEach((handle) => {
      handle.disabled = !ready;
    });
  };

  const contentWidth = () =>
    Math.max(
      1,
      Math.floor(
        figure.closest<HTMLElement>(".zas-media-editor-content")?.clientWidth ||
          figure.parentElement?.clientWidth ||
          MAX_MEDIA_IMAGE_WIDTH,
      ),
    );

  const syncResizeHandleValues = (updatedNode: ProseMirrorNode) => {
    const presentation = getMediaImagePresentation(
      updatedNode.attrs as Record<string, unknown>,
    );
    const max = contentWidth();
    const min = Math.min(MIN_MEDIA_IMAGE_WIDTH, max);
    const renderedWidth = frame.getBoundingClientRect().width;
    const width =
      presentation.widthUnit === "px" && presentation.widthValue !== null
        ? presentation.widthValue
        : presentation.widthUnit === "percent" &&
            presentation.widthValue !== null
          ? (max * presentation.widthValue) / 100
          : renderedWidth || image.naturalWidth || max;
    for (const handle of resizeHandles) {
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", String(max));
      handle.setAttribute(
        "aria-valuenow",
        String(Math.round(Math.max(min, Math.min(max, width)))),
      );
    }
  };

  const syncImageState = () => {
    syncResizeHandleAvailability();
    if (resizeHandles.length > 0) syncResizeHandleValues(node);
  };

  image.addEventListener("load", syncImageState);
  image.addEventListener("error", syncImageState);
  updatePresentation(node);

  const createResizeHandle = (direction: "top-left" | "top-right" | "bottom-left" | "bottom-right") => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = styles.imageResizeHandle;
    handle.dataset.imageResizeHandle = direction;
    handle.setAttribute("role", "slider");
    handle.setAttribute("aria-label", `Resize image from ${direction.replace("-", " ")}`);
    handle.title = `Resize image from ${direction.replace("-", " ")}`;

    const isLeft = direction.endsWith("left");
    const isTop = direction.startsWith("top");
    handle.style.top = isTop ? "0" : "auto";
    handle.style.bottom = isTop ? "auto" : "0";
    handle.style.left = isLeft ? "0" : "auto";
    handle.style.right = isLeft ? "auto" : "0";

    let activePointer: {
      id: number;
      x: number;
      y: number;
      width: number;
      aspectRatio: number;
      currentWidth: number;
    } | null = null;

    const currentAspectRatio = () => {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) {
        return image.naturalWidth / image.naturalHeight;
      }
      const rect = image.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return rect.width / rect.height;
      const attrs = node.attrs as Record<string, unknown>;
      return typeof attrs.width === "number" &&
        typeof attrs.height === "number" &&
        attrs.height > 0
        ? attrs.width / attrs.height
        : 4 / 3;
    };

    const setPreviewWidth = (width: number) => {
      const rounded = Math.round(width);
      group.style.width = `${rounded}px`;
      frame.dataset.sizeLabel = `${rounded} px`;
      handle.setAttribute("aria-valuenow", String(rounded));
      handle.setAttribute("aria-valuemax", String(contentWidth()));
      if (activePointer) activePointer.currentWidth = rounded;
    };

    const applyKeyboardWidth = (width: number) => {
      const max = contentWidth();
      const min = Math.min(MIN_MEDIA_IMAGE_WIDTH, max);
      const nextWidth = Math.max(min, Math.min(max, Math.round(width)));
      const height = Math.max(1, Math.round(nextWidth / currentAspectRatio()));
      updateAttributes({
        alignment: String((node.attrs as Record<string, unknown>).alignment ?? "center"),
        sizeMode: "custom",
        sizePreset: null,
        widthUnit: "px",
        widthPercent: null,
        width: nextWidth,
        height,
      });
    };

    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const position = getPos();
      if (position !== undefined) editor.commands.setNodeSelection(position);
      const width = frame.getBoundingClientRect().width;
      const max = contentWidth();
      const min = Math.min(MIN_MEDIA_IMAGE_WIDTH, max);
      const currentWidth = Math.max(min, Math.min(max, width || min));
      handle.setAttribute("aria-valuemin", String(min));
      handle.setAttribute("aria-valuemax", String(max));
      handle.setAttribute("aria-valuenow", String(Math.round(currentWidth)));
      activePointer = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        width: currentWidth,
        aspectRatio: currentAspectRatio(),
        currentWidth,
      };
      handle.setPointerCapture(event.pointerId);
      figure.dataset.resizing = "true";
    });

    handle.addEventListener("pointermove", (event) => {
      if (!activePointer || activePointer.id !== event.pointerId) return;
      const horizontalDelta = (isLeft ? -1 : 1) * (event.clientX - activePointer.x);
      const verticalDelta =
        (isTop ? -1 : 1) *
        (event.clientY - activePointer.y) *
        activePointer.aspectRatio;
      const delta =
        Math.abs(horizontalDelta) >= Math.abs(verticalDelta)
          ? horizontalDelta
          : verticalDelta;
      const max = contentWidth();
      const min = Math.min(MIN_MEDIA_IMAGE_WIDTH, max);
      setPreviewWidth(
        Math.max(min, Math.min(max, activePointer.width + delta)),
      );
    });

    const finishPointer = (event: PointerEvent, commit: boolean) => {
      if (!activePointer || activePointer.id !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      const width = activePointer.currentWidth;
      const height = Math.max(1, Math.round(width / activePointer.aspectRatio));
      activePointer = null;
      delete figure.dataset.resizing;
      delete frame.dataset.sizeLabel;
      if (commit) {
        updateAttributes({
          alignment: String((node.attrs as Record<string, unknown>).alignment ?? "center"),
          sizeMode: "custom",
          sizePreset: null,
          widthUnit: "px",
          widthPercent: null,
          width,
          height,
        });
      } else {
        updatePresentation(node);
      }
    };

    handle.addEventListener("pointerup", (event) => finishPointer(event, true));
    handle.addEventListener("pointercancel", (event) => finishPointer(event, false));
    handle.addEventListener("keydown", (event) => {
      const max = contentWidth();
      const min = Math.min(MIN_MEDIA_IMAGE_WIDTH, max);
      const step = event.shiftKey ? 50 : 10;
      const width = frame.getBoundingClientRect().width;
      if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        event.preventDefault();
        const nextWidth = Math.min(max, width + step);
        handle.setAttribute("aria-valuenow", String(Math.round(nextWidth)));
        applyKeyboardWidth(nextWidth);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        event.preventDefault();
        const nextWidth = Math.max(min, width - step);
        handle.setAttribute("aria-valuenow", String(Math.round(nextWidth)));
        applyKeyboardWidth(nextWidth);
      } else if (event.key === "Home") {
        event.preventDefault();
        handle.setAttribute("aria-valuenow", String(min));
        applyKeyboardWidth(min);
      } else if (event.key === "End") {
        event.preventDefault();
        handle.setAttribute("aria-valuenow", String(max));
        applyKeyboardWidth(max);
      }
    });

    return handle;
  };

  for (const direction of [
    "top-left",
    "top-right",
    "bottom-left",
    "bottom-right",
  ] as const) {
    const handle = createResizeHandle(direction);
    resizeHandles.push(handle);
    frame.append(handle);
  }
  syncImageState();
  window.requestAnimationFrame(syncImageState);

  return {
    dom: figure,
    update(updatedNode: ProseMirrorNode) {
      if (updatedNode.type !== node.type) return false;
      node = updatedNode;
      updatePresentation(updatedNode);
      syncImageState();
      return true;
    },
  };
}

const VideoEmbed = Node.create({
  name: "videoEmbed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      provider: { default: null },
      videoId: { default: null },
    };
  },
  parseHTML() {
    return [];
  },
  renderHTML({ node }) {
    const provider = node.attrs.provider;
    const videoId = node.attrs.videoId;
    const src =
      provider === "youtube" && typeof videoId === "string"
        ? `https://www.youtube-nocookie.com/embed/${videoId}`
        : provider === "vimeo" && typeof videoId === "string"
          ? `https://player.vimeo.com/video/${videoId}`
          : "";
    return [
      "div",
      { class: "zas-media-editor-video-preview" },
      [
        "iframe",
        {
          src,
          title: "Embedded article video",
          loading: "lazy",
          allowfullscreen: "true",
        },
      ],
    ];
  },
});

const EDITOR_EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: {
      openOnClick: false,
      isAllowedUri: (url, context) =>
        context.defaultValidate(url) && !/^(?:javascript|data):/i.test(url),
    },
  }),
  TextStyle,
  Color,
  BackgroundColor,
  Highlight.configure({ multicolor: true }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Placeholder.configure({
    placeholder: ({ node }) =>
      node.type.name === "heading" ? "Article heading" : "Write your article content...",
  }),
  TableKit.configure({
    table: { renderWrapper: true, resizable: true },
  }),
  ImageExtension.extend({
    name: "galleryImage",
    addAttributes() {
      return {
        ...this.parent?.(),
        galleryId: { default: null },
        alignment: {
          default: "center",
          renderHTML: (attrs) => ({ "data-image-alignment": attrs.alignment }),
        },
        sizeMode: {
          default: "preset",
          renderHTML: (attrs) => ({ "data-image-size-mode": attrs.sizeMode }),
        },
        sizePreset: {
          default: "full",
          renderHTML: (attrs) => ({ "data-image-size-preset": attrs.sizePreset }),
        },
        widthPercent: {
          default: null,
          renderHTML: (attrs) =>
            attrs.widthPercent == null
              ? {}
              : { "data-image-width-percent": attrs.widthPercent },
        },
        widthUnit: {
          default: null,
          renderHTML: (attrs) =>
            attrs.widthUnit == null
              ? {}
              : { "data-image-width-unit": attrs.widthUnit },
        },
        caption: {
          default: "",
          renderHTML: (attrs) =>
            attrs.caption ? { "data-image-caption": attrs.caption } : {},
        },
      };
    },
    parseHTML() {
      return [];
    },
    addNodeView() {
      return createGalleryImageNodeView;
    },
  }),
  VideoEmbed,
  Subscript,
  Superscript,
  CharacterCount.configure({
    limit: MAX_MEDIA_CONTENT_CHARS,
    autoTrim: false,
    mode: "textSize",
  }),
  DragHandle.configure({
    render() {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "zas-media-block-handle";
      handle.setAttribute("aria-label", "Drag article block");
      handle.setAttribute("data-drag-handle", "");
      handle.textContent = "Block";
      return handle;
    },
  }),
];

function hydrateGalleryImageSources(
  document: MediaContentDocument,
  galleryImages: readonly AvailableGalleryImage[],
): MediaContentDocument {
  const imageById = new Map(galleryImages.map((image) => [image.id, image]));
  const hydrate = (node: MediaContentNode): MediaContentNode => {
    if (node.type === "galleryImage") {
      const galleryId = node.attrs?.galleryId;
      const galleryImage =
        typeof galleryId === "string" ? imageById.get(galleryId) : undefined;
      return {
        ...node,
        attrs: {
          ...node.attrs,
          src: galleryImage?.src ?? "",
          caption:
            typeof node.attrs?.caption === "string" && node.attrs.caption
              ? node.attrs.caption
              : galleryImage?.caption ?? "",
        },
      };
    }
    return {
      ...node,
      ...(node.content ? { content: node.content.map(hydrate) } : {}),
    };
  };
  return { ...document, content: document.content.map(hydrate) };
}

function findTextMatches(editor: NonNullable<ReturnType<typeof useEditor>>, term: string) {
  const needle = term.toLocaleLowerCase();
  if (!needle) return [];
  const matches: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, position) => {
    if (!node.isText || !node.text) return;
    const text = node.text.toLocaleLowerCase();
    let offset = 0;
    while (offset <= text.length - needle.length) {
      const index = text.indexOf(needle, offset);
      if (index < 0) break;
      matches.push({ from: position + index, to: position + index + needle.length });
      offset = index + needle.length;
    }
  });
  return matches;
}

export function MediaBlockEditor({
  initialContent,
  galleryImages,
  onRequestGalleryUpload,
  fieldError,
}: MediaBlockEditorProps) {
  const normalizedInitial = useMemo(
    () => normalizeSubmittedMediaContent(initialContent),
    [initialContent],
  );
  const [encodedContent, setEncodedContent] = useState(() => {
    if (!normalizedInitial.success) return initialContent;
    const serialized = serializeMediaDocument(normalizedInitial.document);
    return serialized.success ? serialized.content : initialContent;
  });
  const [contentError, setContentError] = useState(
    normalizedInitial.success ? "" : normalizedInitial.error,
  );
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [selectedImageId, setSelectedImageId] = useState(
    galleryImages[0]?.id ?? "",
  );
  const [imageAlt, setImageAlt] = useState(galleryImages[0]?.name ?? "");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoError, setVideoError] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [characterCount, setCharacterCount] = useState(0);
  const [wordCount, setWordCount] = useState(0);
  const [imageToolbarPosition, setImageToolbarPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [customImageWidth, setCustomImageWidth] = useState("");
  const [customImageWidthUnit, setCustomImageWidthUnit] = useState<"px" | "percent">("px");
  const [imageWidthError, setImageWidthError] = useState("");
  const [imageLayout, setImageLayout] = useState<{
    width: number;
    height: number;
    containerWidth: number;
  } | null>(null);
  const editorRootRef = useRef<HTMLDivElement>(null);
  const imageToolbarRef = useRef<HTMLDivElement>(null);
  const selectedImagePositionRef = useRef<number | null>(null);

  const editor = useEditor({
    extensions: EDITOR_EXTENSIONS,
    content: normalizedInitial.success
      ? hydrateGalleryImageSources(normalizedInitial.document, galleryImages)
      : EMPTY_DOCUMENT,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        "aria-label": "Article content editor",
        class: "zas-media-editor-content",
        id: "media-content",
        ...(fieldError ? { "aria-describedby": "media-content-error", "aria-invalid": "true" } : {}),
      },
    },
    onCreate: ({ editor: currentEditor }) => {
      setCharacterCount(currentEditor.storage.characterCount.characters());
      setWordCount(currentEditor.storage.characterCount.words());
    },
    onUpdate: ({ editor: currentEditor }) => {
      const serialized = serializeMediaDocument(currentEditor.getJSON());
      if (!serialized.success) {
        setContentError(serialized.error);
        return;
      }
      setContentError("");
      setEncodedContent(serialized.content);
      setCharacterCount(currentEditor.storage.characterCount.characters());
      setWordCount(currentEditor.storage.characterCount.words());
      const selection = currentEditor.state.selection;
      if (
        selection instanceof NodeSelection &&
        selection.node.type.name === "galleryImage"
      ) {
        const presentation = getMediaImagePresentation(
          selection.node.attrs as Record<string, unknown>,
        );
        setCustomImageWidth(
          presentation.widthValue === null
            ? ""
            : String(presentation.widthValue),
        );
        setCustomImageWidthUnit(presentation.widthUnit ?? "px");
      }
      setRevision((value) => value + 1);
    },
    onSelectionUpdate: ({ editor: currentEditor }) => {
      const selection = currentEditor.state.selection;
      if (
        selection instanceof NodeSelection &&
        selection.node.type.name === "galleryImage"
      ) {
        selectedImagePositionRef.current = selection.from;
        setImageToolbarPosition(null);
        const presentation = getMediaImagePresentation(
          selection.node.attrs as Record<string, unknown>,
        );
        setCustomImageWidth(
          presentation.widthValue === null
            ? ""
            : String(presentation.widthValue),
        );
        setCustomImageWidthUnit(presentation.widthUnit ?? "px");
      } else {
        selectedImagePositionRef.current = null;
        setImageToolbarPosition(null);
        setImageLayout(null);
        setCustomImageWidth("");
        setImageWidthError("");
      }
      setRevision((value) => value + 1);
    },
  });
  const currentSelection = editor?.state.selection;
  const selectedImagePosition =
    currentSelection instanceof NodeSelection &&
    currentSelection.node.type.name === "galleryImage"
      ? currentSelection.from
      : null;
  const selectedImageAttrs =
    currentSelection instanceof NodeSelection &&
    currentSelection.node.type.name === "galleryImage"
      ? (currentSelection.node.attrs as Record<string, unknown>)
      : null;
  const selectedGalleryImage =
    galleryImages.find((image) => image.id === selectedImageId) ??
    galleryImages[0];
  const selectedGalleryImageId = selectedGalleryImage?.id ?? "";
  const selectedGalleryImageAlt =
    (selectedGalleryImage?.id === selectedImageId || !selectedImageId) &&
    imageAlt.trim()
      ? imageAlt
      : selectedGalleryImage?.name ?? "";

  useLayoutEffect(() => {
    const root = editorRootRef.current;
    if (!editor || selectedImagePosition === null || !root) return;

    const nodeDom = editor.view.nodeDOM(selectedImagePosition);
    if (!(nodeDom instanceof HTMLElement)) return;

    const updateLayout = () => {
      const rootRect = root.getBoundingClientRect();
      const image = nodeDom.querySelector("img");
      const imageRect = image?.getBoundingClientRect() ?? nodeDom.getBoundingClientRect();
      const toolbar = imageToolbarRef.current;
      const toolbarWidth = toolbar?.offsetWidth ?? Math.min(root.clientWidth, 520);
      const toolbarHeight = toolbar?.offsetHeight ?? 90;
      const nextToolbarPosition = {
        left: Math.max(
          0,
          Math.min(root.clientWidth - toolbarWidth, imageRect.left - rootRect.left),
        ),
        top: Math.max(0, imageRect.top - rootRect.top - toolbarHeight - 8),
      };
      setImageToolbarPosition((current) =>
        current?.left === nextToolbarPosition.left &&
        current.top === nextToolbarPosition.top
          ? current
          : nextToolbarPosition,
      );
      setImageLayout((current) =>
        current?.width === imageRect.width &&
        current.height === imageRect.height &&
        current.containerWidth === editor.view.dom.clientWidth
          ? current
          : {
              width: imageRect.width,
              height: imageRect.height,
              containerWidth: editor.view.dom.clientWidth,
            },
      );
    };

    const layoutFrame = window.requestAnimationFrame(updateLayout);
    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateLayout);
    resizeObserver?.observe(root);
    resizeObserver?.observe(nodeDom);
    const image = nodeDom.querySelector("img");
    if (image) resizeObserver?.observe(image);
    window.addEventListener("resize", updateLayout);
    window.addEventListener("scroll", updateLayout, true);
    return () => {
      window.cancelAnimationFrame(layoutFrame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", updateLayout);
      window.removeEventListener("scroll", updateLayout, true);
    };
  }, [editor, revision, selectedImagePosition]);

  useEffect(() => {
    if (!editor || normalizedInitial.success) return;
    editor.setEditable(false);
  }, [editor, normalizedInitial.success]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  function updateBlockType(value: string) {
    if (!editor) return;
    if (value === "paragraph") editor.chain().focus().setParagraph().run();
    if (value === "heading-1") {
      editor.chain().focus().toggleHeading({ level: 1 }).run();
    }
    if (value === "heading-2") {
      editor.chain().focus().toggleHeading({ level: 2 }).run();
    }
    if (value === "heading-3") {
      editor.chain().focus().toggleHeading({ level: 3 }).run();
    }
  }

  function insertSelectedImage() {
    if (!editor) return;
    const selected = selectedGalleryImage;
    if (!selected) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: "galleryImage",
        attrs: {
          galleryId: selected.id,
          alt: selectedGalleryImageAlt.trim().slice(0, 300),
          caption: selected.caption?.trim().slice(0, 500) ?? "",
          alignment: "center",
          sizeMode: "preset",
          sizePreset: "full",
          src: selected.src,
        },
      })
      .run();
  }

  function updateSelectedImageAttributes(
    attrs: Record<string, string | number | null>,
  ) {
    if (!editor) return;
    const position = selectedImagePositionRef.current;
    if (position === null) return;
    const selectedNode = editor.state.doc.nodeAt(position);
    if (selectedNode?.type.name !== "galleryImage") return;
    editor
      .chain()
      .setNodeSelection(position)
      .updateAttributes("galleryImage", attrs)
      .run();
  }

  function setImageAlignment(alignment: MediaImageAlignment) {
    updateSelectedImageAttributes({ alignment });
  }

  function setImagePreset(sizePreset: MediaImageSizePreset) {
    updateSelectedImageAttributes({
      sizeMode: "preset",
      sizePreset,
      width: null,
      height: null,
      widthUnit: null,
      widthPercent: null,
    });
  }

  function resetImageSize() {
    updateSelectedImageAttributes({
      sizeMode: "natural",
      sizePreset: null,
      width: null,
      height: null,
      widthUnit: null,
      widthPercent: null,
    });
  }

  function removeSelectedImage() {
    if (!editor) return;
    const position = selectedImagePositionRef.current;
    if (position === null) return;
    editor.chain().setNodeSelection(position).deleteSelection().run();
  }

  function applyCustomImageWidth() {
    const position = selectedImagePositionRef.current;
    if (!editor || position === null) return;
    const rawWidth = customImageWidth.trim();
    const value = Number(rawWidth);
    const contentWidth = Math.max(
      MIN_MEDIA_IMAGE_WIDTH,
      Math.floor(editor.view.dom.clientWidth),
    );
    const maxWidth = Math.min(MAX_MEDIA_IMAGE_WIDTH, contentWidth);
    const minWidth = Math.min(MIN_MEDIA_IMAGE_WIDTH, maxWidth);
    if (!rawWidth || !Number.isInteger(value) || !Number.isFinite(value)) {
      setImageWidthError("Masukkan ukuran gambar berupa bilangan bulat yang valid.");
      return;
    }

    if (customImageWidthUnit === "px") {
      if (value < minWidth || value > maxWidth) {
        setImageWidthError(`Ukuran pixel harus antara ${minWidth} dan ${maxWidth} px.`);
        return;
      }
      const selectedNode = editor.state.doc.nodeAt(position);
      if (selectedNode?.type.name !== "galleryImage") return;
      const nodeWidth = selectedNode.attrs.width;
      const nodeHeight = selectedNode.attrs.height;
      const nodeDom = editor.view.nodeDOM(position);
      const image = nodeDom instanceof HTMLElement ? nodeDom.querySelector("img") : null;
      const aspectRatio =
        image?.naturalWidth && image.naturalHeight
          ? image.naturalWidth / image.naturalHeight
          : typeof nodeWidth === "number" &&
              typeof nodeHeight === "number" &&
              nodeHeight > 0
            ? nodeWidth / nodeHeight
            : imageLayout?.width && imageLayout.height
              ? imageLayout.width / imageLayout.height
              : 4 / 3;
      updateSelectedImageAttributes({
        sizeMode: "custom",
        sizePreset: null,
        widthUnit: "px",
        widthPercent: null,
        width: value,
        height: Math.max(1, Math.round(value / aspectRatio)),
      });
      setImageWidthError("");
      return;
    }

    const minPercent = Math.min(
      100,
      Math.ceil((minWidth / contentWidth) * 100),
    );
    if (value < minPercent || value > 100) {
      setImageWidthError(`Ukuran persentase harus antara ${minPercent} dan 100%.`);
      return;
    }
    updateSelectedImageAttributes({
      sizeMode: "custom",
      sizePreset: null,
      widthUnit: "percent",
      widthPercent: value,
      width: null,
      height: null,
    });
    setImageWidthError("");
  }

  function insertVideo() {
    if (!editor) return;
    const video = parseMediaVideoUrl(videoUrl);
    if (!video) {
      setVideoError("Masukkan URL YouTube atau Vimeo yang valid.");
      return;
    }
    editor
      .chain()
      .focus()
      .insertContent({ type: "videoEmbed", attrs: video })
      .run();
    setVideoUrl("");
    setVideoError("");
  }

  function findNextMatch() {
    if (!editor || !findText.trim()) return;
    const matches = findTextMatches(editor, findText.trim());
    const next =
      matches.find((match) => match.from > editor.state.selection.from) ??
      matches[0];
    if (next) {
      editor.chain().focus().setTextSelection(next).run();
    }
  }

  function replaceCurrentMatch() {
    if (!editor || !findText.trim()) return;
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, "");
    if (selectedText.toLocaleLowerCase() === findText.trim().toLocaleLowerCase()) {
      editor.chain().focus().insertContent(replaceText).run();
    }
    findNextMatch();
  }

  function replaceAllMatches() {
    if (!editor || !findText.trim()) return;
    const matches = findTextMatches(editor, findText.trim());
    for (const match of matches.reverse()) {
      editor.commands.insertContentAt(match, replaceText);
    }
  }

  function updateLink() {
    if (!editor) return;
    const currentHref = editor.getAttributes("link").href ?? "";
    const value = window.prompt("Masukkan URL tautan", currentHref);
    if (value === null) return;
    const href = value.trim();
    if (!href) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    if (!isSafeMediaLink(href)) {
      setContentError("Tautan harus menggunakan HTTPS, HTTP, email, telepon, atau path lokal.");
      return;
    }
    setContentError("");
    editor.chain().focus().setLink({ href }).run();
  }

  function handleEditorKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      setShowFindReplace(true);
    }
  }

  const activeBlock = editor?.isActive("heading", { level: 1 })
    ? "heading-1"
    : editor?.isActive("heading", { level: 2 })
      ? "heading-2"
      : editor?.isActive("heading", { level: 3 })
        ? "heading-3"
        : "paragraph";
  const activeAlignment = (["left", "center", "right"] as const).find(
    (alignment) =>
      editor?.isActive("paragraph", { textAlign: alignment }) ||
      editor?.isActive("heading", { textAlign: alignment }),
  );
  const activeImagePresentation = selectedImageAttrs
    ? getMediaImagePresentation(selectedImageAttrs)
    : null;
  const imageWidthForInput =
    customImageWidthUnit === "px"
      ? Math.min(MAX_MEDIA_IMAGE_WIDTH, Math.max(MIN_MEDIA_IMAGE_WIDTH, imageLayout?.containerWidth ?? MIN_MEDIA_IMAGE_WIDTH))
      : 100;
  const imageMinimumPercent = Math.max(
    10,
    Math.min(
      100,
      Math.ceil(
        (Math.min(
          MIN_MEDIA_IMAGE_WIDTH,
          imageLayout?.containerWidth ?? MIN_MEDIA_IMAGE_WIDTH,
        ) /
          Math.max(1, imageLayout?.containerWidth ?? MIN_MEDIA_IMAGE_WIDTH)) *
          100,
      ),
    ),
  );
  const activeImageSizeLabel = activeImagePresentation
    ? activeImagePresentation.sizeMode === "natural"
      ? "Natural"
      : activeImagePresentation.sizeMode === "preset"
        ? `${activeImagePresentation.sizePreset} (${activeImagePresentation.widthValue}%)`
        : `${activeImagePresentation.widthValue} ${activeImagePresentation.widthUnit}`
    : "";
  const overCharacterLimit = characterCount > MAX_MEDIA_CONTENT_CHARS;

  return (
    <div
      className={`${styles.editor} zas-media-block-editor${isFullscreen ? " is-fullscreen" : ""}`}
      onKeyDownCapture={handleEditorKeyDown}
      ref={editorRootRef}
    >
      <input name="content" type="hidden" value={encodedContent} />

      <div aria-label="Article editor toolbar" className="zas-media-editor-toolbar" role="toolbar">
        <label className={styles.headingControl} data-tooltip="Heading" title="Heading">
          <select
            aria-label="Heading"
            onChange={(event) => updateBlockType(event.currentTarget.value)}
            value={activeBlock}
          >
            <option value="paragraph">Paragraph</option>
            <option value="heading-1">Heading 1</option>
            <option value="heading-2">Heading 2</option>
            <option value="heading-3">Heading 3</option>
          </select>
        </label>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Bold"
          aria-pressed={editor?.isActive("bold") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleBold().run()}
          type="button"
        >
          <Bold aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Italic"
          aria-pressed={editor?.isActive("italic") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          type="button"
        >
          <Italic aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Underline"
          aria-pressed={editor?.isActive("underline") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
          type="button"
        >
          <UnderlineIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Strikethrough"
          aria-pressed={editor?.isActive("strike") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleStrike().run()}
          type="button"
        >
          <Strikethrough aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Subscript"
          aria-pressed={editor?.isActive("subscript") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleSubscript().run()}
          type="button"
        >
          <SubscriptIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Superscript"
          aria-pressed={editor?.isActive("superscript") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleSuperscript().run()}
          type="button"
        >
          <SuperscriptIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Bullet List"
          aria-pressed={editor?.isActive("bulletList") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          type="button"
        >
          <List aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Numbered List"
          aria-pressed={editor?.isActive("orderedList") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          type="button"
        >
          <ListOrdered aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Block Quote"
          aria-pressed={editor?.isActive("blockquote") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          type="button"
        >
          <Quote aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Code Block"
          aria-pressed={editor?.isActive("codeBlock") ?? false}
          disabled={!editor}
          onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          type="button"
        >
          <Code aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Horizontal Divider"
          disabled={!editor}
          onClick={() => editor?.chain().focus().setHorizontalRule().run()}
          type="button"
        >
          <SeparatorHorizontal aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Align left"
          tooltip="Text Alignment: left"
          aria-pressed={activeAlignment === "left"}
          disabled={!editor}
          onClick={() => editor?.chain().focus().setTextAlign("left").run()}
          type="button"
        >
          <AlignLeft aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Align center"
          tooltip="Text Alignment: center"
          aria-pressed={activeAlignment === "center"}
          disabled={!editor}
          onClick={() => editor?.chain().focus().setTextAlign("center").run()}
          type="button"
        >
          <AlignCenter aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Align right"
          tooltip="Text Alignment: right"
          aria-pressed={activeAlignment === "right"}
          disabled={!editor}
          onClick={() => editor?.chain().focus().setTextAlign("right").run()}
          type="button"
        >
          <AlignRight aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Insert Link"
          aria-pressed={editor?.isActive("link") ?? false}
          disabled={!editor}
          onClick={updateLink}
          type="button"
        >
          <LinkIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <label className="zas-media-editor-color" data-tooltip="Text Color" title="Text Color">
          <span className="zas-media-editor-sr-only">Text color</span>
          <input
            aria-label="Text color"
            defaultValue="#1b263b"
            onChange={(event) =>
              editor?.chain().focus().setColor(event.currentTarget.value).run()
            }
            type="color"
          />
        </label>
        <label
          className="zas-media-editor-color"
          data-tooltip="Text Background Color"
          title="Text Background Color"
        >
          <span className="zas-media-editor-sr-only">Text background color</span>
          <input
            aria-label="Text background color"
            defaultValue="#fff2a8"
            onChange={(event) =>
              editor?.chain().focus().setBackgroundColor(event.currentTarget.value).run()
            }
            type="color"
          />
        </label>
        <EditorToolButton
          label="Highlight"
          aria-pressed={editor?.isActive("highlight") ?? false}
          disabled={!editor}
          onClick={() =>
            editor?.chain().focus().toggleHighlight({ color: "#fff2a8" }).run()
          }
          type="button"
        >
          <Highlighter aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Insert Table"
          aria-pressed={editor?.isActive("table") ?? false}
          disabled={!editor}
          onClick={() =>
            editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
          type="button"
        >
          <TableIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Insert Image"
          disabled={!editor || galleryImages.length === 0}
          onClick={insertSelectedImage}
          type="button"
        >
          <ImageIcon aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Embed Video"
          disabled={!editor}
          onClick={() => setVideoError(videoError ? "" : "Masukkan URL YouTube atau Vimeo di bawah.")}
          type="button"
        >
          <Video aria-hidden="true" size={16} />
        </EditorToolButton>
        <span aria-orientation="vertical" className={styles.toolbarSeparator} role="separator" />
        <EditorToolButton
          label="Find & Replace"
          aria-pressed={showFindReplace}
          onClick={() => setShowFindReplace((value) => !value)}
          type="button"
        >
          <Search aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Undo"
          disabled={!editor?.can().undo()}
          onClick={() => editor?.chain().focus().undo().run()}
          type="button"
        >
          <Undo aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label="Redo"
          disabled={!editor?.can().redo()}
          onClick={() => editor?.chain().focus().redo().run()}
          type="button"
        >
          <Redo aria-hidden="true" size={16} />
        </EditorToolButton>
        <EditorToolButton
          label={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          onClick={() => setIsFullscreen((value) => !value)}
          type="button"
        >
          {isFullscreen ? (
            <Minimize aria-hidden="true" size={16} />
          ) : (
            <Maximize aria-hidden="true" size={16} />
          )}
        </EditorToolButton>
      </div>

      {editor &&
        selectedImagePosition !== null &&
        selectedImageAttrs &&
        imageToolbarPosition && (
          <div
            aria-label="Selected image controls"
            className={styles.imageContextToolbar}
            ref={imageToolbarRef}
            role="toolbar"
            style={{
              left: imageToolbarPosition.left,
              top: imageToolbarPosition.top,
            }}
          >
            <div aria-label="Image alignment" className={styles.imageToolbarGroup}>
              <EditorToolButton
                label="Align image left"
                aria-pressed={activeImagePresentation?.alignment === "left"}
                onClick={() => setImageAlignment("left")}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
              >
                <AlignLeft aria-hidden="true" size={15} />
              </EditorToolButton>
              <EditorToolButton
                label="Align image center"
                aria-pressed={activeImagePresentation?.alignment === "center"}
                onClick={() => setImageAlignment("center")}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
              >
                <AlignCenter aria-hidden="true" size={15} />
              </EditorToolButton>
              <EditorToolButton
                label="Align image right"
                aria-pressed={activeImagePresentation?.alignment === "right"}
                onClick={() => setImageAlignment("right")}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
              >
                <AlignRight aria-hidden="true" size={15} />
              </EditorToolButton>
            </div>

            <div aria-label="Image size presets" className={styles.imageToolbarGroup}>
              {(
                [
                  ["small", "Small"],
                  ["medium", "Medium"],
                  ["large", "Large"],
                  ["full", "Full Width"],
                ] as const
              ).map(([preset, label]) => (
                <EditorToolButton
                  key={preset}
                  label={`Set image size to ${label} (${MEDIA_IMAGE_PRESET_WIDTHS[preset]}%)`}
                  aria-pressed={
                    activeImagePresentation?.sizeMode === "preset" &&
                    activeImagePresentation.sizePreset === preset
                  }
                  onClick={() => setImagePreset(preset)}
                  onMouseDown={(event) => event.preventDefault()}
                  type="button"
                >
                  {label}
                </EditorToolButton>
              ))}
            </div>

            <div aria-label="Custom image width" className={styles.imageCustomWidth}>
              <label>
                <span>Custom width</span>
                <input
                  aria-label="Custom image width value"
                  max={customImageWidthUnit === "px" ? imageWidthForInput : 100}
                  min={customImageWidthUnit === "px" ? MIN_MEDIA_IMAGE_WIDTH : imageMinimumPercent}
                  onChange={(event) => {
                    setCustomImageWidth(event.currentTarget.value);
                    setImageWidthError("");
                  }}
                  step={1}
                  type="number"
                  value={customImageWidth}
                />
              </label>
              <select
                aria-label="Custom image width unit"
                onChange={(event) => {
                  const unit = event.currentTarget.value as "px" | "percent";
                  const containerWidth = Math.max(
                    1,
                    imageLayout?.containerWidth ?? editor.view.dom.clientWidth,
                  );
                  const currentWidth = imageLayout?.width ?? containerWidth;
                  setCustomImageWidth(
                    String(
                      unit === "px"
                        ? Math.round(currentWidth)
                        : Math.max(10, Math.min(100, Math.round((currentWidth / containerWidth) * 100))),
                    ),
                  );
                  setCustomImageWidthUnit(unit);
                  setImageWidthError("");
                }}
                value={customImageWidthUnit}
              >
                <option value="px">px</option>
                <option value="percent">%</option>
              </select>
              <EditorToolButton
                label="Apply custom image width"
                onClick={applyCustomImageWidth}
                onMouseDown={(event) => event.preventDefault()}
                type="button"
              >
                Apply
              </EditorToolButton>
            </div>

            <span aria-live="polite" className={styles.imageSizeReadout}>
              {imageLayout?.width
                ? `Rendered: ${Math.round(imageLayout.width)} × ${Math.round(imageLayout.height)} px · ${activeImageSizeLabel}`
                : `Image size: ${activeImageSizeLabel}`}
            </span>
            {imageWidthError && (
              <span className={styles.imageWidthError} role="alert">
                {imageWidthError}
              </span>
            )}

            <EditorToolButton
              label="Reset image size"
              onClick={resetImageSize}
              onMouseDown={(event) => event.preventDefault()}
              type="button"
            >
              <Undo aria-hidden="true" size={15} /> Reset Size
            </EditorToolButton>
            <EditorToolButton
              label="Remove image"
              onClick={removeSelectedImage}
              onMouseDown={(event) => event.preventDefault()}
              type="button"
            >
              <Trash2 aria-hidden="true" size={15} /> Remove Image
            </EditorToolButton>
          </div>
        )}

      <div className="zas-media-editor-insert-row">
        <label>
          <span className="zas-media-editor-sr-only">Choose gallery image</span>
          <select
            aria-label="Choose gallery image"
            onChange={(event) => {
              const nextId = event.currentTarget.value;
              setSelectedImageId(nextId);
              setImageAlt(galleryImages.find((image) => image.id === nextId)?.name ?? "");
            }}
            value={selectedGalleryImageId}
          >
            {galleryImages.length ? (
              galleryImages.map((image) => (
                <option key={image.id} value={image.id}>
                  {image.name}
                </option>
              ))
            ) : (
              <option value="">No gallery images</option>
            )}
          </select>
        </label>
        <input
          aria-label="Image alternative text"
          maxLength={300}
          onChange={(event) => setImageAlt(event.currentTarget.value)}
          placeholder="Image alternative text"
          value={imageAlt}
        />
        <EditorToolButton
          label="Insert image"
          className="zas-admin-secondary-button"
          disabled={!galleryImages.length || !editor}
          onClick={insertSelectedImage}
          type="button"
        >
          <ImageIcon aria-hidden="true" size={15} /> Insert image
        </EditorToolButton>
        <EditorToolButton
          label="Upload gallery photo"
          className="zas-admin-secondary-button"
          onClick={onRequestGalleryUpload}
          type="button"
        >
          <Plus aria-hidden="true" size={15} /> Upload gallery photo
        </EditorToolButton>
      </div>

      {editor?.isActive("table") && (
        <div aria-label="Table controls" className="zas-media-editor-table-controls">
          <EditorToolButton label="Add column before" onClick={() => editor.chain().focus().addColumnBefore().run()} type="button">
            Add column
          </EditorToolButton>
          <EditorToolButton label="Add column after" onClick={() => editor.chain().focus().addColumnAfter().run()} type="button">
            Add column after
          </EditorToolButton>
          <EditorToolButton label="Delete column" onClick={() => editor.chain().focus().deleteColumn().run()} type="button">
            Delete column
          </EditorToolButton>
          <EditorToolButton label="Add row before" onClick={() => editor.chain().focus().addRowBefore().run()} type="button">
            Add row
          </EditorToolButton>
          <EditorToolButton label="Add row after" onClick={() => editor.chain().focus().addRowAfter().run()} type="button">
            Add row after
          </EditorToolButton>
          <EditorToolButton label="Delete row" onClick={() => editor.chain().focus().deleteRow().run()} type="button">
            Delete row
          </EditorToolButton>
          <EditorToolButton label="Toggle header row" onClick={() => editor.chain().focus().toggleHeaderRow().run()} type="button">
            Toggle header
          </EditorToolButton>
          <EditorToolButton label="Delete table" onClick={() => editor.chain().focus().deleteTable().run()} type="button">
            <Trash2 aria-hidden="true" size={14} /> Delete table
          </EditorToolButton>
        </div>
      )}

      {showFindReplace && (
        <div aria-label="Find and replace" className="zas-media-editor-find">
          <input
            aria-label="Find text"
            onChange={(event) => setFindText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                findNextMatch();
              }
            }}
            placeholder="Find"
            value={findText}
          />
          <input
            aria-label="Replace with"
            onChange={(event) => setReplaceText(event.currentTarget.value)}
            placeholder="Replace with"
            value={replaceText}
          />
          <EditorToolButton label="Find next" onClick={findNextMatch} type="button">Find next</EditorToolButton>
          <EditorToolButton label="Replace current match" onClick={replaceCurrentMatch} type="button">Replace</EditorToolButton>
          <EditorToolButton label="Replace all matches" onClick={replaceAllMatches} type="button">Replace all</EditorToolButton>
          <EditorToolButton label="Close find and replace" onClick={() => setShowFindReplace(false)} type="button">
            ×
          </EditorToolButton>
        </div>
      )}

      {videoError && (
        <div className="zas-media-editor-video-form">
          <label>
            Video URL
            <input
              onChange={(event) => setVideoUrl(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  insertVideo();
                }
              }}
              placeholder="https://youtu.be/... or https://vimeo.com/..."
              value={videoUrl}
            />
          </label>
          <EditorToolButton label="Embed video" disabled={!editor} onClick={insertVideo} type="button">Embed video</EditorToolButton>
          <EditorToolButton label="Cancel video embed" onClick={() => setVideoError("")} type="button">Cancel</EditorToolButton>
          {videoError !== "Masukkan URL YouTube atau Vimeo di bawah." && (
            <p role="alert">{videoError}</p>
          )}
        </div>
      )}

      {!normalizedInitial.success && (
        <div className="zas-media-editor-warning" role="alert">
          <p>Konten ini menggunakan format yang tidak dapat diedit oleh editor ini.</p>
          <EditorToolButton
            label="Replace with blank document"
            className="zas-admin-secondary-button"
            onClick={() => {
              editor?.setEditable(true);
              editor?.commands.setContent(EMPTY_DOCUMENT);
              setContentError("");
            }}
            type="button"
          >
            Replace with blank document
          </EditorToolButton>
        </div>
      )}

      <div className="zas-media-editor-canvas">
        <EditorContent editor={editor} />
      </div>

      <div className="zas-media-editor-status">
        <span>{wordCount.toLocaleString()} words</span>
        <span>
          {characterCount.toLocaleString()} / {MAX_MEDIA_CONTENT_CHARS.toLocaleString()} characters
        </span>
        {overCharacterLimit && <span role="alert">Article is over the character limit.</span>}
      </div>
      {(contentError || fieldError) && (
        <p className="zas-admin-field-error" id="media-content-error" role="alert">
          {contentError || fieldError}
        </p>
      )}
    </div>
  );
}
