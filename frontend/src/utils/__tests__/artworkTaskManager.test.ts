import { describe, expect, it } from 'vitest';
import {
  findOrphanedTaskArtworkIds,
  IMAGE_PIPELINE_ACTION_LABELS,
  isAbortError,
} from '@/utils/artworkTaskManager';

describe('artworkTaskManager', () => {
  it('detects orphaned task IDs when artworks are deleted while preserving active siblings', () => {
    const activeTaskIds = ['art_1', 'art_2', 'art_3'];
    const currentArtworkIds = ['art_1', 'art_3', 'art_4'];

    expect(findOrphanedTaskArtworkIds(activeTaskIds, currentArtworkIds)).toEqual(['art_2']);
    expect(findOrphanedTaskArtworkIds(['art_1'], ['art_1', 'art_2'])).toEqual([]);
    expect(findOrphanedTaskArtworkIds(['art_1', 'art_2'], [])).toEqual(['art_1', 'art_2']);
  });

  it('recognizes AbortError instances and plain abort-shaped errors', () => {
    expect(isAbortError(new DOMException('The operation was aborted.', 'AbortError'))).toBe(true);
    expect(isAbortError({ name: 'AbortError' })).toBe(true);
    expect(isAbortError(new Error('Network failed'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
  });

  it('provides concise labels for every image pipeline action', () => {
    expect(IMAGE_PIPELINE_ACTION_LABELS['remove-bg']).toBe('Remove BG');
    expect(IMAGE_PIPELINE_ACTION_LABELS['auto-trace']).toBe('Auto Die-Cut');
    expect(IMAGE_PIPELINE_ACTION_LABELS['quick-trace']).toBe('Trace');
  });
});
