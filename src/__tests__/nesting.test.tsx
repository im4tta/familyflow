import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Button, Card, IconButton, ListRow } from '../components/UI';

/** The deepest nesting of one interactive element inside another (a button in a button, a link in a button, ...). */
const interactiveDepth = (html: string): number => {
  let depth = 0;
  let max = 0;
  for (const m of html.matchAll(/<(\/?)(button|a)\b[^>]*>/g)) {
    if (m[1]) depth--;
    else if (!m[0].endsWith('/>')) {
      depth++;
      max = Math.max(max, depth);
    }
  }
  return max;
};

describe('interactive controls are never inside each other', () => {
  it('a clickable list row with its own button', () => {
    const html = renderToStaticMarkup(
      <ListRow title="Pediatric check-up" subtitle="Sat 17 Oct" onClick={() => {}} trailing={<Button size="sm">Done</Button>} />,
    );
    expect(interactiveDepth(html)).toBe(1);
    expect((html.match(/<button/g) ?? []).length).toBe(2); // the row's transparent button, and Done
  });

  it('a clickable card with its own icon button', () => {
    const html = renderToStaticMarkup(
      <Card onClick={() => {}}>
        <p>Vichea</p>
        <IconButton label="Edit" icon={<span>✎</span>} onClick={() => {}} />
      </Card>,
    );
    expect(interactiveDepth(html)).toBe(1);
  });

  it('keeps the row and card named by their own text, so a screen reader still announces what they open', () => {
    const row = renderToStaticMarkup(<ListRow title="Water bill" onClick={() => {}} />);
    const id = /aria-labelledby="([^"]+)"/.exec(row)?.[1] ?? '';
    expect(id).toBeTruthy();
    expect(row).toContain(`id="${id}"`);
    expect(row).toContain('Water bill');
    const card = renderToStaticMarkup(
      <Card onClick={() => {}}>
        <p>Spent this month</p>
      </Card>,
    );
    const cardId = /aria-labelledby="([^"]+)"/.exec(card)?.[1] ?? '';
    expect(card).toContain(`id="${cardId}"`);
  });

  it('a card or row that is not clickable has no hidden button at all', () => {
    expect(renderToStaticMarkup(<ListRow title="Plain" />)).not.toContain('<button');
    expect(renderToStaticMarkup(<Card>text</Card>)).not.toContain('<button');
  });
});
