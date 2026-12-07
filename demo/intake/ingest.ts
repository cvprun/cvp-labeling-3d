/**
 * 놓인 파일을 스토어에 넣는다. 포인트 클라우드를 모두 샘플로 더한 뒤에 `.json`(CVP)을 적용한다. 그래야 놓인
 * 순서와 무관하게 CVP 의 라벨이 같은 이름의 샘플을 찾는다.
 *
 * 시퀀스(docs/guides/host-port.md "시퀀스"): zip 하나는 시퀀스 하나다(안의 포인트 클라우드를 이름의 자연 정렬로
 * 프레임으로 둔다). `folders` 로 준 폴더도 폴더마다 시퀀스 하나다. Pointcept 묶음(`coord.npy` 가 든 zip)은 지금처럼
 * 건너뛴다.
 */
import type {DroppedFolder} from '~/chrome/files';
import {looksLikeCvp, parseCvpText} from '~/cvp/parse';
import {
  addPointClouds,
  addSequences,
  applyCvp,
  type ApplyCvpResult,
  type SequenceInput,
} from '~/host/actions';
import type {DemoState, Store} from '~/host/store';
import {isPointCloudFile} from '~/intake/pointcloud';
import {naturalCompare, readZipEntry, readZipIndex, ZipError} from '~/intake/zip-index';

export type IntakeSkipReason =
  'unsupported' | 'notCvp' | 'noFrames' | 'badZip' | 'zip64' | 'encrypted';

export interface IntakeSkip {
  file: string;
  reason: IntakeSkipReason;
}

export interface IngestSummary {
  added: number;
  duplicates: string[];
  skipped: IntakeSkip[];
  /** CVP 파일을 하나라도 적용했으면 그 합계. */
  cvp: ApplyCvpResult | null;
}

export function isCvpFile(name: string): boolean {
  return /\.json$/i.test(name);
}

export function isZipFile(name: string): boolean {
  return /\.zip$/i.test(name);
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** 프레임으로 볼 경로인가. macOS 가 넣는 `__MACOSX/` 와 숨은 파일은 뺀다. */
function isFramePath(path: string): boolean {
  const base = baseName(path);
  return (
    !path.startsWith('__MACOSX/') && !base.startsWith('.') && isPointCloudFile(base)
  );
}

/** zip 을 시퀀스로 읽는다. 시퀀스가 아니면 건너뛴 까닭을 준다. */
async function zipSequence(file: File): Promise<SequenceInput | IntakeSkipReason> {
  let entries;
  try {
    entries = await readZipIndex(file);
  } catch (error) {
    if (error instanceof ZipError) {
      return error.kind === 'zip64'
        ? 'zip64'
        : error.kind === 'encrypted'
          ? 'encrypted'
          : 'badZip';
    }
    throw error;
  }
  // Pointcept 묶음(coord/color/segment .npy)은 시퀀스가 아니다.
  if (entries.some(entry => baseName(entry.name) === 'coord.npy')) return 'unsupported';
  const frames = entries
    .filter(entry => isFramePath(entry.name))
    .sort((a, b) => naturalCompare(a.name, b.name));
  if (frames.length === 0) return 'noFrames';
  return {
    name: file.name,
    mimeType: file.type || 'application/zip',
    fileSize: file.size,
    source: file,
    frames: frames.map(entry => ({
      name: entry.name,
      read: () => readZipEntry(file, entry),
    })),
  };
}

/** 폴더 안의 포인트 클라우드 수. 2개 이상이면 앱이 "파일마다 / 시퀀스 하나" 를 묻는다. */
export function folderCloudCount(folder: DroppedFolder): number {
  return folder.files.filter(item => isFramePath(item.path)).length;
}

/** 폴더를 시퀀스로 읽는다. 포인트 클라우드가 아닌 파일(CVP 등)은 낱개로 돌려준다. */
function folderSequence(folder: DroppedFolder): {
  sequence: SequenceInput | null;
  rest: File[];
} {
  const clouds = folder.files
    .filter(item => isFramePath(item.path))
    .sort((a, b) => naturalCompare(a.path, b.path));
  const rest = folder.files.filter(item => !isFramePath(item.path)).map(i => i.file);
  if (clouds.length === 0) return {sequence: null, rest};
  return {
    sequence: {
      name: folder.name,
      mimeType: 'application/octet-stream',
      fileSize: clouds.reduce((sum, item) => sum + item.file.size, 0),
      frames: clouds.map(item => ({
        name: item.path,
        read: () => Promise.resolve(item.file as Blob),
      })),
    },
    rest,
  };
}

async function readCvp(file: File) {
  const text = await file.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  return looksLikeCvp(json) ? parseCvpText(text) : null;
}

export async function ingestFiles(
  store: Store<DemoState>,
  files: readonly File[],
  options: {
    /** 시퀀스로 넣을 폴더. 폴더 안의 포인트 클라우드가 아닌 파일은 낱개 파일처럼 다룬다. */
    folders?: readonly DroppedFolder[];
  } = {}
): Promise<IngestSummary> {
  const skipped: IntakeSkip[] = [];
  const clouds: File[] = [];
  const cvpFiles: File[] = [];
  const sequences: SequenceInput[] = [];
  const loose = [...files];
  for (const folder of options.folders ?? []) {
    const {sequence, rest} = folderSequence(folder);
    if (sequence) sequences.push(sequence);
    loose.push(...rest);
  }
  for (const file of loose) {
    if (isPointCloudFile(file.name)) clouds.push(file);
    else if (isCvpFile(file.name)) cvpFiles.push(file);
    else if (isZipFile(file.name)) {
      const read = await zipSequence(file);
      if (typeof read === 'string') skipped.push({file: file.name, reason: read});
      else sequences.push(read);
    } else skipped.push({file: file.name, reason: 'unsupported'});
  }
  const single = addPointClouds(store, clouds);
  const multi = addSequences(store, sequences);
  const added = single.added + multi.added;
  const duplicates = [...single.duplicates, ...multi.duplicates];

  let cvp: ApplyCvpResult | null = null;
  for (const file of cvpFiles) {
    const parsed = await readCvp(file);
    if (!parsed) {
      skipped.push({file: file.name, reason: 'notCvp'});
      continue;
    }
    const applied = applyCvp(store, parsed);
    cvp = cvp
      ? {
          samples: cvp.samples + applied.samples,
          annotations: cvp.annotations + applied.annotations,
          extras: cvp.extras + applied.extras,
          classes: cvp.classes + applied.classes,
          unmatched: cvp.unmatched + applied.unmatched,
          invalid: cvp.invalid + applied.invalid,
        }
      : applied;
  }
  return {added, duplicates, skipped, cvp};
}
