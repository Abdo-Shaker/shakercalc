import type { BaseKind, Slot } from '../types/calculator';

/**
 * Casio fx-991ES PLUS BASE-N 32-bit signed two's complement evaluator.
 */

type BTok =
  | { t: 'num'; val: number } // signed 32-bit int (|0)
  | { t: 'op'; op: string }
  | { t: 'lparen'; fn?: string }
  | { t: 'rparen' };

function parseIntInBase(digits: string, base: BaseKind): number {
  const radix = base === 'DEC' ? 10 : base === 'HEX' ? 16 : base === 'OCT' ? 8 : 2;
  if (base === 'DEC') {
    if (!/^\d+$/.test(digits)) throw new Error('Syntax ERROR');
    const n = Number(digits);
    if (!Number.isSafeInteger(n) || n > 2147483647) throw new Error('Math ERROR');
    return n | 0;
  }
  const validRe = base === 'HEX' ? /^[0-9A-F]+$/i : base === 'OCT' ? /^[0-7]+$/ : /^[01]+$/;
  if (!validRe.test(digits)) throw new Error('Syntax ERROR');
  const maxBits = base === 'HEX' ? 8 : base === 'OCT' ? 11 : 32;
  if (digits.length > maxBits) throw new Error('Math ERROR');
  const parsed = Number.parseInt(digits, radix);
  if (base === 'OCT' && parsed > 0xffffffff) throw new Error('Math ERROR');
  return parsed | 0;
}

export function formatBaseN(val: number, base: BaseKind): string {
  const s32 = val | 0;
  const u32 = s32 >>> 0;
  switch (base) {
    case 'DEC':
      return s32.toString(10);
    case 'HEX':
      return u32.toString(16).toUpperCase().padStart(8, '0');
    case 'OCT':
      return u32.toString(8).padStart(11, '0');
    case 'BIN':
      return u32.toString(2).padStart(32, '0');
  }
}

export function formatBaseNShort(val: number, base: BaseKind): string {
  const s32 = val | 0;
  const u32 = s32 >>> 0;
  switch (base) {
    case 'DEC':
      return s32.toString(10);
    case 'HEX':
      return u32.toString(16).toUpperCase();
    case 'OCT':
      return u32.toString(8);
    case 'BIN':
      return u32.toString(2);
  }
}

function tokenizeBaseN(slot: Slot, activeBase: BaseKind, ansVal: number): BTok[] {
  const toks: BTok[] = [];
  const items = slot.items;
  let i = 0;

  while (i < items.length) {
    const it = items[i];
    if (it.kind === 'char') {
      const ch = it.ch;
      if (ch === ' ') {
        i++;
        continue;
      }
      // Base prefix d, h, b, o
      if (ch === 'ᵈ' || ch === 'ʰ' || ch === 'ᵇ' || ch === 'ᵒ') {
        const pBase: BaseKind = ch === 'ᵈ' ? 'DEC' : ch === 'ʰ' ? 'HEX' : ch === 'ᵇ' ? 'BIN' : 'OCT';
        i++;
        let digits = '';
        while (i < items.length && items[i].kind === 'char') {
          const c = (items[i] as { kind: 'char'; ch: string }).ch;
          if (/^[0-9A-F]$/i.test(c)) {
            digits += c;
            i++;
          } else break;
        }
        if (!digits) throw new Error('Syntax ERROR');
        toks.push({ t: 'num', val: parseIntInBase(digits, pBase) });
        continue;
      }
      if (/^[0-9A-F]$/i.test(ch)) {
        let digits = '';
        while (i < items.length && items[i].kind === 'char') {
          const c = (items[i] as { kind: 'char'; ch: string }).ch;
          if (/^[0-9A-F]$/i.test(c)) {
            digits += c;
            i++;
          } else break;
        }
        toks.push({ t: 'num', val: parseIntInBase(digits, activeBase) });
        continue;
      }
      if (ch === '(') {
        toks.push({ t: 'lparen' });
        i++;
        continue;
      }
      if (ch === ')') {
        toks.push({ t: 'rparen' });
        i++;
        continue;
      }
      if (ch === '+' || ch === '-' || ch === '−' || ch === '×' || ch === '÷' || ch === '*' || ch === '/') {
        const op = ch === '−' ? '-' : ch === '*' ? '×' : ch === '/' ? '÷' : ch;
        toks.push({ t: 'op', op });
        i++;
        continue;
      }
      throw new Error('Syntax ERROR');
    }

    if (it.kind === 'token') {
      if (it.fn === 'Ans') {
        toks.push({ t: 'num', val: ansVal | 0 });
      } else if (it.fn === 'and' || it.fn === 'or' || it.fn === 'xor' || it.fn === 'xnor') {
        toks.push({ t: 'op', op: it.fn });
      } else if (it.fn === 'Not' || it.fn === 'Neg') {
        toks.push({ t: 'lparen', fn: it.fn });
      } else {
        throw new Error('Syntax ERROR');
      }
      i++;
      continue;
    }

    throw new Error('Syntax ERROR');
  }
  return toks;
}

class BaseNParser {
  private pos = 0;
  private toks: BTok[];
  constructor(toks: BTok[]) {
    this.toks = toks;
  }
  private peek() {
    return this.toks[this.pos];
  }
  private consume() {
    return this.toks[this.pos++];
  }

  parse(): number {
    if (this.toks.length === 0) throw new Error('Syntax ERROR');
    const v = this.parseXnorOr();
    if (this.pos < this.toks.length) throw new Error('Syntax ERROR');
    return v | 0;
  }

  // Precedence matching Casio: unary/() -> ×, ÷ -> +, - -> and -> xor, xnor -> or
  private parseXnorOr(): number {
    let left = this.parseXor();
    while (this.peek()?.t === 'op' && (this.peek() as { t: 'op'; op: string }).op === 'or') {
      this.consume();
      const right = this.parseXor();
      left = (left | right) | 0;
    }
    return left;
  }

  private parseXor(): number {
    let left = this.parseAnd();
    while (
      this.peek()?.t === 'op' &&
      ((this.peek() as { t: 'op'; op: string }).op === 'xor' || (this.peek() as { t: 'op'; op: string }).op === 'xnor')
    ) {
      const op = (this.consume() as { t: 'op'; op: string }).op;
      const right = this.parseAnd();
      left = op === 'xor' ? (left ^ right) | 0 : (~(left ^ right)) | 0;
    }
    return left;
  }

  private parseAnd(): number {
    let left = this.parseAddSub();
    while (this.peek()?.t === 'op' && (this.peek() as { t: 'op'; op: string }).op === 'and') {
      this.consume();
      const right = this.parseAddSub();
      left = (left & right) | 0;
    }
    return left;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (
      this.peek()?.t === 'op' &&
      ((this.peek() as { t: 'op'; op: string }).op === '+' || (this.peek() as { t: 'op'; op: string }).op === '-')
    ) {
      const op = (this.consume() as { t: 'op'; op: string }).op;
      const right = this.parseMulDiv();
      if (op === '+') left = (left + right) | 0;
      else left = (left - right) | 0;
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    while (
      this.peek()?.t === 'op' &&
      ((this.peek() as { t: 'op'; op: string }).op === '×' || (this.peek() as { t: 'op'; op: string }).op === '÷')
    ) {
      const op = (this.consume() as { t: 'op'; op: string }).op;
      const right = this.parseUnary();
      if (op === '×') left = Math.imul(left, right);
      else {
        if (right === 0) throw new Error('Math ERROR');
        left = Math.trunc(left / right) | 0;
      }
    }
    return left;
  }

  private parseUnary(): number {
    const p = this.peek();
    if (p?.t === 'op' && (p.op === '+' || p.op === '-')) {
      this.consume();
      const v = this.parseUnary();
      return p.op === '-' ? ((-v) | 0) : v;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): number {
    const p = this.peek();
    if (!p) throw new Error('Syntax ERROR');
    if (p.t === 'num') {
      this.consume();
      return p.val;
    }
    if (p.t === 'lparen') {
      this.consume();
      const inner = this.parseXnorOr();
      if (this.peek()?.t === 'rparen') this.consume();
      if (p.fn === 'Not') return (~inner) | 0;
      if (p.fn === 'Neg') return (-inner) | 0;
      return inner;
    }
    throw new Error('Syntax ERROR');
  }
}

export function evaluateBaseN(slot: Slot, activeBase: BaseKind, ansVal: number): number {
  const toks = tokenizeBaseN(slot, activeBase, ansVal);
  return new BaseNParser(toks).parse();
}
