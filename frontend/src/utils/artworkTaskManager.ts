import type { ImagePipelineAction } from '@/types/prepress';

export interface ArtworkTaskStatus {
  artworkId: string;
  artworkName: string;
  action: ImagePipelineAction;
}

export const IMAGE_PIPELINE_ACTION_LABELS: Record<ImagePipelineAction, string> = {
  'remove-bg': 'Remove BG',
  'auto-trace': 'Auto Die-Cut',
  'quick-trace': 'Trace',
};

/**
 * Returns true when an error originates from an aborted fetch/task (AbortController.abort).
 */
export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: unknown };
  return candidate.name === 'AbortError';
}

/**
 * Find active task artwork IDs that no longer exist in the current canvas artwork list
 * so their in-flight requests can be aborted immediately.
 */
export function findOrphanedTaskArtworkIds(
  activeTaskIds: Iterable<string>,
  currentArtworkIds: Iterable<string>
): string[] {
  const existing = new Set(currentArtworkIds);
  const orphaned: string[] = [];
  for (const taskId of activeTaskIds) {
    if (!existing.has(taskId)) {
      orphaned.push(taskId);
    }
  }
  return orphaned;
}
