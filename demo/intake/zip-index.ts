/**
 * zip 의 항목 목록. `Blob` 의 끝(중앙 디렉터리)만 읽어 목록을 만들고, 항목의 내용은 필요할 때 읽는다. 저장만 한
 * 항목은 잘라 내고(`Blob.slice`), 압축한 항목은 `DecompressionStream('deflate-raw')` 로 푼다. 늦게 읽는
 * 모듈(`ingest.ts`)에서만 가져온다.
 *
 * 받지 않는 것: ZIP64, 암호를 건 항목, deflate 가 아닌 압축. 시퀀스의 프레임 파일에는 쓸 일이 없다.
 */

export interface ZipEntry {
  /** zip 안의 경로(`a/b/000.laz`). 폴더 항목은 목록에 넣지 않는다. */
  name: string;
  /** 풀었을 때의 크기. */
  size: number;
  /** 0 저장, 8 deflate. */
  method: 0 | 8;
  compressedSize: number;
  /** 로컬 헤더의 위치. 내용은 그 헤더 뒤에 있다. */
  localHeaderOffset: number;
}

export type ZipErrorKind = 'notZip' | 'zip64' | 'encrypted' | 'method';

export class ZipError extends Error {
  readonly kind: ZipErrorKind;
  constructor(kind: ZipErrorKind, message: string) {
    super(message);
    this.name = 'ZipError';
    this.kind = kind;
  }
}

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_SIZE = 22;
/** 끝 레코드 뒤의 주석은 64 KiB 까지다. */
const EOCD_SEARCH = EOCD_SIZE + 0xffff;

async function bytesOf(blob: Blob): Promise<DataView> {
  return new DataView(await blob.arrayBuffer());
}

/** 항목 이름. 플래그 11 이 없으면 CP437 이지만 프레임 이름은 ASCII 라 UTF-8 로 읽어도 같다. */
function decodeName(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/** zip 의 항목 목록을 읽는다. zip 이 아니거나 받지 않는 꼴이면 `ZipError` 를 던진다. */
export async function readZipIndex(blob: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, blob.size - EOCD_SEARCH);
  const tail = await bytesOf(blob.slice(tailStart));
  let eocd = -1;
  for (let i = tail.byteLength - EOCD_SIZE; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('notZip', 'no end of central directory');
  if (eocd >= 20 && tail.getUint32(eocd - 20, true) === ZIP64_LOCATOR_SIGNATURE) {
    throw new ZipError('zip64', 'ZIP64 is not supported');
  }
  const entryCount = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('zip64', 'ZIP64 is not supported');
  }
  if (cdOffset + cdSize > blob.size)
    throw new ZipError('notZip', 'central directory out of range');

  const cd = await bytesOf(blob.slice(cdOffset, cdOffset + cdSize));
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < entryCount; i++) {
    if (at + 46 > cd.byteLength || cd.getUint32(at, true) !== CENTRAL_SIGNATURE) {
      throw new ZipError('notZip', 'broken central directory');
    }
    const flags = cd.getUint16(at + 8, true);
    const method = cd.getUint16(at + 10, true);
    const compressedSize = cd.getUint32(at + 20, true);
    const size = cd.getUint32(at + 24, true);
    const nameLength = cd.getUint16(at + 28, true);
    const extraLength = cd.getUint16(at + 30, true);
    const commentLength = cd.getUint16(at + 32, true);
    const localHeaderOffset = cd.getUint32(at + 42, true);
    const name = decodeName(
      new Uint8Array(cd.buffer, cd.byteOffset + at + 46, nameLength)
    );
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    if (flags & 0x1) throw new ZipError('encrypted', `encrypted entry: ${name}`);
    if (
      compressedSize === 0xffffffff ||
      size === 0xffffffff ||
      localHeaderOffset === 0xffffffff
    ) {
      throw new ZipError('zip64', 'ZIP64 is not supported');
    }
    if (method !== 0 && method !== 8) {
      throw new ZipError('method', `unsupported compression ${method}: ${name}`);
    }
    entries.push({name, size, method, compressedSize, localHeaderOffset});
  }
  return entries;
}

/** 항목 하나의 내용을 읽는다. */
export async function readZipEntry(blob: Blob, entry: ZipEntry): Promise<Blob> {
  const header = await bytesOf(
    blob.slice(entry.localHeaderOffset, entry.localHeaderOffset + 30)
  );
  if (header.byteLength < 30 || header.getUint32(0, true) !== LOCAL_SIGNATURE) {
    throw new ZipError('notZip', `broken local header: ${entry.name}`);
  }
  const start =
    entry.localHeaderOffset +
    30 +
    header.getUint16(26, true) +
    header.getUint16(28, true);
  const data = blob.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).blob();
}

const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});

/** 이름의 자연 정렬(숫자를 수로 비교한다. `2.pcd` 가 `10.pcd` 앞이다). */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}
