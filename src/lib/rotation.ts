/**
 * 큐보이드 회전(three 의 Euler 'XYZ', 라디안)의 보간. 큐보이드 기하(`point-cloud-cuboid.ts`)처럼 three 없이
 * 수만 다루므로 jsdom 시험에서 그대로 돈다. 식은 three 의 `Quaternion.setFromEuler` ·
 * `Matrix4.makeRotationFromQuaternion` · `Euler.setFromRotationMatrix` 와 같다.
 */

export type EulerXYZ = [number, number, number];
/** 쿼터니언 [x, y, z, w]. */
export type Quat = [number, number, number, number];

/** 한 축만 도는 회전으로 볼 때, 나머지 두 축 성분의 허용 오차(라디안). */
const AXIS_EPSILON = 1e-9;

export function eulerToQuat([x, y, z]: EulerXYZ): Quat {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

export function quatToEuler([x, y, z, w]: Quat): EulerXYZ {
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  const m11 = 1 - (yy + zz);
  const m12 = xy - wz;
  const m13 = xz + wy;
  const m22 = 1 - (xx + zz);
  const m23 = yz - wx;
  const m32 = yz + wx;
  const m33 = 1 - (xx + yy);
  const ry = Math.asin(Math.min(1, Math.max(-1, m13)));
  if (Math.abs(m13) < 0.9999999) {
    return [Math.atan2(-m23, m33), ry, Math.atan2(-m12, m11)];
  }
  // 짐벌 잠금(피치 ±90°): z 를 0 으로 두고 x 에 몬다.
  return [Math.atan2(m32, m22), ry, 0];
}

/** 쿼터니언 구면 보간. 두 회전 사이의 짧은 길로 간다. */
export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let [bx, by, bz, bw] = b;
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
    cos = -cos;
  }
  if (cos > 0.9995) {
    // 거의 같은 회전: 선형으로 잇고 정규화한다.
    const out: Quat = [
      a[0] + (bx - a[0]) * t,
      a[1] + (by - a[1]) * t,
      a[2] + (bz - a[2]) * t,
      a[3] + (bw - a[3]) * t,
    ];
    const len = Math.hypot(...out) || 1;
    return [out[0] / len, out[1] / len, out[2] / len, out[3] / len];
  }
  const theta = Math.acos(cos);
  const sin = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sin;
  const wb = Math.sin(t * theta) / sin;
  return [
    a[0] * wa + bx * wb,
    a[1] * wa + by * wb,
    a[2] * wa + bz * wb,
    a[3] * wa + bw * wb,
  ];
}

/** 각의 차를 (-π, π] 로 접는다. */
export function wrapAngle(delta: number): number {
  const TAU = Math.PI * 2;
  let d = ((delta % TAU) + TAU) % TAU;
  if (d > Math.PI) d -= TAU;
  return d;
}

/** 두 회전이 모두 한 축만 돌면 그 축(0 · 1 · 2)을, 아니면 null 을 준다. 모두 0 이면 0 이다. */
function singleAxis(a: EulerXYZ, b: EulerXYZ): 0 | 1 | 2 | null {
  for (const axis of [0, 1, 2] as const) {
    const others = [0, 1, 2].filter(i => i !== axis);
    if (
      others.every(i => Math.abs(a[i]) < AXIS_EPSILON && Math.abs(b[i]) < AXIS_EPSILON)
    ) {
      return axis;
    }
  }
  return null;
}

/**
 * 두 회전 사이를 `t`(0 … 1)로 잇는다. 둘 다 한 축만 돌면(라이다 상자의 요가 흔하다) 그 각을 짧은 쪽으로 직접 잇고
 * 꼴(`[0, yaw, 0]`)을 지킨다. 그 밖에는 쿼터니언 구면 보간을 쓴다.
 */
export function interpolateEulerXYZ(a: EulerXYZ, b: EulerXYZ, t: number): EulerXYZ {
  const axis = singleAxis(a, b);
  if (axis !== null) {
    const out: EulerXYZ = [0, 0, 0];
    out[axis] = a[axis] + wrapAngle(b[axis] - a[axis]) * t;
    return out;
  }
  return quatToEuler(slerpQuat(eulerToQuat(a), eulerToQuat(b), t));
}
