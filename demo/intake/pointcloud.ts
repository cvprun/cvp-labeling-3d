/**
 * 놓인 파일이 포인트 클라우드인지 가린다. 받는 확장자는 labeling.cvp.run 의 포인트 클라우드 데이터셋과 같다
 * (`constants/datasetTypes.ts`). 파일은 읽지 않고 그대로 둔다. 편집기가 열 때 `getSampleContent` 로 받아 푼다.
 */

/** 확장자(소문자, 점 없이). */
export const POINT_CLOUD_EXTENSIONS = [
  'ply',
  'pcd',
  'las',
  'laz',
  'npy',
  'txt',
  'xyz',
  'csv',
  'slk',
] as const;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** 포인트 클라우드 확장자인가. 확장자가 없으면 아니다(MIME 으로는 ASCII 를 가리지 못한다). */
export function isPointCloudFile(name: string): boolean {
  return (POINT_CLOUD_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

/** 샘플 행의 `mime_type`. 브라우저가 모르면 `application/octet-stream` 이다. */
export function pointCloudMimeOf(file: File): string {
  return file.type || 'application/octet-stream';
}
