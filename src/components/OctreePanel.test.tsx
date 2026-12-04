import {render, screen} from '@testing-library/react';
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

import OctreePanel, {type OctreePanelInfo} from '@/components/OctreePanel';

const info: OctreePanelInfo = {
  format: 'cvpo',
  pointCount: 1234567,
  nodeCount: 42,
  span: 12.3456789,
  fileSize: 5 * 1024 * 1024,
  attributes: ['RGB'],
};

describe('OctreePanel', () => {
  it('옥트리가 없고 빌드 가능하면 생성 버튼을 보여준다', async () => {
    const onBuild = vi.fn();
    render(<OctreePanel info={null} canBuild onBuild={onBuild} />);

    expect(screen.getByText('annotate.octreeInfo.empty')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', {name: 'annotate.octree.button'}));
    expect(onBuild).toHaveBeenCalled();
  });

  it('빌드가 불가능하면 안내만 보여준다', () => {
    render(<OctreePanel info={null} canBuild={false} />);

    expect(
      screen.getByText('annotate.octreeInfo.buildUnavailable')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('빌드 중에는 진행률을 보여주고 버튼을 잠근다', () => {
    render(<OctreePanel info={null} canBuild buildPercent={40} />);

    const button = screen.getByRole('button', {name: /annotate.octree.building/});
    expect(button).toBeDisabled();
  });

  it('옥트리 정보와 전체 로드 전환 버튼을 보여준다', async () => {
    const onSwitchToFull = vi.fn();
    render(<OctreePanel info={info} streaming onSwitchToFull={onSwitchToFull} />);

    expect(screen.getByText('cvpo')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('5 MB')).toBeInTheDocument();
    expect(
      screen.getByText('annotate.octreeInfo.loadModeStreaming')
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.octreeInfo.switchToFull'})
    );
    expect(onSwitchToFull).toHaveBeenCalled();
  });

  it('스트리밍 중에는 캔버스가 그리는 포인트 수를 따로 보여준다', () => {
    const {rerender} = render(<OctreePanel info={info} streaming />);

    // 첫 노드 선택이 오기 전에는 값이 없다.
    const label = screen.getByText('annotate.octreeInfo.shownPoints');
    expect(label.nextElementSibling).toHaveTextContent('—');

    rerender(<OctreePanel info={info} streaming shownPoints={4321} />);
    expect(label.nextElementSibling).toHaveTextContent((4321).toLocaleString());
  });

  it('전체 로드 상태에서는 그리는 포인트 수 줄을 숨긴다', () => {
    render(<OctreePanel info={info} streaming={false} shownPoints={4321} />);

    expect(
      screen.queryByText('annotate.octreeInfo.shownPoints')
    ).not.toBeInTheDocument();
  });

  it('삭제는 확인 후에만 콜백을 호출한다', async () => {
    const onDelete = vi.fn();
    render(<OctreePanel info={info} onDelete={onDelete} />);

    await userEvent.click(screen.getByRole('button', {name: 'annotate.octree.remove'}));
    expect(onDelete).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.octree.removeConfirm.confirm'})
    );
    expect(onDelete).toHaveBeenCalled();
  });

  it('옥트리가 없으면 삭제 버튼을 숨긴다', () => {
    render(<OctreePanel info={null} canBuild onDelete={vi.fn()} />);

    expect(
      screen.queryByRole('button', {name: 'annotate.octree.remove'})
    ).not.toBeInTheDocument();
  });

  it('전체 로드 상태에서는 스트리밍 전환을 제안한다', async () => {
    const onSwitchToStreaming = vi.fn();
    render(
      <OctreePanel
        info={info}
        streaming={false}
        onSwitchToStreaming={onSwitchToStreaming}
      />
    );

    expect(screen.getByText('annotate.octreeInfo.loadModeFull')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', {name: 'annotate.octreeInfo.switchToStreaming'})
    );
    expect(onSwitchToStreaming).toHaveBeenCalled();
  });
});
