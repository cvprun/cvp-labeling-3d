import {crc32, deflateRawSync} from 'node:zlib';

/**
 * 시험용 zip 을 만든다. `deflate` 가 참이면 항목을 deflate 로 압축한다. `zip64` · `encrypted` 는 받지 않는 꼴을
 * 흉내 낸다(끝 레코드 앞에 ZIP64 위치 레코드 / 항목의 암호 플래그).
 */
export function makeZip(
  entries: ReadonlyArray<{name: string; data: string | Uint8Array}>,
  options: {deflate?: boolean; zip64?: boolean; encrypted?: boolean} = {}
): Uint8Array<ArrayBuffer> {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = Buffer.from(entry.data);
    const body = options.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(entry.name);
    const method = options.deflate ? 8 : 0;
    const flags = options.encrypted ? 1 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  const locator = Buffer.alloc(options.zip64 ? 20 : 0);
  if (options.zip64) locator.writeUInt32LE(0x07064b50, 0);
  const out = Buffer.concat([...locals, cd, locator, end]);
  const bytes = new Uint8Array(out.length);
  bytes.set(out);
  return bytes;
}

export function zipFile(
  name: string,
  entries: ReadonlyArray<{name: string; data: string | Uint8Array}>,
  options?: Parameters<typeof makeZip>[1]
): File {
  return new File([makeZip(entries, options)], name, {type: 'application/zip'});
}
