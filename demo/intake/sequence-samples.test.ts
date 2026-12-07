import {readFileSync} from 'node:fs';
import {join} from 'node:path';

import {describe, expect, it} from 'vitest';

import {isLabelFile} from '~/intake/demo-samples';
import {DEMO_SAMPLES} from '~/intake/samples';
import {readZipEntry, readZipIndex} from '~/intake/zip-index';

/**
 * 시퀀스 샘플(둘째 줄, `scripts/pandaset-sequences.py`): zip 하나(프레임 40개)와 라벨 파일 하나. 라벨이 편집기가
 * 받는 꼴(트랙의 키프레임, 프레임별 점 분할)인지 본다.
 */

const SAMPLES_DIR = join(__dirname, '..', '..', 'public', 'samples');
const SEQUENCES = DEMO_SAMPLES.slice(3);
const FRAMES = 40;

interface Annotation {
  sample_name: string;
  geometry_type: string;
  geometry: {rle?: string; count?: number};
  frame_index?: number | null;
  track_id?: string | null;
}

function manifestOf(set: (typeof SEQUENCES)[number]): {annotations: Annotation[]} {
  const path = set.files.find(isLabelFile);
  if (!path) throw new Error(`${set.id}: 라벨 파일이 없다`);
  return JSON.parse(readFileSync(join(SAMPLES_DIR, path), 'utf8')) as {
    annotations: Annotation[];
  };
}

/** 프레임마다 LAS 머리(점 수는 옛 칸 오프셋 107, 경계 최솟값은 187 · 203 · 219). */
async function frameHeaders(
  set: (typeof SEQUENCES)[number]
): Promise<Array<{count: number; min: number[]}>> {
  const path = set.files.find(p => p.endsWith('.zip'));
  if (!path) throw new Error(`${set.id}: zip 이 없다`);
  const blob = new Blob([readFileSync(join(SAMPLES_DIR, path))]);
  const entries = await readZipIndex(blob);
  expect(entries.map(e => e.name)).toEqual(
    Array.from({length: FRAMES}, (_, i) => `${String(i).padStart(3, '0')}.laz`)
  );
  return Promise.all(
    entries.map(async entry => {
      const head = new DataView(await (await readZipEntry(blob, entry)).arrayBuffer());
      expect(String.fromCharCode(...new Uint8Array(head.buffer, 0, 4))).toBe('LASF');
      return {
        count: head.getUint32(107, true),
        min: [187, 203, 219].map(at => head.getFloat64(at, true)),
      };
    })
  );
}

async function framePointCounts(set: (typeof SEQUENCES)[number]): Promise<number[]> {
  return (await frameHeaders(set)).map(h => h.count);
}

/** RLE(0 부터 센 길이들의 uint32 LE, base64)가 고르는 점의 수와 전체 길이. */
function rleOnes(rle: string): {ones: number; length: number} {
  const bytes = Uint8Array.from(atob(rle), c => c.charCodeAt(0));
  const runs = new Uint32Array(bytes.buffer);
  let ones = 0;
  let length = 0;
  runs.forEach((run, i) => {
    length += run;
    if (i % 2 === 1) ones += run;
  });
  return {ones, length};
}

describe('sequence samples', () => {
  it('fills the second row with three sequences of a zip and a label file', () => {
    expect(SEQUENCES.map(set => set.id)).toEqual([
      'pandasetIntersection',
      'pandasetStreet',
      'pandasetDriving',
    ]);
    for (const set of SEQUENCES) {
      expect(set.files.map(path => path.split('.').slice(1).join('.'))).toEqual([
        'zip',
        'cvp.json',
      ]);
    }
  });

  it.each(SEQUENCES.map(set => [set.id, set] as const))(
    '%s holds 40 LAZ frames of 15,000 points',
    async (_id, set) => {
      const counts = await framePointCounts(set);
      expect(counts).toHaveLength(FRAMES);
      for (const count of counts) {
        expect(count).toBe(15_000);
      }
    }
  );

  it.each(SEQUENCES.map(set => [set.id, set] as const))(
    '%s puts the first frame bounding minimum at the origin, so file and editor coordinates agree',
    async (_id, set) => {
      // 편집기는 LAS · LAZ 를 머리의 경계 최솟값을 빼고 읽고, 시퀀스는 모든 프레임을 첫 프레임의 것에 맞춘다.
      const [first] = await frameHeaders(set);
      expect(first.min.map(v => Math.abs(v))).toEqual([0, 0, 0]);
    }
  );

  it.each(SEQUENCES.map(set => [set.id, set] as const))(
    '%s labels tracks of two or more keyframes inside the frames, visible on frame 0',
    (_id, set) => {
      const zipName = set.files[0].split('/').pop();
      const {annotations} = manifestOf(set);
      const cuboids = annotations.filter(a => a.geometry_type === 'cuboid');
      expect(cuboids.length).toBeGreaterThan(0);
      expect(annotations.every(a => a.sample_name === zipName)).toBe(true);
      const tracks = new Map<string, number[]>();
      for (const a of cuboids) {
        expect(a.track_id).toEqual(expect.any(String));
        expect(a.frame_index).toEqual(expect.any(Number));
        tracks.set(a.track_id!, [...(tracks.get(a.track_id!) ?? []), a.frame_index!]);
      }
      for (const frames of tracks.values()) {
        expect(frames.length).toBeGreaterThanOrEqual(2);
        expect(new Set(frames).size).toBe(frames.length);
        for (const frame of frames) {
          expect(frame).toBeGreaterThanOrEqual(0);
          expect(frame).toBeLessThan(FRAMES);
        }
      }
      // 첫 프레임에 보이는 트랙(첫 키프레임이 0 인 것)이 있다.
      expect([...tracks.values()].some(frames => Math.min(...frames) === 0)).toBe(true);
    }
  );

  it.each(SEQUENCES.map(set => [set.id, set] as const))(
    '%s sizes each frame segmentation to that frame and covers every point once',
    async (id, set) => {
      const segs = manifestOf(set).annotations.filter(
        a => a.geometry_type === 'point_segmentation'
      );
      if (id !== 'pandasetDriving') {
        expect(segs).toEqual([]);
        return;
      }
      const counts = await framePointCounts(set);
      const covered = new Array<number>(FRAMES).fill(0);
      for (const seg of segs) {
        const frame = seg.frame_index!;
        expect(seg.track_id ?? null).toBeNull();
        expect(seg.geometry.count).toBe(counts[frame]);
        const {ones, length} = rleOnes(seg.geometry.rle!);
        expect(length).toBe(counts[frame]);
        covered[frame] += ones;
      }
      expect(covered).toEqual(counts);
    }
  );
});
