import { describe, expect, it } from 'vitest';
import libraryFullStack from '../pattern/project/library_full_stack.json';
import libraryComplete from '../pattern/structural/Library_Complete.json';
import libraryOcl from '../pattern/structural/Library_OCL.json';

// What the examples promise a user, as far as it can be checked without generating and running them.

describe('Cheapest Book', () => {
  const models: Record<string, any> = {
    'Library (Full Stack)': libraryFullStack.project.diagrams.ClassDiagram[0].model,
    Library: libraryComplete,
    'Library with OCL': libraryOcl,
  };

  /** The method as JavaScript: the few constructs of the action language it uses are close to it. */
  const cheapestBook = (model: any): ((this: unknown, author: unknown) => string) => {
    const code: string = model.nodes
      .flatMap((node: any) => node.data.methods ?? [])
      .find((method: any) => method.name === 'cheapest_book_by').code;
    const js = code
      .replace('def cheapest_book_by(author:Author) -> str {', '{')
      .replace('cheapest:Book = null', 'let cheapest = null')
      .replace('price = 1000000000.0', 'let price = 1000000000.0')
      .replace('for(book in this.books)', 'for (const book of this.books)')
      .replace('.contains(', '.includes(');
    return new Function('author', js) as (this: unknown, author: unknown) => string;
  };

  const austen = { name: 'Jane Austen' };
  const shelley = { name: 'Mary Shelley' };
  const books = [
    { title: 'Emma', price: 12.5, authors: [austen] },
    { title: 'Persuasion', price: 7, authors: [austen] },
  ];

  it.each(Object.entries(models))('%s names the cheapest book, or says that there is none', (_name, model) => {
    const method = cheapestBook(model);
    expect(method.call({ books }, austen)).toBe('Persuasion');
    expect(method.call({ books }, shelley)).toBe('This library has no book by Mary Shelley.');
    expect(method.call({ books: [] }, austen)).toBe('This library has no book by Jane Austen.');
  });
});
