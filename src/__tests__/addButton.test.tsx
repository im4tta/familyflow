import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AddButton } from '../components/UI';

describe('the screen add button', () => {
  it('reads the short word on screen and says what it adds to screen readers and as the tooltip', () => {
    const html = renderToStaticMarkup(<AddButton text="Add" label="Add a goal" onClick={() => {}} />);
    expect(html).toContain('>Add<');
    expect(html).toContain('aria-label="Add a goal"');
    expect(html).toContain('title="Add a goal"');
  });

  it('without a longer label the visible word is the name', () => {
    const html = renderToStaticMarkup(<AddButton text="Add" onClick={() => {}} />);
    expect(html).toContain('>Add<');
    expect(html).not.toContain('aria-label');
  });
});
