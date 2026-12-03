import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string, vars?: Record<string, unknown>) =>
      vars ? `${key}:${JSON.stringify(vars)}` : key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import ObjectProperties from '@/components/ObjectProperties';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

const cuboidAnn: EditorAnnotation = {
  id: 'a1',
  serverId: null,
  classId: 'c1',
  geometryType: 'cuboid',
  geometry: {position: [10, 20, 30], dimensions: [4, 5, 6], rotation: [0, 0, 0]},
  isLocked: false,
  isHidden: false,
};

const polyAnn: EditorAnnotation = {
  id: 'a2',
  serverId: null,
  classId: 'c1',
  geometryType: 'polygon_3d',
  geometry: {
    exterior: [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, 0],
    ],
  },
  isLocked: false,
  isHidden: false,
};

describe('ObjectProperties', () => {
  it('renders cuboid position and size fields', () => {
    render(<ObjectProperties annotation={cuboidAnn} />);
    expect(screen.getByDisplayValue('10')).toBeInTheDocument();
    expect(screen.getByDisplayValue('20')).toBeInTheDocument();
    expect(screen.getByDisplayValue('30')).toBeInTheDocument();
    expect(screen.getByDisplayValue('4')).toBeInTheDocument();
  });

  it('fires onUpdateCuboid when a field is edited', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    render(<ObjectProperties annotation={cuboidAnn} onUpdateCuboid={onUpdate} />);
    await user.type(screen.getByDisplayValue('10'), '5');
    expect(onUpdate).toHaveBeenCalled();
    const firstCall = onUpdate.mock.calls[0];
    expect(firstCall[0]).toBe('a1');
    expect(firstCall[1]).toMatchObject({dimensions: [4, 5, 6]});
  });

  it('disables inputs when annotation is locked', () => {
    const locked: EditorAnnotation = {...cuboidAnn, isLocked: true};
    render(<ObjectProperties annotation={locked} />);
    const inputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    expect(inputs.length).toBeGreaterThan(0);
    inputs.forEach(input => expect(input).toBeDisabled());
  });

  it('renders an editable point list for 3D polygons', () => {
    render(<ObjectProperties annotation={polyAnn} />);
    expect(screen.getByText('annotate.properties.points')).toBeInTheDocument();
    // Three exterior vertices → three X/Y/Z input triples (9 spinbuttons).
    const inputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    expect(inputs).toHaveLength(9);
  });

  it('fires onUpdateVector3D when a vertex coordinate is edited', async () => {
    const user = userEvent.setup();
    const onUpdateVector3D = vi.fn();
    render(
      <ObjectProperties annotation={polyAnn} onUpdateVector3D={onUpdateVector3D} />
    );
    const inputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    await user.type(inputs[0], '5');
    expect(onUpdateVector3D).toHaveBeenCalled();
    expect(onUpdateVector3D.mock.calls[0][0]).toBe('a2');
  });

  it('renders the tags section slot when provided', () => {
    render(
      <ObjectProperties
        annotation={cuboidAnn}
        tagsSection={<div data-testid="tags-slot" />}
      />
    );
    expect(screen.getByTestId('tags-slot')).toBeInTheDocument();
  });

  describe('classification labels', () => {
    const labelAnn: EditorAnnotation = {
      id: 'l1',
      serverId: null,
      classId: 'lc1',
      geometryType: 'classification',
      geometry: {},
      isLocked: false,
      isHidden: false,
      frameIndex: null,
      trackId: null,
    };
    const labelClass: ClassDef = {
      id: 'lc1',
      dataset_id: 'p1',
      name: 'cat',
      color: '#22c55e',
      geometry_type: 'classification',
      hotkey: null,
      settings: {},
      sort_order: 0,
      created_at: '',
      updated_at: '',
    };

    it('shows the class read-only with no geometry editor', () => {
      render(
        <ObjectProperties
          annotation={labelAnn}
          classes={[labelClass]}
          onChangeClass={vi.fn()}
        />
      );
      expect(screen.getByText('cat')).toBeInTheDocument();
      expect(
        screen.getByText('annotate.properties.sampleLabelHint')
      ).toBeInTheDocument();
      // No class picker and no numeric geometry fields.
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
    });

    it('omits the object tags section', () => {
      render(
        <ObjectProperties
          annotation={labelAnn}
          classes={[labelClass]}
          tagsSection={<span>tags-here</span>}
        />
      );
      expect(screen.queryByText('tags-here')).not.toBeInTheDocument();
    });
  });
});
