// Minimal browser-side ZIP reader/writer. The writer emits STORED (no
// compression) entries — point-cloud .npy payloads are already binary and we
// favour zero-dependency, fast packing. The reader handles STORED and DEFLATE
// (via the browser's DecompressionStream). Mirrors src/worker/lib/zip.ts.

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Pack entries into a STORED (uncompressed) ZIP archive. */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  const meta: Array<{
    nameBytes: Uint8Array;
    crc: number;
    size: number;
    offset: number;
  }> = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const header = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0, true);
    dv.setUint16(8, 0, true); // stored
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, entry.data.length, true);
    dv.setUint32(22, entry.data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);
    header.set(nameBytes, 30);
    locals.push(header, entry.data);
    meta.push({nameBytes, crc, size: entry.data.length, offset});
    offset += header.length + entry.data.length;
  }

  let centralSize = 0;
  for (const m of meta) {
    const entry = new Uint8Array(46 + m.nameBytes.length);
    const dv = new DataView(entry.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, 0, true);
    dv.setUint16(14, 0, true);
    dv.setUint32(16, m.crc, true);
    dv.setUint32(20, m.size, true);
    dv.setUint32(24, m.size, true);
    dv.setUint16(28, m.nameBytes.length, true);
    dv.setUint16(30, 0, true);
    dv.setUint16(32, 0, true);
    dv.setUint16(34, 0, true);
    dv.setUint16(36, 0, true);
    dv.setUint32(38, 0, true);
    dv.setUint32(42, m.offset, true);
    entry.set(m.nameBytes, 46);
    centrals.push(entry);
    centralSize += entry.length;
  }

  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(8, meta.length, true);
  edv.setUint16(10, meta.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const buf of locals) {
    out.set(buf, pos);
    pos += buf.length;
  }
  for (const entry of centrals) {
    out.set(entry, pos);
    pos += entry.length;
  }
  out.set(eocd, pos);
  return out;
}

async function inflate(deflated: Uint8Array): Promise<Uint8Array> {
  // TypeScript 6 의 Blob 은 ArrayBuffer 위의 뷰만 받는다.
  const stream = new Blob([deflated as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/** Parse a ZIP archive into its entries (STORED and DEFLATE supported). */
export async function readZip(input: ArrayBuffer | Uint8Array): Promise<ZipEntry[]> {
  const buffer = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Not a ZIP file (EOCD not found)');

  const numEntries = dv.getUint16(eocdOffset + 10, true);
  const centralOffset = dv.getUint32(eocdOffset + 16, true);

  const entries: ZipEntry[] = [];
  let p = centralOffset;
  for (let i = 0; i < numEntries; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) {
      throw new Error('Invalid central directory entry');
    }
    const method = dv.getUint16(p + 10, true);
    const compressedSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buffer.subarray(p + 46, p + 46 + nameLen));

    if (dv.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error('Invalid local file header');
    }
    const lfNameLen = dv.getUint16(localOffset + 26, true);
    const lfExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lfNameLen + lfExtraLen;
    const chunk = buffer.subarray(dataStart, dataStart + compressedSize);

    let data: Uint8Array;
    if (method === 0) {
      data = new Uint8Array(chunk);
    } else if (method === 8) {
      data = await inflate(chunk);
    } else {
      throw new Error(`Unsupported compression method ${method} for ${name}`);
    }

    entries.push({name, data});
    p += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}
