import {beforeEach, describe, expect, it} from 'vitest';

import {DISPLAY_DEFAULTS, useAnnotationEditor} from '@/store/annotation-editor';

beforeEach(() => {
  useAnnotationEditor.getState().resetEditor();
});

describe('annotation-editor store', () => {
  it('setTool clears the selection', () => {
    useAnnotationEditor.setState({selectedIds: ['a']});
    useAnnotationEditor.getState().setTool('cuboid');
    const s = useAnnotationEditor.getState();
    expect(s.activeTool).toBe('cuboid');
    expect(s.selectedIds).toEqual([]);
  });

  it('addAnnotation appends annotation and marks dirty', () => {
    const id = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    const s = useAnnotationEditor.getState();
    expect(s.annotations).toHaveLength(1);
    expect(s.annotations[0].id).toBe(id);
    expect(s.isDirty).toBe(true);
    expect(s.selectedIds).toEqual([id]);
  });

  it('새 객체는 프레임 · 트랙 없이 만들고 그리기 도구를 그대로 둔다', () => {
    useAnnotationEditor.getState().setTool('point-3d');
    useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'point_3d',
      geometry: {x: 1, y: 2, z: 3},
    });
    const s = useAnnotationEditor.getState();
    expect(s.annotations[0]).toEqual(
      expect.objectContaining({frameIndex: null, trackId: null})
    );
    expect(s.activeTool).toBe('point-3d');
  });

  it('deleteAnnotations removes by ids', () => {
    const id1 = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    const id2 = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [10, 10, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    useAnnotationEditor.getState().deleteAnnotations([id1]);
    const s = useAnnotationEditor.getState();
    expect(s.annotations.map(a => a.id)).toEqual([id2]);
  });

  it('selectAnnotation supports add and toggle modes', () => {
    useAnnotationEditor.setState({annotations: [], selectedIds: []});
    useAnnotationEditor.getState().selectAnnotation('a');
    useAnnotationEditor.getState().selectAnnotation('b', 'add');
    expect(useAnnotationEditor.getState().selectedIds).toEqual(['a', 'b']);
    // 'add' never removes an already-selected object.
    useAnnotationEditor.getState().selectAnnotation('a', 'add');
    expect(useAnnotationEditor.getState().selectedIds).toEqual(['a', 'b']);
    // 'toggle' removes it, then puts it back.
    useAnnotationEditor.getState().selectAnnotation('a', 'toggle');
    expect(useAnnotationEditor.getState().selectedIds).toEqual(['b']);
    useAnnotationEditor.getState().selectAnnotation('a', 'toggle');
    expect(useAnnotationEditor.getState().selectedIds).toEqual(['b', 'a']);
    // 'replace' collapses the selection to the clicked object.
    useAnnotationEditor.getState().selectAnnotation('b');
    expect(useAnnotationEditor.getState().selectedIds).toEqual(['b']);
  });

  it('toggleVisibility flips is_hidden', () => {
    const id = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    useAnnotationEditor.getState().toggleVisibility(id);
    expect(useAnnotationEditor.getState().annotations[0].isHidden).toBe(true);
  });

  it('loadAnnotations imports server annotations and clears dirty', () => {
    useAnnotationEditor.getState().loadAnnotations([
      {
        id: 'srv-1',
        sample_id: 's1',
        class_id: 'c1',
        geometry_type: 'cuboid',
        geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        frame_index: null,
        track_id: null,
        is_locked: false,
        is_hidden: false,
        sort_order: 0,
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    ]);
    const s = useAnnotationEditor.getState();
    expect(s.annotations).toHaveLength(1);
    expect(s.annotations[0].serverId).toBe('srv-1');
    expect(s.isDirty).toBe(false);
  });

  it('loadAnnotations keeps the server frame and track values to send back', () => {
    useAnnotationEditor.getState().loadAnnotations([
      {
        id: 'srv-1',
        sample_id: 's1',
        class_id: 'c1',
        geometry_type: 'cuboid',
        geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        frame_index: 0,
        track_id: 'track-A',
        is_locked: false,
        is_hidden: false,
        sort_order: 0,
        created_by: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: 'srv-2',
        sample_id: 's1',
        class_id: 'c1',
        geometry_type: 'cuboid',
        geometry: {position: [5, 5, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        frame_index: 1,
        track_id: 'track-A',
        is_locked: false,
        is_hidden: false,
        sort_order: 0,
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    ]);
    const s = useAnnotationEditor.getState();
    expect(s.annotations.map(a => a.trackId)).toEqual(['track-A', 'track-A']);
    expect(s.annotations.map(a => a.frameIndex)).toEqual([0, 1]);
  });

  it('copySelection stores selected annotations in clipboard', () => {
    const id1 = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [50, 50, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    });
    useAnnotationEditor.setState({selectedIds: [id1]});
    useAnnotationEditor.getState().copySelection();
    const s = useAnnotationEditor.getState();
    expect(s.clipboard).toHaveLength(1);
    expect(s.clipboard[0].id).toBe(id1);
  });

  it('pasteClipboard({at}) centers a 3D copy on the picked world point', () => {
    const id = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {position: [1, 2, 3], dimensions: [2, 2, 2], rotation: [0, 0, 0]},
    });
    useAnnotationEditor.setState({selectedIds: [id]});
    useAnnotationEditor.getState().copySelection();
    const [newId] = useAnnotationEditor
      .getState()
      .pasteClipboard({at: {x: 10, y: 20, z: 30}});
    const pasted = useAnnotationEditor.getState().annotations.find(a => a.id === newId);
    expect(pasted?.geometry).toEqual({
      position: [10, 20, 30],
      dimensions: [2, 2, 2],
      rotation: [0, 0, 0],
    });
  });

  it('translates every vertex of a 3D shape pasted at a world point', () => {
    const id = useAnnotationEditor.getState().addAnnotation({
      classId: 'c1',
      geometryType: 'keypoints_3d',
      geometry: {
        nodes: [
          {x: 0, y: 0, z: 0, visibility: 2},
          {x: 2, y: 4, z: 6, visibility: 2},
        ],
      },
    });
    useAnnotationEditor.setState({selectedIds: [id]});
    useAnnotationEditor.getState().copySelection();
    // Source center is (1, 2, 3) — centering it on (1, 2, 13) shifts z by +10.
    const [newId] = useAnnotationEditor
      .getState()
      .pasteClipboard({at: {x: 1, y: 2, z: 13}});
    const pasted = useAnnotationEditor.getState().annotations.find(a => a.id === newId);
    expect(pasted?.geometry).toEqual({
      nodes: [
        {x: 0, y: 0, z: 10, visibility: 2},
        {x: 2, y: 4, z: 16, visibility: 2},
      ],
    });
  });

  it('leaves an untargeted 3D paste in place (world units are not pixels)', () => {
    const geometry = {
      position: [1, 2, 3] as [number, number, number],
      dimensions: [2, 2, 2] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
    };
    const id = useAnnotationEditor
      .getState()
      .addAnnotation({classId: 'c1', geometryType: 'cuboid', geometry});
    useAnnotationEditor.setState({selectedIds: [id]});
    useAnnotationEditor.getState().copySelection();
    const [newId] = useAnnotationEditor.getState().pasteClipboard();
    const pasted = useAnnotationEditor.getState().annotations.find(a => a.id === newId);
    expect(pasted?.geometry).toEqual(geometry);
    // ...and the same for a duplicate with no explicit offset.
    const [dupId] = useAnnotationEditor.getState().duplicateSelection();
    const dup = useAnnotationEditor.getState().annotations.find(a => a.id === dupId);
    expect(dup?.geometry).toEqual(geometry);
  });

  it('pasteClipboard is a no-op when clipboard is empty', () => {
    const before = useAnnotationEditor.getState().annotations.length;
    const newIds = useAnnotationEditor.getState().pasteClipboard();
    expect(newIds).toEqual([]);
    expect(useAnnotationEditor.getState().annotations).toHaveLength(before);
  });

  it('defaults object opacity to 10%, light enough for stacked 3D fills', () => {
    expect(DISPLAY_DEFAULTS.objectOpacity).toBeCloseTo(0.1);
  });

  it('setObjectOpacity clamps to the 0..1 range', () => {
    useAnnotationEditor.getState().setObjectOpacity(2);
    expect(useAnnotationEditor.getState().objectOpacity).toBe(1);
    useAnnotationEditor.getState().setObjectOpacity(-1);
    expect(useAnnotationEditor.getState().objectOpacity).toBe(0);
    useAnnotationEditor.getState().setObjectOpacity(0.4);
    expect(useAnnotationEditor.getState().objectOpacity).toBeCloseTo(0.4);
  });

  it('display setters update fill/color/label modes', () => {
    useAnnotationEditor.getState().setFillMode('outline');
    useAnnotationEditor.getState().setColorMode('instance');
    useAnnotationEditor.getState().setShowLabels(false);
    const s = useAnnotationEditor.getState();
    expect(s.fillMode).toBe('outline');
    expect(s.colorMode).toBe('instance');
    expect(s.showLabels).toBe(false);
  });

  it('resetEditor preserves display preferences', () => {
    useAnnotationEditor.getState().setObjectOpacity(0.7);
    useAnnotationEditor.getState().setFillMode('outline');
    useAnnotationEditor.getState().resetEditor();
    const s = useAnnotationEditor.getState();
    expect(s.objectOpacity).toBeCloseTo(0.7);
    expect(s.fillMode).toBe('outline');
    expect(s.annotations).toEqual([]);
  });

  it('cloneFromPrevious appends server annotations as new unsaved objects', () => {
    const newIds = useAnnotationEditor.getState().cloneFromPrevious([
      {
        id: 'srv-1',
        sample_id: 'prev',
        class_id: 'c1',
        geometry_type: 'cuboid',
        geometry: {position: [1, 2, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        frame_index: null,
        track_id: null,
        is_locked: false,
        is_hidden: false,
        sort_order: 0,
        created_by: null,
        created_at: '',
        updated_at: '',
      },
    ]);
    const s = useAnnotationEditor.getState();
    expect(newIds).toHaveLength(1);
    expect(s.annotations).toHaveLength(1);
    expect(s.annotations[0].serverId).toBeNull();
    expect(s.annotations[0].classId).toBe('c1');
    expect(s.isDirty).toBe(true);
  });

  describe('frame and track of new objects (single cloud)', () => {
    const SOURCE = {
      id: 'srv-1',
      sample_id: 'prev',
      class_id: 'c1',
      geometry_type: 'cuboid' as const,
      geometry: {
        position: [1, 2, 0] as [number, number, number],
        dimensions: [1, 1, 1] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
      },
      frame_index: 4,
      track_id: 'track-1',
      is_locked: false,
      is_hidden: false,
      sort_order: 0,
      created_by: null,
      created_at: '',
      updated_at: '',
    };
    const frames = () =>
      useAnnotationEditor
        .getState()
        .annotations.map(a => [a.frameIndex ?? null, a.trackId ?? null]);

    it('draws, pastes and duplicates a fresh object without frame or track', () => {
      const store = useAnnotationEditor.getState();
      store.addAnnotation({
        classId: 'c1',
        geometryType: 'point_3d',
        geometry: {x: 0, y: 0, z: 0},
      });
      store.copySelection();
      useAnnotationEditor.getState().pasteClipboard();
      useAnnotationEditor.getState().duplicateSelection();
      expect(frames()).toEqual([
        [null, null],
        [null, null],
        [null, null],
      ]);
    });

    it('clones the previous sample without frame or track', () => {
      useAnnotationEditor.getState().cloneFromPrevious([SOURCE]);
      expect(frames()).toEqual([[null, null]]);
    });

    it('keeps the loaded frame and track on a pasted or duplicated copy', () => {
      useAnnotationEditor.getState().loadAnnotations([SOURCE]);
      useAnnotationEditor.getState().setSelection(['srv-1']);
      useAnnotationEditor.getState().copySelection();
      useAnnotationEditor.getState().pasteClipboard();
      useAnnotationEditor.getState().setSelection(['srv-1']);
      useAnnotationEditor.getState().duplicateSelection();
      expect(frames()).toEqual([
        [4, 'track-1'],
        [4, 'track-1'],
        [4, 'track-1'],
      ]);
    });
  });

  it('cloneFromPrevious is a no-op for an empty source', () => {
    const newIds = useAnnotationEditor.getState().cloneFromPrevious([]);
    expect(newIds).toEqual([]);
    expect(useAnnotationEditor.getState().annotations).toEqual([]);
  });

  describe('draw order (back → front)', () => {
    // Three objects, so a step move has a neighbour on either side.
    const seed = () =>
      ['a', 'b', 'c'].map((_, i) =>
        useAnnotationEditor.getState().addAnnotation({
          classId: 'c1',
          geometryType: 'point_3d',
          geometry: {x: i * 10, y: 0, z: 0},
        })
      );
    const order = () => useAnnotationEditor.getState().annotations.map(a => a.id);

    it('reorderAnnotations applies the given order', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().reorderAnnotations([c, a, b]);
      expect(order()).toEqual([c, a, b]);
      expect(useAnnotationEditor.getState().isDirty).toBe(true);
    });

    it('reorderAnnotations keeps unlisted objects instead of dropping them', () => {
      const [a, b, c] = seed();
      // A stale list that predates `c` must not delete it.
      useAnnotationEditor.getState().reorderAnnotations([b, a]);
      expect(order()).toEqual([b, a, c]);
    });

    it('reorderAnnotations ignores unknown and duplicated ids', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().reorderAnnotations([c, 'gone', c, b, a]);
      expect(order()).toEqual([c, b, a]);
    });

    it('front and back move the selection to either end', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().moveAnnotationsOrder([a], 'front');
      expect(order()).toEqual([b, c, a]);
      useAnnotationEditor.getState().moveAnnotationsOrder([a], 'back');
      expect(order()).toEqual([a, b, c]);
    });

    it('front keeps the relative order of a multi-selection', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().moveAnnotationsOrder([a, c], 'front');
      expect(order()).toEqual([b, a, c]);
    });

    it('forward and backward move one slot', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().moveAnnotationsOrder([a], 'forward');
      expect(order()).toEqual([b, a, c]);
      useAnnotationEditor.getState().moveAnnotationsOrder([a], 'backward');
      expect(order()).toEqual([a, b, c]);
    });

    it('a selected run steps as a block rather than collapsing', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.getState().moveAnnotationsOrder([a, b], 'forward');
      expect(order()).toEqual([c, a, b]);
    });

    it('moving past the end is a no-op and leaves the state clean', () => {
      const [a, b, c] = seed();
      useAnnotationEditor.setState({isDirty: false});
      useAnnotationEditor.getState().moveAnnotationsOrder([c], 'forward');
      useAnnotationEditor.getState().moveAnnotationsOrder([c], 'front');
      useAnnotationEditor.getState().reorderAnnotations([a, b, c]);
      expect(order()).toEqual([a, b, c]);
      // No move happened, so the sample must not be flagged unsaved.
      expect(useAnnotationEditor.getState().isDirty).toBe(false);
    });
  });

  describe('measurement selection', () => {
    it('auto-selects a new guide and keeps it selected across save', () => {
      useAnnotationEditor.getState().addGuide('axis', {points: [[0, 0, 0]], axis: 'x'});
      const id = useAnnotationEditor.getState().selectedGuideId;
      expect(id).not.toBeNull();
      expect(useAnnotationEditor.getState().guides[0].id).toBe(id);
      // A save reissues every id; the same-position row stays selected.
      useAnnotationEditor.getState().markGuidesSaved([
        {
          id: 'srv-guide',
          serverId: 'srv-guide',
          kind: 'axis',
          geometry: {points: [[0, 0, 0]], axis: 'x'},
          label: null,
          isLocked: false,
          isHidden: false,
        },
      ]);
      expect(useAnnotationEditor.getState().selectedGuideId).toBe('srv-guide');
    });

    it('auto-selects a new dimension and keeps it selected across save', () => {
      useAnnotationEditor.getState().addDimension('aligned', {
        points: [
          [0, 0, 0],
          [1, 0, 0],
        ],
        plane: 'xy',
        offset: 0.5,
      });
      const id = useAnnotationEditor.getState().selectedDimensionId;
      expect(id).not.toBeNull();
      useAnnotationEditor.getState().markDimensionsSaved([
        {
          id: 'srv-dim',
          serverId: 'srv-dim',
          kind: 'aligned',
          geometry: {
            points: [
              [0, 0, 0],
              [1, 0, 0],
            ],
            plane: 'xy',
            offset: 0.5,
          },
          label: null,
          isLocked: false,
          isHidden: false,
        },
      ]);
      expect(useAnnotationEditor.getState().selectedDimensionId).toBe('srv-dim');
    });
  });
});

describe('display settings storage', () => {
  it('keeps the fields another editor stored under the same key', () => {
    localStorage.setItem(
      'cvp.annotate.display',
      JSON.stringify({showRuler: true, showCrosshair: true, objectOpacity: 0.2})
    );
    useAnnotationEditor.getState().setObjectOpacity(0.6);
    const stored = JSON.parse(localStorage.getItem('cvp.annotate.display') ?? '{}');
    // 눈금자 · 십자선은 2D 편집기만 쓰는 설정이다.
    expect(stored.showRuler).toBe(true);
    expect(stored.showCrosshair).toBe(true);
    expect(stored.objectOpacity).toBe(0.6);
    localStorage.removeItem('cvp.annotate.display');
  });

  it('replaces a broken stored value instead of failing', () => {
    localStorage.setItem('cvp.annotate.display', '[not json');
    useAnnotationEditor.getState().setShowLabels(false);
    const stored = JSON.parse(localStorage.getItem('cvp.annotate.display') ?? '{}');
    expect(stored.showLabels).toBe(false);
    localStorage.removeItem('cvp.annotate.display');
  });
});
