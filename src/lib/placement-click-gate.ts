/**
 * 배치 도구(치수·가이드)의 click 이벤트 게이트.
 *
 * 브라우저는 드래그로 끝난 제스처에도 click 을 발생시킨다. 치수·가이드 도구는
 * 좌클릭 드래그가 카메라 오빗이므로, 그 트레일링 click 이 배치 클릭으로
 * 오인되면 회전이 끝날 때마다 엉뚱한 점이 찍힌다 (axis 가이드는 클릭 한 번이
 * 확정이라 회전 한 번에 가이드가 통째로 생긴다). pointerdown 위치를 기억해
 * 두었다가 슬롭보다 많이 움직인 제스처의 click 을 걸러낸다.
 *
 * `suppressNextClick()` 은 기존 객체를 집어 선택/드래그를 시작한 제스처의
 * 트레일링 click 을 정확히 한 번 삼키는 용도다 (이동 거리와 무관).
 */

export interface PlacementClickGate {
  /** 좌버튼 pointerdown 위치를 기록한다. 제스처마다 반드시 다시 불러야 한다. */
  pointerDown(x: number, y: number): void;
  /** 다음 click 하나를 무조건 무시하게 한다 (선택/드래그 제스처의 트레일링 클릭). */
  suppressNextClick(): void;
  /**
   * 이 click 을 배치 클릭으로 받아들일지.
   * 억제돼 있거나 pointerdown 에서 슬롭보다 멀리 이동했으면 false.
   */
  acceptClick(x: number, y: number): boolean;
}

/**
 * 이 거리(px)까지의 흔들림은 클릭으로 본다.
 * PointCloudCanvas 의 3D 벡터 도구 클릭 가드와 같은 값.
 */
export const PLACEMENT_CLICK_SLOP_PX = 6;

export function createPlacementClickGate(
  slopPx: number = PLACEMENT_CLICK_SLOP_PX
): PlacementClickGate {
  let down: {x: number; y: number} | null = null;
  let suppressed = false;
  return {
    pointerDown(x, y) {
      down = {x, y};
    },
    suppressNextClick() {
      suppressed = true;
    },
    acceptClick(x, y) {
      if (suppressed) {
        suppressed = false;
        return false;
      }
      if (down && Math.hypot(x - down.x, y - down.y) > slopPx) {
        return false;
      }
      return true;
    },
  };
}
