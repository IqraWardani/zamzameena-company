export function isAdminSessionRevisionCurrent(
  sessionRevision: string | null,
  currentRevision: string | null,
): boolean {
  return sessionRevision === currentRevision;
}
