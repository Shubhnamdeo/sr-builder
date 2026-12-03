/**
 * Shared LaTeX Layout Parser, Telemetry & Optimizer
 * Connects EditorPage compiler, PdfPreview rendering, and AiResumeModal prompts.
 */

function toInches(valStr, unit = 'in') {
  const num = parseFloat(valStr);
  if (Number.isNaN(num)) return 0.45;
  switch ((unit || 'in').toLowerCase()) {
    case 'cm': return +(num / 2.54).toFixed(3);
    case 'mm': return +(num / 25.4).toFixed(3);
    case 'pt': return +(num / 72.27).toFixed(3);
    default: return +num.toFixed(3);
  }
}

/**
 * Extracts typography, margins, spacing, and macro style from LaTeX source
 */
export function extractLatexLayoutConfig(code = '') {
  const docClassMatch = code.match(/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/i);
  const docOpts = docClassMatch?.[1] || '';
  const ptMatch = docOpts.match(/(\d+(?:\.\d+)?)\s*pt/i);
  const fontSizePt = ptMatch ? parseFloat(ptMatch[1]) : 10;
  const paperSize = /letterpaper/i.test(docOpts) ? 'letterpaper' : 'a4paper';

  const hasGeometry = /\\usepackage\s*(?:\[([^\]]*)\])?\s*\{geometry\}/i.test(code);
  const hasFullpage = /\\usepackage(?:\[[^\]]*\])?\{fullpage\}|\\addtolength\{\\topmargin\}/i.test(code);
  const preambleType = hasGeometry ? 'geometry' : (hasFullpage ? 'fullpage' : 'standard');

  let topIn = 0.45;
  let bottomIn = 0.45;
  let leftIn = 0.5;
  let rightIn = 0.5;

  const geoMatch = code.match(/\\usepackage\s*\[([^\]]*)\]\s*\{geometry\}/i);
  if (geoMatch) {
    const opts = geoMatch[1];
    const allMargin = opts.match(/(?:^|,)\s*margin\s*=\s*([0-9.]+)\s*(in|cm|mm|pt)?/i);
    if (allMargin) {
      const m = toInches(allMargin[1], allMargin[2]);
      topIn = bottomIn = leftIn = rightIn = m;
    }
    const topM = opts.match(/top\s*=\s*([0-9.]+)\s*(in|cm|mm|pt)?/i);
    const botM = opts.match(/bottom\s*=\s*([0-9.]+)\s*(in|cm|mm|pt)?/i);
    const leftM = opts.match(/left\s*=\s*([0-9.]+)\s*(in|cm|mm|pt)?/i);
    const rightM = opts.match(/right\s*=\s*([0-9.]+)\s*(in|cm|mm|pt)?/i);
    if (topM) topIn = toInches(topM[1], topM[2]);
    if (botM) bottomIn = toInches(botM[1], botM[2]);
    if (leftM) leftIn = toInches(leftM[1], leftM[2]);
    if (rightM) rightIn = toInches(rightM[1], rightM[2]);
  } else if (hasFullpage) {
    // Fullpage typically uses ~0.5in baseline adjusted by \addtolength{\topmargin}{-0.5in}
    const topAdd = code.match(/\\addtolength\{\\topmargin\}\{(-?[0-9.]+)\s*(in|cm|mm|pt)?\}/i);
    const sideAdd = code.match(/\\addtolength\{\\oddsidemargin\}\{(-?[0-9.]+)\s*(in|cm|mm|pt)?\}/i);
    if (topAdd) {
      const delta = toInches(topAdd[1], topAdd[2]);
      topIn = Math.max(0.25, +(0.75 + delta).toFixed(2));
      bottomIn = topIn;
    }
    if (sideAdd) {
      const delta = toInches(sideAdd[1], sideAdd[2]);
      leftIn = rightIn = Math.max(0.3, +(0.75 + delta).toFixed(2));
    }
  }

  // Section spacing: \titlespacing*{\section}{0pt}{7pt}{4pt}
  let secBeforePt = 7;
  let secAfterPt = 4;
  const titleSpacingMatch = code.match(/\\titlespacing\*?\s*\{\\section\}\s*\{[^}]*\}\s*\{([0-9.]+)\s*pt\}\s*\{([0-9.]+)\s*pt\}/i);
  if (titleSpacingMatch) {
    secBeforePt = parseFloat(titleSpacingMatch[1]);
    secAfterPt = parseFloat(titleSpacingMatch[2]);
  }

  // List spacing: \setlist[itemize]{nosep, leftmargin=1.3em, topsep=2pt, itemsep=1.5pt}
  let itemSepPt = 1.5;
  let topSepPt = 2;
  const setListMatch = code.match(/\\setlist\s*\[itemize\]\s*\{([^}]*)\}/i);
  if (setListMatch) {
    const listOpts = setListMatch[1];
    const itemM = listOpts.match(/itemsep\s*=\s*(-?[0-9.]+)\s*pt/i);
    const topM = listOpts.match(/topsep\s*=\s*(-?[0-9.]+)\s*pt/i);
    if (itemM) itemSepPt = parseFloat(itemM[1]);
    if (topM) topSepPt = parseFloat(topM[1]);
  }

  const sectionUppercase = /\\titleformat\s*\{\\section\}[\s\S]{0,120}(?:\\uppercase|\\MakeUppercase)/i.test(code);
  const usesSubheadingMacros = /\\resumeSubheading\b/.test(code);
  const forcedPageBreaks = (code.match(/\\(?:newpage|pagebreak|clearpage)\b/g) || []).length;

  // Map typography & margins to preview scale/pixel tokens
  const fontScale = fontSizePt / 10;
  const fontSizePx = +(12.1 * fontScale).toFixed(2);
  const padTopPx = Math.max(14, Math.round(topIn * 64));
  const padBottomPx = Math.max(14, Math.round(bottomIn * 64));
  const padLeftPx = Math.max(16, Math.round(leftIn * 66));
  const padRightPx = Math.max(16, Math.round(rightIn * 66));

  // Page capacity on the 760x1075 preview sheet reacts directly to margins + paper size
  const baseSheetHeight = paperSize === 'letterpaper' ? 1045 : 1075;
  const usableCapacityPx = Math.max(820, baseSheetHeight - padTopPx - padBottomPx - 8);

  return {
    fontSizePt,
    fontScale,
    fontSizePx,
    paperSize,
    preambleType,
    margins: { topIn, bottomIn, leftIn, rightIn },
    paddingPx: { top: padTopPx, bottom: padBottomPx, left: padLeftPx, right: padRightPx },
    secBeforePt,
    secAfterPt,
    itemSepPt,
    topSepPt,
    sectionUppercase,
    usesSubheadingMacros,
    forcedPageBreaks,
    usableCapacityPx,
  };
}

/**
 * Builds structured overflow & layout metrics consumed by AiResumeModal and UI badges
 */
export function buildLayoutMetrics(config, pages, totalEstimatedPx) {
  const pageCount = Math.max(1, pages.length || 1);
  const overflowPx = Math.max(0, Math.round(totalEstimatedPx - config.usableCapacityPx));
  const isOverflowing = config.forcedPageBreaks === 0 && pageCount > 1;

  return {
    pageCount,
    estimatedHeightPx: Math.round(totalEstimatedPx),
    capacityPx: Math.round(config.usableCapacityPx),
    overflowPx,
    isOverflowing,
    fontSizePt: config.fontSizePt,
    paperSize: config.paperSize,
    preambleType: config.preambleType,
    margins: config.margins,
    secBeforePt: config.secBeforePt,
    secAfterPt: config.secAfterPt,
    itemSepPt: config.itemSepPt,
  };
}

/**
 * Summarizes manual edits between baseline code and current code for AI prompt awareness
 */
export function summarizeEditorChanges(baselineCode = '', currentCode = '') {
  if (!baselineCode || !currentCode || baselineCode === currentCode) {
    return null;
  }

  const oldCfg = extractLatexLayoutConfig(baselineCode);
  const newCfg = extractLatexLayoutConfig(currentCode);
  const notes = [];

  if (oldCfg.fontSizePt !== newCfg.fontSizePt) {
    notes.push(`font size changed (${oldCfg.fontSizePt}pt -> ${newCfg.fontSizePt}pt)`);
  }
  if (
    oldCfg.margins.topIn !== newCfg.margins.topIn ||
    oldCfg.margins.bottomIn !== newCfg.margins.bottomIn ||
    oldCfg.margins.leftIn !== newCfg.margins.leftIn
  ) {
    notes.push(
      `margins adjusted (${oldCfg.margins.topIn}in/${oldCfg.margins.leftIn}in -> ${newCfg.margins.topIn}in/${newCfg.margins.leftIn}in)`
    );
  }
  if (oldCfg.itemSepPt !== newCfg.itemSepPt || oldCfg.secBeforePt !== newCfg.secBeforePt) {
    notes.push('section or bullet spacing adjusted');
  }

  const oldLines = baselineCode.split('\n');
  const newLines = currentCode.split('\n');
  const changedSections = new Set();
  const maxLen = Math.max(oldLines.length, newLines.length);

  let currentSec = 'Preamble / Header';
  for (let i = 0; i < maxLen; i++) {
    const line = newLines[i] ?? oldLines[i] ?? '';
    const secM = line.match(/\\section\*?\{([^}]+)\}/);
    if (secM) currentSec = secM[1].trim();
    if ((oldLines[i] || '') !== (newLines[i] || '')) {
      changedSections.add(currentSec);
    }
  }

  if (changedSections.size > 0) {
    notes.push(`edited sections: ${[...changedSections].slice(0, 5).join(', ')}`);
  }

  return notes.join('; ');
}

/**
 * Deterministic layout optimizer supporting both geometry/titlesec/enumitem and fullpage templates
 */
export function optimizeLatexLayout(code = '', mode = 'fit-one-page') {
  if (!code || !code.trim()) {
    return { isCodeUpdate: false, newCode: code, changesMade: [] };
  }

  let text = code;
  const changesMade = [];
  const cfg = extractLatexLayoutConfig(text);

  if (mode === 'spacious') {
    if (cfg.preambleType === 'geometry') {
      text = text.replace(/\\usepackage\s*\[([^\]]*)\]\s*\{geometry\}/i, () => {
        return '\\usepackage[top=0.55in, bottom=0.55in, left=0.6in, right=0.6in]{geometry}';
      });
      changesMade.push('Expanded geometry margins to 0.55in/0.6in');
    } else {
      text = text
        .replace(/\\addtolength\{\\topmargin\}\{[^}]+\}/, '\\addtolength{\\topmargin}{-0.4in}')
        .replace(/\\addtolength\{\\textheight\}\{[^}]+\}/, '\\addtolength{\\textheight}{0.8in}');
      changesMade.push('Expanded fullpage vertical margins');
    }

    text = text.replace(/\\titlespacing\*?\s*\{\\section\}\s*\{[^}]*\}\s*\{[^}]*\}\s*\{[^}]*\}/i,
      '\\titlespacing*{\\section}{0pt}{9pt}{5pt}');
    text = text.replace(/\\setlist\s*\[itemize\]\s*\{([^}]*)\}/i, (_, opts) => {
      let next = opts.replace(/topsep\s*=\s*-?[0-9.]+pt/i, 'topsep=3pt').replace(/itemsep\s*=\s*-?[0-9.]+pt/i, 'itemsep=2pt');
      if (!/itemsep/i.test(next)) next += ', itemsep=2pt';
      return `\\setlist[itemize]{${next}}`;
    });
    return { isCodeUpdate: text !== code, newCode: text, changesMade };
  }

  // Default: 'fit-one-page' / compact optimization
  if (cfg.preambleType === 'geometry') {
    const targetTop = Math.max(0.28, +(Math.min(cfg.margins.topIn, 0.38) - 0.06).toFixed(2));
    const targetBot = Math.max(0.28, +(Math.min(cfg.margins.bottomIn, 0.38) - 0.06).toFixed(2));
    const targetSide = Math.max(0.36, +(Math.min(cfg.margins.leftIn, 0.45) - 0.05).toFixed(2));

    text = text.replace(/\\usepackage\s*\[([^\]]*)\]\s*\{geometry\}/i, () => {
      return `\\usepackage[top=${targetTop}in, bottom=${targetBot}in, left=${targetSide}in, right=${targetSide}in]{geometry}`;
    });
    changesMade.push(`Tightened geometry margins to ${targetTop}in top/bottom, ${targetSide}in left/right`);
  } else if (cfg.preambleType === 'fullpage') {
    text = text
      .replace(/\\addtolength\{\\topmargin\}\{[^}]+\}/, '\\addtolength{\\topmargin}{-0.85in}')
      .replace(/\\addtolength\{\\textheight\}\{[^}]+\}/, '\\addtolength{\\textheight}{1.7in}')
      .replace(/\\addtolength\{\\oddsidemargin\}\{[^}]+\}/, '\\addtolength{\\oddsidemargin}{-0.65in}')
      .replace(/\\addtolength\{\\evensidemargin\}\{[^}]+\}/, '\\addtolength{\\evensidemargin}{-0.65in}')
      .replace(/\\addtolength\{\\textwidth\}\{[^}]+\}/, '\\addtolength{\\textwidth}{1.3in}');
    changesMade.push('Tightened fullpage margins & expanded printable height');
  }

  // Step down document font size smoothly (e.g. 10pt -> 9pt, 11pt -> 10pt)
  if (cfg.fontSizePt >= 10) {
    const nextPt = cfg.fontSizePt >= 11 ? 10 : 9;
    text = text.replace(/\\documentclass\s*\[([^\]]*)\]\s*\{article\}/i, (_, opts) => {
      const updatedOpts = /\b\d+(?:\.\d+)?pt\b/i.test(opts)
        ? opts.replace(/\b\d+(?:\.\d+)?pt\b/i, `${nextPt}pt`)
        : `${nextPt}pt,${opts}`;
      return `\\documentclass[${updatedOpts}]{article}`;
    });
    changesMade.push(`Adjusted base font size from ${cfg.fontSizePt}pt to ${nextPt}pt`);
  }

  // Tighten section spacing (\titlespacing*)
  if (/\\titlespacing\*?\s*\{\\section\}/i.test(text)) {
    const nextBefore = Math.max(4, +(cfg.secBeforePt - 2.5).toFixed(1));
    const nextAfter = Math.max(2, +(cfg.secAfterPt - 1.5).toFixed(1));
    text = text.replace(
      /\\titlespacing\*?\s*\{\\section\}\s*\{([^}]*)\}\s*\{[^}]*\}\s*\{[^}]*\}/i,
      `\\titlespacing*{\\section}{$1}{${nextBefore}pt}{${nextAfter}pt}`
    );
    changesMade.push(`Tightened section spacing to ${nextBefore}pt / ${nextAfter}pt`);
  }

  // Tighten itemize spacing (\setlist[itemize])
  if (/\\setlist\s*\[itemize\]/i.test(text)) {
    text = text.replace(/\\setlist\s*\[itemize\]\s*\{([^}]*)\}/i, (_, opts) => {
      let next = opts
        .replace(/topsep\s*=\s*-?[0-9.]+pt/i, 'topsep=1pt')
        .replace(/itemsep\s*=\s*-?[0-9.]+pt/i, 'itemsep=0.5pt');
      if (!/itemsep/i.test(next)) next += ', itemsep=0.5pt';
      return `\\setlist[itemize]{${next}}`;
    });
    changesMade.push('Compact bullet list spacing (topsep=1pt, itemsep=0.5pt)');
  } else {
    text = text.replace(/itemsep=-1pt/g, 'itemsep=-2pt');
  }

  // Compress intermediate \vspace{3pt} -> \vspace{1pt} and tighten header name break
  const hadVspace = /\\vspace\{(?:[2-9]|\d{2,})pt\}/i.test(text);
  if (hadVspace) {
    text = text.replace(/\\vspace\{(?:[2-9]|\d{2,})pt\}/gi, '\\vspace{1pt}');
    changesMade.push('Compressed inter-role vertical gaps to 1pt');
  }
  text = text.replace(/\\\\\[[3-9]pt\]/g, '\\\\[1.5pt]');

  return {
    isCodeUpdate: text !== code,
    newCode: text,
    changesMade,
  };
}
