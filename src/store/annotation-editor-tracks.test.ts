import {beforeEach, describe, expect, it} from 'vitest';

import {useAnnotationEditor} from '@/store/annotation-editor';
import type {Annotation, CuboidGeometry} from '@/types/dataset';

const store = () => useAnnotationEditor.getState();
const history = () => useAnnotationEditor.temporal.getState();

const box = (x: number): CuboidGeometry => ({
  position: [x, 0, 0],
  dimensions: [4, 2, 1.6],
  rotation: [0, 0, 0],
});

function row(over: Partial<Annotation> & Pick<Annotation, 'id'>): Annotation {
  return {
    sample_id: 's',
    class_id: 'car',
    geometry_type: 'cuboid',
    geometry: box(0),
    frame_index: null,
    track_id: null,
    is_locked: false,
    is_hidden: false,
    sort_order: 0,
    created_by: null,
    created_at: '',
    updated_at: '',
    ...over,
  };
}

function openSequence(rows: Annotation[], totalFrames = 20) {
  store().setSampleMeta({sampleType: 'sequence', totalFrames, fps: 10});
  store().loadAnnotations(rows);
}

const byId = (id: string) => store().annotations.find(a => a.id === id);

beforeEach(() => {
  store().resetEditor();
});

describe('frame state', () => {
  it('starts as a single cloud and resetEditor returns to it', () => {
    store().setSampleMeta({sampleType: 'sequence', totalFrames: 5, fps: 2});
    store().setCurrentFrame(3);
    store().setIsPlaying(true);
    expect(store()).toMatchObject({
      sampleType: 'sequence',
      currentFrame: 3,
      totalFrames: 5,
      fps: 2,
      isPlaying: true,
    });
    store().resetEditor();
    expect(store()).toMatchObject({
      sampleType: 'cloud',
      currentFrame: 0,
      totalFrames: 0,
      fps: 10,
      isPlaying: false,
    });
  });

  it('clamps the frame into range and keeps it out of the undo history', () => {
    openSequence([], 5);
    store().setCurrentFrame(9);
    expect(store().currentFrame).toBe(4);
    store().setCurrentFrame(-2);
    expect(store().currentFrame).toBe(0);
    expect(history().pastStates).toHaveLength(0);
  });

  it('falls back to the default rate', () => {
    store().setSampleMeta({sampleType: 'sequence', totalFrames: 5, fps: 0});
    expect(store().fps).toBe(10);
  });
});

describe('new objects in a sequence', () => {
  it('stamps the current frame on drawn, pasted, duplicated and cloned objects', () => {
    openSequence([row({id: 'k', frame_index: 0, track_id: 't'})]);
    store().setCurrentFrame(4);
    store().addAnnotation({classId: 'car', geometryType: 'cuboid', geometry: box(1)});
    store().setSelection(['k']);
    store().copySelection();
    store().pasteClipboard();
    store().setSelection(['k']);
    store().duplicateSelection();
    store().cloneFromPrevious([row({id: 'prev', frame_index: 9, track_id: 'x'})]);
    expect(
      store()
        .annotations.slice(1)
        .map(a => [a.frameIndex, a.trackId])
    ).toEqual([
      [4, null],
      [4, null],
      [4, null],
      [4, null],
    ]);
  });
});

describe('keyframes', () => {
  const TRACK = [
    row({id: 'a', frame_index: 0, track_id: 't', geometry: box(0)}),
    row({id: 'b', frame_index: 10, track_id: 't', geometry: box(10)}),
  ];

  it('addKeyframe starts a track shared by the source and the new keyframe', () => {
    openSequence([row({id: 'solo', frame_index: 2})]);
    const id = store().addKeyframe('solo', 6);
    expect(id).not.toBeNull();
    const trackId = byId('solo')?.trackId;
    expect(trackId).toBeTruthy();
    expect(byId(id as string)).toMatchObject({
      frameIndex: 6,
      trackId,
      geometry: box(0),
    });
    expect(store().selectedIds).toEqual([id]);
  });

  it('addKeyframe pins the interpolated pose at the target frame', () => {
    openSequence(TRACK);
    const id = store().addKeyframe('a', 4) as string;
    expect((byId(id)?.geometry as CuboidGeometry).position).toEqual([4, 0, 0]);
  });

  it('addKeyframe returns the keyframe already on the target frame', () => {
    openSequence(TRACK);
    expect(store().addKeyframe('a', 10)).toBe('b');
    expect(store().annotations).toHaveLength(2);
  });

  it('materializeKeyframe turns an edit of an interpolated frame into a keyframe', () => {
    openSequence(TRACK);
    const id = store().materializeKeyframe({trackId: 't', frame: 3, geometry: box(7)});
    expect(byId(id as string)).toMatchObject({
      serverId: null,
      classId: 'car',
      frameIndex: 3,
      trackId: 't',
      geometry: box(7),
    });
    expect(store().isDirty).toBe(true);
    history().undo();
    expect(store().annotations.map(a => a.id)).toEqual(['a', 'b']);
  });

  it('materializeKeyframe edits an occupied frame in place and refuses an unknown track', () => {
    openSequence(TRACK);
    expect(
      store().materializeKeyframe({trackId: 't', frame: 10, geometry: box(3)})
    ).toBe('b');
    expect(byId('b')?.geometry).toEqual(box(3));
    expect(
      store().materializeKeyframe({trackId: 'none', frame: 1, geometry: box(3)})
    ).toBeNull();
  });

  it('materializeKeyframes promotes several tracks in one undo step and selects them all', () => {
    openSequence([
      ...TRACK,
      row({id: 'c', frame_index: 0, track_id: 'u'}),
      row({id: 'd', frame_index: 10, track_id: 'u'}),
    ]);
    const ids = store().materializeKeyframes([
      {trackId: 't', frame: 5, geometry: box(1)},
      {trackId: 'u', frame: 5, geometry: box(2)},
    ]);
    expect(ids).toHaveLength(2);
    expect(store().selectedIds).toEqual(ids);
    expect(history().pastStates).toHaveLength(1);
    history().undo();
    expect(store().annotations).toHaveLength(4);
  });

  it('removeKeyframe deletes one keyframe and dissolves a track left with one', () => {
    openSequence([...TRACK, row({id: 'c', frame_index: 15, track_id: 't'})]);
    expect(store().removeKeyframe('t', 10)).toBe(true);
    expect(store().annotations.map(a => [a.id, a.trackId])).toEqual([
      ['a', 't'],
      ['c', 't'],
    ]);
    expect(store().removeKeyframe('t', 15)).toBe(true);
    expect(byId('a')?.trackId).toBeNull();
    expect(store().removeKeyframe('t', 3)).toBe(false);
  });
});

describe('tracks', () => {
  it('mergeIntoTrack gives objects on different frames one track', () => {
    openSequence([row({id: 'a', frame_index: 0}), row({id: 'b', frame_index: 4})]);
    const result = store().mergeIntoTrack(['a', 'b']);
    expect(result.ok).toBe(true);
    const trackId = result.ok ? result.trackId : '';
    expect([byId('a')?.trackId, byId('b')?.trackId]).toEqual([trackId, trackId]);
  });

  it.each([
    [[row({id: 'a', frame_index: 0})], ['a'], 'count'],
    [
      [
        row({id: 'a', frame_index: 0}),
        row({
          id: 'b',
          frame_index: 2,
          geometry_type: 'point_3d',
          geometry: {x: 0, y: 0, z: 0},
        }),
      ],
      ['a', 'b'],
      'type',
    ],
    [
      [row({id: 'a', frame_index: 3}), row({id: 'b', frame_index: 3})],
      ['a', 'b'],
      'frame',
    ],
  ] as const)('mergeIntoTrack refuses (%#) with %s', (rows, ids, reason) => {
    openSequence([...rows]);
    expect(store().mergeIntoTrack([...ids])).toEqual({ok: false, reason});
    expect(store().isDirty).toBe(false);
  });

  it('assignToTrack adds an object to a track and refuses a taken frame', () => {
    openSequence([
      row({id: 'a', frame_index: 0, track_id: 't'}),
      row({id: 'b', frame_index: 5, track_id: 't'}),
      row({id: 'c', frame_index: 8}),
      row({id: 'd', frame_index: 5}),
    ]);
    expect(store().assignToTrack('c', 't')).toEqual({ok: true});
    expect(byId('c')?.trackId).toBe('t');
    expect(store().assignToTrack('d', 't')).toEqual({ok: false, reason: 'frame'});
    expect(store().assignToTrack('d', 'none')).toEqual({ok: false, reason: 'missing'});
  });

  it('detachFromTrack dissolves a track that falls to one keyframe', () => {
    openSequence([
      row({id: 'a', frame_index: 0, track_id: 't'}),
      row({id: 'b', frame_index: 5, track_id: 't'}),
    ]);
    store().detachFromTrack(['a']);
    expect([byId('a')?.trackId, byId('b')?.trackId]).toEqual([null, null]);
  });

  it('detachFromTrack keeps a track that still has two keyframes', () => {
    openSequence([
      row({id: 'a', frame_index: 0, track_id: 't'}),
      row({id: 'b', frame_index: 5, track_id: 't'}),
      row({id: 'c', frame_index: 9, track_id: 't'}),
    ]);
    store().detachFromTrack(['c']);
    expect(store().annotations.map(a => a.trackId)).toEqual(['t', 't', null]);
  });
});
