import {describe, expect, it} from 'vitest';

import {
  annotationsAtFrame,
  isVirtualId,
  parseVirtualId,
  trackFrameState,
  trackKeyframes,
  virtualId,
  type FrameAnnotation,
} from '@/lib/sequence-frames';

function obj(
  over: Partial<FrameAnnotation> & Pick<FrameAnnotation, 'id'>
): FrameAnnotation {
  return {
    serverId: over.id,
    classId: 'c1',
    geometryType: 'point_3d',
    geometry: {x: 0, y: 0, z: 0},
    isLocked: false,
    isHidden: false,
    frameIndex: null,
    trackId: null,
    ...over,
  };
}

const at = (x: number) => ({x, y: 0, z: 0});

const ROWS: FrameAnnotation[] = [
  obj({id: 'label', geometryType: 'classification', geometry: {}}),
  obj({id: 'k0', frameIndex: 0, trackId: 't', geometry: at(0)}),
  obj({id: 'lone', frameIndex: 3, geometry: at(9)}),
  obj({id: 'k4', frameIndex: 4, trackId: 't', geometry: at(8), isLocked: true}),
  obj({id: 'k8', frameIndex: 8, trackId: 't', geometry: at(0), isHidden: true}),
];

describe('virtual ids', () => {
  it('round-trips the track and frame, track ids with underscores too', () => {
    expect(virtualId('car_1', 12)).toBe('virt_car_1_12');
    expect(parseVirtualId('virt_car_1_12')).toEqual({trackId: 'car_1', frame: 12});
    expect(parseVirtualId('ed_1234')).toBeNull();
    expect(isVirtualId('virt_t_3')).toBe(true);
    expect(isVirtualId('k0')).toBe(false);
  });
});

describe('annotationsAtFrame', () => {
  it('shows unframed rows on every frame and a frame row only on its frame', () => {
    expect(annotationsAtFrame(ROWS, 3).map(a => a.id)).toEqual([
      'label',
      'virt_t_3',
      'lone',
    ]);
    expect(annotationsAtFrame(ROWS, 5).map(a => a.id)).toEqual(['label', 'virt_t_5']);
  });

  it('shows the keyframe itself on a keyframe', () => {
    const shown = annotationsAtFrame(ROWS, 4);
    expect(shown.map(a => a.id)).toEqual(['label', 'k4']);
    expect(shown[1]).toBe(ROWS[3]);
  });

  it('interpolates between keyframes and carries the earlier keyframe’s lock and visibility', () => {
    const [, virtual] = annotationsAtFrame(ROWS, 2);
    expect(virtual).toMatchObject({
      id: 'virt_t_2',
      serverId: null,
      frameIndex: 2,
      trackId: 't',
      geometry: {x: 4, y: 0, z: 0},
      isLocked: false,
      isHidden: false,
    });
    const [, later] = annotationsAtFrame(ROWS, 6);
    expect(later).toMatchObject({
      geometry: {x: 4, y: 0, z: 0},
      isLocked: true,
      isHidden: false,
    });
  });

  it('shows nothing of a track outside its keyframes', () => {
    const rows = ROWS.map(a => (a.id === 'k0' ? {...a, frameIndex: 2} : a));
    expect(annotationsAtFrame(rows, 1).map(a => a.id)).toEqual(['label']);
    expect(annotationsAtFrame(rows, 9).map(a => a.id)).toEqual(['label']);
  });

  it('holds the earlier keyframe when the shapes cannot be blended', () => {
    const rows = [
      obj({
        id: 'a',
        frameIndex: 0,
        trackId: 'p',
        geometryType: 'polyline_3d',
        geometry: {
          points: [
            [0, 0, 0],
            [1, 0, 0],
          ],
        },
      }),
      obj({
        id: 'b',
        frameIndex: 4,
        trackId: 'p',
        geometryType: 'polyline_3d',
        geometry: {points: [[0, 0, 0]]},
      }),
    ];
    expect(annotationsAtFrame(rows, 2)[0].geometry).toBe(rows[0].geometry);
  });

  it('does not invent a track for a single keyframe', () => {
    const rows = [obj({id: 'a', frameIndex: 0, trackId: 'solo'})];
    expect(annotationsAtFrame(rows, 0).map(a => a.id)).toEqual(['a']);
    expect(annotationsAtFrame(rows, 1)).toEqual([]);
  });
});

describe('track helpers', () => {
  it('lists a track’s keyframes in frame order', () => {
    const shuffled = [ROWS[4], ROWS[1], ROWS[3]];
    expect(trackKeyframes(shuffled, 't').map(a => a.id)).toEqual(['k0', 'k4', 'k8']);
  });

  it('tells keyframe, interpolated and outside frames apart', () => {
    expect(trackFrameState(ROWS, 't', 4)).toBe('keyframe');
    expect(trackFrameState(ROWS, 't', 5)).toBe('interpolated');
    expect(trackFrameState(ROWS, 't', 9)).toBe('outside');
    expect(trackFrameState([ROWS[1]], 't', 1)).toBe('outside');
  });
});
