/**
 * The error a server action returns when its text is meant for the user.
 * In production React replaces the text of a returned Error with "Minified React error #441",
 * so actions send a plain object with the same fields instead.
 */
export function actionError(cause: unknown): Error {
  return { name: 'Error', message: cause instanceof Error ? cause.message : String(cause) };
}
