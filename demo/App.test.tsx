import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {act} from 'react';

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

/** 포인트 클라우드 둘이 든 폴더 `drive` 를 창에 놓는다. */
function dropFolder() {
  const file = (name: string) => new File(['0 0 0'], name);
  const entry = (f: File) => ({
    isFile: true,
    isDirectory: false,
    name: f.name,
    file: (resolve: (value: File) => void) => resolve(f),
  });
  const children = [entry(file('1.xyz')), entry(file('0.xyz'))];
  const folder = {
    isFile: false,
    isDirectory: true,
    name: 'drive',
    createReader: () => {
      const batches = [children, []];
      return {
        readEntries: (resolve: (v: unknown[]) => void) =>
          resolve(batches.shift() ?? []),
      };
    },
  };
  const event = new Event('drop', {cancelable: true});
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: ['Files'],
      items: [{kind: 'file', webkitGetAsEntry: () => folder}],
      files: [],
    },
  });
  act(() => {
    window.dispatchEvent(event);
  });
}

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

  describe('dropping a folder of point clouds', () => {
    it('adds the folder as one sequence when asked to', async () => {
      const user = userEvent.setup();
      render(<App />);
      dropFolder();
      await user.click(await screen.findByRole('button', {name: '폴더마다 시퀀스'}));
      expect(await screen.findByText(/^editor /)).toBeInTheDocument();
      const samples = demoStore.getState().samples;
      expect(samples.map(s => [s.name, s.frame_count])).toEqual([['drive', 2]]);
      expect(samples[0].metadata).toMatchObject({
        frames: [{name: '0.xyz'}, {name: '1.xyz'}],
      });
    });

    it('adds each file as a sample when asked to', async () => {
      const user = userEvent.setup();
      render(<App />);
      dropFolder();
      await user.click(await screen.findByRole('button', {name: '파일마다 샘플'}));
      expect(await screen.findByText(/^editor /)).toBeInTheDocument();
      expect(demoStore.getState().samples.map(s => [s.name, s.frame_count])).toEqual([
        ['1.xyz', null],
        ['0.xyz', null],
      ]);
    });

    it('adds nothing when the question is closed', async () => {
      const user = userEvent.setup();
      render(<App />);
      dropFolder();
      await screen.findByRole('button', {name: '폴더마다 시퀀스'});
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(demoStore.getState().samples).toEqual([]);
    });
  });
});
