import Decimal from 'decimal.js';
import type { NumberFormat } from '../types/calculator';

/**
 * Formats a Decimal following Casio fx-991ES PLUS FIX / SCI / NORM1 / NORM2 / ENG / Sexagesimal rules.
 */
export function formatDecimalCasio(
  val: Decimal,
  format: NumberFormat
): { mantissa: string; exponent: number | null; text: string } {
  if (!val.isFinite()) {
    return { mantissa: 'Math ERROR', exponent: null, text: 'Math ERROR' };
  }

  const d = val;

  if (d.isZero()) {
    if (format.kind === 'FIX') {
      const fixed = (0).toFixed(format.digits);
      return { mantissa: fixed, exponent: null, text: fixed };
    }
    if (format.kind === 'SCI') {
      const zeroSci = format.digits > 1 ? `0.${'0'.repeat(format.digits - 1)}` : '0';
      return { mantissa: zeroSci, exponent: 0, text: `${zeroSci}×10^0` };
    }
    return { mantissa: '0', exponent: null, text: '0' };
  }

  if (format.kind === 'FIX') {
    const rounded = d.toDecimalPlaces(format.digits, Decimal.ROUND_HALF_UP);
    // Casio switches to SCI if too many digits (>10 integer digits)
    if (rounded.abs().gte(new Decimal('1e10'))) {
      return formatSci(d, 10);
    }
    const text = rounded.toFixed(format.digits);
    return { mantissa: text, exponent: null, text };
  }

  if (format.kind === 'SCI') {
    return formatSci(d, Math.max(1, Math.min(10, format.digits)));
  }

  // NORM 1 (10^-2 <= |x| < 10^10) or NORM 2 (10^-9 <= |x| < 10^10)
  const abs = d.abs();
  const minThreshold = format.variant === 1 ? new Decimal('1e-2') : new Decimal('1e-9');
  if (abs.gte(new Decimal('1e10')) || abs.lt(minThreshold)) {
    return formatSciClean(d, 10);
  }

  const sig = d.toSignificantDigits(10, Decimal.ROUND_HALF_UP);
  const str = stripTrailingZeros(sig.toFixed());
  return { mantissa: str, exponent: null, text: str };
}

function formatSci(d: Decimal, sigDigits: number): { mantissa: string; exponent: number; text: string } {
  const neg = d.isNegative();
  const abs = d.abs();
  const exp = Math.floor(abs.log(10).toNumber());
  const scaled = abs.div(new Decimal(10).pow(exp));
  const rounded = scaled.toDecimalPlaces(Math.max(0, sigDigits - 1), Decimal.ROUND_HALF_UP);
  let mant = rounded;
  let finalExp = exp;
  if (mant.gte(10)) {
    mant = mant.div(10);
    finalExp += 1;
  }
  const mStr = (neg ? '-' : '') + mant.toFixed(Math.max(0, sigDigits - 1));
  return {
    mantissa: mStr,
    exponent: finalExp,
    text: `${mStr}×10^${finalExp}`,
  };
}

function formatSciClean(d: Decimal, maxSig: number): { mantissa: string; exponent: number; text: string } {
  const res = formatSci(d, maxSig);
  const cleanM = stripTrailingZeros(res.mantissa);
  return {
    mantissa: cleanM,
    exponent: res.exponent,
    text: `${cleanM}×10^${res.exponent}`,
  };
}

export function stripTrailingZeros(s: string): string {
  if (!s.includes('.')) return s;
  return s.replace(/\.?0+$/, '');
}

/**
 * Formats a Decimal into Casio Engineering notation with a given shift step (in multiples of 3).
 * shiftSteps = 0 => natural eng exponent; +1 => exponent - 3; -1 => exponent + 3.
 */
export function formatEngineering(val: Decimal, shiftSteps: number): { mantissa: string; exponent: number; text: string } {
  if (val.isZero()) return { mantissa: '0', exponent: 0, text: '0×10^0' };
  const expRaw = Math.floor(val.abs().log(10).toNumber());
  const baseEng = Math.floor(expRaw / 3) * 3;
  const targetExp = baseEng - shiftSteps * 3;
  const scaled = val.div(new Decimal(10).pow(targetExp));
  const rounded = scaled.toSignificantDigits(10, Decimal.ROUND_HALF_UP);
  const mStr = stripTrailingZeros(rounded.toFixed());
  return {
    mantissa: mStr,
    exponent: targetExp,
    text: `${mStr}×10^${targetExp}`,
  };
}

/**
 * Converts a decimal number to Sexagesimal string: e.g., 12.5125 -> 12°30′45″
 */
export function formatSexagesimal(val: Decimal): string {
  const neg = val.isNegative();
  const abs = val.abs();
  const deg = abs.floor();
  const remMin = abs.minus(deg).times(60);
  const min = remMin.floor();
  const remSec = remMin.minus(min).times(60);
  let sec = Number(remSec.toFixed(2));
  let m = min.toNumber();
  let d = deg.toNumber();
  if (sec >= 60) {
    sec -= 60;
    m += 1;
  }
  if (m >= 60) {
    m -= 60;
    d += 1;
  }
  const secStr = Number.isInteger(sec) ? String(sec) : sec.toFixed(2).replace(/\.?0+$/, '');
  return `${neg ? '-' : ''}${d}°${m}′${secStr}″`;
}
