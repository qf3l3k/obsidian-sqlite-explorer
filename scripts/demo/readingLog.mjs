import { buildDatabase, createRandom, DAY_MS, toDay } from "./shared.mjs";

// The books and authors are real, but page counts are approximate and the
// reading history is made up.

const AUTHORS = [
  // name, born, died
  ["Jane Austen", 1775, 1817],
  ["Mary Shelley", 1797, 1851],
  ["Charlotte Brontë", 1816, 1855],
  ["Emily Brontë", 1818, 1848],
  ["Herman Melville", 1819, 1891],
  ["Wilkie Collins", 1824, 1889],
  ["Jules Verne", 1828, 1905],
  ["Bram Stoker", 1847, 1912],
  ["Robert Louis Stevenson", 1850, 1894],
  ["Arthur Conan Doyle", 1859, 1930],
  ["H. G. Wells", 1866, 1946]
];

const BOOKS = [
  // title, author, published, genre, pages, started, finished, rating, pages read if unfinished
  ["Frankenstein", "Mary Shelley", 1818, "Science fiction", 280, "2025-01-04", "2025-01-25", 5],
  ["The Time Machine", "H. G. Wells", 1895, "Science fiction", 118, "2025-02-01", "2025-02-06", 4],
  ["Pride and Prejudice", "Jane Austen", 1813, "Romance", 432, "2025-02-10", "2025-03-15", 5],
  ["Dracula", "Bram Stoker", 1897, "Horror", 418, "2025-03-18", "2025-04-20", 4],
  ["Treasure Island", "Robert Louis Stevenson", 1883, "Adventure", 240, "2025-04-26", "2025-05-10", 4],
  ["The Hound of the Baskervilles", "Arthur Conan Doyle", 1902, "Mystery", 256, "2025-05-14", "2025-05-29", 5],
  ["Jane Eyre", "Charlotte Brontë", 1847, "Romance", 532, "2025-06-02", "2025-07-12", 4],
  ["Strange Case of Dr Jekyll and Mr Hyde", "Robert Louis Stevenson", 1886, "Horror", 96, "2025-07-15", "2025-07-18", 3],
  ["The War of the Worlds", "H. G. Wells", 1898, "Science fiction", 192, "2025-07-22", "2025-08-05", 4],
  ["Twenty Thousand Leagues Under the Seas", "Jules Verne", 1870, "Adventure", 448, "2025-08-09", "2025-09-14", 3],
  ["The Moonstone", "Wilkie Collins", 1868, "Mystery", 528, "2025-09-20", "2025-10-26", 5],
  ["The Sign of the Four", "Arthur Conan Doyle", 1890, "Mystery", 160, "2025-11-01", "2025-11-09", 4],
  ["Wuthering Heights", "Emily Brontë", 1847, "Romance", 416, "2025-11-12", "2025-12-20", 2],
  ["Moby-Dick", "Herman Melville", 1851, "Adventure", 720, "2025-12-06", null, null, 260],
  ["Emma", "Jane Austen", 1815, "Romance", 474, null, null, null],
  ["Around the World in Eighty Days", "Jules Verne", 1873, "Adventure", 252, null, null, null]
];

/** Spreads the pages over about two thirds of the days, always using the first and last day. */
function planSessions(random, started, finished, pages) {
  const firstDay = Date.parse(started);
  const dayCount = Math.round((Date.parse(finished) - firstDay) / DAY_MS) + 1;
  const days = Array.from({ length: dayCount }, (_, day) => day).filter(
    (day) => day === 0 || day === dayCount - 1 || random() < 0.65
  );
  const weights = days.map(() => 0.4 + random());
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const minutesPerPage = 1.3 + random() * 0.5;

  let weightSoFar = 0;
  let pagesSoFar = 0;
  return days.map((day, index) => {
    weightSoFar += weights[index];
    const pagesRead = Math.round((pages * weightSoFar) / totalWeight) - pagesSoFar;
    pagesSoFar += pagesRead;
    return {
      readOn: toDay(firstDay + day * DAY_MS),
      pages: pagesRead,
      minutes: Math.max(5, Math.round(pagesRead * minutesPerPage * (0.85 + random() * 0.3)))
    };
  });
}

const SCHEMA = `
  CREATE TABLE authors (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    born INTEGER NOT NULL,
    died INTEGER
  );
  CREATE TABLE books (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL UNIQUE,
    author_id INTEGER NOT NULL REFERENCES authors(id),
    published INTEGER NOT NULL,
    genre TEXT NOT NULL,
    pages INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('to read', 'reading', 'finished')),
    started_on TEXT,
    finished_on TEXT,
    rating INTEGER CHECK (rating BETWEEN 1 AND 5)
  );
  CREATE TABLE reading_sessions (
    id INTEGER PRIMARY KEY,
    book_id INTEGER NOT NULL REFERENCES books(id),
    read_on TEXT NOT NULL,
    pages INTEGER NOT NULL,
    minutes INTEGER NOT NULL
  );
  CREATE VIEW book_overview AS
    SELECT b.title, a.name AS author, b.genre, b.status, b.pages,
           COALESCE(SUM(s.pages), 0) AS pages_read,
           ROUND(COALESCE(SUM(s.minutes), 0) / 60.0, 1) AS hours_read,
           b.rating
    FROM books b
    JOIN authors a ON a.id = b.author_id
    LEFT JOIN reading_sessions s ON s.book_id = b.id
    GROUP BY b.id;
`;

/** Builds the reading log database. */
export function buildReadingLog(file) {
  buildDatabase(file, SCHEMA, fillReadingLog);
}

function fillReadingLog(database) {
  const random = createRandom(2025);
  const insertAuthor = database.prepare("INSERT INTO authors (name, born, died) VALUES (?, ?, ?)");
  for (const author of AUTHORS) insertAuthor.run(...author);

  const insertBook = database.prepare(`
    INSERT INTO books (title, author_id, published, genre, pages, status, started_on, finished_on, rating)
    VALUES (?, (SELECT id FROM authors WHERE name = ?), ?, ?, ?, ?, ?, ?, ?)
  `);
  const sessions = [];
  for (const [title, author, published, genre, pages, started, finished, rating, pagesRead] of BOOKS) {
    const status = finished ? "finished" : started ? "reading" : "to read";
    const { lastInsertRowid: bookId } = insertBook.run(
      title, author, published, genre, pages, status, started, finished, rating
    );
    if (started) {
      const planned = planSessions(random, started, finished ?? "2025-12-30", finished ? pages : pagesRead);
      sessions.push(...planned.map((session) => ({ bookId, ...session })));
    }
  }

  // Some books overlap, so sort to store the sessions in the order they happened.
  sessions.sort((a, b) => a.readOn.localeCompare(b.readOn));
  const insertSession = database.prepare(
    "INSERT INTO reading_sessions (book_id, read_on, pages, minutes) VALUES (?, ?, ?, ?)"
  );
  for (const { bookId, readOn, pages, minutes } of sessions) insertSession.run(bookId, readOn, pages, minutes);
}
