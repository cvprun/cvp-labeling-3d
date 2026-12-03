/**
 * 배치 세션 — 도구가 확정 전까지 모은 점들의 단일 소유자.
 *
 * 치수·가이드 도구의 "찍는 중" 점들은 캔버스 배선 effect 가 참조하는 ref 에
 * 산다. 그 effect 는 hover·선택·스냅 설정 같은 의존성이 바뀔 때마다 재실행되는데,
 * cleanup 이 세션을 비우면 hover 하나 스치는 것만으로 배치 중이던 점이 사라진다
 * (기존 치수 위로 커서가 지나가면 먼저 찍은 점이 증발하던 회귀). 그래서 세션은
 * effect 재실행에서 살아남아야 하고, 도구/종류 전환·Esc·확정 같은 소유자의
 * 명시적 clear() 로만 리셋된다.
 */

export type PlacementPoint = [number, number, number];

export interface PlacementSession {
  /** 지금까지 찍은 점 개수. */
  readonly count: number;
  /** 점 목록의 복사본 (점 튜플 자체는 공유 — 호출부는 읽기만 한다). */
  points(): PlacementPoint[];
  add(point: PlacementPoint): void;
  /** 소유자만 부른다: 도구/종류 전환, Esc, 확정. effect cleanup 은 금지. */
  clear(): void;
}

export function createPlacementSession(): PlacementSession {
  const pts: PlacementPoint[] = [];
  return {
    get count() {
      return pts.length;
    },
    points() {
      return [...pts];
    },
    add(point) {
      pts.push(point);
    },
    clear() {
      pts.length = 0;
    },
  };
}
