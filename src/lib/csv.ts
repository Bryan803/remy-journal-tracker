/** Spreadsheets run a cell that starts like this as a formula. */
const FORMULA_START = /^'*[=+\-@\t\r]/;

/** Adds a leading ' so a spreadsheet shows the text instead of running it. Use on text cells, not numbers. */
export const guardFormula = (text: string) => (FORMULA_START.test(text) ? `'${text}` : text);

/** Undoes guardFormula when the file is imported again. */
export const unguardFormula = (text: string) => (text.startsWith("'") && FORMULA_START.test(text) ? text.slice(1) : text);
