"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  archiveMediaPost,
  updateMediaPost,
  type MediaArchiveActionState,
  type MediaFormActionState,
} from "@/app/admin/media/actions";

const initialArchiveState: MediaArchiveActionState = {};
const initialPublishState: MediaFormActionState = {};

export function MediaRowActions({
  mediaId,
  title,
  isArchived,
  isDraft,
  canManage,
}: {
  mediaId: string;
  title: string;
  isArchived: boolean;
  isDraft: boolean;
  canManage: boolean;
}) {
  const [archiveState, archiveAction, archivePending] = useActionState(
    archiveMediaPost.bind(null, mediaId),
    initialArchiveState,
  );
  const [publishState, publishAction, publishPending] = useActionState(
    updateMediaPost.bind(null, mediaId),
    initialPublishState,
  );
  const publishError =
    Object.values(publishState.fieldErrors ?? {})[0] ?? publishState.error;

  if (!canManage) {
    return <span className="zas-admin-table-secondary">Read only</span>;
  }

  return (
    <div className="zas-media-row-actions">
      {!isArchived && (
        <>
          <Link
            className="zas-admin-small-button zas-media-row-button"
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
              className="zas-admin-danger-button zas-media-archive-button zas-media-row-button"
              disabled={archivePending}
              type="submit"
            >
              {archivePending ? "Mengarsipkan..." : "Archive"}
            </button>
          </form>
        </>
      )}
      {!isArchived && isDraft && (
        <form action={publishAction}>
          <input name="returnToList" type="hidden" value="1" />
          <input name="submitIntent" type="hidden" value="publish" />
          <button
            aria-label={`Publish ${title}`}
            className="zas-admin-small-button zas-media-row-button zas-media-publish-button"
            disabled={publishPending}
            type="submit"
          >
            {publishPending ? "Menerbitkan..." : "Publish"}
          </button>
        </form>
      )}
      {isArchived && <span className="zas-admin-table-secondary">Diarsipkan</span>}
      {publishError && (
        <span className="zas-admin-field-error" role="alert">
          {publishError}
        </span>
      )}
      {archiveState.error && (
        <span className="zas-admin-field-error" role="alert">
          {archiveState.error}
        </span>
      )}
    </div>
  );
}
