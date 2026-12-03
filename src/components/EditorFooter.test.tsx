import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import EditorFooter from '@/components/EditorFooter';

describe('EditorFooter', () => {
  it('leads with the zoom readout', () => {
    const {container} = render(<EditorFooter annotationCount={3} scale={0.5} />);
    expect(container.querySelector('footer')?.firstElementChild).toHaveTextContent(
      '50%'
    );
  });

  it('reads out the snapped point in the dimension unit', () => {
    render(
      <EditorFooter
        scale={1}
        snap={{position: [1.5, -2.25, 0], source: 'cuboid'}}
        snapUnit="cm"
        snapPrecision={1}
      />
    );
    expect(screen.getByText('x: 150.0 y: -225.0 z: 0.0 cm')).toBeInTheDocument();
  });

  it('drops the snap readout while nothing is snapped', () => {
    render(<EditorFooter scale={1} snap={null} />);
    expect(screen.queryByText(/x:/)).not.toBeInTheDocument();
  });

  it('is a plain label without onScaleChange', () => {
    render(<EditorFooter scale={2} />);
    expect(screen.queryByRole('button', {name: '200%'})).not.toBeInTheDocument();
    expect(screen.getByText('200%')).toBeInTheDocument();
  });

  it('applies a preset zoom from the picker', async () => {
    const user = userEvent.setup();
    const onScaleChange = vi.fn();
    render(<EditorFooter scale={1} onScaleChange={onScaleChange} />);

    await user.click(screen.getByRole('button', {name: '100%'}));
    await user.click(await screen.findByRole('button', {name: '150%'}));
    expect(onScaleChange).toHaveBeenCalledWith(1.5);
  });

  it('applies a typed zoom, clamped to the bounds', async () => {
    const user = userEvent.setup();
    const onScaleChange = vi.fn();
    render(
      <EditorFooter
        scale={1}
        minScale={0.05}
        maxScale={20}
        onScaleChange={onScaleChange}
      />
    );

    await user.click(screen.getByRole('button', {name: '100%'}));
    const input = await screen.findByLabelText('annotate.zoomCustom');
    await user.clear(input);
    await user.type(input, '5000{Enter}');
    expect(onScaleChange).toHaveBeenCalledWith(20);
  });

  it('offers fit-to-screen inside the picker', async () => {
    const user = userEvent.setup();
    const onFitToScreen = vi.fn();
    render(
      <EditorFooter scale={1} onScaleChange={vi.fn()} onFitToScreen={onFitToScreen} />
    );

    await user.click(screen.getByRole('button', {name: '100%'}));
    await user.click(await screen.findByRole('button', {name: 'annotate.fitToScreen'}));
    expect(onFitToScreen).toHaveBeenCalled();
  });
});
