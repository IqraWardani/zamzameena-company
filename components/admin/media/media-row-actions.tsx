"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  archiveMediaPost,
  type MediaArchiveActionState,
} from "@/app/admin/media/actions";

const initialArchiveState: MediaArchiveActionState = {};

export function MediaRowActions({
  mediaId,
  title,
  isArchived,
  canManage,
}: {
  mediaId: string;
  title: string;
  isArchived: boolean;
  canManage: boolean;
}) {
  const [state, archiveAction, pending] = useActionState(
    archiveMediaPost.bind(null, mediaId),
    initialArchiveState,
  );

  if (!canManage) {
    return <span className="zas-admin-table-secondary">Read only</span>;
  }

  return (
    <div className="zas-media-row-actions">
      {!isArchived && (
        <>
          <Link
            className="zas-admin-small-button"
            href={`/admin/media/${encodeURIComponent(mediaId)}/edit`}
          >
            Edit
          </Link>
          <form
            action={archiveAction}
            onSubmit={(event) => {
              if (
                !window.confirm(
                  `Arsipkan "${title}"? Media yang diarsipkan tidak akan tampil di daftar default maupun website publik.`,
                )
              ) {
                event.preventDefault();
              }
            }}
          >
            <button
              className="zas-admin-danger-button zas-media-archive-button"
              disabled={pending}
              type="submit"
            >
              {pending ? "Mengarsipkan..." : "Archive"}
            </button>
          </form>
        </>
      )}
      {isArchived && <span className="zas-admin-table-secondary">Diarsipkan</span>}
      {state.error && (
        <span className="zas-admin-field-error" role="alert">
          {state.error}
        </span>
      )}
    </div>
  );
}
