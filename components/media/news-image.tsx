"use client";

import Image from "next/image";
import { useState } from "react";

type NewsImageProps = {
  src: string;
  alt: string;
  className: string;
  fallbackClassName: string;
  width: number;
  height: number;
  sizes: string;
  preload?: boolean;
};

export function NewsImage({
  src,
  alt,
  className,
  fallbackClassName,
  width,
  height,
  sizes,
  preload = false,
}: NewsImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (failedSrc === src) {
    return (
      <div
        aria-label={alt ? `${alt} image unavailable` : "Article image unavailable"}
        className={fallbackClassName}
        role="img"
      >
        <span>Image unavailable</span>
      </div>
    );
  }

  return (
    <Image
      alt={alt}
      className={className}
      height={height}
      onError={() => setFailedSrc(src)}
      preload={preload}
      sizes={sizes}
      src={src}
      unoptimized
      width={width}
    />
  );
}
