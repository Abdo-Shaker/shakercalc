import type { CursorPos, ExprItem, Slot } from '../types/calculator';

let nextSlotNum = 1;
export function newSlotId(): string {
  return `s${nextSlotNum++}`;
}

export function createSlot(items: ExprItem[] = []): Slot {
  return { id: newSlotId(), items };
}

export function cloneSlot(slot: Slot, preserveIds = false): Slot {
  return {
    id: preserveIds ? slot.id : newSlotId(),
    items: slot.items.map((item) => cloneItem(item, preserveIds)),
  };
}

export function cloneItem(item: ExprItem, preserveIds = false): ExprItem {
  switch (item.kind) {
    case 'char':
    case 'token':
    case 'const':
    case 'conv':
      return { ...item };
    case 'anschip':
      return { ...item, value: JSON.parse(JSON.stringify(item.value)) };
    case 'frac':
      return { kind: 'frac', num: cloneSlot(item.num, preserveIds), den: cloneSlot(item.den, preserveIds) };
    case 'mixedfrac':
      return {
        kind: 'mixedfrac',
        whole: cloneSlot(item.whole, preserveIds),
        num: cloneSlot(item.num, preserveIds),
        den: cloneSlot(item.den, preserveIds),
      };
    case 'sqrt':
      return { kind: 'sqrt', rad: cloneSlot(item.rad, preserveIds) };
    case 'nroot':
      return { kind: 'nroot', idx: cloneSlot(item.idx, preserveIds), rad: cloneSlot(item.rad, preserveIds) };
    case 'pow':
      return { kind: 'pow', base: cloneSlot(item.base, preserveIds), exp: cloneSlot(item.exp, preserveIds) };
    case 'logbase':
      return { kind: 'logbase', base: cloneSlot(item.base, preserveIds), arg: cloneSlot(item.arg, preserveIds) };
    case 'abs':
      return { kind: 'abs', inner: cloneSlot(item.inner, preserveIds) };
    case 'integral':
      return {
        kind: 'integral',
        fn: cloneSlot(item.fn, preserveIds),
        lower: cloneSlot(item.lower, preserveIds),
        upper: cloneSlot(item.upper, preserveIds),
      };
    case 'deriv':
      return { kind: 'deriv', fn: cloneSlot(item.fn, preserveIds), at: cloneSlot(item.at, preserveIds) };
    case 'sum':
      return {
        kind: 'sum',
        fn: cloneSlot(item.fn, preserveIds),
        start: cloneSlot(item.start, preserveIds),
        end: cloneSlot(item.end, preserveIds),
      };
    case 'prod':
      return {
        kind: 'prod',
        fn: cloneSlot(item.fn, preserveIds),
        start: cloneSlot(item.start, preserveIds),
        end: cloneSlot(item.end, preserveIds),
      };
    case 'limit':
      return {
        kind: 'limit',
        fn: cloneSlot(item.fn, preserveIds),
        to: cloneSlot(item.to, preserveIds),
      };
  }
}

export function getChildSlots(item: ExprItem): Slot[] {
  switch (item.kind) {
    case 'frac':
      return [item.num, item.den];
    case 'mixedfrac':
      return [item.whole, item.num, item.den];
    case 'sqrt':
      return [item.rad];
    case 'nroot':
      return [item.idx, item.rad];
    case 'pow':
      return [item.base, item.exp];
    case 'logbase':
      return [item.base, item.arg];
    case 'abs':
      return [item.inner];
    case 'integral':
      return [item.lower, item.upper, item.fn];
    case 'deriv':
      return [item.fn, item.at];
    case 'sum':
      return [item.start, item.end, item.fn];
    case 'prod':
      return [item.start, item.end, item.fn];
    case 'limit':
      return [item.to, item.fn];
    default:
      return [];
  }
}

export interface SlotLocation {
  slot: Slot;
  parentSlot: Slot | null;
  parentItem: ExprItem | null;
  parentItemIndex: number;
  childSlotIdx: number;
}

export function findSlot(
  root: Slot,
  targetId: string,
  parentSlot: Slot | null = null,
  parentItem: ExprItem | null = null,
  parentItemIndex = -1,
  childSlotIdx = -1
): SlotLocation | null {
  if (root.id === targetId) {
    return { slot: root, parentSlot, parentItem, parentItemIndex, childSlotIdx };
  }
  for (let i = 0; i < root.items.length; i++) {
    const item = root.items[i];
    const children = getChildSlots(item);
    for (let c = 0; c < children.length; c++) {
      const found = findSlot(children[c], targetId, root, item, i, c);
      if (found) return found;
    }
  }
  return null;
}

export function insertItemsAtCursor(
  root: Slot,
  cursor: CursorPos,
  newItems: ExprItem[],
  nextCursorOverride?: CursorPos
): { root: Slot; cursor: CursorPos } {
  const cloned = cloneSlot(root, true);
  const loc = findSlot(cloned, cursor.slotId);
  if (!loc) {
    cloned.items.push(...newItems);
    return {
      root: cloned,
      cursor: nextCursorOverride ?? { slotId: cloned.id, index: cloned.items.length },
    };
  }
  const idx = Math.max(0, Math.min(cursor.index, loc.slot.items.length));
  loc.slot.items.splice(idx, 0, ...newItems);
  return {
    root: cloned,
    cursor: nextCursorOverride ?? { slotId: loc.slot.id, index: idx + newItems.length },
  };
}

/**
 * Extracts trailing base items before cursor inside a slot when user presses x², x³, x⁻¹, or x^■.
 */
export function wrapPrecedingAtomWithPower(
  root: Slot,
  cursor: CursorPos,
  expItems: ExprItem[],
  focusExp: boolean
): { root: Slot; cursor: CursorPos } {
  const cloned = cloneSlot(root, true);
  const loc = findSlot(cloned, cursor.slotId);
  if (!loc) return { root: cloned, cursor };

  const items = loc.slot.items;
  const idx = Math.max(0, Math.min(cursor.index, items.length));

  // Walk backwards to capture an atom (number/decimal, variable/const/Ans, parenthesized expr, or structured item)
  let start = idx;
  if (idx > 0) {
    const prev = items[idx - 1];
    if (prev.kind === 'char' && prev.ch === ')') {
      let depth = 0;
      for (let i = idx - 1; i >= 0; i--) {
        const it = items[i];
        if (it.kind === 'char' && it.ch === ')') depth++;
        else if (it.kind === 'char' && it.ch === '(') {
          depth--;
          if (depth === 0) {
            start = i;
            break;
          }
        } else if (it.kind === 'token' && it.label.endsWith('(')) {
          depth--;
          if (depth === 0) {
            start = i;
            break;
          }
        }
      }
    } else if (prev.kind === 'char' && /[0-9.]/.test(prev.ch)) {
      start = idx - 1;
      while (start > 0) {
        const c = items[start - 1];
        if (c.kind === 'char' && /[0-9.]/.test(c.ch)) start--;
        else break;
      }
    } else {
      start = idx - 1;
    }
  }

  const baseItems = items.splice(start, idx - start);
  const baseSlot = createSlot(baseItems);
  const expSlot = createSlot(expItems);
  const powNode: ExprItem = { kind: 'pow', base: baseSlot, exp: expSlot };
  items.splice(start, 0, powNode);

  if (focusExp) {
    return {
      root: cloned,
      cursor: { slotId: expSlot.id, index: expSlot.items.length },
    };
  }
  if (baseItems.length === 0) {
    return {
      root: cloned,
      cursor: { slotId: baseSlot.id, index: 0 },
    };
  }
  return {
    root: cloned,
    cursor: { slotId: loc.slot.id, index: start + 1 },
  };
}

/**
 * Wraps preceding number/atom into the numerator of a new fraction when pressing a b/c or d/c after typing digits.
 */
export function wrapPrecedingAtomWithFrac(
  root: Slot,
  cursor: CursorPos
): { root: Slot; cursor: CursorPos } {
  const cloned = cloneSlot(root, true);
  const loc = findSlot(cloned, cursor.slotId);
  if (!loc) return { root: cloned, cursor };

  const items = loc.slot.items;
  const idx = Math.max(0, Math.min(cursor.index, items.length));

  let start = idx;
  if (idx > 0) {
    const prev = items[idx - 1];
    if (prev.kind === 'char' && /[0-9.]/.test(prev.ch)) {
      start = idx - 1;
      while (start > 0) {
        const c = items[start - 1];
        if (c.kind === 'char' && /[0-9.]/.test(c.ch)) start--;
        else break;
      }
    } else if (prev.kind === 'char' && /^[A-FXYMπei]$/.test(prev.ch)) {
      start = idx - 1;
    } else if (prev.kind === 'char' && prev.ch === ')') {
      let depth = 0;
      for (let i = idx - 1; i >= 0; i--) {
        const it = items[i];
        if (it.kind === 'char' && it.ch === ')') depth++;
        else if ((it.kind === 'char' && it.ch === '(') || (it.kind === 'token' && it.label.endsWith('('))) {
          depth--;
          if (depth === 0) {
            start = i;
            break;
          }
        }
      }
    }
  }

  const numItems = items.splice(start, idx - start);
  const numSlot = createSlot(numItems);
  const denSlot = createSlot();
  const fracNode: ExprItem = { kind: 'frac', num: numSlot, den: denSlot };
  items.splice(start, 0, fracNode);

  return {
    root: cloned,
    cursor: numItems.length > 0
      ? { slotId: denSlot.id, index: 0 }
      : { slotId: numSlot.id, index: 0 },
  };
}

export function deleteAtCursor(
  root: Slot,
  cursor: CursorPos
): { root: Slot; cursor: CursorPos } {
  const cloned = cloneSlot(root, true);
  const loc = findSlot(cloned, cursor.slotId);
  if (!loc) return { root: cloned, cursor };

  if (cursor.index > 0) {
    const targetItem = loc.slot.items[cursor.index - 1];
    const children = getChildSlots(targetItem);
    // If deleting a structured container from outside right, step inside or unwrap if empty
    if (children.length > 0) {
      const allEmpty = children.every((c) => c.items.length === 0);
      if (allEmpty) {
        loc.slot.items.splice(cursor.index - 1, 1);
        return { root: cloned, cursor: { slotId: loc.slot.id, index: cursor.index - 1 } };
      }
      // Step into last child slot
      const lastChild = children[children.length - 1];
      return { root: cloned, cursor: { slotId: lastChild.id, index: lastChild.items.length } };
    }
    loc.slot.items.splice(cursor.index - 1, 1);
    return { root: cloned, cursor: { slotId: loc.slot.id, index: cursor.index - 1 } };
  }

  // At index 0 of a child slot: unwrap if all children empty, or step out left
  if (loc.parentSlot && loc.parentItem) {
    const siblings = getChildSlots(loc.parentItem);
    if (loc.childSlotIdx > 0) {
      const prevSib = siblings[loc.childSlotIdx - 1];
      return { root: cloned, cursor: { slotId: prevSib.id, index: prevSib.items.length } };
    }
    // At index 0 of first child slot: unwrap contents into parent slot
    const lifted: ExprItem[] = [];
    for (const s of siblings) {
      lifted.push(...s.items);
    }
    loc.parentSlot.items.splice(loc.parentItemIndex, 1, ...lifted);
    return {
      root: cloned,
      cursor: { slotId: loc.parentSlot.id, index: loc.parentItemIndex },
    };
  }

  return { root: cloned, cursor };
}

export function moveCursor(
  root: Slot,
  cursor: CursorPos,
  dir: 'LEFT' | 'RIGHT' | 'UP' | 'DOWN'
): CursorPos {
  const loc = findSlot(root, cursor.slotId);
  if (!loc) return { slotId: root.id, index: root.items.length };

  if (dir === 'LEFT') {
    if (cursor.index > 0) {
      const prev = loc.slot.items[cursor.index - 1];
      const children = getChildSlots(prev);
      if (children.length > 0) {
        const last = children[children.length - 1];
        return { slotId: last.id, index: last.items.length };
      }
      return { slotId: loc.slot.id, index: cursor.index - 1 };
    }
    if (loc.parentSlot && loc.parentItem) {
      const siblings = getChildSlots(loc.parentItem);
      if (loc.childSlotIdx > 0) {
        const prevSib = siblings[loc.childSlotIdx - 1];
        return { slotId: prevSib.id, index: prevSib.items.length };
      }
      return { slotId: loc.parentSlot.id, index: loc.parentItemIndex };
    }
    // Wrap to end of root
    return { slotId: root.id, index: root.items.length };
  }

  if (dir === 'RIGHT') {
    if (cursor.index < loc.slot.items.length) {
      const next = loc.slot.items[cursor.index];
      const children = getChildSlots(next);
      if (children.length > 0) {
        return { slotId: children[0].id, index: 0 };
      }
      return { slotId: loc.slot.id, index: cursor.index + 1 };
    }
    if (loc.parentSlot && loc.parentItem) {
      const siblings = getChildSlots(loc.parentItem);
      if (loc.childSlotIdx < siblings.length - 1) {
        const nextSib = siblings[loc.childSlotIdx + 1];
        return { slotId: nextSib.id, index: 0 };
      }
      return { slotId: loc.parentSlot.id, index: loc.parentItemIndex + 1 };
    }
    // Wrap to start of root
    return { slotId: root.id, index: 0 };
  }

  if (dir === 'UP' || dir === 'DOWN') {
    if (loc.parentItem) {
      const p = loc.parentItem;
      if (p.kind === 'frac') {
        const target = dir === 'DOWN' ? p.den : p.num;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: Math.min(cursor.index, target.items.length) };
        }
      } else if (p.kind === 'mixedfrac') {
        const target = dir === 'DOWN' ? p.den : p.num;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: Math.min(cursor.index, target.items.length) };
        }
      } else if (p.kind === 'pow') {
        const target = dir === 'UP' ? p.exp : p.base;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: target.items.length };
        }
      } else if (p.kind === 'nroot') {
        const target = dir === 'UP' ? p.idx : p.rad;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: target.items.length };
        }
      } else if (p.kind === 'logbase') {
        const target = dir === 'DOWN' ? p.base : p.arg;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: target.items.length };
        }
      } else if (p.kind === 'limit') {
        const target = dir === 'DOWN' ? p.to : p.fn;
        if (target.id !== loc.slot.id) {
          return { slotId: target.id, index: target.items.length };
        }
      } else if (p.kind === 'integral' || p.kind === 'sum' || p.kind === 'prod') {
        const lower = p.kind === 'integral' ? p.lower : p.start;
        const upper = p.kind === 'integral' ? p.upper : p.end;
        if (dir === 'UP') {
          if (loc.slot.id === lower.id) return { slotId: upper.id, index: upper.items.length };
          if (loc.slot.id === p.fn.id) return { slotId: upper.id, index: upper.items.length };
        } else {
          if (loc.slot.id === upper.id) return { slotId: lower.id, index: lower.items.length };
          if (loc.slot.id === p.fn.id) return { slotId: lower.id, index: lower.items.length };
        }
      }
    }
  }

  return cursor;
}

export function slotToText(slot: Slot): string {
  return slot.items
    .map((item) => {
      switch (item.kind) {
        case 'char':
          return item.ch;
        case 'token':
          return item.label;
        case 'const':
          return item.symbol;
        case 'conv':
          return item.label;
        case 'anschip':
          return `(${item.label})`;
        case 'frac':
          return `(${slotToText(item.num)})/(${slotToText(item.den)})`;
        case 'mixedfrac':
          return `(${slotToText(item.whole)}+${slotToText(item.num)}/${slotToText(item.den)})`;
        case 'sqrt':
          return `√(${slotToText(item.rad)})`;
        case 'nroot':
          return `${slotToText(item.idx)}√(${slotToText(item.rad)})`;
        case 'pow':
          return `(${slotToText(item.base)})^(${slotToText(item.exp)})`;
        case 'logbase':
          return `log_${slotToText(item.base)}(${slotToText(item.arg)})`;
        case 'abs':
          return `|${slotToText(item.inner)}|`;
        case 'integral':
          return `∫(${slotToText(item.fn)}, ${slotToText(item.lower)}, ${slotToText(item.upper)})`;
        case 'deriv':
          return `d/dX(${slotToText(item.fn)})|X=${slotToText(item.at)}`;
        case 'sum':
          return `Σ(${slotToText(item.fn)}, X=${slotToText(item.start)}..${slotToText(item.end)})`;
        case 'prod':
          return `Π(${slotToText(item.fn)}, X=${slotToText(item.start)}..${slotToText(item.end)})`;
        case 'limit':
          return `lim(X→${slotToText(item.to)})(${slotToText(item.fn)})`;
      }
    })
    .join('');
}

export function slotToLatex(slot: Slot): string {
  return slot.items
    .map((item) => {
      switch (item.kind) {
        case 'char':
          if (item.ch === '×') return '\\times ';
          if (item.ch === '÷') return '\\div ';
          if (item.ch === 'π') return '\\pi ';
          if (item.ch === '×10^') return '\\times 10^{';
          return item.ch;
        case 'token':
          if (item.fn === 'sin') return '\\sin(';
          if (item.fn === 'cos') return '\\cos(';
          if (item.fn === 'tan') return '\\tan(';
          if (item.fn === 'asin') return '\\sin^{-1}(';
          if (item.fn === 'acos') return '\\cos^{-1}(';
          if (item.fn === 'atan') return '\\tan^{-1}(';
          if (item.fn === 'ln') return '\\ln(';
          if (item.fn === 'log') return '\\log(';
          return item.label;
        case 'const':
          return `\\text{${item.symbol}}`;
        case 'conv':
          return `\\rightarrow\\text{${item.label}}`;
        case 'anschip':
          return item.label;
        case 'frac':
          return `\\frac{${slotToLatex(item.num) || '\\square'}}{${slotToLatex(item.den) || '\\square'}}`;
        case 'mixedfrac':
          return `${slotToLatex(item.whole)}\\frac{${slotToLatex(item.num)}}{${slotToLatex(item.den)}}`;
        case 'sqrt':
          return `\\sqrt{${slotToLatex(item.rad) || '\\square'}}`;
        case 'nroot':
          return `\\sqrt[${slotToLatex(item.idx) || '\\square'}]{${slotToLatex(item.rad) || '\\square'}}`;
        case 'pow':
          return `{${slotToLatex(item.base) || '\\square'}}^{${slotToLatex(item.exp) || '\\square'}}`;
        case 'logbase':
          return `\\log_{${slotToLatex(item.base) || '\\square'}}\\left(${slotToLatex(item.arg) || '\\square'}\\right)`;
        case 'abs':
          return `\\left|${slotToLatex(item.inner) || '\\square'}\\right|`;
        case 'integral':
          return `\\int_{${slotToLatex(item.lower)}}^{${slotToLatex(item.upper)}} ${slotToLatex(item.fn)}\\,dX`;
        case 'deriv':
          return `\\left.\\frac{d}{dX}\\left(${slotToLatex(item.fn)}\\right)\\right|_{X=${slotToLatex(item.at)}}`;
        case 'sum':
          return `\\sum_{X=${slotToLatex(item.start)}}^{${slotToLatex(item.end)}} ${slotToLatex(item.fn)}`;
        case 'prod':
          return `\\prod_{X=${slotToLatex(item.start)}}^{${slotToLatex(item.end)}} ${slotToLatex(item.fn)}`;
        case 'limit':
          return `\\lim_{X\\to ${slotToLatex(item.to)}} \\left(${slotToLatex(item.fn)}\\right)`;
      }
    })
    .join('');
}

export function slotHasVariableX(slot: Slot): boolean {
  for (const it of slot.items) {
    if (it.kind === 'char' && it.ch === 'X') return true;
    for (const c of getChildSlots(it)) {
      if (slotHasVariableX(c)) return true;
    }
  }
  return false;
}
