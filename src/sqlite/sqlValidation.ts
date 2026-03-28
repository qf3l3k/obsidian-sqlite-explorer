const BLOCKED_KEYWORDS = [
  "insert",
  "update",
  "delete",
  "replace",
  "create",
  "alter",
  "drop",
  "attach",
  "detach",
  "pragma",
  "vacuum",
  "reindex",
  "analyze",
  "begin",
  "commit",
  "rollback",
  "savepoint",
  "release"
];

export interface ValidatedSql {
  normalizedSql: string;
}

export function validateReadOnlySql(sql: string): ValidatedSql {
  const normalizedSql = normalizeSql(sql);
  const sanitized = stripComments(normalizedSql);

  if (!sanitized) {
    throw new Error("Enter a SQL query to run.");
  }

  if (sanitized.includes(";")) {
    throw new Error("Only a single SQL statement is allowed.");
  }

  if (!/^(select|with)\b/i.test(sanitized)) {
    throw new Error("Only SELECT queries or WITH queries that lead to SELECT are allowed.");
  }

  if (/^with\b/i.test(sanitized) && !/\bselect\b/i.test(sanitized)) {
    throw new Error("WITH queries must ultimately produce a SELECT result.");
  }

  for (const keyword of BLOCKED_KEYWORDS) {
    const pattern = new RegExp(`\\b${keyword}\\b`, "i");
    if (pattern.test(sanitized)) {
      throw new Error(`Blocked SQL keyword detected: ${keyword.toUpperCase()}`);
    }
  }

  return { normalizedSql };
}

function normalizeSql(sql: string): string {
  return sql.trim().replace(/;+$/g, "").trim();
}

function stripComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--.*$/gm, " ")
    .replace(/\s+/g, " ")
    .trim();
}
