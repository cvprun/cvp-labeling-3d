import {Box} from 'lucide-react';
import {useTranslation} from 'react-i18next';

import type {AnnotationRow, Sample} from '@cvprun/labeling-3d';

export interface SampleGridProps {
  samples: readonly Sample[];
  annotations: Readonly<Record<string, readonly AnnotationRow[]>>;
  onOpenSample: (sampleId: string) => void;
}

/** 샘플 목록: 포인트 클라우드 표시 · 이름 · (시퀀스면 프레임 수) · 라벨 수. 고르면 편집기로 연다(썸네일은 없다). */
export default function SampleGrid({
  samples,
  annotations,
  onOpenSample,
}: SampleGridProps) {
  const {t} = useTranslation();
  return (
    <section className="flex-1 overflow-y-auto p-4" aria-label={t('samples.title')}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3">
        {samples.map(sample => {
          const count = annotations[sample.id]?.length ?? 0;
          return (
            <li key={sample.id}>
              <button
                type="button"
                onClick={() => onOpenSample(sample.id)}
                className="flex w-full flex-col overflow-hidden rounded-lg border bg-card text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className="flex aspect-video items-center justify-center bg-muted">
                  <Box className="size-8 text-muted-foreground" aria-hidden />
                </span>
                <span className="truncate px-2 pt-1.5 text-sm font-medium">
                  {sample.name}
                </span>
                <span className="px-2 pb-1.5 text-xs text-muted-foreground">
                  {sample.frame_count != null && (
                    <span data-testid="sample-frames">
                      {t('samples.frames', {count: sample.frame_count})} ·{' '}
                    </span>
                  )}
                  {t('samples.labels', {count})}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
