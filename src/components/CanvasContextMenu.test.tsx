import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';

import CanvasContextMenu, {
  type CanvasContextMenuState,
} from '@/components/CanvasContextMenu';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({t: (key: string) => key}),
}));

const classes = [
  {id: 'c1', name: 'car', color: '#f00', geometry_type: 'any'},
] as ClassDef[];

const base = {serverId: null, classId: 'c1', isLocked: false, isHidden: false};
const cuboid = (id: string): EditorAnnotation => ({
  ...base,
  id,
  geometryType: 'cuboid',
  geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
});

const menu: CanvasContextMenuState = {x: 100, y: 100, annotationId: null};

function open(annotations: EditorAnnotation[], at: CanvasContextMenuState = menu) {
  return render(
    <CanvasContextMenu
      menu={at}
      annotations={annotations}
      classes={classes}
      onClose={vi.fn()}
    />
  );
}

afterEach(() => vi.restoreAllMocks());

describe('CanvasContextMenu cuboid actions', () => {
  it('fits the right-clicked cuboid to its points', async () => {
    const user = userEvent.setup();
    const onFitCuboidToPoints = vi.fn();
    render(
      <CanvasContextMenu
        menu={{...menu, annotationId: 'b1'}}
        annotations={[cuboid('b1')]}
        classes={classes}
        onClose={vi.fn()}
        onFitCuboidToPoints={onFitCuboidToPoints}
      />
    );
    await user.click(screen.getByText('annotate.cuboidActions.fit'));
    expect(onFitCuboidToPoints).toHaveBeenCalled();
  });

  it('hides the cuboid actions on the empty canvas', () => {
    render(
      <CanvasContextMenu
        menu={menu}
        annotations={[cuboid('b1')]}
        classes={classes}
        onClose={vi.fn()}
        onFitCuboidToPoints={vi.fn()}
      />
    );
    expect(screen.queryByText('annotate.cuboidActions.fit')).toBeNull();
  });
});

describe('CanvasContextMenu placement', () => {
  function stubSize(width: number, height: number) {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width,
      height,
    } as DOMRect);
  }

  it('keeps the menu at the cursor when it fits', () => {
    stubSize(192, 200);
    open([], {x: 100, y: 100, annotationId: null});
    const el = screen.getByTestId('canvas-context-menu');
    expect(el.style.left).toBe('100px');
    expect(el.style.top).toBe('100px');
  });

  it('flips the menu back over the cursor near the bottom edge', () => {
    // jsdom's viewport is 1024x768; a 200px menu opened at y=700 would run off.
    stubSize(192, 200);
    open([], {x: 100, y: 700, annotationId: null});
    expect(screen.getByTestId('canvas-context-menu').style.top).toBe('500px');
  });

  it('clamps into view when flipping still would not fit', () => {
    // Taller than the space on either side of the cursor: flipping puts it at a
    // negative top, so the clamp has to take over.
    stubSize(192, 700);
    open([], {x: 100, y: 600, annotationId: null});
    expect(screen.getByTestId('canvas-context-menu').style.top).toBe('8px');
  });
});

describe('CanvasContextMenu arrange', () => {
  function openWithArrange(
    annotations: EditorAnnotation[],
    selectedIds: string[],
    onArrange = vi.fn()
  ) {
    render(
      <CanvasContextMenu
        menu={menu}
        annotations={annotations}
        classes={classes}
        hasSelection={selectedIds.length > 0}
        onClose={vi.fn()}
        onArrange={onArrange}
      />
    );
    return onArrange;
  }

  it('hides arrange when there is nothing to stack against', () => {
    openWithArrange([cuboid('b1')], ['b1']);
    expect(screen.queryByText('annotate.arrange.front')).toBeNull();
  });

  it('reports the chosen arrange mode', async () => {
    const user = userEvent.setup();
    const onArrange = openWithArrange([cuboid('b1'), cuboid('b2')], ['b1']);
    await user.click(screen.getByText('annotate.arrange.forward'));
    expect(onArrange).toHaveBeenCalledWith('forward');
  });

  it('disables arrange while nothing is selected', () => {
    openWithArrange([cuboid('b1'), cuboid('b2')], []);
    expect(screen.getByText('annotate.arrange.back').closest('button')).toBeDisabled();
  });
});
