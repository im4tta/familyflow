import { translate } from '@shared/translate';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The real Modal draws into document.body, which a server render does not have.
vi.mock('../components/UI', () => ({
  Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) => (
    <section>
      <h2>{title}</h2>
      {children}
      {footer}
    </section>
  ),
}));

import { AskSheet } from '../components/shell/AskSheet';

const render = (lang: string) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <AskSheet t={(key: string) => translate(lang, key)} onClose={() => {}} />
    </QueryClientProvider>,
  );

describe('Ask FamilyFlow sheet', () => {
  it('opens with what it can do, four things to try, and a way to type', () => {
    const html = render('en');
    expect(html).toContain('Ask FamilyFlow');
    expect(html).toContain('Ask about your family’s spending');
    for (const suggestion of ['How much did we spend this month?', 'Add coffee $2.50 today', 'Which bills are coming up?', 'When is the next vaccine due?'])
      expect(html).toContain(suggestion);
    expect(html).toContain('Ask or add something…');
    expect(html).toContain('The AI can make mistakes');
    expect(html).not.toContain('Clear chat');
    // A photo can always be added; the microphone only appears once the server says the AI can listen.
    expect(html).toContain('aria-label="Add a photo"');
    expect(html).not.toContain('Record a voice note');
  });

  it('is in Khmer for a Khmer family', () => {
    const html = render('km');
    expect(html).toContain('សួរ FamilyFlow');
    expect(html).toContain('ខែនេះយើងចំណាយប៉ុន្មាន?');
    expect(html).toContain('AI អាចមានកំហុស');
    expect(html).toContain('aria-label="បន្ថែមរូបថត"');
  });
});
