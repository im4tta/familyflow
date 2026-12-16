import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScreenBoundary } from '../ScreenBoundary';

const props = { resetKey: 'Health', title: 'This screen did not open', message: 'Updated while it was open.', reload: 'Reload' };

describe('a screen that fails to open', () => {
  it('shows the screen when nothing is wrong', () => {
    expect(renderToStaticMarkup(<ScreenBoundary {...props}>the screen</ScreenBoundary>)).toBe('the screen');
  });

  it('says what happened and offers to reload, instead of leaving the app blank', () => {
    const boundary = new ScreenBoundary({ ...props, children: 'the screen' });
    boundary.state = { ...boundary.state, ...ScreenBoundary.getDerivedStateFromError() };
    const html = renderToStaticMarkup(boundary.render());
    expect(html).toContain('role="alert"');
    expect(html).toContain('This screen did not open');
    expect(html).toContain('Updated while it was open.');
    expect(html).toContain('Reload');
    expect(html).not.toContain('the screen');
  });

  it('starts afresh when another screen is opened', () => {
    const failed = { failed: true, key: 'Health' };
    expect(ScreenBoundary.getDerivedStateFromProps({ ...props, resetKey: 'Finance', children: null }, failed)).toEqual({ failed: false, key: 'Finance' });
    expect(ScreenBoundary.getDerivedStateFromProps({ ...props, children: null }, failed)).toBeNull();
  });
});
