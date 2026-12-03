import type {ReactElement} from 'react';

import {screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

// i18n 은 키를 그대로 돌려주게 두고 키로 단언한다.
vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import ThumbnailPanel from '@/components/ThumbnailPanel';
import {createFakeHost, renderWithHost} from '@/host/testing';

// 썸네일은 인증이 필요한 주소라 host 가 blob URL 로 받아 준다 — 그 자리를 대신한다.
const blobUrl = {current: null as string | null};
const HOST = createFakeHost({
  useSampleThumbnailUrl: sample => (sample ? blobUrl.current : null),
});
const SAMPLE = {
  id: 's1',
  dataset_id: 'd1',
  sample_type: 'point_cloud',
  updated_at: 't',
};

function render(ui: ReactElement) {
  return renderWithHost(ui, HOST);
}

describe('ThumbnailPanel', () => {
  it('저장된 썸네일이 없으면 안내를 보여준다', () => {
    blobUrl.current = null;
    render(<ThumbnailPanel thumbnail={SAMPLE} />);

    expect(screen.getByText('annotate.snapshot.noThumbnail')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('저장된 썸네일을 미리보기로 보여준다', () => {
    blobUrl.current = 'blob:thumb';
    render(<ThumbnailPanel thumbnail={SAMPLE} />);

    expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:thumb');
  });

  it('캡처 버튼이 콜백을 호출한다', async () => {
    blobUrl.current = null;
    const onCapture = vi.fn();
    render(<ThumbnailPanel thumbnail={null} onCapture={onCapture} />);

    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.snapshot.button'})
    );
    expect(onCapture).toHaveBeenCalled();
  });

  it('캡처 중에는 버튼을 잠근다', () => {
    blobUrl.current = null;
    render(<ThumbnailPanel thumbnail={null} capturing />);

    expect(
      screen.getByRole('button', {name: 'annotate.snapshot.button'})
    ).toBeDisabled();
  });

  it('저장된 썸네일이 없으면 삭제 버튼을 숨긴다', () => {
    blobUrl.current = null;
    render(<ThumbnailPanel thumbnail={SAMPLE} onDelete={vi.fn()} />);

    expect(
      screen.queryByRole('button', {name: 'annotate.snapshot.remove'})
    ).not.toBeInTheDocument();
  });

  it('삭제는 확인 후에만 콜백을 호출한다', async () => {
    blobUrl.current = 'blob:thumb';
    const onDelete = vi.fn();
    render(<ThumbnailPanel thumbnail={SAMPLE} onDelete={onDelete} />);

    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.snapshot.remove'})
    );
    expect(onDelete).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.snapshot.removeConfirm.confirm'})
    );
    expect(onDelete).toHaveBeenCalled();
  });
});
