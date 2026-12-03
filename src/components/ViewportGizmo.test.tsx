import {fireEvent, render, screen} from '@testing-library/react';
import {beforeAll, describe, expect, it, vi} from 'vitest';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string, opts?: {axis?: string}) =>
      opts?.axis ? `${key}:${opts.axis}` : key,
  }),
}));

import ViewportGizmo from '@/components/ViewportGizmo';

// jsdom does not implement the Pointer Capture API the drag handlers use.
beforeAll(() => {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = () => false;
});

// Fixed projection in DIRS order (+X, -X, +Y, -Y, +Z, -Z). The component maps
// each to svg coords sx = 50 + x*32, sy = 50 - y*32, so +X lands at (82, 50).
const project = () => [
  {x: 1, y: 0, depth: 1},
  {x: -1, y: 0, depth: -1},
  {x: 0, y: 1, depth: 0.5},
  {x: 0, y: -1, depth: -0.5},
  {x: 0, y: 0.3, depth: 0.9},
  {x: 0, y: -0.3, depth: -0.9},
];

function renderGizmo(
  overrides: Partial<React.ComponentProps<typeof ViewportGizmo>> = {}
) {
  const props = {
    project,
    subscribe: vi.fn(() => () => {}),
    onAxis: vi.fn(),
    onOrbitStart: vi.fn(),
    onOrbit: vi.fn(),
    onOrbitEnd: vi.fn(),
    onDolly: vi.fn(),
    onPan: vi.fn(),
    onFit: vi.fn(),
    projection: 'perspective' as const,
    onProjectionChange: vi.fn(),
    ...overrides,
  };
  render(<ViewportGizmo {...props} />);
  const svg = screen.getByLabelText('annotate.gizmo.label');
  // jsdom has no layout: map client coords 1:1 onto the 0..100 viewBox.
  Object.defineProperty(svg, 'getBoundingClientRect', {
    value: () => ({left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100}),
    configurable: true,
  });
  return {props, svg};
}

describe('ViewportGizmo', () => {
  it('draws the three positive axis letters', () => {
    renderGizmo();
    expect(screen.getByText('X')).toBeInTheDocument();
    expect(screen.getByText('Y')).toBeInTheDocument();
    expect(screen.getByText('Z')).toBeInTheDocument();
  });

  it('subscribes to camera changes on mount', () => {
    const subscribe = vi.fn(() => () => {});
    renderGizmo({subscribe});
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('aligns the view when an axis ball is clicked without dragging', () => {
    const {props, svg} = renderGizmo();
    // +X ball is at (82, 50).
    fireEvent.pointerDown(svg, {clientX: 82, clientY: 50, button: 0, pointerId: 1});
    fireEvent.pointerUp(svg, {clientX: 82, clientY: 50, pointerId: 1});
    expect(props.onAxis).toHaveBeenCalledWith([1, 0, 0]);
  });

  it('orbits when the gizmo is dragged past the threshold', () => {
    const {props, svg} = renderGizmo();
    // Start on empty space (the center is free of balls).
    fireEvent.pointerDown(svg, {clientX: 50, clientY: 50, button: 0, pointerId: 1});
    fireEvent.pointerMove(svg, {clientX: 62, clientY: 54, pointerId: 1});
    fireEvent.pointerUp(svg, {clientX: 62, clientY: 54, pointerId: 1});
    expect(props.onOrbit).toHaveBeenCalledWith(12, 4);
    expect(props.onOrbitStart).toHaveBeenCalledTimes(1);
    expect(props.onOrbitEnd).toHaveBeenCalledTimes(1);
    // A drag must not also fire an axis align.
    expect(props.onAxis).not.toHaveBeenCalled();
  });

  it('reports the total delta from the press point, not the last move', () => {
    const {props, svg} = renderGizmo();
    fireEvent.pointerDown(svg, {clientX: 50, clientY: 50, button: 0, pointerId: 1});
    fireEvent.pointerMove(svg, {clientX: 70, clientY: 60, pointerId: 1});
    fireEvent.pointerMove(svg, {clientX: 55, clientY: 45, pointerId: 1});
    // Back on the press point: the parent must get (0, 0) so the view restores.
    fireEvent.pointerMove(svg, {clientX: 50, clientY: 50, pointerId: 1});
    fireEvent.pointerUp(svg, {clientX: 50, clientY: 50, pointerId: 1});
    expect(vi.mocked(props.onOrbit).mock.calls).toEqual([
      [20, 10],
      [5, -5],
      [0, 0],
    ]);
    expect(props.onOrbitStart).toHaveBeenCalledTimes(1);
    expect(props.onOrbitEnd).toHaveBeenCalledTimes(1);
  });

  it('does not align when a ball is dragged rather than clicked', () => {
    const {props, svg} = renderGizmo();
    fireEvent.pointerDown(svg, {clientX: 82, clientY: 50, button: 0, pointerId: 1});
    fireEvent.pointerMove(svg, {clientX: 70, clientY: 50, pointerId: 1});
    fireEvent.pointerUp(svg, {clientX: 70, clientY: 50, pointerId: 1});
    expect(props.onAxis).not.toHaveBeenCalled();
    expect(props.onOrbit).toHaveBeenCalled();
  });

  it('switches the projection via the toggle buttons', () => {
    const {props} = renderGizmo();
    const persp = screen.getByLabelText('annotate.gizmo.perspective');
    const ortho = screen.getByLabelText('annotate.gizmo.orthographic');
    expect(persp).toHaveAttribute('aria-pressed', 'true');
    expect(ortho).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ortho);
    expect(props.onProjectionChange).toHaveBeenCalledWith('orthographic');
  });

  it('marks the orthographic button as pressed when it is active', () => {
    renderGizmo({projection: 'orthographic'});
    expect(screen.getByLabelText('annotate.gizmo.orthographic')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('fits the view via the fit button', () => {
    const {props} = renderGizmo();
    fireEvent.click(screen.getByLabelText('annotate.gizmo.fit'));
    expect(props.onFit).toHaveBeenCalledTimes(1);
  });

  it('zooms out when the zoom button is dragged down', () => {
    const {props} = renderGizmo();
    const btn = screen.getByLabelText('annotate.gizmo.zoom');
    fireEvent.pointerDown(btn, {clientX: 0, clientY: 0, button: 0, pointerId: 1});
    fireEvent.pointerMove(btn, {clientX: 0, clientY: 20, pointerId: 1});
    fireEvent.pointerUp(btn, {clientX: 0, clientY: 20, pointerId: 1});
    expect(props.onDolly).toHaveBeenCalledTimes(1);
    // drag down (dy > 0) => factor > 1 => zoom out
    expect(vi.mocked(props.onDolly).mock.calls[0][0]).toBeGreaterThan(1);
  });

  it('zooms via the wheel over the zoom button', () => {
    const {props} = renderGizmo();
    fireEvent.wheel(screen.getByLabelText('annotate.gizmo.zoom'), {deltaY: -100});
    // scroll up => zoom in
    expect(vi.mocked(props.onDolly).mock.calls[0][0]).toBeLessThan(1);
  });

  it('pans when the pan button is dragged', () => {
    const {props} = renderGizmo();
    const btn = screen.getByLabelText('annotate.gizmo.pan');
    fireEvent.pointerDown(btn, {clientX: 0, clientY: 0, button: 0, pointerId: 1});
    fireEvent.pointerMove(btn, {clientX: 8, clientY: 3, pointerId: 1});
    fireEvent.pointerUp(btn, {clientX: 8, clientY: 3, pointerId: 1});
    expect(props.onPan).toHaveBeenCalledWith(8, 3);
  });
});
