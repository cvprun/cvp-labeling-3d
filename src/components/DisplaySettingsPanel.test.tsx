import {render, screen, within} from '@testing-library/react';
import userEvent, {type UserEvent} from '@testing-library/user-event';
import {beforeEach, describe, expect, it, vi} from 'vitest';

import DisplaySettingsPanel, {
  type PointCloudDisplayControls,
} from '@/components/DisplaySettingsPanel';
import {DISPLAY_DEFAULTS, useAnnotationEditor} from '@/store/annotation-editor';

// i18n 은 키를 그대로 돌려주게 두고 키로 단언한다. 끼워 넣는 값은 괄호 안에 붙인다.
vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}(${Object.values(values).join(',')})` : key,
  }),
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
    continuousRotation: false,
    onContinuousRotationChange: vi.fn(),
    orbitPivotMode: 'center',
    onOrbitPivotModeChange: vi.fn(),
    ...overrides,
  };
}

type Section =
  | 'appearance'
  | 'overlays'
  | 'camera'
  | 'visibility'
  | 'dimensionShow'
  | 'style'
  | 'format'
  | 'guides3d'
  | 'snap';

/** 묶음의 제목 단추. 이름은 제목으로 시작하고 요약과 바뀜 표시가 뒤에 붙는다. */
function header(section: Section) {
  const title = `annotate.display.sections.${section}`;
  return screen.getByRole('button', {name: name => name.startsWith(title)});
}

async function open(user: UserEvent, section: Section) {
  await user.click(header(section));
  expect(header(section)).toHaveAttribute('aria-expanded', 'true');
}

function pressed(name: string) {
  return screen.getByRole('button', {name}).getAttribute('aria-pressed');
}

describe('DisplaySettingsPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    useAnnotationEditor.setState({
      ...DISPLAY_DEFAULTS,
      dimensionSnap: {...DISPLAY_DEFAULTS.dimensionSnap},
      gridHeight: null,
    });
  });

  it('keeps the nine groups and opens one at a time', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    const headers = screen
      .getAllByRole('button')
      .filter(button => button.hasAttribute('aria-controls') || button.closest('h3'));
    expect(headers.map(button => button.getAttribute('aria-expanded'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
      'false',
    ]);
    // 펼친 묶음의 설정만 화면에 있다.
    expect(screen.getByRole('group', {name: 'annotate.display.fill'})).toBeTruthy();
    expect(screen.queryByRole('switch', {name: 'annotate.display.labels'})).toBeNull();

    await open(user, 'overlays');
    expect(header('appearance')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group', {name: 'annotate.display.fill'})).toBeNull();
    expect(screen.getByRole('switch', {name: 'annotate.display.labels'})).toBeTruthy();

    // 펼친 묶음을 다시 누르면 모두 접힌다.
    await user.click(header('overlays'));
    expect(header('overlays')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('remembers the open group and the help switch', async () => {
    const user = userEvent.setup();
    const {unmount} = render(
      <DisplaySettingsPanel pointCloud={pointCloudControls()} />
    );
    await open(user, 'snap');
    await user.click(screen.getByRole('button', {name: 'annotate.display.help'}));
    unmount();

    // 탭을 다녀오면 패널이 다시 마운트된다.
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    expect(header('snap')).toHaveAttribute('aria-expanded', 'true');
    expect(pressed('annotate.display.help')).toBe('true');
  });

  it('summarises a folded group and marks one that left the defaults', () => {
    useAnnotationEditor.setState({showLabels: false});
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    const overlays = header('overlays');
    expect(overlays).toHaveTextContent(
      'annotate.display.summary.labels(annotate.display.off)'
    );
    expect(overlays).toHaveTextContent(
      'annotate.display.summary.comments(annotate.display.on)'
    );
    expect(within(overlays).getByText('annotate.display.changed')).toBeTruthy();

    // 기본값 그대로인 묶음에는 표시가 없고, 펼친 묶음은 요약을 적지 않는다.
    const snap = header('snap');
    expect(within(snap).queryByText('annotate.display.changed')).toBeNull();
    expect(snap).toHaveTextContent(
      [
        'annotate.display.snap.cloud',
        'annotate.display.snap.cuboid',
        'annotate.display.snap.vertex',
        'annotate.display.snap.guide',
      ].join('·')
    );
    expect(header('appearance')).not.toHaveTextContent('annotate.display.summary.fill');
  });

  it('shows descriptions only while help is on', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(screen.queryByText('annotate.display.fillHint')).toBeNull();
    await user.click(screen.getByRole('button', {name: 'annotate.display.help'}));
    expect(screen.getByText('annotate.display.fillHint')).toBeTruthy();
    expect(screen.getByText('annotate.display.opacityHint')).toBeTruthy();

    await user.click(screen.getByRole('button', {name: 'annotate.display.help'}));
    expect(screen.queryByText('annotate.display.fillHint')).toBeNull();
  });

  it('hides a setting while the one it depends on is off', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    // 외곽선만 그리면 채움 진하기는 쓰이지 않는다.
    expect(screen.getByText('annotate.display.opacity')).toBeTruthy();
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.fillMode.outline'})
    );
    expect(useAnnotationEditor.getState().fillMode).toBe('outline');
    expect(screen.queryByText('annotate.display.opacity')).toBeNull();

    await open(user, 'overlays');
    expect(
      screen.getByRole('group', {name: 'annotate.display.labelTextMode'})
    ).toBeTruthy();
    await user.click(screen.getByRole('switch', {name: 'annotate.display.labels'}));
    expect(
      screen.queryByRole('group', {name: 'annotate.display.labelTextMode'})
    ).toBeNull();

    await open(user, 'guides3d');
    expect(screen.getByText('annotate.display.guideLineWidth')).toBeTruthy();
    await user.click(screen.getByRole('switch', {name: 'annotate.display.showGuides'}));
    expect(screen.queryByText('annotate.display.guideLineWidth')).toBeNull();
  });

  it('colors objects per class or per object', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(pressed('annotate.display.colorMode.class')).toBe('true');
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.colorMode.instance'})
    );
    expect(useAnnotationEditor.getState().colorMode).toBe('instance');
  });

  it('hides the comments row without the issues bundle', async () => {
    const user = userEvent.setup();
    render(
      <DisplaySettingsPanel
        pointCloud={pointCloudControls()}
        showCommentsToggle={false}
      />
    );

    expect(header('overlays')).not.toHaveTextContent(
      'annotate.display.summary.comments'
    );
    await open(user, 'overlays');
    expect(screen.getByRole('switch', {name: 'annotate.display.labels'})).toBeTruthy();
    expect(
      screen.queryByRole('switch', {name: 'annotate.display.comments'})
    ).toBeNull();
  });

  it('falls back to the default orbit pivot when none is given', async () => {
    const user = userEvent.setup();
    render(
      <DisplaySettingsPanel
        pointCloud={pointCloudControls({orbitPivotMode: undefined})}
      />
    );

    await open(user, 'camera');
    expect(pressed('annotate.display.orbitPivotMode.center')).toBe('true');
  });

  it('picks the up axis and the orbit pivot from the camera group', async () => {
    const user = userEvent.setup();
    const controls = pointCloudControls();
    render(<DisplaySettingsPanel pointCloud={controls} />);
    await open(user, 'camera');

    await user.click(screen.getByRole('button', {name: 'annotate.upAxis.y'}));
    expect(controls.onUpAxisChange).toHaveBeenCalledWith('y');

    // 현재 값(구름 중심)이 눌린 상태로 보이고, 네 모드가 모두 있다.
    const group = screen.getByRole('group', {name: 'annotate.display.orbitPivot'});
    expect(within(group).getAllByRole('button')).toHaveLength(4);
    expect(pressed('annotate.display.orbitPivotMode.center')).toBe('true');
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.orbitPivotMode.click'})
    );
    expect(controls.onOrbitPivotModeChange).toHaveBeenCalledWith('click');
  });

  it('applies a zoom limit on Enter or blur, folded into its range', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'camera');

    const farthest = screen.getByRole('spinbutton', {
      name: 'annotate.display.zoomMinPct',
    });
    const closest = screen.getByRole('spinbutton', {
      name: 'annotate.display.zoomMaxPct',
    });

    // 치는 동안에는 한계가 바뀌지 않는다. "1500" 의 도중인 "150" 이 한계가 되면 안 된다.
    await user.clear(closest);
    await user.type(closest, '150');
    expect(useAnnotationEditor.getState().zoomMaxPct).toBe(DISPLAY_DEFAULTS.zoomMaxPct);
    await user.type(closest, '0{Enter}');
    expect(useAnnotationEditor.getState().zoomMaxPct).toBe(1500);

    // 범위를 벗어난 값은 포커스를 옮길 때 범위 끝으로 접힌다.
    await user.clear(farthest);
    await user.type(farthest, '500');
    await user.tab();
    expect(useAnnotationEditor.getState().zoomMinPct).toBe(100);
    expect(farthest).toHaveValue(100);

    // 비운 채로 나가면 앞의 값으로 돌아간다.
    await user.clear(closest);
    await user.tab();
    expect(closest).toHaveValue(1500);
    expect(useAnnotationEditor.getState().zoomMaxPct).toBe(1500);
  });

  it('filters points and clears a typed ground height', async () => {
    const user = userEvent.setup();
    const controls = pointCloudControls();
    render(<DisplaySettingsPanel pointCloud={controls} />);
    await open(user, 'visibility');

    await user.click(
      screen.getByRole('button', {name: 'annotate.segVisibility.hideLabeled'})
    );
    expect(controls.onSegVisibilityModeChange).toHaveBeenCalledWith('hide-labeled');

    // "자동" 단추는 높이를 적어 둔 동안에만 있다.
    const auto = {name: 'annotate.display.gridHeightAuto'};
    expect(screen.queryByRole('button', auto)).toBeNull();
    await user.type(
      screen.getByRole('spinbutton', {name: 'annotate.display.gridHeight'}),
      '1.5'
    );
    expect(useAnnotationEditor.getState().gridHeight).toBe(1.5);
    await user.click(screen.getByRole('button', auto));
    expect(useAnnotationEditor.getState().gridHeight).toBeNull();
    expect(screen.queryByRole('button', auto)).toBeNull();
  });

  it('sets the three dimension sizes with one size choice', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'style');

    expect(pressed('annotate.display.sizePreset.medium')).toBe('true');
    // 세부 슬라이더는 접혀 있다.
    expect(screen.queryByText('annotate.display.dimensionTextSize')).toBeNull();

    await user.click(
      screen.getByRole('button', {name: 'annotate.display.sizePreset.large'})
    );
    const state = useAnnotationEditor.getState();
    expect([
      state.dimensionLineWidth,
      state.dimensionTextSize,
      state.dimensionArrowSize,
    ]).toEqual([3, 1.5, 1.5]);
    expect(pressed('annotate.display.sizePreset.large')).toBe('true');

    await user.click(screen.getByRole('button', {name: 'annotate.display.fineTune'}));
    expect(screen.getByText('annotate.display.dimensionLineWidth')).toBeTruthy();
    expect(screen.getByText('annotate.display.dimensionTextSize')).toBeTruthy();
    expect(screen.getByText('annotate.display.dimensionArrowSize')).toBeTruthy();
  });

  it('shows the fine-tune sliders when the sizes match no size choice', async () => {
    const user = userEvent.setup();
    useAnnotationEditor.setState({dimensionLineWidth: 5});
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(header('style')).toHaveTextContent('annotate.display.sizePreset.custom');
    await open(user, 'style');
    for (const size of ['small', 'medium', 'large']) {
      expect(pressed(`annotate.display.sizePreset.${size}`)).toBe('false');
    }
    expect(screen.getByText('annotate.display.dimensionLineWidth')).toBeTruthy();
  });

  it('picks line ends and text facing for dimensions', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'style');

    await user.click(
      screen.getByRole('button', {name: 'annotate.display.terminator.tick'})
    );
    expect(useAnnotationEditor.getState().dimensionTerminator).toBe('tick');
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.textMode.billboard'})
    );
    expect(useAnnotationEditor.getState().dimensionTextMode).toBe('billboard');
  });

  it('previews the value format and steps the decimal places', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    // 접힌 묶음의 요약이 지금 표기 그대로다.
    expect(header('format')).toHaveTextContent('1.254 m');
    await open(user, 'format');
    expect(screen.getByRole('status')).toHaveTextContent('1.254 m');

    await user.click(
      screen.getByRole('button', {name: 'annotate.display.precisionDecrease'})
    );
    expect(useAnnotationEditor.getState().dimensionPrecision).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('1.25 m');

    useAnnotationEditor.setState({dimensionPrecision: 6});
    expect(
      await screen.findByRole('button', {name: 'annotate.display.precisionIncrease'})
    ).toBeDisabled();
  });

  it('offers listed units, and a text box only for a custom unit', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'format');

    const custom = {name: 'annotate.display.dimensionUnitCustomInput'};
    expect(
      screen.getByRole('combobox', {name: 'annotate.display.dimensionUnit'})
    ).toHaveTextContent('m');
    expect(screen.queryByRole('textbox', custom)).toBeNull();

    // 목록에서 "직접 입력" 을 고르면 글상자가 나오고, 적은 글자가 단위가 된다.
    await user.click(
      screen.getByRole('combobox', {name: 'annotate.display.dimensionUnit'})
    );
    await user.click(
      screen.getByRole('option', {name: 'annotate.display.dimensionUnitCustom'})
    );
    const box = screen.getByRole('textbox', custom);
    await user.clear(box);
    await user.type(box, 'px');
    expect(useAnnotationEditor.getState().dimensionUnit).toBe('px');
    expect(screen.getByRole('status')).toHaveTextContent('1.254 px');
  });

  it('opens with the text box when the stored unit is not a listed one', async () => {
    const user = userEvent.setup();
    useAnnotationEditor.setState({dimensionUnit: 'px'});
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'format');

    const box = screen.getByRole('textbox', {
      name: 'annotate.display.dimensionUnitCustomInput',
    });
    expect(box).toHaveValue('px');

    // 고쳐 적는 도중에 목록의 단위("m")와 같아져도 글상자는 남는다.
    await user.clear(box);
    await user.type(box, 'mm');
    expect(box).toHaveValue('mm');
    expect(useAnnotationEditor.getState().dimensionUnit).toBe('mm');
  });

  it('toggles a snap source from the snap group', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'snap');

    // 스냅 대상은 3D 배치 도구 전체가 공유하므로 표시 설정 패널이 소유한다.
    expect(
      screen.getByRole('group', {name: 'annotate.display.dimensionSnap'})
    ).toBeTruthy();
    const before = useAnnotationEditor.getState().dimensionSnap.ground;
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.snap.ground'})
    );
    expect(useAnnotationEditor.getState().dimensionSnap.ground).toBe(!before);
    // 다른 출처는 건드리지 않는다 — 토글 하나가 나머지를 덮어쓰면 안 된다.
    expect(useAnnotationEditor.getState().dimensionSnap.cloud).toBe(true);
  });

  it('asks for a marker color only in the one-color mode', async () => {
    const user = userEvent.setup();
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);
    await open(user, 'snap');

    const pick = 'annotate.display.snapMarkerColorPick';
    expect(pressed('annotate.display.snapMarkerColorMode.auto')).toBe('true');
    expect(screen.queryByLabelText(pick)).toBeNull();
    // Radix Slider 는 aria-label 을 thumb 로 전파하지 않으므로 라벨로 확인한다.
    expect(screen.getByText('annotate.display.snapMarkerScale')).toBeTruthy();

    await user.click(
      screen.getByRole('button', {name: 'annotate.display.snapMarkerColorMode.custom'})
    );
    expect(useAnnotationEditor.getState().snapMarkerColorMode).toBe('custom');
    expect(screen.getByLabelText(pick)).toHaveValue(DISPLAY_DEFAULTS.snapMarkerColor);
  });

  it('resets every setting after a confirmation', async () => {
    const user = userEvent.setup();
    const controls = pointCloudControls({
      showOrthoViews: false,
      segVisibilityMode: 'labeled-only',
      sliceRange: [0.2, 0.8],
    });
    useAnnotationEditor.setState({
      objectOpacity: 0.6,
      dimensionUnit: 'cm',
      dimensionSnap: {...DISPLAY_DEFAULTS.dimensionSnap, ground: true},
      gridHeight: 2,
    });
    render(<DisplaySettingsPanel pointCloud={controls} />);

    await user.click(screen.getByRole('button', {name: 'annotate.display.reset'}));
    // 확인하기 전에는 아무것도 바뀌지 않는다.
    expect(useAnnotationEditor.getState().objectOpacity).toBe(0.6);
    await user.click(
      screen.getByRole('button', {name: 'annotate.display.resetConfirm.confirm'})
    );

    const state = useAnnotationEditor.getState();
    expect(state.objectOpacity).toBe(DISPLAY_DEFAULTS.objectOpacity);
    expect(state.dimensionUnit).toBe(DISPLAY_DEFAULTS.dimensionUnit);
    expect(state.dimensionSnap).toEqual(DISPLAY_DEFAULTS.dimensionSnap);
    expect(state.gridHeight).toBeNull();
    expect(controls.onShowOrthoViewsChange).toHaveBeenCalledWith(true);
    expect(controls.onSegVisibilityModeChange).toHaveBeenCalledWith('all');
    expect(controls.onSliceRangeChange).toHaveBeenCalledWith([0, 1]);
    // 위쪽 방향은 데이터의 성질이라 되돌리지 않는다.
    expect(controls.onUpAxisChange).not.toHaveBeenCalled();
  });

  it('disables the reset button while everything is at its default', () => {
    render(<DisplaySettingsPanel pointCloud={pointCloudControls()} />);

    expect(screen.getByRole('button', {name: 'annotate.display.reset'})).toBeDisabled();
    for (const title of screen.getAllByRole('heading', {level: 3})) {
      expect(within(title).queryByText('annotate.display.changed')).toBeNull();
    }
  });
});
