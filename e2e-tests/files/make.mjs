/**
 * E2E 준비물을 만든다(`./node e2e-tests/files/make.mjs`). 결과 파일을 커밋한다. Node 내장 모듈만 쓰고, 다시 만들어도
 * 같은 파일이 나온다. `grid.laz` 는 따로 만든다(`make-laz.py`, LAZ 압축에 laspy · lazrs 가 필요하다).
 *
 * - scene.{ply,pcd,las,npy,xyz}: 같은 장면을 형식만 달리 담는다. 점 2,407개(바닥 41 × 41 = 1,681개, 0.25 m 간격 +
 *   1 m 상자 겉면 726개). PLY 는 ASCII 에 RGB(바닥 회색 · 상자 빨강), PCD 는 ASCII xyz, LAS 는 1.2 · 포인트 형식 0
 *   (분류: 바닥 2 · 상자 6), NPY 는 float32 (N, 3), XYZ 는 공백으로 나눈 xyz
 * - photo.png: 텍스처로 붙일 8 × 8 RGB 이미지
 * - scan.e57: 모르는 형식(데모가 건너뛴다)
 * - seq.zip: 시퀀스 하나. 프레임 5개(`seq/000.xyz` … `seq/004.xyz`, deflate). 바닥 21 × 21 = 441개에 프레임 i 마다
 *   x 로 움직이는 막대 (i + 1) × 20 개를 더해 점 수가 프레임마다 다르다(461 · 481 · 501 · 521 · 541)
 */
import {Buffer} from 'node:buffer';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {stdout} from 'node:process';
import {crc32, deflateRawSync, deflateSync} from 'node:zlib';

const DIR = import.meta.dirname;
const write = (name, data) => writeFileSync(join(DIR, name), data);

/** [x, y, z, r, g, b] */
const points = [];
for (let i = 0; i <= 40; i++) {
  for (let j = 0; j <= 40; j++)
    points.push([i * 0.25 - 5, j * 0.25 - 5, 0, 120, 120, 120]);
}
for (let a = 0; a <= 10; a++) {
  for (let b = 0; b <= 10; b++) {
    const u = a / 10;
    const v = b / 10;
    for (const [x, y, z] of [
      [u, v, 0],
      [u, v, 1],
      [u, 0, v],
      [u, 1, v],
      [0, u, v],
      [1, u, v],
    ]) {
      points.push([2 + x, 2 + y, 0.05 + z, 220, 60, 60]);
    }
  }
}
const n = points.length;
const lines = rows => `${rows.join('\n')}\n`;
const xyz = p => p.slice(0, 3).join(' ');

write(
  'scene.ply',
  lines([
    'ply',
    'format ascii 1.0',
    `element vertex ${n}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header',
    ...points.map(p => p.join(' ')),
  ])
);

write(
  'scene.pcd',
  lines([
    '# .PCD v0.7',
    'VERSION 0.7',
    'FIELDS x y z',
    'SIZE 4 4 4',
    'TYPE F F F',
    'COUNT 1 1 1',
    `WIDTH ${n}`,
    'HEIGHT 1',
    'VIEWPOINT 0 0 0 1 0 0 0',
    `POINTS ${n}`,
    'DATA ascii',
    ...points.map(xyz),
  ])
);

write('scene.xyz', lines(points.map(xyz)));

// NPY 1.0: 매직 · 판 · 머리 길이(u16) · 머리(64 바이트 경계까지 공백, 끝은 줄바꿈) · 자료.
{
  const dict = `{'descr': '<f4', 'fortran_order': False, 'shape': (${n}, 3), }`;
  const start = Math.ceil((10 + dict.length + 1) / 64) * 64;
  const header = `${dict.padEnd(start - 11, ' ')}\n`;
  const npy = Buffer.alloc(start + n * 12);
  npy.write('\x93NUMPY', 0, 'latin1');
  npy[6] = 1;
  npy[7] = 0;
  npy.writeUInt16LE(header.length, 8);
  npy.write(header, 10, 'latin1');
  points.forEach((p, i) => {
    for (let k = 0; k < 3; k++) npy.writeFloatLE(p[k], start + i * 12 + k * 4);
  });
  write('scene.npy', npy);
}

// LAS 1.2, 포인트 형식 0(20 바이트), 머리 227 바이트, VLR 없음.
{
  const HEADER = 227;
  const RECORD = 20;
  const scale = 0.001;
  const las = Buffer.alloc(HEADER + n * RECORD);
  las.write('LASF', 0, 'latin1');
  las[24] = 1; // 판 1.2
  las[25] = 2;
  las.write('cvp-labeling-3d e2e', 58, 'latin1'); // 만든 소프트웨어(32 바이트)
  las.writeUInt16LE(HEADER, 94);
  las.writeUInt32LE(HEADER, 96); // 점 자료의 시작
  las.writeUInt32LE(0, 100); // VLR 수
  las[104] = 0; // 포인트 형식
  las.writeUInt16LE(RECORD, 105);
  las.writeUInt32LE(n, 107);
  las.writeUInt32LE(n, 111); // 첫 반사 수
  for (let k = 0; k < 3; k++) {
    las.writeDoubleLE(scale, 131 + k * 8);
    las.writeDoubleLE(0, 155 + k * 8);
  }
  const bounds = [0, 1, 2].flatMap(k => {
    const values = points.map(p => p[k]);
    return [Math.max(...values), Math.min(...values)];
  });
  bounds.forEach((v, i) => las.writeDoubleLE(v, 179 + i * 8));
  points.forEach((p, i) => {
    const at = HEADER + i * RECORD;
    for (let k = 0; k < 3; k++) las.writeInt32LE(Math.round(p[k] / scale), at + k * 4);
    las.writeUInt16LE(100, at + 12); // 세기
    las[at + 14] = 0b00001001; // 반사 1 / 1
    las[at + 15] = p[3] > 200 ? 6 : 2; // 분류: 건물 · 지면
  });
  write('scene.las', las);
}

// PNG: 8 × 8 RGB, 칸마다 색이 다르다.
{
  const size = 8;
  const raw = Buffer.alloc(size * (1 + size * 3));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 3);
    for (let x = 0; x < size; x++) {
      raw[row + 1 + x * 3] = x * 32;
      raw[row + 2 + x * 3] = y * 32;
      raw[row + 3 + x * 3] = 160;
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 비트 깊이
  ihdr[9] = 2; // RGB
  write(
    'photo.png',
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw, {level: 9})),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}

write('scan.e57', 'ASTM-E57 placeholder\n');

/** 저장(0) 대신 deflate(8)로 담은 zip. 시각은 0(1980-01-01)으로 두어 다시 만들어도 같다. */
function zip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const {name, data} of entries) {
    const raw = Buffer.from(data);
    const body = deflateRawSync(raw, {level: 9});
    const fileName = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x21, 12); // 1980-01-01
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(fileName.length, 26);
    parts.push(head, fileName, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, fileName);
    offset += 30 + fileName.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const frames = [0, 1, 2, 3, 4].map(i => {
  const rows = [];
  for (let a = 0; a <= 20; a++) {
    for (let b = 0; b <= 20; b++) rows.push(`${a * 0.5 - 5} ${b * 0.5 - 5} 0`);
  }
  for (let k = 0; k < (i + 1) * 20; k++) rows.push(`${i - 2} 0 ${0.1 + k * 0.02}`);
  return {
    name: `seq/${String(i).padStart(3, '0')}.xyz`,
    data: lines(rows),
    count: rows.length,
  };
});
write('seq.zip', zip(frames));

stdout.write(`scene.* ${n} points\n`);
stdout.write(`seq.zip ${frames.map(f => f.count).join(' / ')} points\n`);
