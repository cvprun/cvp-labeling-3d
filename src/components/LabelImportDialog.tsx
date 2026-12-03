import {useMemo, useState} from 'react';

import {Button} from '@/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/dialog';
import {ScrollArea} from '@/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/select';
import {SEMANTIC_KITTI_LABELS} from '@/constants/semanticKitti';
import {useEditorI18n} from '@/i18n/useEditorI18n';
import type {ClassDef} from '@/types/dataset';

const SKIP = '__skip__';

/** Name match for seeding: case, spaces, `_` and `-` do not count. */
function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/** One distinct integer value found in the imported label file. */
export interface LabelImportValue {
  value: number;
  count: number;
}

interface LabelImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Distinct file values with occurrence counts, ascending. */
  values: LabelImportValue[];
  /** point_segmentation classes available as mapping targets. */
  classes: ClassDef[];
  /** Initial file value → class id (null/absent = skip). */
  defaultMapping?: Record<number, string | null>;
  /**
   * Human-readable name per value (e.g. a model's class names). When given, the
   * name is shown beside the value and seeds the mapping by name instead of
   * position — a model class index has no positional meaning in the dataset.
   */
  labels?: Record<number, string>;
  /** Confirmed mapping, same shape the canvas import expects. */
  onConfirm: (mapping: Array<[number, string | null]>) => void;
}

/**
 * Explicit value↔class mapping step for per-point label imports, replacing
 * the fragile "integer L = L-th class" convention. A SemanticKITTI preset
 * links values whose canonical name matches a class name.
 */
export default function LabelImportDialog({
  open,
  onOpenChange,
  values,
  classes,
  defaultMapping,
  labels,
  onConfirm,
}: LabelImportDialogProps) {
  const {t} = useEditorI18n();
  // Seed = remembered mapping (validated) or the positional convention. User
  // edits live in `overrides`, reset whenever a new file's values arrive.
  const seeded = useMemo(() => {
    const out: Record<number, string | null> = {};
    values.forEach((v, i) => {
      const preset = defaultMapping?.[v.value];
      if (preset && classes.some(c => c.id === preset)) {
        out[v.value] = preset;
      } else if (preset === null) {
        out[v.value] = null;
      } else if (labels) {
        const name = normalizeName(labels[v.value] ?? '');
        out[v.value] =
          (name && classes.find(c => normalizeName(c.name) === name)?.id) ?? null;
      } else {
        out[v.value] = classes[i]?.id ?? null;
      }
    });
    return out;
  }, [values, classes, defaultMapping, labels]);
  const [overrides, setOverrides] = useState<Record<number, string | null>>({});
  // Adjust-state-during-render pattern: reset edits for a new value set.
  const [prevValues, setPrevValues] = useState(values);
  if (prevValues !== values) {
    setPrevValues(values);
    setOverrides({});
  }
  const mapping = useMemo(() => ({...seeded, ...overrides}), [seeded, overrides]);
  const setMappingFor = (value: number, classId: string | null) => {
    setOverrides(prev => ({...prev, [value]: classId}));
  };

  const applyKittiPreset = () => {
    setOverrides(prev => {
      const next = {...prev};
      for (const v of values) {
        const name = SEMANTIC_KITTI_LABELS[v.value];
        if (!name) continue;
        const cls = classes.find(c => c.name.toLowerCase() === name.toLowerCase());
        next[v.value] = cls ? cls.id : null;
      }
      return next;
    });
  };

  const mappedCount = useMemo(
    () => values.filter(v => mapping[v.value]).length,
    [values, mapping]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('annotate.labelImport.mappingTitle')}</DialogTitle>
          <DialogDescription>{t('annotate.labelImport.mappingDesc')}</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {t('annotate.labelImport.mappedCount', {
              mapped: mappedCount,
              total: values.length,
            })}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={applyKittiPreset}>
            {t('annotate.labelImport.kittiPreset')}
          </Button>
        </div>
        <ScrollArea className="max-h-72 pr-2">
          <ul className="flex flex-col gap-1.5">
            {values.map(v => (
              <li key={v.value} className="flex items-center gap-2 text-xs">
                <span className="w-14 shrink-0 font-mono">{v.value}</span>
                {labels && (
                  <span className="w-24 shrink-0 truncate">
                    {labels[v.value] ?? ''}
                  </span>
                )}
                <span className="w-20 shrink-0 text-muted-foreground">
                  {v.count.toLocaleString()}
                </span>
                <Select
                  value={mapping[v.value] ?? SKIP}
                  onValueChange={val =>
                    setMappingFor(v.value, val === SKIP ? null : val)
                  }
                >
                  <SelectTrigger className="h-7 flex-1 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SKIP}>
                      {t('annotate.labelImport.skip')}
                    </SelectItem>
                    {classes.map(cls => (
                      <SelectItem key={cls.id} value={cls.id}>
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded"
                            style={{backgroundColor: cls.color}}
                            role="presentation"
                          />
                          {cls.name}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </li>
            ))}
          </ul>
        </ScrollArea>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={() => {
              onConfirm(values.map(v => [v.value, mapping[v.value] ?? null]));
              onOpenChange(false);
            }}
          >
            {t('annotate.labelImport.apply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
