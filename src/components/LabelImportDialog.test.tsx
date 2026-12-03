import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

import LabelImportDialog from '@/components/LabelImportDialog';
import type {ClassDef} from '@/types/dataset';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

const cls = (id: string, name: string): ClassDef => ({
  id,
  dataset_id: 'd1',
  name,
  color: '#ef4444',
  geometry_type: 'point_segmentation',
  hotkey: null,
  settings: {},
  sort_order: 0,
  created_at: '',
  updated_at: '',
});

const classes = [cls('c-car', 'car'), cls('c-road', 'road')];
const values = [
  {value: 0, count: 100},
  {value: 10, count: 50},
  {value: 40, count: 25},
];

describe('LabelImportDialog', () => {
  it('lists every distinct file value with its count', () => {
    render(
      <LabelImportDialog
        open
        onOpenChange={() => {}}
        values={values}
        classes={classes}
        onConfirm={() => {}}
      />
    );
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
  });

  it('confirms the positional default mapping', async () => {
    const onConfirm = vi.fn();
    render(
      <LabelImportDialog
        open
        onOpenChange={() => {}}
        values={values}
        classes={classes}
        onConfirm={onConfirm}
      />
    );
    await userEvent.click(screen.getByText('annotate.labelImport.apply'));
    // Positional default: 1st value → 1st class, 2nd → 2nd, rest skipped.
    expect(onConfirm).toHaveBeenCalledWith([
      [0, 'c-car'],
      [10, 'c-road'],
      [40, null],
    ]);
  });

  it('honors a remembered default mapping', async () => {
    const onConfirm = vi.fn();
    render(
      <LabelImportDialog
        open
        onOpenChange={() => {}}
        values={values}
        classes={classes}
        defaultMapping={{0: null, 10: 'c-car', 40: 'c-road'}}
        onConfirm={onConfirm}
      />
    );
    await userEvent.click(screen.getByText('annotate.labelImport.apply'));
    expect(onConfirm).toHaveBeenCalledWith([
      [0, null],
      [10, 'c-car'],
      [40, 'c-road'],
    ]);
  });

  it('shows value names and seeds the mapping by name when labels are given', async () => {
    const onConfirm = vi.fn();
    render(
      <LabelImportDialog
        open
        onOpenChange={() => {}}
        values={values}
        classes={classes}
        labels={{0: 'wall', 10: 'Road', 40: 'car'}}
        onConfirm={onConfirm}
      />
    );
    expect(screen.getByText('wall')).toBeInTheDocument();
    await userEvent.click(screen.getByText('annotate.labelImport.apply'));
    // Names win over position: value 0 has no matching class, 10 → road, 40 → car.
    expect(onConfirm).toHaveBeenCalledWith([
      [0, null],
      [10, 'c-road'],
      [40, 'c-car'],
    ]);
  });

  it('maps values by SemanticKITTI names via the preset button', async () => {
    const onConfirm = vi.fn();
    render(
      <LabelImportDialog
        open
        onOpenChange={() => {}}
        values={values}
        classes={classes}
        onConfirm={onConfirm}
      />
    );
    await userEvent.click(screen.getByText('annotate.labelImport.kittiPreset'));
    await userEvent.click(screen.getByText('annotate.labelImport.apply'));
    // 0 = unlabeled (no matching class → skip), 10 = car, 40 = road.
    expect(onConfirm).toHaveBeenCalledWith([
      [0, null],
      [10, 'c-car'],
      [40, 'c-road'],
    ]);
  });
});
