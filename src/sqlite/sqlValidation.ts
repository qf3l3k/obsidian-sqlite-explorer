// Reserved words that can never be a function, column or alias name in SQLite,
// so finding one outside quotes always means a write statement. Words such as
// REPLACE or RELEASE are legal names and must not be listed here.
const BLOCKED_KEYWORDS = ["insert", "update", "delete", "create", "alter", "drop", "commit"];

const LITERALS_AND_COMMENTS =
  /'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g;

const NAMED_PARAMETER = /:([\p{L}_][\p{L}\p{N}_]*)/gu;
// SQLite would silently treat these as NULL, since only :name gets a value.
const UNSUPPORTED_PARAMETER = /\?|@|(?:^|[^\p{L}\p{N}_$])\$[\p{L}_]/u;

export interface ValidatedSql {
  normalizedSql: string;
  /** Names used as `:name`, without the colon and without duplicates. */
  parameterNames: string[];
}

/**
 * Checks that the input is one SELECT statement, giving readable errors early.
 * Sessions also run with `PRAGMA query_only`, which is what enforces read-only access.
 *
 * @param sql - SQL as typed by the user
 * @returns The statement without trailing semicolons and comments
 * @throws {Error} If the input is empty, not a SELECT, or more than one statement
 */
export function validateReadOnlySql(sql: string): ValidatedSql {
  const masked = maskLiteralsAndComments(sql);
  const end = masked.replace(/[\s;]+$/, "").length;
  const statement = masked.slice(0, end).trim();

  if (!statement) {
    throw new Error("Enter a SQL query to run.");
  }

  if (statement.includes(";")) {
    throw new Error("Only a single SQL statement is allowed.");
  }

  if (!/^(select|with)\b/i.test(statement)) {
    throw new Error("Only SELECT queries or WITH queries that lead to SELECT are allowed.");
  }

  if (/^with\b/i.test(statement) && !/\bselect\b/i.test(statement)) {
    throw new Error("WITH queries must ultimately produce a SELECT result.");
  }

  if (UNSUPPORTED_PARAMETER.test(statement)) {
    throw new Error("Unsupported parameter syntax. Use :name instead.");
  }

  const withoutParameters = statement.replace(NAMED_PARAMETER, " ");
  for (const keyword of BLOCKED_KEYWORDS) {
    if (new RegExp(`\\b${keyword}\\b`, "i").test(withoutParameters)) {
      throw new Error(`Blocked SQL keyword detected: ${keyword.toUpperCase()}`);
    }
  }

  if (/\breplace\s+into\b/i.test(statement)) {
    throw new Error("Blocked SQL keyword detected: REPLACE INTO");
  }

  return { normalizedSql: sql.slice(0, end).trim(), parameterNames: matchParameterNames(statement) };
}

/** Finds the names used as `:name`, also in SQL that is not complete or valid. */
export function findParameterNames(sql: string): string[] {
  return matchParameterNames(maskLiteralsAndComments(sql));
}

function matchParameterNames(maskedSql: string): string[] {
  return [...new Set([...maskedSql.matchAll(NAMED_PARAMETER)].map(([, name]) => name))];
}

// Blanks out comments and quoted text without changing any offsets. Both are
// matched in one pass so that '--' in a string is not mistaken for a comment.
function maskLiteralsAndComments(sql: string): string {
  return sql.replace(LITERALS_AND_COMMENTS, (match) => {
    const isComment = match.startsWith("--") || match.startsWith("/*");
    return (isComment ? " " : "'").repeat(match.length);
  });
}
