// Open dialogs and sheets, innermost last: Escape (and a dialog's Tab trap) only act for the topmost one.
const stack: symbol[] = [];

export function openLayer() {
  const token = Symbol('layer');
  stack.push(token);
  return {
    isTop: () => stack[stack.length - 1] === token,
    close() {
      const index = stack.indexOf(token);
      if (index >= 0) stack.splice(index, 1);
    },
  };
}
