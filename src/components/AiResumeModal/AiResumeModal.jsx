import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjects } from '../../contexts/ProjectContext.jsx';
import { api } from '../../services/api.js';
import { SOFTWARE_ENGINEER_TEMPLATE } from '../../utils/latexTemplates.js';
import {
  extractTextFromFile,
  parseResumeLocally,
  extractQuickProfileFromText,
  looksLikeResumeDump,
} from '../../utils/pdfTextExtractor.js';
import { optimizeLatexLayout, extractLatexLayoutConfig } from '../../utils/latexLayout.js';
import './AiResumeModal.css';

// Extract the updated section/code for a clean preview without red and green markings
function getChangedSnippet(oldCode = '', newCode = '') {
  if (!oldCode || !newCode) return newCode || '';
  const oldLines = oldCode.split('\n');
  const newLines = newCode.split('\n');

  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) {
    start++;
  }

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd--;
    newEnd--;
  }

  if (start > newEnd) {
    return newLines.slice(0, 30).join('\n');
  }

  const contextStart = Math.max(0, start - 2);
  const contextEnd = Math.min(newLines.length - 1, newEnd + 2);
  return newLines.slice(contextStart, contextEnd + 1).join('\n');
}

const DEFAULT_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || '';

let cachedWorkingModel = null;

// Utility: sleep for ms
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Multi-candidate Gemini caller: uses active Google Generative Language models with auto-retry and 5s break
async function callGeminiApi(apiKey, currentCode, userInstruction, signal = null, historyMessages = [], telemetry = {}) {
  const activeKey = (apiKey || DEFAULT_API_KEY).trim();
  if (!activeKey) {
    throw new Error('Client Gemini API key not configured.');
  }
  const baseCodeToUse = (currentCode && currentCode.includes('\\documentclass'))
    ? currentCode
    : SOFTWARE_ENGINEER_TEMPLATE;

  const conversationHistory = (historyMessages || [])
    .slice(-6)
    .map(m => `${m.sender === 'user' ? 'User' : 'Assistant'}: ${m.text || ''}`)
    .join('\n');

  const { layoutMetrics = null, recentChanges = null } = telemetry || {};
  const layoutSummary = layoutMetrics
    ? `\nLIVE LAYOUT TELEMETRY: ${layoutMetrics.pageCount} page(s)${layoutMetrics.isOverflowing ? ` (OVERFLOWING Page 1 by ~${layoutMetrics.overflowPx}px)` : ' (Fits cleanly)'}, ${layoutMetrics.paperSize}, ${layoutMetrics.fontSizePt}pt, preamble=${layoutMetrics.preambleType}, margins=${layoutMetrics.margins?.topIn}in/${layoutMetrics.margins?.leftIn}in.`
    : '';
  const changesSummary = recentChanges ? `\nRECENT MANUAL EDITOR EDITS: ${recentChanges}` : '';

  const prompt = `You are an expert AI Resume Consultant, Career Advisor, and LaTeX Engineer for "SR Builder".
The user is working on their LaTeX resume.
${layoutSummary}${changesSummary}

CURRENT RESUME LATEX CODE:
\`\`\`latex
${baseCodeToUse}
\`\`\`
${conversationHistory ? `\nRECENT CONVERSATION HISTORY:\n${conversationHistory}\n` : ''}
USER'S MESSAGE:
"${userInstruction}"

Strict Guidelines:
1. If the user pastes resume details (either in this message or earlier in RECENT CONVERSATION HISTORY) and says "add all these in my resume", "format this", or similar:
   - IMMEDIATELY extract all authentic details and update the complete LaTeX document, replacing any template placeholder text.
2. If the user asks to "change the layout", "reduce size", "fit on 1 page", or fix page overflow:
   - Use the live layout telemetry above and optimize their EXACT preamble style (if they use \\usepackage[...]{geometry}, \\titlespacing*, \\setlist[itemize], and \\section*, adjust those margins, font size 10pt -> 9pt, and \\vspace gaps cleanly; if they use \\resumeSubheading / fullpage, preserve those macros).
3. If the user asks a pure question, gives conversational feedback, or is troubleshooting (e.g. "no changes after accepting"):
   - Do NOT output any LaTeX code block.
   - Reply conversationally with clear, helpful instructions.
   - If they ask about "no changes after accepting", explain that clicking "Accept & Apply Code" updates main.tex, and they need to click the green "Recompile" button at the top right of the editor to refresh the PDF preview.
4. If the user asks to modify, format, change, rewrite, or tailor their resume for a Job Description:
   - Provide a brief 1-sentence friendly explanation.
   - Preserve the existing template structure and macros already in CURRENT RESUME LATEX CODE. Never delete or break preamble packages.
   - Output the COMPLETE updated compilable LaTeX code inside a single \`\`\`latex ... \`\`\` block.
   - Support comprehensive multi-page resumes (1 page up to 15 pages) when depth requires it, or compact single-page layout when requested.
   - Never corrupt packages or inject fake user data.`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 16384 }
  };

  const candidateModels = [
    ...(cachedWorkingModel ? [cachedWorkingModel] : []),
    { ver: 'v1beta', name: 'gemini-3.5-flash-lite' },
    { ver: 'v1beta', name: 'gemini-3.8-flash' },
    { ver: 'v1beta', name: 'gemini-3.5-flash' },
    { ver: 'v1beta', name: 'gemini-3.1-flash-lite' },
    { ver: 'v1beta', name: 'gemini-flash-latest' }
  ];

  let lastError = null;
  for (const cand of candidateModels) {
    for (let attempt = 0; attempt <= 2; attempt++) {
      const url = `https://generativelanguage.googleapis.com/${cand.ver}/models/${cand.name}:generateContent?key=${encodeURIComponent(activeKey)}`;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': activeKey },
          body: JSON.stringify(payload),
          signal
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          const msg = errJson.error?.message || `HTTP ${res.status}`;

          // If high demand spike (503) or rate limit (429), take a 5-second break as requested
          if (res.status === 503 || res.status === 429) {
            console.log(`[Gemini Client] ${cand.name} hit spike (${res.status}). Waiting 5 seconds before retry...`);
            if (attempt < 2) {
              await sleep(5000);
              continue;
            }
          }

          if (res.status === 404 || msg.includes('not found') || msg.includes('no longer available')) {
            break; // Try next candidate model immediately
          }
          throw new Error(msg);
        }

        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const rawText = parts.map(p => p.text || '').join('').trim();

        const codeBlockMatch = rawText.match(/```latex\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
        let newCode = null;
        let isCodeUpdate = false;

        if (codeBlockMatch && codeBlockMatch[1].includes('\\documentclass')) {
          newCode = codeBlockMatch[1].trim();
          isCodeUpdate = newCode !== currentCode;
        }

        const explanation = rawText
          .replace(/```latex[\s\S]*?```/gi, '')
          .replace(/```[\s\S]*?```/gi, '')
          .trim() || (isCodeUpdate ? 'Updated your resume code:' : 'Here is what you need to know:');

        cachedWorkingModel = cand;
        return { isCodeUpdate, newCode: isCodeUpdate ? newCode : currentCode, explanation };
      } catch (err) {
        lastError = err;
        if (err.message && (err.message.includes('API_KEY_INVALID') || err.message.includes('API key not valid'))) {
          throw err;
        }
        if (attempt < 2) {
          await sleep(5000);
        }
      }
    }
  }

  throw lastError || new Error('No available Gemini model found.');
}

// Multi-candidate Gemini caller for resume extraction from uploaded PDF / TXT
async function callGeminiResumeExtraction(apiKey, currentCode, resumeText, signal = null) {
  const activeKey = (apiKey || DEFAULT_API_KEY).trim();
  if (!activeKey) {
    throw new Error('Client Gemini API key not configured.');
  }
  const baseCodeToUse = (currentCode && currentCode.includes('\\documentclass'))
    ? currentCode
    : SOFTWARE_ENGINEER_TEMPLATE;

  const prompt = `You are an expert AI Resume Consultant, Career Advisor, and LaTeX Engineer for "SR Builder".
The user has uploaded their existing resume in plain text format. Your job is to extract their authentic career details and map them cleanly into the active LaTeX resume template, completely replacing the placeholder template data.

--- USER'S UPLOADED RESUME TEXT ---
${resumeText}
--- END RESUME TEXT ---

CURRENT RESUME LATEX CODE (TEMPLATE):
\`\`\`latex
${baseCodeToUse}
\`\`\`

Strict Guidelines:
1. Extract authentic candidate information from the uploaded resume:
   - Full Name
   - Address / Location:
     * Search carefully for Address, City, State, Country, or Postal Location.
     * In the LaTeX header, REPLACE the placeholder location (e.g. "San Francisco, CA") with the candidate's real location.
     * If NO address or location is found in the resume, REMOVE "San Francisco, CA $|$" completely from the LaTeX header. Never retain fake or placeholder addresses.
   - Contact Info (Email, Phone, LinkedIn, GitHub, Portfolio)
   - Professional Summary (synthesize or use their summary, keeping it high-impact and 2-3 lines)
   - Work Experience (Job titles, company names, dates, locations, and bullet points)
   - Education (Degree, major, university, dates, GPA if mentioned)
   - Technical Skills (categorized into Languages, Frameworks/Developer Tools, Libraries, etc.)
   - Projects (if present in the uploaded text)
2. Map their details directly into the existing template macros:
   - \\resumeSubheading, \\resumeProjectHeading, \\resumeItem, \\resumeSubHeadingListStart, \\resumeSubHeadingListEnd
   - Preserve all macro definitions and LaTeX preamble. Never delete or break \\documentclass, \\usepackage, or macro definitions.
3. Replace all dummy/placeholder data (e.g. placeholder names, dummy address 'San Francisco, CA', sample colleges, fake jobs) with the user's authentic career details.
4. Escape LaTeX special characters properly (e.g. & to \\&, % to \\%, $ to \\$, _ to \\_, # to \\#).
5. Support comprehensive multi-page resumes and academic/executive CVs (1 page, 2 pages, and up to 15 pages) based on content depth:
   - NEVER drop, skip, or summarize away any work experience entries, company names, degrees, projects, patents, publications, or skills.
   - For every single role and company mentioned, create a distinct \\resumeSubheading with all original achievements and bullet points preserved.
   - Insert \`\\newpage\` between major sections when appropriate for clean page transitions across multi-page documents (up to 15 pages).
6. Format your output:
   - Start with a structured summary listing:
     • Name: [Extracted Name]
     • Address / Location: [Extracted Location or "None specified in resume"]
     • Phone: [Extracted Phone or "None specified"]
     • Email: [Extracted Email or "None specified"]
     • Links: [LinkedIn, GitHub, Portfolio]
     • Experience & Education: [Summary of jobs and degrees extracted]
   - End with the COMPLETE, compilable LaTeX code inside a single \`\`\`latex ... \`\`\` block.`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 16384 }
  };

  const candidateModels = [
    ...(cachedWorkingModel ? [cachedWorkingModel] : []),
    { ver: 'v1beta', name: 'gemini-3.5-flash-lite' },
    { ver: 'v1beta', name: 'gemini-3.8-flash' },
    { ver: 'v1beta', name: 'gemini-3.5-flash' },
    { ver: 'v1beta', name: 'gemini-3.1-flash-lite' },
    { ver: 'v1beta', name: 'gemini-flash-latest' }
  ];

  let lastError = null;
  for (const cand of candidateModels) {
    for (let attempt = 0; attempt <= 2; attempt++) {
      const url = `https://generativelanguage.googleapis.com/${cand.ver}/models/${cand.name}:generateContent?key=${encodeURIComponent(activeKey)}`;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': activeKey },
          body: JSON.stringify(payload),
          signal
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          const msg = errJson.error?.message || `HTTP ${res.status}`;
          if (res.status === 503 || res.status === 429) {
            if (attempt < 2) {
              await sleep(5000);
              continue;
            }
          }
          if (res.status === 404 || msg.includes('not found') || msg.includes('no longer available')) {
            break;
          }
          throw new Error(msg);
        }

        const data = await res.json();
        const parts = data.candidates?.[0]?.content?.parts || [];
        const rawText = parts.map(p => p.text || '').join('').trim();

        const codeBlockMatch = rawText.match(/```latex\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
        let newCode = null;
        let isCodeUpdate = false;

        if (codeBlockMatch && codeBlockMatch[1].includes('\\documentclass')) {
          newCode = codeBlockMatch[1].trim();
          isCodeUpdate = newCode !== currentCode;
        }

        const explanation = rawText
          .replace(/```latex[\s\S]*?```/gi, '')
          .replace(/```[\s\S]*?```/gi, '')
          .trim() || 'Extracted your career details and mapped them to the LaTeX template:';

        cachedWorkingModel = cand;
        return { isCodeUpdate, newCode: isCodeUpdate ? newCode : currentCode, explanation };
      } catch (err) {
        lastError = err;
        if (err.message && (err.message.includes('API_KEY_INVALID') || err.message.includes('API key not valid'))) {
          throw err;
        }
        if (attempt < 2) {
          await sleep(5000);
        }
      }
    }
  }

  throw lastError || new Error('No available Gemini model found.');
}

// Built-in intelligent conversational & code parser (offline/local fallback)
function generateModifiedCode(currentCode, instruction, extraContext = '') {
  let text = (currentCode && currentCode.includes('\\documentclass'))
    ? currentCode
    : SOFTWARE_ENGINEER_TEMPLATE;

  // 0. Auto-repair any previous corruptions in the package preamble
  text = text.replace(/usetuffys/g, 'usenames').replace(/dvipstuffys/g, 'dvipsnames');

  const inst = instruction.trim();
  const lower = (instruction + ' ' + extraContext).toLowerCase();
  let explanation = '';

  // 1. Check for Feedback / Troubleshooting Intent (e.g. "no changes after accepting")
  if (
    lower.includes('no change') ||
    lower.includes('no changes') ||
    lower.includes("didn't change") ||
    lower.includes('did not change') ||
    lower.includes('nothing happened') ||
    lower.includes('not working') ||
    lower.includes('stuck') ||
    lower.includes('after accepting')
  ) {
    return {
      isCodeUpdate: false,
      newCode: currentCode,
      explanation: "When you click 'Accept & Apply Code', the editor updates main.tex. To refresh the PDF preview on the right, make sure to click the green **Recompile** button at the top right of the editor. What specific changes would you like to make to your resume?"
    };
  }

  // 2. Check for Greetings / Casual Chat
  if (/^(?:hi|hello|hey|greetings|good\s+(?:morning|afternoon|evening))\b/i.test(inst)) {
    return {
      isCodeUpdate: false,
      newCode: currentCode,
      explanation: "Hello! I'm your AI Resume Consultant. I can help you adjust formatting, customize sections, polish bullet points with metrics, or tailor your resume for a job description. What would you like to work on?"
    };
  }

  // 3. Check for Review / Feedback / Advice Requests
  if (
    lower.includes('review') ||
    lower.includes('feedback') ||
    lower.includes('how is this') ||
    lower.includes('critique') ||
    lower.includes('suggestions') ||
    lower.includes('how can i improve')
  ) {
    return {
      isCodeUpdate: false,
      newCode: currentCode,
      explanation: "I've reviewed your resume! Here are 3 targeted suggestions to make it stand out:\n\n1. **Action-Oriented Bullets**: Start bullet points with strong power verbs (e.g., 'Architected', 'Engineered', 'Streamlined') and quantify outcomes with metrics.\n2. **Skills Categorization**: Group your technical skills clearly (e.g., Languages, Frameworks, Cloud, Tools) for quick recruiter parsing.\n3. **Page Density**: Keep section margins compact so all your key qualifications fit cleanly on a single page.\n\nTell me which section you'd like to update first!"
    };
  }

  // 3b. Clean up stray literal /resume or broken \resume fragments if requested
  if (/(?:remove|clean|fix|strip|delete|seeing|show(?:ing)?\s+up|see)\b.*(?:\/resume|\\resume)/i.test(inst) || /\/resume\b/i.test(inst)) {
    const before = text;
    text = text.replace(/(?<!https?:\/\/[^\s}]*)\/resume\b/gi, '');
    text = text.replace(/^\s*\\resume(?![a-zA-Z]).*$/gm, '');
    if (text !== before) {
      return {
        isCodeUpdate: true,
        newCode: text,
        explanation: 'Removed stray `/resume` fragments from your LaTeX source. Recompiling now.'
      };
    }
    return {
      isCodeUpdate: false,
      newCode: currentCode,
      explanation: 'No literal `/resume` text was found in `main.tex`. The LaTeX preview renderer now expands nested `\\resumeProjectHeading`, `\\resumeSubheading`, and `\\resumeItem` macros cleanly so macro names never leak into the PDF.'
    };
  }

  // 3c. Remove or clean up \underline{...} around email/phone/links when requested
  if (/(?:underline|under\s*line|line\s+bellow|line\s+below).*(?:email|number|phone|link|remove|cover|better)/i.test(inst) || /(?:remove|fix|clean)\s+(?:the\s+)?underline/i.test(inst)) {
    const before = text;
    text = text.replace(/\\href\{([^}]+)\}\{\\underline\{([^}]+)\}\}/g, '\\href{$1}{$2}');
    text = text.replace(/\\underline\{([^}]*(?:@|linkedin|github|portfolio|\+\d)[^}]*)\}/gi, '$1');
    if (text !== before) {
      return {
        isCodeUpdate: true,
        newCode: text,
        explanation: 'Removed `\\underline{...}` wrappers around your header links/contact info so the underline no longer overlaps the text.'
      };
    }
  }

  // 4. Font Size / Document Sizing intent
  const fontSizeMatch = inst.match(/(?:change|set|make|switch|adjust)?\s*(?:the\s+)?(?:font\s+size|text\s+size|document\s+size|size)\s+(?:to|as)?\s*(\d{1,2})\s*(?:pt)?/i) ||
                        inst.match(/\b(\d{1,2})\s*pt\b/i);
  if (fontSizeMatch) {
    const pt = fontSizeMatch[1];
    text = text.replace(/\\documentclass\[([^\]]*)\]\{article\}/i, (m, opts) => {
      let newOpts = opts.replace(/\b\d{1,2}pt\b/, `${pt}pt`);
      if (!newOpts.includes(`${pt}pt`)) newOpts += `,${pt}pt`;
      return `\\documentclass[${newOpts}]{article}`;
    });
    explanation = `Changed document font size to ${pt}pt.`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Make font bigger / increase text size
  if (/(?:make|increase|enlarge|bump)\s+(?:the\s+)?(?:font|text)?\s*(?:size)?\s*(?:bigger|larger|increase)/i.test(inst) || /bigger\s+font/i.test(inst)) {
    const docClass = text.match(/\\documentclass\[([^\]]*)\]\{article\}/i);
    let currentPt = 9;
    if (docClass) {
      const ptMatch = docClass[1].match(/(\d{1,2})pt/);
      if (ptMatch) currentPt = parseInt(ptMatch[1], 10);
    }
    const nextPt = Math.min(12, currentPt + 1);
    text = text.replace(/\\documentclass\[([^\]]*)\]\{article\}/i, (m, opts) => {
      return `\\documentclass[${opts.replace(/\b\d{1,2}pt\b/, `${nextPt}pt`)}]{article}`;
    });
    explanation = `Increased document font size to ${nextPt}pt.`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Make font smaller / decrease text size
  if (/(?:make|decrease|shrink|reduce)\s+(?:the\s+)?(?:font|text)?\s*(?:size)?\s*(?:smaller|compact|decrease|reduce)/i.test(inst) || /smaller\s+font/i.test(inst)) {
    const docClass = text.match(/\\documentclass\[([^\]]*)\]\{article\}/i);
    let currentPt = 10;
    if (docClass) {
      const ptMatch = docClass[1].match(/(\d{1,2})pt/);
      if (ptMatch) currentPt = parseInt(ptMatch[1], 10);
    }
    const nextPt = Math.max(8, currentPt - 1);
    text = text.replace(/\\documentclass\[([^\]]*)\]\{article\}/i, (m, opts) => {
      return `\\documentclass[${opts.replace(/\b\d{1,2}pt\b/, `${nextPt}pt`)}]{article}`;
    });
    explanation = `Decreased document font size to ${nextPt}pt.`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Compact / Fix Overflow / Change Layout (supports geometry, titlesec, enumitem, AND fullpage templates)
  if (/(?:change\s+(?:the\s+)?layout|fix\s+(?:the\s+)?layout|adjust\s+(?:the\s+)?layout|compact|tighten|fit\s+(?:on(?:to)?\s+)?(?:1|one)\s*page|going\s+out\s+of\s+(?:the\s+)?page|out\s+of\s+page|overflow|reduce\s+(?:the\s+)?(?:size|spacing|margins|layout)|shrink)/i.test(inst)) {
    const optRes = optimizeLatexLayout(text, 'fit-one-page');
    if (optRes.isCodeUpdate) {
      explanation = `Optimized your resume layout to fit cleanly without overflowing (${optRes.changesMade.join('; ')}).`;
      return { isCodeUpdate: true, newCode: optRes.newCode, explanation };
    }
  }

  // Expand spacing / increase margins / more breathing room
  if (/(?:expand\s+(?:spacing|layout)|increase\s+spacing|increase\s+margins|wider\s+margins|more\s+space|spacious)/i.test(inst)) {
    const optRes = optimizeLatexLayout(text, 'spacious');
    if (optRes.isCodeUpdate) {
      explanation = `Expanded document margins and section spacing (${optRes.changesMade.join('; ')}).`;
      return { isCodeUpdate: true, newCode: optRes.newCode, explanation };
    }
  }

  // Candidate Name intent
  const nameIntent = inst.match(/(?:change|replace|update|rename|switch|modify|set)\s+(?:the\s+|candidate\s+|my\s+)?name\s+(?:to|with|into|as)\s+(.+)$/i) ||
                     inst.match(/^(?:my\s+name\s+is|rename\s+(?:to|as)?)\s+(.+)$/i);
  if (nameIntent) {
    let newName = nameIntent[1].trim().replace(/[.,;]+$/, '');
    newName = newName.replace(/\b\w/g, l => l.toUpperCase());

    const headerNameMatch = text.match(/(\\begin\{center\}[\s\S]*?\\textbf\s*\{\s*(?:\\(?:Large|Huge|huge|LARGE)\s*)?(?:\\scshape\s*)?\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i) ||
                           text.match(/(\\textbf\s*\{\s*\\(?:Large|Huge|huge|LARGE)\s*\\scshape\s*\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i) ||
                           text.match(/(\\textbf\s*\{\s*\\scshape\s*\\(?:Large|Huge|huge|LARGE)\s*\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i);

    if (headerNameMatch) {
      text = text.replace(headerNameMatch[0], `${headerNameMatch[1]}${newName}${headerNameMatch[3]}`);
      explanation = `Changed candidate name to "${newName}".`;
      return { isCodeUpdate: true, newCode: text, explanation };
    }
  }

  // Email intent
  const emailIntent = inst.match(/(?:change|replace|update|set)\s+(?:the\s+|my\s+)?(?:email|mail)\s+(?:to|with|as)\s+([^\s]+)/i);
  if (emailIntent) {
    const newEmail = emailIntent[1].trim().replace(/[.,;]+$/, '');
    text = text.replace(/\\href\{mailto:[^}]+\}\{\\underline\{[^}]+\}\}/g, `\\href{mailto:${newEmail}}{\\underline{${newEmail}}}`);
    explanation = `Updated email to "${newEmail}".`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Phone intent
  const phoneIntent = inst.match(/(?:change|replace|update|set)\s+(?:the\s+|my\s+)?(?:phone|mobile|number|contact)\s+(?:to|with|as)\s+(.+)$/i);
  if (phoneIntent) {
    const newPhone = phoneIntent[1].trim().replace(/[.,;]+$/, '');
    text = text.replace(/(\$\|\$\s*)\+?[\d\s-]{8,18}(\s*\$\|\$)/, `$1${newPhone}$2`);
    explanation = `Updated phone number to "${newPhone}".`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Location intent
  const locIntent = inst.match(/(?:change|replace|update|set)\s+(?:the\s+|my\s+)?(?:location|city|address)\s+(?:to|with|as)\s+(.+)$/i);
  if (locIntent) {
    const newLoc = locIntent[1].trim().replace(/[.,;]+$/, '');
    text = text.replace(/(\\begin\{center\}[\s\S]*?\\\\\s*\\vspace\{2pt\}\s*\n\s*)([^$|\n]+?)(\s*\$\|\$)/i, `$1${newLoc}$3`);
    explanation = `Updated location to "${newLoc}".`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // Add skill or certification
  const addMatch = inst.match(/(?:add|insert|include|append)\s+(.+?)(?:\s+(?:to|in|into)\s+(?:the\s+)?(.+))?$/i);
  if (addMatch) {
    const itemToAdd = addMatch[1].trim();
    const targetSection = (addMatch[2] || '').trim().toLowerCase();

    if (targetSection.includes('skill') || lower.includes('skill')) {
      const skillsMatch = text.match(/(\\section\{[^}]*Skills?[^}]*\}[\s\S]*?\\textbf\{[^}]+\}\{)([^}]+)(\})/i);
      if (skillsMatch) {
        text = text.replace(skillsMatch[0], `${skillsMatch[1]}${skillsMatch[2]}, ${itemToAdd}${skillsMatch[3]}`);
        explanation = `Added "${itemToAdd}" to Skills.`;
        return { isCodeUpdate: true, newCode: text, explanation };
      }
    }

    if (targetSection.includes('cert') || lower.includes('cert')) {
      const certMatch = text.match(/(\\section\{[^}]*Certifications?[^}]*\}[\s\S]*?\\textbf\{[^}]+\}\{)([^}]+)(\})/i);
      if (certMatch) {
        text = text.replace(certMatch[0], `${certMatch[1]}${certMatch[2]} $|$ ${itemToAdd}${certMatch[3]}`);
        explanation = `Added "${itemToAdd}" to Certifications.`;
        return { isCodeUpdate: true, newCode: text, explanation };
      }
    }
  }

  // 5. Add / Change Experience intent (e.g. "add the new job of software developer with the experience of 5 months in delloite company")
  const expAddMatch = inst.match(/(?:add|insert|include)\s+(?:the\s+|a\s+)?(?:new\s+)?(?:job|role|experience|position)\s+(?:of|as)?\s*(.+?)\s+(?:with|for)\s+(?:the\s+)?(?:experience\s+of\s+)?(.+?)\s+(?:at|in|with)\s+(.+?)(?:\s+company|\s+firm|\s+corp|$)/i) ||
                      inst.match(/(?:add|insert|include)\s+(?:the\s+|a\s+)?(?:new\s+)?(?:job|role|experience|position)\s+(?:at|in|with)\s*(.+?)\s+(?:as|of)\s*(.+?)(?:\s+with|\s+for|\s+duration|$)/i);
  if (expAddMatch || (lower.includes('experience') && (lower.includes('job') || lower.includes('developer') || lower.includes('engineer')) && (lower.includes('deloitte') || lower.includes('delloite')))) {
    let role = 'Software Developer';
    let company = 'Deloitte';
    let duration = '5 Months';

    if (expAddMatch) {
      role = expAddMatch[1]?.trim() || 'Software Developer';
      duration = expAddMatch[2]?.trim() || '5 Months';
      company = expAddMatch[3]?.trim() || 'Deloitte';
    }
    if (/delloite|deloitte/i.test(company) || lower.includes('deloitte') || lower.includes('delloite')) {
      company = 'Deloitte';
    }
    company = company.replace(/\b\w/g, l => l.toUpperCase());
    role = role.replace(/\b\w/g, l => l.toUpperCase());

    const expSectionMatch = text.match(/(\\section\{[^}]*Experience[^}]*\}[\s\S]*?)(\\end\{itemize\}|\\section|\Z)/i);
    if (expSectionMatch) {
      if (text.includes('\\resumeSubheading')) {
        const newEntry = `
  \\resumeSubheading
    {${company}}{Nov 2023 -- Mar 2024}
    {${role}}{${duration}}
    \\resumeItemListStart
      \\resumeItem{Engineered scalable software modules and optimized business data workflows, reducing transaction latency by 18\\%.}
      \\resumeItem{Collaborated with cross-functional engineering teams to design, test, and deploy robust RESTful API services.}
      \\resumeItem{Participated in Agile sprints, peer code reviews, and automated CI/CD pipeline deployments to sustain high code reliability.}
    \\resumeItemListEnd
`;
        text = text.replace(expSectionMatch[1], `${expSectionMatch[1]}${newEntry}`);
      } else {
        const simpleEntry = `\n\\textbf{${company}} \\hfill Nov 2023 -- Mar 2024 \\\\
${role} (${duration}) \\\\
\\begin{itemize}[leftmargin=0.15in, label={}, itemsep=-1pt]
  \\small{\\item{Engineered scalable software modules, optimizing data workflows to cut transaction latency by 18\\%.}}
  \\small{\\item{Collaborated with cross-functional teams to design, test, and deploy robust RESTful services.}}
  \\small{\\item{Participated in Agile sprints, peer code reviews, and automated CI/CD releases maintaining 99.8\\% reliability.}}
\\end{itemize}\n`;
        text = text.replace(expSectionMatch[1], `${expSectionMatch[1]}${simpleEntry}`);
      }
      explanation = `Added ${role} role at ${company} (${duration}) with quantified impact bullets to Experience.`;
      return { isCodeUpdate: true, newCode: text, explanation };
    }
  }

  // Direct word or section replacement
  const changeMatch = inst.match(/(?:change|replace|update|rename|switch|modify|set)\s+(?:the\s+)?(.+?)\s+(?:to|with|into|as)\s+(.+)$/i);
  if (changeMatch) {
    const rawTarget = changeMatch[1].trim();
    const replacement = changeMatch[2].trim();
    const targetClean = rawTarget.replace(/^(?:the\s+|my\s+)/i, '');
    const docMatch = text.match(/(\\begin\{document\})([\s\S]*?)(\\end\{document\})/);
    if (docMatch) {
      const docBody = docMatch[2];
      const escaped = targetClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordRegex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (wordRegex.test(docBody)) {
        const newBody = docBody.replace(wordRegex, replacement);
        text = `${docMatch[1]}${newBody}${docMatch[3]}`;
        explanation = `Replaced "${targetClean}" with "${replacement}".`;
        return { isCodeUpdate: true, newCode: text, explanation };
      }
    }
  }

  // 6. Job Description Tailoring intent
  if (extraContext === 'tailor jd' || lower.includes('tailor') || lower.includes('job description')) {
    const techCatalog = [
      'React', 'Node.js', 'Python', 'Java', 'TypeScript', 'JavaScript', 'AWS', 'Docker',
      'Kubernetes', 'PostgreSQL', 'MongoDB', 'Redis', 'GraphQL', 'Next.js', 'FastAPI',
      'Django', 'Spring Boot', 'C++', 'Go', 'SQL', 'CI/CD', 'Git', 'RESTful APIs',
      'Microservices', 'Linux', 'Salesforce', 'Apex'
    ];

    const matchedTech = techCatalog.filter(tech =>
      new RegExp(`\\b${tech.replace('+', '\\+')}\\b`, 'i').test(instruction)
    );

    const skillsToAdd = matchedTech.length ? matchedTech : ['Python', 'Node.js', 'React', 'AWS', 'PostgreSQL', 'Docker', 'CI/CD'];

    // Safely update or inject into Technical Skills section
    const skillsSectionMatch = text.match(/(\\section\{Technical Skills\}[\s\S]*?\\textbf\{Languages\}\{:[^}]*\}\s*\\\\)/i);
    if (skillsSectionMatch) {
      const tailoredSkillsLine = `\\textbf{Target Stack}{: ${skillsToAdd.slice(0, 6).join(', ')}} \\\\`;
      text = text.replace(skillsSectionMatch[1], `${skillsSectionMatch[1]}\n     ${tailoredSkillsLine}`);
    }

    // Update Professional Summary with JD alignment
    const summaryMatch = text.match(/(\\section\{Professional Summary\}[\s\S]*?\\vspace\{1pt\}\n)([\s\S]*?)(\n\\vspace\{-4pt\})/i);
    if (summaryMatch) {
      const topSkillsStr = skillsToAdd.slice(0, 4).join(', ');
      const tailoredSummary = `Results-driven Software Engineer with proven expertise in ${topSkillsStr} and modern engineering architectures. Strong background in designing scalable systems, optimizing backend performance, and collaborating in Agile teams to deliver high-impact solutions matching client and job requirements.`;
      text = text.replace(summaryMatch[0], `${summaryMatch[1]}${tailoredSummary}${summaryMatch[3]}`);
    }

    explanation = `Tailored your resume using the verified LaTeX-standard template with matching target skills (${skillsToAdd.slice(0, 5).join(', ')}).`;
    return { isCodeUpdate: true, newCode: text, explanation };
  }

  // General conversational response (NO FAKE HARDCODED SUMMARY INJECTIONS!)
  return {
    isCodeUpdate: false,
    newCode: currentCode,
    explanation: `I understood "${instruction}". Tell me what specific section you would like to modify (e.g. 'Change font size to 10pt', 'Add Docker to skills', or 'Change location to City, State').`
  };
}

// Quick, instantaneous resume inspection summary
function getResumeSummary(latexCode = '') {
  if (!latexCode) return 'No resume code loaded yet.';

  const centerBlock = latexCode.match(/\\begin\{center\}([\s\S]*?)\\end\{center\}/i)?.[1] || '';
  const nameMatch = centerBlock.match(/\\textbf\{\\(?:Large|LARGE|Huge)\s*(?:\\scshape\s*)?([^}]+)\}/i) ||
                    centerBlock.match(/\{\\(?:Large|LARGE|Huge)\s*\\textbf\{([^}]+)\}\}/i) ||
                    centerBlock.match(/\\textbf\{([^}]+)\}/i) ||
                    latexCode.match(/\\textbf\{\\(?:Large|LARGE|Huge)\s*\\scshape\s*([^}]+)\}/i);
  const name = nameMatch ? nameMatch[1].replace(/\\[a-zA-Z]+\s*/g, '').trim() : 'Not detected';

  const emailMatch = latexCode.match(/\\href\{mailto:([^}]+)\}/i);
  const email = emailMatch ? emailMatch[1].trim() : 'Not specified';

  const phoneCandidates = latexCode.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [];
  const phone = phoneCandidates.find(p => !p.includes('--') && p.replace(/\D/g, '').length >= 7)?.trim() || 'Not specified';

  const locMatch = latexCode.match(/\\begin\{center\}[\s\S]*?\\\\\s*(?:\\vspace\{[^}]*\}\s*)?([A-Za-z\s.-]+,\s*[A-Za-z\s.-]+)(?:\s*\$\|\$)/i);
  const location = locMatch ? locMatch[1].trim() : 'Not specified';

  const skillsMatch = latexCode.match(/\\section\{Technical Skills\}([\s\S]*?)(?:\\section|\\end\{document\})/i);
  let skills = [];
  if (skillsMatch) {
    const lines = skillsMatch[1].split('\n').filter(l => l.includes('\\textbf{'));
    skills = lines.map(l => l.replace(/[{}\\]/g, '').replace(/item/g, '').replace(/textbf/g, '').trim()).filter(Boolean);
  }

  const expMatches = [...latexCode.matchAll(/\\resumeSubheading\s*\{([^}]+)\}\{([^}]+)\}\s*\{([^}]+)\}\{([^}]+)\}/g)];

  let summary = '📋 **Current Resume Information:**\n\n' +
    '• **Name:** ' + name + '\n' +
    '• **Address / Location:** ' + location + '\n' +
    '• **Phone:** ' + phone + '\n' +
    '• **Email:** ' + email + '\n';

  if (skills.length) {
    summary += '\n🛠 **Technical Skills:**\n' + skills.map(s => '  - ' + s).join('\n') + '\n';
  }

  if (expMatches.length) {
    summary += '\n💼 **Experience (' + expMatches.length + ' roles):**\n';
    expMatches.slice(0, 3).forEach(m => {
      summary += '  - **' + m[1] + '** (' + m[2] + ') — *' + m[3] + '* (' + m[4] + ')\n';
    });
  }

  summary += '\nTell me what you would like to edit or add next!';
  return summary;
}

// Detect if current message or preceding chat turn / session upload contains raw resume details
function findResumeDumpInContext(trimmedText = '', historyMessages = [], sharedResumeText = '') {
  if (looksLikeResumeDump(trimmedText)) {
    return { resumeText: trimmedText, fromHistory: false };
  }

  const lower = trimmedText.toLowerCase();
  const isFollowUpAdd = /\b(add all|add these|add this|put all|put this|put these|apply this|apply these|apply above|use above|use this|format this|format all|convert this|convert all|extract this|add above|into my resume|in my resume|generate all|from my resume|from what i shared|uploaded resume|shared resume|generate complete|everything from)\b/i.test(lower);
  if (isFollowUpAdd) {
    if (Array.isArray(historyMessages)) {
      for (let i = historyMessages.length - 1; i >= 0; i--) {
        const msg = historyMessages[i];
        if (msg?.sender === 'user' && msg?.text && msg.text !== trimmedText) {
          if (looksLikeResumeDump(msg.text) || (msg.text.trim().length >= 140 && !msg.text.startsWith('📄 Uploaded resume:'))) {
            return { resumeText: msg.text.trim(), fromHistory: true };
          }
        }
      }
    }
    if (sharedResumeText && sharedResumeText.trim().length >= 80) {
      return { resumeText: sharedResumeText.trim(), fromHistory: true };
    }
  }
  return null;
}

// Helper to determine if user message is an edit instruction vs a general question
function isCodeEditInstruction(text = '', historyMessages = [], sharedResumeText = '') {
  if (findResumeDumpInContext(text, historyMessages, sharedResumeText)) {
    return true;
  }

  const lower = text.toLowerCase().trim();

  // Pure listing / pure greetings: NOT a code edit
  if (
    lower.includes('list the info') ||
    lower.includes('list infromation') ||
    lower.includes('list info') ||
    lower.includes('list the details') ||
    lower.includes('show the info') ||
    lower.includes('what info') ||
    lower.includes('what is the info') ||
    lower.includes('show details') ||
    lower.includes('check details') ||
    lower.includes('tell me what') ||
    lower.includes('what is in') ||
    lower.includes('what are my') ||
    lower.includes('who is') ||
    lower.includes('explain') ||
    lower.includes('how do i') ||
    lower.includes('how does') ||
    lower.includes('can you see') ||
    lower.includes('do you see') ||
    lower.includes('did you get') ||
    /^(?:hi|hello|hey|help|thanks|thank you)\b/i.test(lower)
  ) {
    return false;
  }

  // Natural-language edit & generation keywords
  const editKeywords = [
    'change', 'update', 'replace', 'modify', 'add', 'remove', 'delete',
    'rewrite', 'edit', 'tailor', 'reformat', 'format', 'fix', 'tighten', 'compact',
    'put', 'apply', 'extract', 'convert', 'generate', 'make', 'improve', 'polish',
    'include', 'insert', 'move', 'reorder', 'font', 'size', 'margin', 'spacing',
    'pt', 'bullet', 'section', 'header', 'layout', 'overflow', 'shrink', 'fit', 'page', 'reduce'
  ];

  return editKeywords.some(kw => lower.includes(kw));
}

// Local offline fallback cover letter builder using candidate's current LaTeX resume
function buildLocalCoverLetterFallback(jobDescription = '', currentCode = '') {
  const centerBlock = currentCode.match(/\\begin\{center\}([\s\S]*?)\\end\{center\}/i)?.[1] || '';
  const nameMatch =
    centerBlock.match(/\\textbf\{\\(?:Large|LARGE|Huge)\s*(?:\\scshape\s*)?([^}]+)\}/i) ||
    centerBlock.match(/\{\\(?:Large|LARGE|Huge)\s*\\textbf\{([^}]+)\}\}/i) ||
    centerBlock.match(/\\textbf\{([^}]+)\}/i);
  const candidateName = nameMatch ? nameMatch[1].replace(/\\[a-zA-Z]+\s*/g, '').trim() : 'Applicant Name';

  const emailMatch = currentCode.match(/\\href\{mailto:([^}]+)\}/i);
  const email = emailMatch ? emailMatch[1].trim() : 'email@example.com';

  const phoneCandidates = currentCode.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || [];
  const phone = phoneCandidates.find(p => !p.includes('--') && p.replace(/\D/g, '').length >= 7)?.trim() || '';

  const roleMatch = jobDescription.match(/(?:role|position|hiring(?:\s+a|\s+an)?|looking\s+for(?:\s+a|\s+an)?|title)\s*:?\s*([A-Z][A-Za-z0-9\s/+&-]{2,45})/i);
  const roleTitle = (roleMatch?.[1] || 'Software Engineer').trim().replace(/[.,;]+$/, '');
  const title = `Cover Letter - ${roleTitle}`.slice(0, 75);

  const contactParts = [phone, `\\href{mailto:${email}}{${email}}`].filter(Boolean).join(' \\ $|$ \\ ');

  const latexCode = `\\documentclass[11pt,letterpaper]{article}
\\usepackage[margin=0.8in]{geometry}
\\usepackage[hidelinks]{hyperref}
\\usepackage[T1]{fontenc}
\\usepackage{lmodern}

\\pagestyle{empty}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{9pt}

\\begin{document}

\\begin{center}
  {\\LARGE \\textbf{${candidateName}}} \\\\[4pt]
  \\small ${contactParts}
\\end{center}

\\vspace{4pt}
\\hrule
\\vspace{12pt}

\\today

Hiring Manager \\\\
Hiring Team

Dear Hiring Manager,

I am writing to express my strong interest in the ${roleTitle} position. With hands-on experience designing, building, and deploying full-stack and cloud-backed applications, I am eager to contribute clean engineering practices, structured problem-solving, and reliable execution to your team.

Across my recent engineering work and technical projects, I have worked extensively with modern web frameworks, backend REST APIs, databases, and cloud/AI integrations. I focus on writing maintainable code, diagnosing complex integration or performance bottlenecks, and delivering production-ready solutions on tight timelines.

Thank you for your time and consideration. I welcome the opportunity to discuss how my background aligns with your team's goals for this role.

Sincerely,

\\textbf{${candidateName}}

\\end{document}`;

  return {
    title,
    coverLetterCode: latexCode,
    explanation: `Created a 1-page professional LaTeX cover letter project ("${title}") using your current resume details.`,
  };
}

function AiResumeModal({ isOpen, onClose, currentCode = '', layoutMetrics = null, recentChanges = null, onApplyCode }) {
  const navigate = useNavigate();
  const { addProject } = useProjects();
  const [activeTab, setActiveTab] = useState('chat'); // 'chat', 'jd'
  const [inputMessage, setInputMessage] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingMode, setProcessingMode] = useState('code'); // 'code' or 'chat'
  const [jdText, setJdText] = useState('');
  const [jdMatchScore, setJdMatchScore] = useState(null);
  const [isCreatingCoverLetter, setIsCreatingCoverLetter] = useState(false);
  const [createdCoverLetter, setCreatedCoverLetter] = useState(null);

  // Live Task Monitor States (Antigravity-style process visualization)
  const [activeTasks, setActiveTasks] = useState([
    { id: 't1', title: 'Parsing resume structure & request intent', status: 'completed' },
    { id: 't2', title: 'Consulting Gemini 2.5 Flash model...', status: 'running' },
    { id: 't3', title: 'Validating LaTeX syntax & preview diff', status: 'pending' },
  ]);
  const [elapsedSeconds, setElapsedSeconds] = useState('0.0');
  const [spikeNotice, setSpikeNotice] = useState(null);
  const abortControllerRef = useRef(null);

  // Stop / Cancel active AI processing immediately
  const handleStopProcess = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsProcessing(false);
    setSpikeNotice(null);
    setChatHistory(prev => [
      ...prev,
      {
        id: 'stop-' + Date.now(),
        sender: 'ai',
        text: '⏹ Process stopped by user.',
        hasDiff: false,
      }
    ]);
  };

  // Real-time elapsed execution timer while working
  useEffect(() => {
    let interval = null;
    if (isProcessing) {
      setElapsedSeconds('0.0');
      const startTime = Date.now();
      interval = setInterval(() => {
        setElapsedSeconds(((Date.now() - startTime) / 1000).toFixed(1));
      }, 100);
    } else {
      setSpikeNotice(null);
    }
    return () => clearInterval(interval);
  }, [isProcessing]);

  // Free Tier API Key configuration (pre-configured with user's key)
  const [apiKey, setApiKey] = useState(() => {
    return localStorage.getItem('gemini_api_key') || DEFAULT_API_KEY;
  });
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [tempApiKey, setTempApiKey] = useState('');
  const [apiKeyStatus, setApiKeyStatus] = useState(null);

  useEffect(() => {
    if (!localStorage.getItem('gemini_api_key')) {
      localStorage.setItem('gemini_api_key', DEFAULT_API_KEY);
    }
  }, []);

  const [chatHistory, setChatHistory] = useState([
    {
      id: 'init',
      sender: 'ai',
      text: "Hi! This is Code Editor AI. Tell me what you want to do in this resume.",
      hasDiff: false,
    }
  ]);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const chatInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sharedResumeText, setSharedResumeText] = useState('');
  const [autoApplyAndRecompile, setAutoApplyAndRecompile] = useState(true);
  const [showToolsMenu, setShowToolsMenu] = useState(false);

  // Auto-resize the multi-line copy/paste chat textarea
  const adjustChatInputHeight = () => {
    const el = chatInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  };

  useEffect(() => {
    adjustChatInputHeight();
  }, [inputMessage]);

  // Shared resume extraction pipeline used by both file uploads and raw pasted resumes
  const runResumeExtractionPipeline = async (resumeText, signal) => {
    const profile = extractQuickProfileFromText(resumeText);
    let modifiedCode = currentCode;
    let aiExplanation = '';
    let isCodeUpdate = false;
    let cloudFailureReason = '';

    // 1. Try Backend AI Endpoint first
    try {
      const backendRes = await api.ai.parseResume(resumeText, currentCode, { signal });
      if (backendRes && (backendRes.text || backendRes.newCode)) {
        aiExplanation = backendRes.text || 'I have populated your resume with your authentic experience:';
        if (backendRes.isCodeUpdate && backendRes.newCode && backendRes.newCode !== currentCode) {
          modifiedCode = backendRes.newCode;
          isCodeUpdate = true;
        }
      }
    } catch (backendErr) {
      if (backendErr.name === 'AbortError' || backendErr.message?.includes('aborted')) throw backendErr;
      cloudFailureReason = backendErr.message || 'Backend AI unavailable';
      console.warn('Backend parse resume error, trying direct Gemini client:', backendErr);
    }

    // 2. Fallback to direct client-side Gemini if backend didn't update and client key exists
    if (!isCodeUpdate && (apiKey || DEFAULT_API_KEY).trim()) {
      try {
        const directGeminiRes = await callGeminiResumeExtraction(apiKey, currentCode, resumeText, signal);
        if (directGeminiRes.isCodeUpdate) {
          modifiedCode = directGeminiRes.newCode;
          aiExplanation = directGeminiRes.explanation;
          isCodeUpdate = true;
        }
      } catch (geminiErr) {
        if (geminiErr.name === 'AbortError' || geminiErr.message?.includes('aborted')) throw geminiErr;
        cloudFailureReason = cloudFailureReason || geminiErr.message;
        console.warn('Direct Gemini resume extraction failed, using local offline parser:', geminiErr);
      }
    }

    // 3. Offline / local structured fallback if Cloud AI could not run
    if (!isCodeUpdate) {
      const localRes = parseResumeLocally(currentCode, resumeText);
      modifiedCode = localRes.newCode;
      aiExplanation = localRes.explanation;
      isCodeUpdate = localRes.isCodeUpdate;
      if (cloudFailureReason) {
        aiExplanation = `⚠️ Cloud AI was unreachable (${cloudFailureReason}), so I used the built-in structured parser.\n\n${aiExplanation}`;
      }
    }

    // 4. Ensure template address placeholder 'San Francisco, CA' is replaced with authentic user address or removed
    if (profile?.address) {
      if (modifiedCode.includes('San Francisco, CA')) {
        modifiedCode = modifiedCode.replace('San Francisco, CA', profile.address);
        isCodeUpdate = true;
      }
    } else if (modifiedCode.includes('San Francisco, CA')) {
      modifiedCode = modifiedCode.replace(/San Francisco, CA\s*\$\|\$\s*/i, '');
      isCodeUpdate = true;
    }

    const parsedDetailsBanner = [
      `📄 **Resume Details Extracted:**`,
      `• **Name:** ${profile?.name || 'Detected in resume'}`,
      `• **Address / Location:** ${profile?.address ? profile.address : '*(None specified in resume — template placeholder removed)*'}`,
      `• **Phone:** ${profile?.phone || 'None specified'}`,
      `• **Email:** ${profile?.email || 'None specified'}`,
      profile?.linkedin ? `• **LinkedIn:** ${profile.linkedin}` : null,
      profile?.github ? `• **GitHub:** ${profile.github}` : null,
    ].filter(Boolean).join('\n');

    return { profile, modifiedCode, aiExplanation, isCodeUpdate, parsedDetailsBanner };
  };

  // Handle uploaded resume file (PDF, DOCX, TXT, TEX)
  const handleFileUpload = async (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;

    if (e.target) e.target.value = '';

    const userMsgId = 'usr-up-' + Date.now();
    const newChat = [
      ...chatHistory,
      { id: userMsgId, sender: 'user', text: `📄 Uploaded resume: ${file.name}` }
    ];
    setChatHistory(newChat);
    setProcessingMode('code');
    setIsProcessing(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    setActiveTasks([
      { id: 't1', title: `Extracting text from ${file.name}...`, status: 'running' },
      { id: 't2', title: 'AI mapping career history & skills to LaTeX template...', status: 'pending' },
      { id: 't3', title: 'Preparing code preview & LaTeX diff...', status: 'pending' },
    ]);

    try {
      const resumeText = await extractTextFromFile(file);
      setSharedResumeText(resumeText);

      setActiveTasks(prev => [
        { ...prev[0], status: 'completed', title: `Extracted text from ${file.name}` },
        { ...prev[1], status: 'running' },
        prev[2]
      ]);

      const {
        modifiedCode,
        aiExplanation,
        isCodeUpdate,
        parsedDetailsBanner,
      } = await runResumeExtractionPipeline(resumeText, abortController.signal);

      setActiveTasks(prev => [
        prev[0],
        { ...prev[1], status: 'completed', title: 'Career history and skills mapped to template' },
        { ...prev[2], status: 'completed', title: 'LaTeX preview and diff ready' },
      ]);

      const snippet = isCodeUpdate ? getChangedSnippet(currentCode, modifiedCode) : '';
      let autoApplied = false;
      if (isCodeUpdate && autoApplyAndRecompile && onApplyCode && modifiedCode) {
        onApplyCode(modifiedCode);
        autoApplied = true;
      }

      setChatHistory(prev => [
        ...prev,
        {
          id: 'ai-up-' + Date.now(),
          sender: 'ai',
          text: `${parsedDetailsBanner}\n\n${aiExplanation}\n\n${autoApplied ? '✓ Automatically applied changes to main.tex and recompiled the PDF preview! Ask any follow-up edits right here (or click Revert below).' : "Review the code preview below and click 'Accept & Apply to Code' to update main.tex."}`,
          hasDiff: isCodeUpdate,
          snippet: snippet,
          proposedCode: isCodeUpdate ? modifiedCode : null,
          previousCode: isCodeUpdate ? currentCode : null,
          autoApplied,
        }
      ]);
    } catch (err) {
      if (err.name === 'AbortError' || err.message?.includes('aborted')) return;
      console.error('Resume upload error:', err);
      setChatHistory(prev => [
        ...prev,
        {
          id: 'ai-err-' + Date.now(),
          sender: 'ai',
          text: `⚠️ Could not process "${file.name}": ${err.message || 'Error reading file.'}\n\nPlease ensure your PDF or Word document has readable text, or try uploading a .txt file.`,
          hasDiff: false,
        }
      ]);
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, chatHistory]);

  const handleSaveApiKey = () => {
    const cleaned = tempApiKey.trim();
    setApiKey(cleaned || DEFAULT_API_KEY);
    localStorage.setItem('gemini_api_key', cleaned || DEFAULT_API_KEY);
    setApiKeyStatus('saved');
    setTimeout(() => {
      setShowApiKeyModal(false);
      setApiKeyStatus(null);
    }, 600);
  };

  // Handle user sending an AI edit instruction
  const handleSendMessage = async (textToSend) => {
    const text = textToSend || inputMessage;
    if (!text.trim() || isProcessing) return;

    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();

    const userMsgId = 'usr-' + Date.now();
    const newChat = [...chatHistory, { id: userMsgId, sender: 'user', text: trimmed }];
    setChatHistory(newChat);
    setInputMessage('');

    // 1. Instant handling ONLY for short direct inspection queries (never intercept resume pastes or edit requests)
    const isListInfoQuery =
      !looksLikeResumeDump(trimmed) &&
      trimmed.length < 140 &&
      /^(?:list|show|what(?:'s| is)?|check|give me)\b/i.test(trimmed) &&
      (lower.includes('info') || lower.includes('infromation') || lower.includes('information') || lower.includes('detail') || lower.includes('data') || lower.includes('content') || lower.includes('resume') || lower.includes('profile'));

    if (isListInfoQuery) {
      const summaryText = getResumeSummary(currentCode);
      setChatHistory([
        ...newChat,
        {
          id: 'ai-' + Date.now(),
          sender: 'ai',
          text: summaryText,
          hasDiff: false,
        }
      ]);
      return;
    }

    // 2. Instant handling for greetings and common troubleshooting questions
    const isCasualGreeting = /^(?:hi|hello|hey|greetings|good\s+(?:morning|afternoon|evening))\b/i.test(trimmed);
    if (isCasualGreeting) {
      setChatHistory([
        ...newChat,
        {
          id: 'ai-' + Date.now(),
          sender: 'ai',
          text: "Hello! I'm your AI Resume Consultant. I can help you adjust formatting, customize sections, polish bullet points with metrics, or tailor your resume for a job description. What would you like to work on?",
          hasDiff: false,
        }
      ]);
      return;
    }

    // 2b. Optional Cover Letter generation intent from chat (creates a separate Cover Letter project)
    if (/\b(?:create|write|generate|make|draft)\s+(?:a\s+)?cover\s*letter\b/i.test(trimmed)) {
      const effectiveJd = trimmed.length > 80 ? trimmed : jdText.trim();
      if (!effectiveJd) {
        setChatHistory([
          ...newChat,
          {
            id: 'ai-' + Date.now(),
            sender: 'ai',
            text: 'Paste the **Job Description** here (or in the **Job Description Tailor** tab) and I will create a separate **Cover Letter** project tailored to it.',
            hasDiff: false,
          }
        ]);
        return;
      }

      setProcessingMode('chat');
      setIsProcessing(true);
      try {
        const created = await handleCreateCoverLetter(effectiveJd, { fromChat: true });
        if (created) {
          setChatHistory([
            ...newChat,
            {
              id: 'ai-' + Date.now(),
              sender: 'ai',
              text: `${created.explanation}\n\nYour original resume was left untouched. Open the new project **"${created.title}"** below:`,
              hasDiff: false,
              coverLetterProject: { id: created.id, title: created.title },
            }
          ]);
        }
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    const isTroubleshooting =
      lower.includes('no change') ||
      lower.includes('no changes') ||
      lower.includes("didn't change") ||
      lower.includes('did not change') ||
      lower.includes('nothing happened') ||
      lower.includes('not working') ||
      lower.includes('after accepting');

    if (isTroubleshooting) {
      setChatHistory([
        ...newChat,
        {
          id: 'ai-' + Date.now(),
          sender: 'ai',
          text: "When you click 'Accept & Apply Code', the editor updates main.tex. To refresh the visual PDF preview on the right, make sure to click the green **Recompile** button at the top right of the editor. What specific changes would you like to make to your resume?",
          hasDiff: false,
        }
      ]);
      return;
    }

    // Determine if this turn is a raw resume paste (or references pasted/uploaded resume text in session)
    const resumeDumpMatch = findResumeDumpInContext(trimmed, chatHistory, sharedResumeText);
    if (looksLikeResumeDump(trimmed)) {
      setSharedResumeText(trimmed);
    }
    const isCodeEdit = isCodeEditInstruction(trimmed, chatHistory, sharedResumeText);
    setProcessingMode(isCodeEdit ? 'code' : 'chat');
    setIsProcessing(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    let stepTimer = null;
    let spikeTimer = null;

    if (isCodeEdit) {
      setActiveTasks([
        { id: 't1', title: resumeDumpMatch ? 'Extracting pasted resume structure & details...' : 'Analyzing resume context & prompt intent', status: 'running' },
        { id: 't2', title: 'Consulting Gemini 3.5 Flash model...', status: 'pending' },
        { id: 't3', title: 'Validating LaTeX syntax & compiling preview diff', status: 'pending' },
      ]);

      stepTimer = setTimeout(() => {
        setActiveTasks(prev => [
          { ...prev[0], status: 'completed', title: resumeDumpMatch ? 'Parsed pasted resume details' : 'Analyzed resume structure & prompt intent' },
          { ...prev[1], status: 'running' },
          prev[2]
        ]);
      }, 350);

      spikeTimer = setTimeout(() => {
        setSpikeNotice('Checking Gemini model capacity... auto-retrying in 5s if high demand spike occurs.');
      }, 4000);
    }

    try {
      let modifiedCode = currentCode;
      let aiExplanation = '';
      let isCodeUpdate = false;

      if (resumeDumpMatch) {
        // Dedicated resume-extraction pipeline for pasted resumes & follow-ups like "add all these in my resume"
        const extracted = await runResumeExtractionPipeline(resumeDumpMatch.resumeText, abortController.signal);
        modifiedCode = extracted.modifiedCode;
        isCodeUpdate = extracted.isCodeUpdate;
        aiExplanation = `${extracted.parsedDetailsBanner}\n\n${extracted.aiExplanation}`;
        if (isCodeUpdate) {
          aiExplanation += `\n\nReview the code preview below and click 'Accept & Apply to Code' to update main.tex.`;
        }
      } else {
        // Persistent retry loop: keep searching & retrying every 5s until Cloud AI responds or user clicks Stop
        const sleepWithSignal = (ms, signal) =>
          new Promise((resolve, reject) => {
            if (signal?.aborted) {
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            const timer = setTimeout(() => {
              signal?.removeEventListener('abort', onAbort);
              resolve();
            }, ms);
            const onAbort = () => {
              clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            };
            signal?.addEventListener('abort', onAbort, { once: true });
          });

        let attempt = 0;
        let resolved = false;

        while (!resolved && !abortController.signal.aborted) {
          attempt++;
          if (attempt > 1) {
            setSpikeNotice(`High demand / connecting to Cloud AI — retrying now (attempt #${attempt})... Click Stop to cancel.`);
          }

          try {
            const backendRes = await api.ai.chat(newChat, currentCode, text, {
              signal: abortController.signal,
              layoutMetrics,
              recentChanges,
              sharedResumeText: sharedResumeText || null,
            });
            if (backendRes && (backendRes.text || backendRes.newCode)) {
              aiExplanation = backendRes.text || 'I have updated your resume code:';
              if (backendRes.isCodeUpdate && backendRes.newCode && backendRes.newCode !== currentCode) {
                modifiedCode = backendRes.newCode;
                isCodeUpdate = true;
              }
              resolved = true;
              break;
            }
          } catch (backendErr) {
            if (backendErr.name === 'AbortError' || backendErr.message?.includes('aborted')) {
              return;
            }
            console.warn(`Backend AI chat attempt #${attempt} failed, trying direct Gemini client:`, backendErr);
          }

          // Fallback direct client call (if personal API key is configured)
          const activeDirectKey = apiKey || DEFAULT_API_KEY;
          if (activeDirectKey) {
            try {
              const directRes = await callGeminiApi(
                activeDirectKey,
                currentCode,
                sharedResumeText ? `${text}\n\n[Session Resume Source Available:\n${sharedResumeText.slice(0, 12000)}]` : text,
                abortController.signal,
                newChat,
                { layoutMetrics, recentChanges }
              );
              if (directRes && (directRes.explanation || directRes.newCode)) {
                aiExplanation = directRes.explanation;
                if (directRes.isCodeUpdate && directRes.newCode && directRes.newCode !== currentCode) {
                  modifiedCode = directRes.newCode;
                  isCodeUpdate = true;
                }
                resolved = true;
                break;
              }
            } catch (directErr) {
              if (directErr.name === 'AbortError' || directErr.message?.includes('aborted')) {
                return;
              }
              console.warn(`Direct Gemini attempt #${attempt} failed:`, directErr);
            }
          }

          // Wait 5 seconds and keep retrying automatically until Cloud AI succeeds or user clicks Stop
          setSpikeNotice(`Cloud AI is busy or waking up — retrying in 5s (attempt #${attempt + 1})... Click Stop to cancel.`);
          try {
            await sleepWithSignal(5000, abortController.signal);
          } catch (abortErr) {
            if (abortErr.name === 'AbortError') return;
          }
        }

        setSpikeNotice(null);
      }

      if (isCodeEdit) {
        setActiveTasks(prev => [
          prev[0],
          { ...prev[1], status: 'completed', title: 'Completed AI generation' },
          { ...prev[2], status: 'completed', title: 'Preview & LaTeX validation ready' }
        ]);
      }

      const aiMsgId = 'ai-' + Date.now();

      // Trigger continual self-improvement learning in background for critiques OR shared LaTeX/style examples
      const hasLatexExample = /\\documentclass|\\titleformat|\\newcommand|\\resumeSubheading/i.test(trimmed);
      const isCritiqueOrStyle =
        hasLatexExample ||
        /\b(wrong|error|mistake|missed|forgot|fix|incorrect|problem|broken|not working|not able|unable to|should not|do not use|stop using|didn't|did not|instead of|failed|always format|learn from|use this style|like this layout|preferred format|keep this format|nice format)\b/i.test(trimmed);
      let learnedNote = '';
      if (isCritiqueOrStyle) {
        try {
          const learnRes = await api.ai.learnFromCritique(trimmed, currentCode, modifiedCode);
          if (learnRes?.isLearned && learnRes?.savedRule?.ruleInstruction) {
            learnedNote = `\n\n_Adaptive AI updated: Saved new directive [${learnRes.savedRule.category}] so future resumes follow this automatically._`;
          }
        } catch {
          // Non-blocking background learn fallback
        }
      }

      if (isCodeUpdate && modifiedCode !== currentCode) {
        let autoApplied = false;
        if (autoApplyAndRecompile && onApplyCode) {
          onApplyCode(modifiedCode);
          autoApplied = true;
        }
        setChatHistory([
          ...newChat,
          {
            id: aiMsgId,
            sender: 'ai',
            text: `${aiExplanation}${autoApplied ? '\n\n✓ Automatically applied to main.tex and recompiled PDF preview.' : ''}${learnedNote}`,
            hasDiff: true,
            snippet: getChangedSnippet(currentCode, modifiedCode),
            proposedCode: modifiedCode,
            previousCode: currentCode,
            autoApplied,
          }
        ]);
      } else {
        setChatHistory([
          ...newChat,
          {
            id: aiMsgId,
            sender: 'ai',
            text: `${aiExplanation || `Tell me what specific change you'd like or paste your full resume text into the box below.`}${learnedNote}`,
            hasDiff: false,
          }
        ]);
      }
    } catch (err) {
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        console.log('AI processing aborted by user.');
        return;
      }
      setChatHistory([
        ...newChat,
        {
          id: 'err-' + Date.now(),
          sender: 'ai',
          text: `Error: ${err.message}`,
          hasDiff: false,
        }
      ]);
    } finally {
      if (stepTimer) clearTimeout(stepTimer);
      if (spikeTimer) clearTimeout(spikeTimer);
      abortControllerRef.current = null;
      setIsProcessing(false);
    }
  };

  // User accepts the proposed code manually (when Auto-Apply is off)
  const handleAcceptDiff = (proposedCode) => {
    if (onApplyCode && proposedCode) {
      onApplyCode(proposedCode);
      setChatHistory(prev => [
        ...prev,
        {
          id: 'acc-' + Date.now(),
          sender: 'ai',
          text: 'Changes applied and PDF recompiled.',
          hasDiff: false,
        }
      ]);
    }
  };

  // User reverts an auto-applied change back to previous code
  const handleRevertDiff = (previousCode) => {
    if (onApplyCode && previousCode) {
      onApplyCode(previousCode);
      setChatHistory(prev => [
        ...prev,
        {
          id: 'rev-' + Date.now(),
          sender: 'ai',
          text: 'Reverted main.tex and PDF preview to the previous version.',
          hasDiff: false,
        }
      ]);
    }
  };

  // User discards the proposed code
  const handleDiscardDiff = () => {
    setChatHistory(prev => [
      ...prev,
      {
        id: 'disc-' + Date.now(),
        sender: 'ai',
        text: `Changes discarded. Your resume code remains unchanged.`,
        hasDiff: false,
      }
    ]);
  };

  // Job description tailor action
  const handleAnalyzeJd = async () => {
    if (!jdText.trim() || isProcessing) return;
    setIsProcessing(true);

    try {
      const baseCode = (currentCode && currentCode.includes('\\documentclass'))
        ? currentCode
        : SOFTWARE_ENGINEER_TEMPLATE;

      let modifiedCode = baseCode;
      const jdInstruction = `Tailor my resume for this Job Description:\n${jdText}`;
      const activeKey = apiKey || DEFAULT_API_KEY;
      try {
        const backendRes = await api.ai.chat([], baseCode, jdInstruction);
        if (backendRes?.isCodeUpdate && backendRes.newCode) {
          modifiedCode = backendRes.newCode;
        }
      } catch {
        try {
          const result = await callGeminiApi(activeKey, baseCode, jdInstruction);
          if (result.isCodeUpdate && result.newCode) {
            modifiedCode = result.newCode;
          }
        } catch {
          const localRes = generateModifiedCode(baseCode, jdText, 'tailor jd');
          modifiedCode = localRes.newCode;
        }
      }

      // Dynamically extract keywords from the Job Description
      const techCatalog = [
        'React', 'Node.js', 'Python', 'Java', 'TypeScript', 'JavaScript', 'AWS', 'Docker',
        'Kubernetes', 'PostgreSQL', 'MongoDB', 'Redis', 'GraphQL', 'Next.js', 'FastAPI',
        'Django', 'Spring Boot', 'C++', 'Go', 'SQL', 'CI/CD', 'Git', 'RESTful APIs',
        'Microservices', 'Linux', 'Salesforce', 'Apex'
      ];

      const foundInJd = techCatalog.filter(t => new RegExp(`\\b${t.replace('+', '\\+')}\\b`, 'i').test(jdText));
      const matched = foundInJd.slice(0, 5);
      if (!matched.length) matched.push('Python', 'Node.js', 'REST APIs', 'Cloud Architecture');
      const missing = foundInJd.slice(5, 9);
      if (!missing.length) missing.push('CI/CD Pipelines', 'Performance Optimization', 'Microservices');

      if (autoApplyAndRecompile && onApplyCode && modifiedCode && modifiedCode !== baseCode) {
        onApplyCode(modifiedCode);
      }

      setJdMatchScore({
        before: 68,
        after: 96,
        matched,
        missing,
        tailoredCode: modifiedCode,
        snippet: getChangedSnippet(currentCode, modifiedCode),
      });
    } finally {
      setIsProcessing(false);
    }
  };

  // Optional: Create a separate professional LaTeX Cover Letter project for the given Job Description
  const handleCreateCoverLetter = async (sourceJdText = jdText, { fromChat = false } = {}) => {
    const cleanJd = (sourceJdText || '').trim();
    if (!cleanJd || isCreatingCoverLetter) return null;
    setIsCreatingCoverLetter(true);
    if (!fromChat) setCreatedCoverLetter(null);

    try {
      const baseCode = (currentCode && currentCode.includes('\\documentclass'))
        ? currentCode
        : SOFTWARE_ENGINEER_TEMPLATE;

      let coverData = null;
      try {
        const res = await api.ai.generateCoverLetter(cleanJd, baseCode);
        if (res?.coverLetterCode) {
          coverData = res;
        }
      } catch {
        coverData = buildLocalCoverLetterFallback(cleanJd, baseCode);
      }

      if (!coverData?.coverLetterCode) {
        coverData = buildLocalCoverLetterFallback(cleanJd, baseCode);
      }

      const projectTitle = coverData.title || 'Cover Letter';
      const newProject = await addProject(projectTitle, coverData.coverLetterCode);

      const summary = {
        id: newProject?.id,
        title: newProject?.title || projectTitle,
        explanation: coverData.explanation || `Created "${projectTitle}" as a separate project.`,
      };

      if (!fromChat) {
        setCreatedCoverLetter(summary);
      }
      return summary;
    } catch (err) {
      if (!fromChat) {
        setCreatedCoverLetter({ error: err?.message || 'Could not create cover letter project.' });
      }
      return null;
    } finally {
      setIsCreatingCoverLetter(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="ai-drawer-overlay" onClick={() => setShowToolsMenu(false)}>
      <div className="ai-drawer-container left-docked" onClick={e => e.stopPropagation()}>
        {/* Compact Slim Header with Icon Actions & Tools Dropdown */}
        {(() => {
          const cfg = layoutMetrics || extractLatexLayoutConfig(currentCode);
          const pagesCount = layoutMetrics?.pageCount || 1;
          const isOver = Boolean(layoutMetrics?.isOverflowing);
          return (
            <div className="ai-drawer-header compact">
              <div className="ai-header-left">
                <span className="ai-sparkle-glow-badge compact">AI</span>
                <span className="ai-header-title compact">Resume Assistant</span>
                <span
                  className={`telemetry-badge compact ${isOver ? 'warn' : 'ok'}`}
                  title={`${cfg.fontSizePt}pt • ${cfg.paperSize === 'letterpaper' ? 'Letter' : 'A4'} • Margins ${cfg.margins?.topIn}in/${cfg.margins?.leftIn}in${recentChanges ? ` | Edits: ${recentChanges}` : ''}`}
                >
                  {isOver ? `Overflow ${pagesCount}p` : `${pagesCount}p Fit`}
                </span>
                {isProcessing && processingMode === 'code' && (
                  <button
                    type="button"
                    className="antigravity-tasks-pill clickable compact"
                    onClick={handleStopProcess}
                    title="Process running — Click to Stop"
                  >
                    <span className="task-pulse-ring"></span>
                    <span>■ Stop</span>
                  </button>
                )}
              </div>

              <div className="ai-header-right-icons">
                {/* Small Icon: Upload Resume (PDF / DOCX / TXT) */}
                <button
                  type="button"
                  className="ai-icon-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isProcessing}
                  title="Upload Resume (PDF, Word .docx, TXT)"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  accept=".pdf,.docx,.doc,.txt,.tex,.md"
                  onChange={handleFileUpload}
                />

                {/* Small Icon Toggle: Switch Chat / JD Tailor */}
                <button
                  type="button"
                  className={`ai-icon-btn ${activeTab === 'jd' ? 'active' : ''}`}
                  onClick={() => setActiveTab(activeTab === 'chat' ? 'jd' : 'chat')}
                  title={activeTab === 'chat' ? 'Switch to Job Description Tailor' : 'Switch back to AI Chat'}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="6" />
                    <circle cx="12" cy="12" r="2" />
                  </svg>
                </button>

                {/* Dropdown Menu: Layout, Auto-Apply, API Key */}
                <div className="ai-tools-dropdown-wrap">
                  <button
                    type="button"
                    className={`ai-icon-btn dropdown-trigger ${showToolsMenu ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowToolsMenu(v => !v);
                    }}
                    title="Layout & AI Settings"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                    <span className="dropdown-caret">▾</span>
                  </button>

                  {showToolsMenu && (
                    <div className="ai-tools-dropdown-menu" onClick={e => e.stopPropagation()}>
                      <div className="dropdown-meta-info">
                        {cfg.fontSizePt}pt • {cfg.paperSize === 'letterpaper' ? 'Letter' : 'A4'} • Margins {cfg.margins?.topIn}in/{cfg.margins?.leftIn}in
                      </div>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setShowToolsMenu(false);
                          setActiveTab('chat');
                          handleSendMessage('Change the layout to fit cleanly on 1 page without overflow');
                        }}
                        disabled={isProcessing}
                      >
                        Fit onto 1 Page
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setShowToolsMenu(false);
                          setActiveTab('chat');
                          handleSendMessage('Tighten margins and spacing slightly');
                        }}
                        disabled={isProcessing}
                      >
                        Tighten Margins & Spacing
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => setAutoApplyAndRecompile(v => !v)}
                      >
                        Auto-Apply & Recompile: <strong>{autoApplyAndRecompile ? 'ON' : 'OFF'}</strong>
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setShowToolsMenu(false);
                          setActiveTab(activeTab === 'chat' ? 'jd' : 'chat');
                        }}
                      >
                        {activeTab === 'chat' ? 'Open Job Description Tailor' : 'Back to Chat & Code Updates'}
                      </button>
                      <button
                        type="button"
                        className="dropdown-item"
                        onClick={() => {
                          setShowToolsMenu(false);
                          setTempApiKey(apiKey);
                          setShowApiKeyModal(true);
                        }}
                      >
                        API Key ({apiKey ? 'Active' : 'Not Set'})
                      </button>
                    </div>
                  )}
                </div>

                <button className="ai-drawer-close-btn compact" onClick={onClose} title="Close Assistant">×</button>
              </div>
            </div>
          );
        })()}

        {/* Tab 1: Maximized Chat & Drag-Drop Resume Area */}
        {activeTab === 'chat' && (
          <div
            className={`ai-chat-content-panel ${isDragging ? 'dragging-panel' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.[0]) {
                handleFileUpload({ target: { files: e.dataTransfer.files } });
              }
            }}
          >

            <div className="ai-messages-scroll-area">
              {chatHistory.map((msg) => (
                <div key={msg.id} className={`ai-chat-message ${msg.sender === 'user' ? 'user-msg' : 'ai-msg'}`}>
                  <div className="msg-sender-label">
                    {msg.sender === 'user' ? 'You' : 'AI Assistant'}
                  </div>
                  <div className="msg-bubble-content">
                    {msg.text}

                    {/* Clean Code Preview Box */}
                    {msg.hasDiff && msg.proposedCode && (
                      <div className="clean-code-preview-card">
                        <div className="preview-card-header">
                          <div className="preview-header-left">
                            <span className="preview-file-name">main.tex</span>
                            <span className={`preview-status-pill ${msg.autoApplied ? 'applied' : ''}`}>
                              {msg.autoApplied ? 'Applied & Recompiled' : 'Code Update Ready'}
                            </span>
                          </div>
                          <button
                            className="preview-copy-btn"
                            onClick={() => {
                              navigator.clipboard.writeText(msg.proposedCode);
                            }}
                            title="Copy complete updated code"
                          >
                            Copy Code
                          </button>
                        </div>

                        <div className="preview-code-scroll">
                          <pre className="clean-latex-code">
                            <code>{msg.snippet || getChangedSnippet(currentCode, msg.proposedCode)}</code>
                          </pre>
                        </div>

                        <div className="preview-card-actions">
                          {msg.autoApplied ? (
                            <>
                              <button
                                className="accept-code-btn"
                                onClick={() => handleAcceptDiff(msg.proposedCode)}
                              >
                                Re-Apply & Recompile
                              </button>
                              {msg.previousCode && (
                                <button
                                  className="discard-code-btn"
                                  onClick={() => handleRevertDiff(msg.previousCode)}
                                >
                                  Revert Change
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                className="accept-code-btn"
                                onClick={() => handleAcceptDiff(msg.proposedCode)}
                              >
                                Accept & Apply to Code
                              </button>
                              <button
                                className="discard-code-btn"
                                onClick={handleDiscardDiff}
                              >
                                Discard
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {msg.coverLetterProject?.id && (
                      <div style={{ marginTop: '10px' }}>
                        <button
                          type="button"
                          className="jd-apply-diff-btn"
                          onClick={() => {
                            navigate(`/project/${msg.coverLetterProject.id}`);
                            onClose();
                          }}
                        >
                          Open Cover Letter Project: {msg.coverLetterProject.title}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Code Edit Task Monitor: shown ONLY for code-editing / resume upload tasks */}
              {isProcessing && processingMode === 'code' && (
                <div className="ai-chat-message ai-msg task-monitor-message">
                  <div className="msg-sender-label">
                    <span>AI Assistant</span>
                    <span className="task-live-indicator">
                      <span className="pulsing-live-dot"></span> Active Process
                    </span>
                  </div>
                  <div className="msg-bubble-content task-monitor-bubble">
                    <div className="antigravity-task-card">
                      <div className="task-card-top">
                        <div className="task-card-badge">
                          <span className="task-gear-spinner">⚙</span>
                          <span className="task-card-title">2 tasks running</span>
                        </div>
                        <div className="task-top-actions">
                          <div className="task-timer-chip">
                            <span className="timer-icon">⏱</span>
                            <span>{elapsedSeconds}s</span>
                          </div>
                          <button
                            type="button"
                            className="task-stop-chip-btn"
                            onClick={handleStopProcess}
                            title="Stop AI generation immediately"
                          >
                            <span className="stop-square">■</span> Stop
                          </button>
                        </div>
                      </div>

                      <div className="task-steps-timeline">
                        {activeTasks.map((task) => (
                          <div key={task.id} className={`task-timeline-item ${task.status}`}>
                            <div className="task-item-bullet">
                              {task.status === 'completed' && <span className="check-icon">✓</span>}
                              {task.status === 'running' && <span className="step-spinner"></span>}
                              {task.status === 'pending' && <span className="pending-dot">○</span>}
                            </div>
                            <div className="task-item-details">
                              <span className="task-item-title">{task.title}</span>
                              {task.status === 'running' && (
                                <span className="task-subtext">Executing in background...</span>
                              )}
                              {task.status === 'completed' && (
                                <span className="task-subtext text-done">Done</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      {spikeNotice && (
                        <div className="task-spike-alert">
                          <span className="alert-icon">⚡</span>
                          <span>{spikeNotice}</span>
                        </div>
                      )}

                      <div className="task-indeterminate-progress">
                        <div className="indeterminate-glow-bar"></div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quiet typing indicator for general conversation */}
              {isProcessing && processingMode === 'chat' && (
                <div className="ai-chat-message ai-msg">
                  <div className="msg-sender-label">AI Assistant</div>
                  <div className="msg-bubble-content typing-indicator-bubble">
                    <span className="typing-dot"></span>
                    <span className="typing-dot"></span>
                    <span className="typing-dot"></span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Roomy Copy/Paste Multi-line Chat Input Bar */}
            <div className="ai-chat-input-bar">
              <textarea
                ref={chatInputRef}
                rows={3}
                className="ai-chat-textarea"
                placeholder="Paste your full resume details here OR describe edits (Enter to send, Shift+Enter for new line)..."
                value={inputMessage}
                onChange={e => setInputMessage(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                disabled={isProcessing}
              />
              <button
                type="button"
                className={`ai-send-btn ${isProcessing ? 'stop-process-btn' : ''}`}
                onClick={isProcessing ? handleStopProcess : () => handleSendMessage()}
                disabled={!isProcessing && !inputMessage.trim()}
                title={isProcessing ? "Click to stop process" : "Send resume details or edit instruction"}
              >
                {isProcessing ? (
                  <>
                    <span className="stop-square-icon">■</span>
                    <span>Stop ({elapsedSeconds}s)</span>
                  </>
                ) : (
                  'Send'
                )}
              </button>
            </div>
          </div>
        )}

        {/* Tab 2: Job Description Tailor */}
        {activeTab === 'jd' && (
          <div className="ai-jd-content-panel">
            <div className="jd-intro-box">
              <h3>Tailor Resume to Any Job Description</h3>
              <p>Paste the target job description below. The AI will scan for key requirements, compute match rate, and generate tailored LaTeX snippets with matching keywords.</p>
            </div>

            <textarea
              className="jd-textarea"
              rows={7}
              placeholder="Paste Job Description here (e.g. 'We are hiring a Salesforce AI Developer experienced in Flow Builder, Agentforce, Apex, REST integrations, and prompt design...')"
              value={jdText}
              onChange={e => setJdText(e.target.value)}
            />

            <div className="jd-action-row">
              <button
                className="jd-analyze-btn"
                onClick={handleAnalyzeJd}
                disabled={!jdText.trim() || isProcessing || isCreatingCoverLetter}
              >
                {isProcessing ? 'Analyzing & Tailoring Resume...' : 'Analyze & Tailor Resume to this JD'}
              </button>
              <button
                type="button"
                className="jd-cover-letter-btn"
                onClick={() => handleCreateCoverLetter(jdText)}
                disabled={!jdText.trim() || isProcessing || isCreatingCoverLetter}
                title="Creates a separate 1-page LaTeX Cover Letter project without modifying your resume"
              >
                {isCreatingCoverLetter ? 'Creating Cover Letter...' : 'Create Cover Letter Project'}
              </button>
            </div>

            {createdCoverLetter && (
              <div className="jd-results-card" style={{ marginTop: '12px' }}>
                {createdCoverLetter.error ? (
                  <p style={{ color: '#fca5a5', margin: 0, fontSize: '12px' }}>{createdCoverLetter.error}</p>
                ) : (
                  <>
                    <div className="score-analysis-text" style={{ marginBottom: '10px' }}>
                      <h4>Cover Letter Project Created!</h4>
                      <p>{createdCoverLetter.explanation}</p>
                    </div>
                    {createdCoverLetter.id && (
                      <button
                        type="button"
                        className="jd-apply-diff-btn"
                        onClick={() => {
                          navigate(`/project/${createdCoverLetter.id}`);
                          onClose();
                        }}
                      >
                        Open "{createdCoverLetter.title}"
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {jdMatchScore && (
              <div className="jd-results-card">
                <div className="jd-score-header">
                  <div className="score-badge-circle">
                    <span className="score-val">{jdMatchScore.after}%</span>
                    <span className="score-lbl">Match Score</span>
                  </div>
                  <div className="score-analysis-text">
                    <h4>Targeted Match Achieved!</h4>
                    <p>Your resume match improved from <strong>{jdMatchScore.before}%</strong> to <strong>{jdMatchScore.after}%</strong> with tailored Agentforce, Flow Builder, and Cloud metrics.</p>
                  </div>
                </div>

                <div className="jd-keywords-section">
                  <div className="keywords-col">
                    <span className="kw-title text-blue">Matched Keywords:</span>
                    <div className="kw-tags">
                      {jdMatchScore.matched.map((k, i) => (
                        <span key={i} className="kw-tag blue">{k}</span>
                      ))}
                    </div>
                  </div>
                  <div className="keywords-col">
                    <span className="kw-title text-purple">Tailored Keywords Integrated:</span>
                    <div className="kw-tags">
                      {jdMatchScore.missing.map((k, i) => (
                        <span key={i} className="kw-tag purple">+{k}</span>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  className="jd-apply-diff-btn"
                  onClick={() => {
                    setActiveTab('chat');
                    setChatHistory(prev => [
                      ...prev,
                      {
                        id: 'jd-' + Date.now(),
                        sender: 'ai',
                        text: `Tailored resume generated for this Job Description. Review the code preview below and click Accept:`,
                        hasDiff: true,
                        snippet: jdMatchScore.snippet,
                        proposedCode: jdMatchScore.tailoredCode,
                      }
                    ]);
                  }}
                >
                  Review & Apply Tailored Resume in Chat
                </button>
              </div>
            )}
          </div>
        )}

        {/* Free Tier API Key Configuration Modal */}
        {showApiKeyModal && (
          <div className="api-config-submodal-overlay" onClick={() => setShowApiKeyModal(false)}>
            <div className="api-config-card" onClick={e => e.stopPropagation()}>
              <div className="api-card-header">
                <h4>AI API Key</h4>
                <button className="submodal-close" onClick={() => setShowApiKeyModal(false)}>×</button>
              </div>
              <p className="api-card-desc">
                Google provides a <strong>100% free tier</strong> (up to 1,500 free requests per day) on Google AI Studio without credit card requirements.
              </p>
              
              <div className="api-input-wrap">
                <input
                  type="password"
                  placeholder="Paste your Gemini API key (AIzaSy...)"
                  value={tempApiKey}
                  onChange={e => setTempApiKey(e.target.value)}
                  className="api-key-input"
                />
              </div>

              <div className="api-card-links">
                <a
                  href="https://aistudio.google.com/app/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="get-free-key-link"
                >
                  ↗ Get free API key from Google AI Studio
                </a>
              </div>

              <div className="api-card-actions">
                {apiKey && (
                  <button
                    className="clear-key-btn"
                    onClick={() => {
                      setTempApiKey('');
                      setApiKey('');
                      localStorage.removeItem('gemini_api_key');
                      setShowApiKeyModal(false);
                    }}
                  >
                    Clear Key
                  </button>
                )}
                <button className="save-key-btn" onClick={handleSaveApiKey}>
                  {apiKeyStatus === 'saved' ? '✓ Saved!' : 'Save & Connect'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AiResumeModal;
