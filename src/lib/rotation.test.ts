import {Euler, Quaternion} from 'three';
import {describe, expect, it} from 'vitest';

import {
  eulerToQuat,
  interpolateEulerXYZ,
  quatToEuler,
  slerpQuat,
  wrapAngle,
  type EulerXYZ,
} from '@/lib/rotation';

const SAMPLES: EulerXYZ[] = [
  [0, 0, 0],
  [0.3, -0.7, 1.2],
  [-2.5, 0.4, 3],
  [1.1, 1.4, -0.2],
  [0, 2.8, 0],
];

function closeArray(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 9));
}

/** 같은 회전인지(부호가 반대인 쿼터니언도 같다). */
function sameRotation(a: EulerXYZ, b: EulerXYZ) {
  const qa = new Quaternion().setFromEuler(new Euler(...a, 'XYZ'));
  const qb = new Quaternion().setFromEuler(new Euler(...b, 'XYZ'));
  expect(Math.abs(qa.dot(qb))).toBeCloseTo(1, 9);
}

describe('rotation', () => {
  it.each(SAMPLES)('matches three for euler (%s, %s, %s) both ways', (x, y, z) => {
    const q = new Quaternion().setFromEuler(new Euler(x, y, z, 'XYZ'));
    closeArray(eulerToQuat([x, y, z]), [q.x, q.y, q.z, q.w]);
    const e = new Euler().setFromQuaternion(q, 'XYZ');
    closeArray(quatToEuler([q.x, q.y, q.z, q.w]), [e.x, e.y, e.z]);
  });

  it('matches three slerp', () => {
    const a = new Quaternion().setFromEuler(new Euler(0.3, -0.7, 1.2));
    const b = new Quaternion().setFromEuler(new Euler(-2.5, 0.4, 3));
    for (const t of [0, 0.25, 0.5, 0.9, 1]) {
      const q = a.clone().slerp(b, t);
      const ours = slerpQuat([a.x, a.y, a.z, a.w], [b.x, b.y, b.z, b.w], t);
      const dot = ours[0] * q.x + ours[1] * q.y + ours[2] * q.z + ours[3] * q.w;
      expect(Math.abs(dot)).toBeCloseTo(1, 9);
    }
  });

  it('wraps an angle difference into (-π, π]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(1.5 * Math.PI)).toBeCloseTo(-0.5 * Math.PI);
    expect(wrapAngle(-7)).toBeCloseTo(-7 + 2 * Math.PI);
  });

  it('turns a yaw the short way across ±π and keeps the single-axis form', () => {
    const a: EulerXYZ = [0, 3, 0];
    const b: EulerXYZ = [0, -3, 0];
    const mid = interpolateEulerXYZ(a, b, 0.5);
    expect(mid[0]).toBe(0);
    expect(mid[2]).toBe(0);
    // 3 → -3 은 2π-6 ≈ 0.283 rad 를 돈다. 가운데는 π 다.
    expect(Math.cos(mid[1])).toBeCloseTo(-1, 9);
    expect(Math.abs(mid[1] - 3)).toBeLessThan(0.2);
  });

  it('keeps a yaw past 90° as a yaw instead of flipping the other axes', () => {
    const mid = interpolateEulerXYZ([0, 1.4, 0], [0, 2.2, 0], 0.5);
    closeArray(mid, [0, 1.8, 0]);
  });

  it('slerps a rotation on several axes and lands on both ends', () => {
    const a: EulerXYZ = [0.3, -0.7, 1.2];
    const b: EulerXYZ = [-0.5, 0.4, 2];
    sameRotation(interpolateEulerXYZ(a, b, 0), a);
    sameRotation(interpolateEulerXYZ(a, b, 1), b);
    const qa = new Quaternion().setFromEuler(new Euler(...a));
    const qb = new Quaternion().setFromEuler(new Euler(...b));
    const mid = new Euler().setFromQuaternion(qa.clone().slerp(qb, 0.5));
    sameRotation(interpolateEulerXYZ(a, b, 0.5), [mid.x, mid.y, mid.z]);
  });

  it.each([Math.PI / 2, -Math.PI / 2])('stays finite at a pitch of %s', pitch => {
    const out = interpolateEulerXYZ([0.2, pitch, 0.1], [0.4, pitch, -0.3], 0.5);
    expect(out.every(Number.isFinite)).toBe(true);
    const back = quatToEuler(eulerToQuat([0.2, pitch, 0.1]));
    expect(back.every(Number.isFinite)).toBe(true);
    sameRotation(back, [0.2, pitch, 0.1]);
  });
});
