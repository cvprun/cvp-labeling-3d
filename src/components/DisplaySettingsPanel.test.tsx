import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

import DisplaySettingsPanel, {
  type PointCloudDisplayControls,
} from '@/components/DisplaySettingsPanel';
import {useAnnotationEditor} from '@/store/annotation-editor';

// i18n 은 키를 그대로 돌려주게 두고 키로 단언한다.
vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({t: (key: string) => key}),
}));

function pointCloudControls(
  overrides: Partial<PointCloudDisplayControls> = {}
): PointCloudDisplayControls {
  return {
    upAxis: 'z',
    onUpAxisChange: vi.fn(),
    segVisibilityMode: 'all',
    onSegVisibilityModeChange: vi.fn(),
    sliceRange: [0, 1],
    onSliceRangeChange: vi.fn(),
    showOrthoViews: true,
    onShowOrthoViewsChange: vi.fn(),
    continuousRotation: true,
    onContinuousRotationChange: vi.fn(),
    orbitPivotMode: 'center',
    onOrbitPivotModeChange: vi.fn(),
    ...overrides,
  };
}

describe('DisplaySettingsPanel', () => {
  it('falls back to the default orbit pivot when none is given', () => {
    render(
      <DisplaySettingsPanel
        pointCloud={pointCloudControls({orbitPivotMode: undefined})}
      />
    );
    expect(
      screen
        .getByRole('button', {name: 'annotate.display.orbitPivotMode.center'})
        .getAttribute('aria-pressed')
    ).toBe('true');
  });

  it('renders 3D scene and dimension settings for point clouds', async () => {
    const user = userEvent.setup();
    const controls = pointCloudControls();
    render(<DisplaySettingsPanel pointCloud={controls} />);

    expect(screen.getByRole('switch', {name: 'annotate.display.labels'})).toBeTruthy();
    expect(
      screen.getByRole('switch', {name: 'annotate.display.showDimensions'})
    ).toBeTruthy();
    // 스냅 대상은 3D 배치 도구 전체가 공유하므로 표시 설정 패널이 소유한다.
    expect(
      screen.getByRole('group', {name: 'annotate.display.dimensionSnap'})
    ).toBeTruthy();

    await user.click(screen.getByRole('button', {name: 'annotate.upAxis.y'}));
    expect(controls.onUpAxisChange).toHaveBeenCalledWith('y');
  });

  it('picks the orbit pivot mode from the camera section', async () => {
    const user = userEvent.setup();
    const controls = pointCloudControls();
    render(<DisplaySettingsPanel pointCloud={controls} />);

    const group = screen.getByRole('group', {name: 'annotate.display.orbitPivot'});
    expect(group).toBeTruthy();
    // 현재 값(객체 중심)이 눌린 상태로 보이고, 네 모드가 모두 있다.
    expect(
      screen
        .getByRole('button', {name: 'annotate.display.orbitPivotMode.center'})
        .getAttribute('aria-pressed')
    ).toBe('true');
    expect(
      screen.getByRole('button', {name: 'annotate.display.orbitPivotMode.view'})
    ).toBeTruthy();
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.orbitPivotMode.click'})
    );
    expect(controls.onOrbitPivotModeChange).toHaveBeenCalledWith('click');
  });

  it('toggles a snap source from the snap section', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    const before = useAnnotationEditor.getState().dimensionSnap.ground;
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.snap.ground'})
    );
    expect(useAnnotationEditor.getState().dimensionSnap.ground).toBe(!before);
    // 다른 출처는 건드리지 않는다 — 토글 하나가 나머지를 덮어쓰면 안 된다.
    expect(useAnnotationEditor.getState().dimensionSnap.cloud).toBe(true);
  });

  it('renders snap marker appearance controls for point clouds', () => {
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(
      screen.getByRole('switch', {name: 'annotate.display.snapMarkerAutoColor'})
    ).toBeTruthy();
    expect(screen.getByLabelText('annotate.display.snapMarkerColor')).toBeTruthy();
    // Radix Slider 는 aria-label 을 thumb 로 전파하지 않으므로 라벨로 확인한다.
    expect(screen.getByText('annotate.display.snapMarkerScale')).toBeTruthy();
  });

  it('renders camera zoom range controls for point clouds', () => {
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(screen.getByText('annotate.display.zoomMinPct')).toBeTruthy();
    expect(screen.getByText('annotate.display.zoomMaxPct')).toBeTruthy();
  });

  it('offers the measurement unit as free text plus a known-unit picker', () => {
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    // 자유 입력 필드와 알려진 단위 선택이 함께 제공된다 (입력 및 선택).
    expect(
      screen.getByRole('textbox', {name: 'annotate.display.dimensionUnit'})
    ).toBeTruthy();
    expect(
      screen.getByRole('combobox', {name: 'annotate.display.dimensionUnitPick'})
    ).toBeTruthy();
  });
});
