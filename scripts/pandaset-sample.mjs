/**
 * PandaSet 라이다 한 프레임을 데모 샘플로 만든다(`public/samples/pandaset/`). 원본은 www.cvp.run 의 3D 편집기
 * 그림이 쓰는 것과 같다(`public/mockdata/pandaset-points.bin` · `pandaset-meta.json`, 시퀀스 001 · 프레임 40 ·
 * 점 6만 개).
 *
 *   ./node scripts/pandaset-sample.mjs <pandaset-points.bin> <pandaset-meta.json> <출력 폴더>
 *
 * 만드는 것:
 * - `pandaset-001-040.ply`: 이진 PLY. `x y z`(float, m) · `intensity`(uchar)
 * - `pandaset.cvp.json`: 라벨(CVP 매니페스트). 점별 분류를 클래스마다 `point_segmentation`(RLE)으로, 큐보이드를
 *   `cuboid` 로 싣는다. 분류와 큐보이드에 모두 쓰는 클래스는 `any` 다
 * - `thumb.png`: 위에서 본 그림(분류 색)
 *
 * 원본은 Z-up(x 오른쪽 · y 앞 · z 위)이다. 3D 편집기는 처음에 Y-up 으로 열므로 Y-up(x 오른쪽 · y 위 · z 뒤)으로
 * 돌린다: (x, y, z) → (x, z, -y). 큐보이드의 치수는 [dx, dz, dy], 회전은 Z 축 요(yaw)가 Y 축 회전 [0, yaw, 0]
 * 이 된다(three 의 Euler 'XYZ', `src/lib/point-cloud-cuboid.ts`).
 */
import {Buffer} from 'node:buffer';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {argv, exit, stdout} from 'node:process';
import {crc32, deflateSync} from 'node:zlib';

const [pointsPath, metaPath, outDir] = argv.slice(2);
if (!pointsPath || !metaPath || !outDir) {
  stdout.write(
    '사용법: ./node scripts/pandaset-sample.mjs <pandaset-points.bin> <pandaset-meta.json> <출력 폴더>\n'
  );
  exit(1);
}

/** www.cvp.run 의 그림과 같은 SemanticKITTI 풍 색(원본 분류 번호 `src` → 색). */
const COLORS = {
  4: '#6E6E6E',
  5: '#00AF00',
  6: '#96F050',
  7: '#FF00FF',
  8: '#FF96FF',
  9: '#FF96FF',
  10: '#FF96FF',
  11: '#4B004B',
  13: '#6496F5',
  14: '#501EB4',
  18: '#1E3C96',
  19: '#FF3CDC',
  20: '#FF3CDC',
  24: '#FF8C1E',
  30: '#FF1E1E',
  36: '#FF0000',
  37: '#FF7828',
  38: '#FF7828',
  41: '#FFC800',
  42: '#969696',
};

const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
const raw = readFileSync(pointsPath);
const count = meta.count;
const RECORD = 8;
if (raw.length !== count * RECORD)
  throw new Error('점 파일의 길이가 meta.count 와 다르다');

// 점: Z-up → Y-up.
const positions = new Float32Array(count * 3);
const intensity = new Uint8Array(count);
const label = new Uint8Array(count);
for (let i = 0; i < count; i++) {
  const at = i * RECORD;
  const x = raw.readInt16LE(at) * meta.scale;
  const y = raw.readInt16LE(at + 2) * meta.scale;
  const z = raw.readInt16LE(at + 4) * meta.scale;
  positions.set([x, z, -y], i * 3);
  intensity[i] = raw[at + 6];
  label[i] = raw[at + 7];
}

mkdirSync(outDir, {recursive: true});
const PLY_NAME = 'pandaset-001-040.ply';

// 이진 PLY.
{
  const header = [
    'ply',
    'format binary_little_endian 1.0',
    'comment PandaSet sequence 001 frame 40 (Hesai & Scale AI, CC BY 4.0), Y-up',
    `element vertex ${count}`,
    'property float x',
    'property float y',
    'property float z',
    'property uchar intensity',
    'end_header',
    '',
  ].join('\n');
  const body = Buffer.alloc(count * 13);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) body.writeFloatLE(positions[i * 3 + k], i * 13 + k * 4);
    body[i * 13 + 12] = intensity[i];
  }
  writeFileSync(
    join(outDir, PLY_NAME),
    Buffer.concat([Buffer.from(header, 'latin1'), body])
  );
}

/** 0/1 소속을 RLE(0 부터 센 길이들의 uint32 LE, base64)로. 편집기의 `maskToRle` 과 같다. */
function maskToRle(mask) {
  const runs = [];
  let current = 0;
  let len = 0;
  for (const v of mask) {
    if (v === current) len++;
    else {
      runs.push(len);
      current = v;
      len = 1;
    }
  }
  runs.push(len);
  return Buffer.from(Uint32Array.from(runs).buffer).toString('base64');
}

const round = v => Math.round(v * 1000) / 1000;
const cuboidLabels = new Set(meta.cuboids.map(c => c.label));
const classes = meta.classes.map(c => ({
  name: c.name,
  color: COLORS[c.src] ?? '#808080',
  geometry_type: cuboidLabels.has(c.name) ? 'any' : 'point_segmentation',
  settings: {},
}));
const known = new Set(classes.map(c => c.name));
for (const name of cuboidLabels) {
  if (!known.has(name)) throw new Error(`분류에 없는 큐보이드 클래스: ${name}`);
}

const annotations = [
  ...meta.classes
    .filter(c => c.count > 0)
    .map(c => ({
      sample_name: PLY_NAME,
      class_name: c.name,
      geometry_type: 'point_segmentation',
      geometry: {rle: maskToRle(Array.from(label, v => (v === c.id ? 1 : 0))), count},
    })),
  ...meta.cuboids.map(c => ({
    sample_name: PLY_NAME,
    class_name: c.label,
    geometry_type: 'cuboid',
    geometry: {
      position: [c.x, c.z, -c.y].map(round),
      dimensions: [c.dx, c.dz, c.dy].map(round),
      rotation: [0, round(c.yaw), 0],
    },
  })),
];
writeFileSync(
  join(outDir, 'pandaset.cvp.json'),
  `${JSON.stringify({
    version: 1,
    source: 'PandaSet sequence 001 frame 40 (www.cvp.run mock data), Y-up',
    classes,
    samples: [{name: PLY_NAME}],
    annotations,
  })}\n`
);

// 위에서 본 미리보기(512 × 256, 가로 x · 세로 -y(앞이 위), 80 m × 40 m).
{
  const W = 512;
  const H = 256;
  const SPAN = 80;
  const rgb = Buffer.alloc(W * H * 3, 0x10);
  const table = meta.classes.map(c => {
    const hex = COLORS[c.src] ?? '#808080';
    return [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
  });
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const forward = -positions[i * 3 + 2];
    const px = Math.floor(((x + SPAN / 2) / SPAN) * W);
    const py = Math.floor(((SPAN / 4 - forward) / (SPAN / 2)) * H);
    // 점 하나를 2 × 2 로 찍는다(1 px 이면 듬성하다).
    for (const [ox, oy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const qx = px + ox;
      const qy = py + oy;
      if (qx < 0 || qx >= W || qy < 0 || qy >= H) continue;
      rgb.set(table[label[i]] ?? [128, 128, 128], (qy * W + qx) * 3);
    }
  }
  const rows = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++)
    rgb.copy(rows, y * (1 + W * 3) + 1, y * W * 3, (y + 1) * W * 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  writeFileSync(
    join(outDir, 'thumb.png'),
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(rows, {level: 9})),
      chunk('IEND', Buffer.alloc(0)),
    ])
  );
}

stdout.write(
  `${outDir}: 점 ${count}개 · 클래스 ${classes.length}개 · 라벨 ${annotations.length}개\n`
);
