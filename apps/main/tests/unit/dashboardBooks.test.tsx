import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DashboardBooks } from '../../src/components/account/DashboardBooks';

for (const count of [0, 1, 3]) {
  it('shows ' + count + ' book cards followed by one New Book tile', () => {
    const books = Array.from({length:count}, (_, index) => ({
      key: String(index), title: 'Title ' + index, status: 'Under review', open: () => {},
    }));
    const html = renderToStaticMarkup(<DashboardBooks books={books} onNewBook={() => {}} />);
    expect(html.match(/<button/g)).toHaveLength(count + 1);
    expect(html.match(/New Book/g)).toHaveLength(1);
    for (const book of books) {
      expect(html).toContain(book.title);
      expect(html.indexOf(book.title)).toBeLessThan(html.indexOf('New Book'));
    }
    expect(html).not.toContain('<progress');
  });
}
