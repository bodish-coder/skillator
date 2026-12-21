#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

/**
 * F293 — Gamut-safe WCAG contrast for OKLCH / hex tokens (design-arwen).
 * Converts through OKLab → linear sRGB, clips to the sRGB cube, then reports
 * WCAG relative luminance ratio. Flags pairs whose requested chroma exceeded sRGB.
 *
 * Usage:
 *   node gamut-safe-contrast.mjs <fg> <bg> [--large] [--json]
 *   node gamut-safe-contrast.mjs selftest
 *
 * Colors: oklch(L C H) with L as 0..1 or %, or #rgb/#rrggbb.
 */

const USAGE = `gamut-safe-contrast — WCAG contrast with sRGB gamut clip for OKLCH tokens

  node gamut-safe-contrast.mjs <foreground> <background> [--large] [--json]
  node gamut-safe-contrast.mjs selftest

Examples:
  node gamut-safe-contrast.mjs oklch(0.215 0.012 240) oklch(0.985 0.003 240)
  node gamut-safe-contrast.mjs '#1a1a1a' '#ffffff' --json
`;

const f = n => (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055);

/** @returns {[number, number, number]} linear 0..1, may be out of gamut */
export function oklchToLinearRgb(L, C, Hdeg) {
  const h = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
}

function clip01(x) {
  return Math.min(1, Math.max(0, x));
}

/** @returns {{ rgb: [number,number,number], clipped: boolean, delta: number }} sRGB 0-255 */
export function oklchToSrgb(L, C, Hdeg) {
  const lin = oklchToLinearRgb(L, C, Hdeg);
  const clippedLin = lin.map(clip01);
  const delta = Math.max(
    ...lin.map((v, i) => Math.abs(v - clippedLin[i])),
  );
  const rgb = clippedLin.map(v => Math.round(f(v) * 255));
  return { rgb, clipped: delta > 1e-4, delta };
}

function hexToRgb(hex) {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`bad hex: ${hex}`);
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

const OKLCH_RE =
  /^oklch\s*\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:deg)?(?:\s*\/\s*[^)]+)?\s*\)$/i;

/** @returns {{ kind: 'oklch', L: number, C: number, H: number } | { kind: 'hex', rgb: number[] }} */
export function parseColor(input) {
  const s = String(input).trim();
  if (s.startsWith('#')) return { kind: 'hex', rgb: hexToRgb(s) };
  const m = s.match(OKLCH_RE);
  if (!m) throw new Error(`unsupported color: ${s}`);
  let L = parseFloat(m[1]);
  if (m[1].endsWith('%')) L /= 100;
  return { kind: 'oklch', L, C: parseFloat(m[2]), H: parseFloat(m[3]) };
}

export function resolveToSrgb(parsed) {
  if (parsed.kind === 'hex') {
    return { rgb: parsed.rgb, clipped: false, delta: 0 };
  }
  return oklchToSrgb(parsed.L, parsed.C, parsed.H);
}

export function relativeLuminance([r, g, b]) {
  const c = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrastRatio(fgRgb, bgRgb) {
  const [x, y] = [relativeLuminance(fgRgb), relativeLuminance(bgRgb)].sort((a, b) => b - a);
  return +((x + 0.05) / (y + 0.05)).toFixed(2);
}

/**
 * @param {string} fg
 * @param {string} bg
 * @param {{ large?: boolean }} opts
 */
export function checkPair(fg, bg, opts = {}) {
  const fgRes = resolveToSrgb(parseColor(fg));
  const bgRes = resolveToSrgb(parseColor(bg));
  const need = opts.large ? 3 : 4.5;
  const ratio = contrastRatio(fgRes.rgb, bgRes.rgb);
  const gamutWarning = fgRes.clipped || bgRes.clipped;
  return {
    foreground: fg,
    background: bg,
    fgRgb: fgRes.rgb,
    bgRgb: bgRes.rgb,
    ratio,
    need,
    pass: ratio >= need,
    gamutClipped: gamutWarning,
    fgClipped: fgRes.clipped,
    bgClipped: bgRes.clipped,
  };
}

function selftest() {
  const body = checkPair('oklch(0.215 0.012 240)', 'oklch(0.985 0.003 240)');
  if (!body.pass || body.ratio < 7) {
    throw new Error(`selftest body pair: expected high contrast, got ${body.ratio}`);
  }
  const outOfGamut = checkPair('oklch(0.75 0.35 142)', 'oklch(0.98 0.01 142)');
  if (!outOfGamut.gamutClipped) {
    throw new Error('selftest expected gamut clip on saturated green');
  }
  const hex = checkPair('#000000', '#ffffff');
  if (hex.ratio !== 21) throw new Error(`selftest hex: expected 21, got ${hex.ratio}`);
  console.log('ok');
}

function main(argv) {
  if (argv[0] === 'selftest') {
    selftest();
    return 0;
  }
  if (argv.length < 2 || argv.includes('-h') || argv.includes('--help')) {
    console.error(USAGE);
    return 2;
  }
  const json = argv.includes('--json');
  const large = argv.includes('--large');
  const colors = argv.filter(a => !a.startsWith('--'));
  const result = checkPair(colors[0], colors[1], { large });
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const status = result.pass ? 'pass' : 'FAIL';
    const clip = result.gamutClipped ? ' · gamut clipped to sRGB' : '';
    console.log(
      `${status} · ratio ${result.ratio} (need ${result.need}) · fg rgb(${result.fgRgb.join(
        ', ',
      )}) · bg rgb(${result.bgRgb.join(', ')})${clip}`,
    );
  }
  return result.pass ? 0 : 1;
}

const isMain =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}