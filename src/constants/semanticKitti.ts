/**
 * SemanticKITTI semantic class ids → canonical names, used to pre-fill the
 * label-import mapping dialog when class names match. Source: semantic-kitti
 * API's `semantic-kitti.yaml` (labels section).
 */
export const SEMANTIC_KITTI_LABELS: Record<number, string> = {
  0: 'unlabeled',
  1: 'outlier',
  10: 'car',
  11: 'bicycle',
  13: 'bus',
  15: 'motorcycle',
  16: 'on-rails',
  18: 'truck',
  20: 'other-vehicle',
  30: 'person',
  31: 'bicyclist',
  32: 'motorcyclist',
  40: 'road',
  44: 'parking',
  48: 'sidewalk',
  49: 'other-ground',
  50: 'building',
  51: 'fence',
  52: 'other-structure',
  60: 'lane-marking',
  70: 'vegetation',
  71: 'trunk',
  72: 'terrain',
  80: 'pole',
  81: 'traffic-sign',
  99: 'other-object',
};
