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

import IssueMarkers3DOverlay, {
  type ProjectedPoint,
} from '@/components/IssueMarkers3DOverlay';
import type {Issue} from '@/types/dataset';

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: 'issue-1',
    sample_id: 'sample-1',
    author_id: 'user-1',
    author_email: 'a@test.com',
    pos_x: 1,
    pos_y: 2,
    pos_z: 3,
    frame_index: null,
    status: 'open',
    resolved_by: null,
    resolved_at: null,
    comment_count: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

/** Projects every anchor to a fixed spot, so tests assert the DOM write. */
const projectTo = (p: ProjectedPoint) => () => [p, p, p];

const noop = () => {};
const noUnsubscribe = () => () => {};

const baseProps = {
  selectedIssueId: null,
  draft: null,
  isSubmitting: false,
  subscribe: noUnsubscribe,
  onSelectIssue: noop,
  onSubmitDraft: noop,
  onCancelDraft: noop,
};

describe('IssueMarkers3DOverlay', () => {
  it('places a pin at its projected position before the next frame', () => {
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[makeIssue()]}
        project={projectTo({left: 120, top: 45, inFront: true})}
      />
    );
    const pin = screen.getByRole('button', {name: /1/});
    expect(pin).toHaveStyle({left: '120px', top: '45px'});
    expect(pin).toBeVisible();
  });

  it('hides a pin anchored behind the camera', () => {
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[makeIssue()]}
        project={projectTo({left: 10, top: 10, inFront: false})}
      />
    );
    // Projection mirrors x/y for points behind the camera, so an unhidden pin
    // would sit at a plausible-looking but wrong spot.
    // visibility:hidden 이라 접근성 트리에서 빠진다 — hidden 조회로 집는다.
    expect(screen.getByRole('button', {hidden: true})).toHaveStyle({
      visibility: 'hidden',
    });
  });

  it('re-projects the pins when the camera reports a frame', () => {
    let notify = () => {};
    let point: ProjectedPoint = {left: 5, top: 5, inFront: true};
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[makeIssue()]}
        project={() => [point]}
        subscribe={cb => {
          notify = cb;
          return () => {};
        }}
      />
    );
    const pin = screen.getByRole('button', {name: /1/});
    expect(pin).toHaveStyle({left: '5px'});

    point = {left: 80, top: 90, inFront: true};
    notify();
    expect(pin).toHaveStyle({left: '80px', top: '90px'});
  });

  it('skips issues with no world anchor', () => {
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[makeIssue({id: 'flat', pos_z: null})]}
        project={projectTo({left: 1, top: 1, inFront: true})}
      />
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('numbers pins by creation order across the whole issue list', () => {
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[
          makeIssue({id: 'a'}),
          makeIssue({id: 'b', pos_z: null}),
          makeIssue({id: 'c'}),
        ]}
        project={projectTo({left: 0, top: 0, inFront: true})}
      />
    );
    // The Issues panel numbers the same list the same way — the anchorless
    // issue still owns #2 there, so the pins must read 1 and 3, not 1 and 2.
    const pins = screen.getAllByRole('button');
    expect(pins.map(p => p.textContent)).toEqual(['1', '3']);
  });

  it('reports the clicked pin', async () => {
    const user = userEvent.setup();
    const onSelectIssue = vi.fn();
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[makeIssue({id: 'issue-9'})]}
        project={projectTo({left: 0, top: 0, inFront: true})}
        onSelectIssue={onSelectIssue}
      />
    );
    await user.click(screen.getByRole('button', {name: /1/}));
    expect(onSelectIssue).toHaveBeenCalledWith('issue-9');
  });

  it('anchors the composer on the draft point', () => {
    render(
      <IssueMarkers3DOverlay
        {...baseProps}
        issues={[]}
        draft={{x: 1, y: 2, z: 3}}
        project={projectTo({left: 200, top: 300, inFront: true})}
      />
    );
    expect(screen.getByPlaceholderText('annotate.issues.newPlaceholder')).toBeVisible();
    expect(screen.getByText('annotate.issues.newTitle').parentElement).toHaveStyle({
      left: '200px',
      top: '300px',
    });
  });
});
