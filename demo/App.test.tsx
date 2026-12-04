import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';

import App from '~/App';
import {setTheme} from '~/chrome/theme';
import {clearAll} from '~/host/actions';
import {demoStore} from '~/host/store';
import {i18n} from '~/i18n';

// 편집기 화면(three · WebGL)은 jsdom 에서 그리지 않는다. 연 샘플만 보인다.
vi.mock('~/EditorScreen', () => ({
  default: ({sampleId}: {sampleId: string}) => <p>editor {sampleId}</p>,
}));

afterEach(() => {
  clearAll(demoStore);
  vi.unstubAllGlobals();
  setTheme('system');
  void i18n.changeLanguage('ko');
});

describe('App', () => {
  it('shows the drop hint when no file is open', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', {name: '포인트 클라우드 라벨링'})
    ).toBeInTheDocument();
    expect(screen.getByText(/끌어다 놓으면/)).toBeInTheDocument();
  });

  it('links the CVP logo and the repository', () => {
    render(<App />);
    expect(screen.getByRole('link', {name: 'CVP 홈페이지'})).toHaveAttribute(
      'href',
      'https://www.cvp.run'
    );
    expect(screen.getByRole('link', {name: 'GitHub 저장소'})).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/github\.com\/cvprun\//)
    );
  });

  it('switches the language and the theme from the icon menus', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('combobox', {name: '테마'}));
    await user.click(screen.getByRole('option', {name: '어둡게'}));
    expect(document.documentElement).toHaveClass('dark');

    await user.click(screen.getByRole('combobox', {name: '언어'}));
    await user.click(screen.getByRole('option', {name: 'English'}));
    expect(await screen.findByRole('combobox', {name: 'Language'})).toBeInTheDocument();
  });

  it('opens a demo sample picked from the empty state', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        url,
        blob: () => Promise.resolve(new Blob(['x'])),
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<App />);

    const [first] = demoStore.getState().samples;
    expect(first).toBeUndefined();
    await user.click(screen.getByRole('button', {name: /Stanford Bunny/}));

    expect(await screen.findByText(/^editor /)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/samples/stanford-bunny/bunny.ply');
    expect(demoStore.getState().samples.map(s => s.name)).toEqual(['bunny.ply']);
  });

  it('tells when a demo sample cannot be fetched', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ok: false, status: 404}))
    );
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', {name: /Stanford Bunny/}));
    expect(
      await screen.findByText('Stanford Bunny 샘플을 열지 못했습니다.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', {name: /Stanford Bunny/})).toBeEnabled();
  });
});
