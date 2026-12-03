import {describe, expect, it} from 'vitest';

import {createPlacementSession} from '@/lib/placement-session';

describe('createPlacementSession', () => {
  it('점을 순서대로 모은다', () => {
    const session = createPlacementSession();
    expect(session.count).toBe(0);
    session.add([1, 2, 3]);
    session.add([4, 5, 6]);
    expect(session.count).toBe(2);
    expect(session.points()).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it('points() 는 내부 목록의 복사본을 준다', () => {
    const session = createPlacementSession();
    session.add([1, 1, 1]);
    const snapshot = session.points();
    snapshot.push([9, 9, 9]);
    expect(session.count).toBe(1);
  });

  it('clear() 는 세션을 비운다', () => {
    const session = createPlacementSession();
    session.add([1, 1, 1]);
    session.clear();
    expect(session.count).toBe(0);
    expect(session.points()).toEqual([]);
  });

  it('effect 재실행(새 클로저)에서도 세션이 유지된다', () => {
    // 회귀 방지: hover·선택·스냅 설정 변경으로 배선 effect 가 재실행돼도
    // 배치 중이던 점은 사라지면 안 된다. 재실행마다 새 클로저가 같은 세션을
    // 이어받아 작업하는 상황을 본뜬다 — clear() 없이는 어떤 재실행도 점을
    // 버리지 않는다.
    const session = createPlacementSession();
    const firstEffectRun = () => {
      session.add([0, 0, 0]);
    };
    firstEffectRun();
    // hover 변경으로 effect 가 재실행됐다고 치자 — cleanup 은 clear() 를
    // 부르지 않으므로 세션은 그대로다.
    const secondEffectRun = () => {
      session.add([1, 1, 1]);
    };
    secondEffectRun();
    expect(session.count).toBe(2);
    expect(session.points()).toEqual([
      [0, 0, 0],
      [1, 1, 1],
    ]);
  });
});
