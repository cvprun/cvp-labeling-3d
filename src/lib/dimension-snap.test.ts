import {describe, expect, it} from 'vitest';

import {
  closestPointOnSegment,
  cuboidSnapPoints,
  DEFAULT_SNAP_SETTINGS,
  filterBySettings,
  groundSnapPoint,
  pickBestSnap,
  resolvePlacementPoint,
  vertexSnapPoints,
  type ProjectFn,
  type SnapCandidate,
} from '@/lib/dimension-snap';
import type {CuboidGeometry} from '@/types/dataset';

const unitBox: CuboidGeometry = {
  position: [0, 0, 0],
  dimensions: [2, 2, 2],
  rotation: [0, 0, 0],
};

describe('cuboidSnapPoints', () => {
  it('produces 8 corners, 12 edge midpoints, 6 face centres and the centre', () => {
    const pts = cuboidSnapPoints(unitBox);
    expect(pts).toHaveLength(27);
    expect(pts.filter(p => p.kind === 'corner')).toHaveLength(8);
    expect(pts.filter(p => p.kind === 'edge')).toHaveLength(12);
    expect(pts.filter(p => p.kind === 'face')).toHaveLength(6);
    expect(pts.filter(p => p.kind === 'center')).toHaveLength(1);
  });

  it('places the corners of an axis-aligned box at ±half-size', () => {
    const corners = cuboidSnapPoints(unitBox)
      .filter(p => p.kind === 'corner')
      .map(p => p.position);
    for (const c of corners) {
      expect(Math.abs(c[0])).toBeCloseTo(1, 12);
      expect(Math.abs(c[1])).toBeCloseTo(1, 12);
      expect(Math.abs(c[2])).toBeCloseTo(1, 12);
    }
  });

  it('offsets every point by the box position', () => {
    const moved = cuboidSnapPoints({...unitBox, position: [10, 20, 30]});
    const centre = moved.find(p => p.kind === 'center')!;
    expect(centre.position[0]).toBeCloseTo(10, 12);
    expect(centre.position[1]).toBeCloseTo(20, 12);
    expect(centre.position[2]).toBeCloseTo(30, 12);
  });

  it('rotates the snap points with the box', () => {
    // z축 90° 회전: +x 면 중심이 +y 로 간다.
    const rotated = cuboidSnapPoints({...unitBox, rotation: [0, 0, Math.PI / 2]});
    const faces = rotated.filter(p => p.kind === 'face').map(p => p.position);
    const onPlusY = faces.find(p => p[1] > 0.5 && Math.abs(p[0]) < 1e-9);
    expect(onPlusY).toBeDefined();
    // 회전해도 중심에서의 거리는 보존된다.
    for (const f of faces) {
      expect(Math.hypot(f[0], f[1], f[2])).toBeCloseTo(1, 9);
    }
  });

  it('keeps corner distance invariant under an arbitrary rotation', () => {
    const rotated = cuboidSnapPoints({
      ...unitBox,
      rotation: [0.3, -0.7, 1.1],
    });
    for (const c of rotated.filter(p => p.kind === 'corner')) {
      expect(Math.hypot(...c.position)).toBeCloseTo(Math.sqrt(3), 9);
    }
  });
});

describe('vertexSnapPoints', () => {
  it('reads a single 3D point', () => {
    const pts = vertexSnapPoints('point_3d', {x: 1, y: 2, z: 3});
    expect(pts).toHaveLength(1);
    expect(pts[0].position).toEqual([1, 2, 3]);
    expect(pts[0].source).toBe('vertex');
  });

  it('reads every polyline vertex', () => {
    const pts = vertexSnapPoints('polyline_3d', {
      points: [
        [0, 0, 0],
        [1, 1, 1],
        [2, 2, 2],
      ],
    });
    expect(pts).toHaveLength(3);
  });

  it('reads the polygon exterior ring', () => {
    const pts = vertexSnapPoints('polygon_3d', {
      exterior: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
      ],
    });
    expect(pts).toHaveLength(3);
  });

  it('skips keypoints marked absent', () => {
    const pts = vertexSnapPoints('keypoints_3d', {
      nodes: [
        {x: 0, y: 0, z: 0, visibility: 2},
        {x: 1, y: 1, z: 1, visibility: 0},
        {x: 2, y: 2, z: 2, visibility: 1},
      ],
    });
    // visibility 0 = absent 이므로 화면에 없는 점은 스냅되지 않는다.
    expect(pts).toHaveLength(2);
  });

  it('returns nothing for a geometry type it does not handle', () => {
    expect(vertexSnapPoints('cuboid', {x: 0, y: 0, z: 0})).toEqual([]);
  });
});

describe('pickBestSnap', () => {
  // 월드 좌표의 x/y 를 그대로 화면 좌표로 쓰는 단순 투영.
  const project: ProjectFn = p => ({x: p[0], y: p[1], inFront: true});

  const candidates: SnapCandidate[] = [
    {position: [0, 0, 0], source: 'cuboid', kind: 'corner'},
    {position: [100, 0, 0], source: 'cuboid', kind: 'corner'},
  ];

  it('picks the candidate nearest the cursor', () => {
    const hit = pickBestSnap(candidates, {x: 96, y: 2}, project);
    expect(hit?.position[0]).toBe(100);
  });

  it('returns null when nothing is within the threshold', () => {
    expect(pickBestSnap(candidates, {x: 50, y: 50}, project, 10)).toBeNull();
  });

  it('ignores candidates behind the camera', () => {
    const behind: ProjectFn = p => ({x: p[0], y: p[1], inFront: false});
    expect(pickBestSnap(candidates, {x: 0, y: 0}, behind)).toBeNull();
  });

  it('ignores candidates the projection cannot place', () => {
    expect(pickBestSnap(candidates, {x: 0, y: 0}, () => null)).toBeNull();
  });
});

describe('filterBySettings', () => {
  it('drops sources that are switched off', () => {
    const candidates: SnapCandidate[] = [
      {position: [0, 0, 0], source: 'cloud'},
      {position: [1, 1, 1], source: 'cuboid'},
      {position: [2, 2, 2], source: 'ground'},
    ];
    // 기본값은 ground 만 꺼져 있다.
    const kept = filterBySettings(candidates, DEFAULT_SNAP_SETTINGS);
    expect(kept.map(c => c.source)).toEqual(['cloud', 'cuboid']);
  });
});

describe('groundSnapPoint', () => {
  it('drops the up-axis component to the ground height', () => {
    expect(groundSnapPoint([1, 5, 3], 0.5, 'y').position).toEqual([1, 0.5, 3]);
    expect(groundSnapPoint([1, 5, 3], 0.5, 'z').position).toEqual([1, 5, 0.5]);
  });
});

describe('resolvePlacementPoint', () => {
  // 회귀 방지: 지면 토글은 UI 에 노출돼 있었지만 캔버스에 배선되지 않아
  // 켜도 아무 일도 하지 않았다. 배치 클릭의 우선순위(객체 스냅 > 클라우드 픽
  // > 지면 수정자)는 이 함수가 단독으로 소유한다.
  const corner: SnapCandidate = {
    position: [1, 2, 3],
    source: 'cuboid',
    kind: 'corner',
  };
  const groundOn = {...DEFAULT_SNAP_SETTINGS, ground: true};

  it('object snap wins over the cloud pick and is never pressed to ground', () => {
    let picks = 0;
    const out = resolvePlacementPoint(
      corner,
      () => {
        picks++;
        return [9, 9, 9];
      },
      groundOn,
      {height: -1, upAxis: 'z'}
    );
    expect(out).toBe(corner);
    expect(picks).toBe(0);
  });

  it('falls back to the cloud pick when nothing snaps', () => {
    const out = resolvePlacementPoint(
      null,
      () => [4, 5, 6],
      DEFAULT_SNAP_SETTINGS,
      null
    );
    expect(out).toEqual({position: [4, 5, 6], source: 'cloud'});
  });

  it('presses the cloud pick down to the ground height (z-up)', () => {
    const out = resolvePlacementPoint(null, () => [4, 5, 6], groundOn, {
      height: -1,
      upAxis: 'z',
    });
    expect(out).toEqual({position: [4, 5, -1], source: 'ground'});
  });

  it('presses the y component for y-up clouds', () => {
    const out = resolvePlacementPoint(null, () => [4, 5, 6], groundOn, {
      height: 0.5,
      upAxis: 'y',
    });
    expect(out).toEqual({position: [4, 0.5, 6], source: 'ground'});
  });

  it('leaves the pick untouched while the ground toggle is off', () => {
    const out = resolvePlacementPoint(null, () => [4, 5, 6], DEFAULT_SNAP_SETTINGS, {
      height: -1,
      upAxis: 'z',
    });
    expect(out).toEqual({position: [4, 5, 6], source: 'cloud'});
  });

  it('cloud toggle off is a miss without ever picking', () => {
    let picks = 0;
    const out = resolvePlacementPoint(
      null,
      () => {
        picks++;
        return [4, 5, 6];
      },
      {...groundOn, cloud: false},
      {height: -1, upAxis: 'z'}
    );
    expect(out).toBeNull();
    expect(picks).toBe(0);
  });

  it('a pick miss stays a miss even with ground on', () => {
    const out = resolvePlacementPoint(null, () => null, groundOn, {
      height: -1,
      upAxis: 'z',
    });
    expect(out).toBeNull();
  });

  // 회귀 방지: 지면 스냅은 클라우드 픽의 수정자이기만 해서, 스냅 대상을
  // "지면"만 켜면(포인트 OFF) 아무것도 찍히지 않았다. 픽이 없으면 커서 광선을
  // 지면 평면에 떨어뜨린 점이 독립적으로 서야 한다.
  it('ground stands alone via the ray-plane fallback when the cloud pick misses', () => {
    const out = resolvePlacementPoint(
      null,
      () => null,
      groundOn,
      {height: -1, upAxis: 'z'},
      () => [7, 8, -1]
    );
    expect(out).toEqual({position: [7, 8, -1], source: 'ground'});
  });

  it('ground works with the cloud toggle off, without ever picking', () => {
    let picks = 0;
    const out = resolvePlacementPoint(
      null,
      () => {
        picks++;
        return [4, 5, 6];
      },
      {...groundOn, cloud: false},
      {height: -1, upAxis: 'z'},
      () => [7, 8, -1]
    );
    expect(out).toEqual({position: [7, 8, -1], source: 'ground'});
    expect(picks).toBe(0);
  });

  it('a successful cloud pick beats the ray-plane fallback', () => {
    let planePicks = 0;
    const out = resolvePlacementPoint(
      null,
      () => [4, 5, 6],
      groundOn,
      {height: -1, upAxis: 'z'},
      () => {
        planePicks++;
        return [7, 8, -1];
      }
    );
    // 픽한 점을 지면으로 눌러 내린 결과가 우선한다.
    expect(out).toEqual({position: [4, 5, -1], source: 'ground'});
    expect(planePicks).toBe(0);
  });

  it('the ray-plane fallback missing (horizon ray) stays a miss', () => {
    const out = resolvePlacementPoint(
      null,
      () => null,
      groundOn,
      {height: -1, upAxis: 'z'},
      () => null
    );
    expect(out).toBeNull();
  });
});

describe('closestPointOnSegment', () => {
  it('clamps to the segment ends', () => {
    expect(closestPointOnSegment([0, 0, 0], [10, 0, 0], [-5, 0, 0])).toEqual([0, 0, 0]);
    expect(closestPointOnSegment([0, 0, 0], [10, 0, 0], [15, 0, 0])).toEqual([
      10, 0, 0,
    ]);
  });

  it('projects onto the interior', () => {
    const p = closestPointOnSegment([0, 0, 0], [10, 0, 0], [4, 7, 0]);
    expect(p[0]).toBeCloseTo(4, 12);
    expect(p[1]).toBeCloseTo(0, 12);
  });

  it('handles a degenerate segment', () => {
    expect(closestPointOnSegment([2, 2, 2], [2, 2, 2], [9, 9, 9])).toEqual([2, 2, 2]);
  });
});
