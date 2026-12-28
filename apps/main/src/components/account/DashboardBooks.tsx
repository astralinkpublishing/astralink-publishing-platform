import { BookOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import './dashboardBooks.css';

export interface DashboardBook {
  key: string;
  title: string;
  status: string;
  cover?: string;
  progress?: number;
  open: () => void;
}

function BookTile({ book, index }: { book: DashboardBook; index: number }) {
  const [failed, setFailed] = useState('');
  return (
    <button type="button" className="db-tile" onClick={book.open}>
      <span className="db-art">
        <span className={'db-volume db-tint-' + index % 4} aria-hidden="true">
          <span>{book.title}</span>
          {book.cover && book.cover !== failed &&
            <img src={book.cover} alt="" referrerPolicy="no-referrer" loading="lazy"
              onError={() => setFailed(book.cover!)} />}
        </span>
      </span>
      <span className="db-title">{book.title}</span>
      <span className="db-status">{book.status}</span>
      {book.progress !== undefined &&
        <progress aria-label={book.title + ' progress'} max={100} value={book.progress} />}
    </button>
  );
}

export function DashboardBooks({ books, onNewBook }: { books: DashboardBook[]; onNewBook: () => void }) {
  return (
    <div className="db-shelf" role="group" aria-label="Book library">
      {books.map((book, index) => <BookTile key={book.key} book={book} index={index} />)}
      <button type="button" className="db-tile db-add" onClick={onNewBook}>
        <span className="db-art" aria-hidden="true">
          <BookOpen size={56} strokeWidth={1.2} />
          <Plus className="db-plus" size={25} />
        </span>
        <span className="db-title">New Book</span>
      </button>
    </div>
  );
}
