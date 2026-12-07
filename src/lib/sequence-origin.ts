/**
 * 시퀀스 프레임의 좌표 맞추기. LAS · LAZ 읽기는 큰 지리 좌표를 float32 로 담으려고 파일마다 머리의 경계 최솟값을
 * 빼는데(`origin`), 이 값은 프레임마다 다르다. 그대로 두면 프레임을 넘길 때 장면이 흔들리고 한 프레임의 라벨이 다음
 * 프레임과 맞지 않는다. 그래서 시퀀스는 모든 프레임을 첫 프레임(0)의 이동량에 맞춘다. 라벨은 단일 LAS 처럼 그
 * 좌표계(첫 프레임 파일의 최솟값이 원점)다. 이동량이 없는 형식(PLY · PCD · XYZ 등)은 건드리지 않는다.
 */
import type {ParsedPointCloud} from '@/lib/point-cloud-parse';

export type CloudOrigin = readonly [number, number, number];

/** 프레임을 `reference` 이동량의 좌표로 옮긴다(제자리에서 바꾼다). `reference` 가 null 이면 파일 좌표 그대로다. */
export function shiftToOrigin(
  cloud: ParsedPointCloud,
  reference: CloudOrigin | null
): ParsedPointCloud {
  const own = cloud.origin;
  if (!own) return cloud;
  const ref = reference ?? [0, 0, 0];
  const dx = own[0] - ref[0];
  const dy = own[1] - ref[1];
  const dz = own[2] - ref[2];
  if (dx !== 0 || dy !== 0 || dz !== 0) {
    const p = cloud.positions;
    for (let i = 0; i < cloud.count; i++) {
      p[i * 3] += dx;
      p[i * 3 + 1] += dy;
      p[i * 3 + 2] += dz;
    }
  }
  cloud.origin = [ref[0], ref[1], ref[2]];
  return cloud;
}

export interface OriginAligner {
  /** 읽은 프레임을 첫 프레임의 이동량에 맞춘다. 첫 프레임을 아직 읽지 않았으면 그 머리만 읽는다. */
  align(index: number, cloud: ParsedPointCloud): Promise<ParsedPointCloud>;
}

/**
 * `readFirstOrigin` 은 첫 프레임을 아직 읽지 않았는데 다른 프레임이 먼저 왔을 때 한 번 부른다(첫 프레임 파일의
 * 이동량, 없는 형식이면 null). 실패하면 다음 프레임에서 다시 부른다.
 */
export function createOriginAligner(
  readFirstOrigin: () => Promise<CloudOrigin | null>
): OriginAligner {
  let first: Promise<CloudOrigin | null> | null = null;
  return {
    async align(index, cloud) {
      if (index === 0 && !first) first = Promise.resolve(cloud.origin ?? null);
      if (!cloud.origin) return cloud;
      if (!first) {
        const pending = readFirstOrigin();
        first = pending;
        pending.catch(() => {
          if (first === pending) first = null;
        });
      }
      return shiftToOrigin(cloud, await first);
    },
  };
}
