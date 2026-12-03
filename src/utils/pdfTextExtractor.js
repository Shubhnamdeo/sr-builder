import * as pdfjsLib from 'pdfjs-dist';
import mammoth from 'mammoth';

// Set up worker source for Vite / modern browser environments
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {
  // Fallback to CDN if worker resolution fails
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.5.136/pdf.worker.min.mjs';
}

/**
 * Extracts plain text content from an uploaded File (PDF or TXT/LaTeX)
 * @param {File} file
 * @returns {Promise<string>}
 */
export async function extractTextFromFile(file) {
  if (!file) throw new Error('No file provided');

  const fileType = file.type || '';
  const fileName = file.name ? file.name.toLowerCase() : '';

  // Text, LaTeX, or Markdown file
  if (
    fileType.startsWith('text/') ||
    fileName.endsWith('.txt') ||
    fileName.endsWith('.tex') ||
    fileName.endsWith('.md')
  ) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result || '');
      reader.onerror = () => reject(new Error('Failed to read text file.'));
      reader.readAsText(file);
    });
  }

  // PDF file
  if (fileType === 'application/pdf' || fileName.endsWith('.pdf')) {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdfDoc = await loadingTask.promise;

    let fullText = '';
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      
      let lastY = null;
      let pageText = '';
      
      for (const item of textContent.items) {
        if (!item.str) continue;
        
        // Add newline if vertical position jumps significantly
        if (lastY !== null && Math.abs(item.transform[5] - lastY) > 6) {
          pageText += '\n';
        } else if (pageText.length > 0 && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
          pageText += ' ';
        }
        
        pageText += item.str;
        lastY = item.transform[5];
      }

      fullText += pageText + '\n\n';
    }

    const trimmed = fullText.trim();
    if (!trimmed || trimmed.length < 30) {
      throw new Error(
        'Could not extract text from this PDF. It may be a scanned document or image. Please upload a PDF with selectable text or a .txt file.'
      );
    }

    return trimmed;
  }

  // Word Document (.docx, .doc)
  if (
    fileName.endsWith('.docx') ||
    fileName.endsWith('.doc') ||
    fileType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    fileType === 'application/msword'
  ) {
    const arrayBuffer = await file.arrayBuffer();

    // Standard .docx parsing with mammoth
    try {
      const result = await mammoth.extractRawText({ arrayBuffer });
      const text = (result?.value || '').trim();
      if (text && text.length >= 20) {
        return text;
      }
    } catch (docxErr) {
      console.warn('Mammoth docx parsing warning:', docxErr);
    }

    // Binary / Legacy .doc fallback: scan for printable string blocks
    try {
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const raw = decoder.decode(arrayBuffer);
      const matches = raw.match(/[\x20-\x7E\r\n]{4,}/g);
      if (matches) {
        const text = matches
          .filter(s => !/^(?:Microsoft|Word|Document|Normal|Title|Header|Footer|Font|Times|Calibri)/i.test(s))
          .join('\n')
          .trim();
        if (text && text.length >= 40) {
          return text;
        }
      }
    } catch {
      // ignore
    }

    throw new Error(
      'Could not extract text from this Word document. Please ensure it is a valid .docx file or save it as a .pdf.'
    );
  }

  throw new Error('Unsupported file type. Please upload a .pdf, .docx, .doc, or .txt file.');
}

/**
 * Quick heuristic parser to extract basic contact details from resume text
 * @param {string} text
 * @returns {object}
 */
export function extractQuickProfileFromText(text) {
  if (!text) return null;
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return null;

  // Name is typically on line 0, 1, or 2
  let name = '';
  for (let i = 0; i < Math.min(4, lines.length); i++) {
    const line = lines[i];
    if (
      !line.includes('@') &&
      !line.toLowerCase().includes('http') &&
      !line.toLowerCase().includes('linkedin') &&
      !line.toLowerCase().includes('github') &&
      !line.match(/\d{3}[-.\s]?\d{3}/) &&
      line.length >= 2 &&
      line.length <= 40 &&
      /^[A-Za-z\s.-]+$/.test(line)
    ) {
      name = line;
      break;
    }
  }

  // Address / Location
  let address = '';
  const searchLines = lines.slice(0, 10);
  for (const line of searchLines) {
    const labelMatch = line.match(/(?:location|address|residence|residing in|city)\s*[:|-]\s*([^\n|•,]+(?:,[^\n|•]+)?)/i);
    if (labelMatch) {
      address = labelMatch[1].trim();
      break;
    }
  }

  if (!address) {
    for (const line of searchLines) {
      if (line.includes('@') || line.toLowerCase().includes('http') || line.toLowerCase().includes('linkedin') || line.toLowerCase().includes('github')) {
        const parts = line.split(/[|•·\/\t]/).map(p => p.trim());
        for (const part of parts) {
          if (!part.includes('@') && !part.toLowerCase().includes('http') && !part.match(/^\+?\d[\d\s().-]{7,}\d$/)) {
            if (/^[A-Za-z\s.-]+,\s*[A-Za-z\s.-]+(?:\s*\d{5,6})?$/.test(part) && part.length < 50 && part.length > 3) {
              address = part;
              break;
            }
          }
        }
        if (address) break;
        continue;
      }

      if (/^[A-Za-z\s.-]+,\s*[A-Za-z\s.-]+(?:\s*\d{5,6})?$/.test(line) && line.length < 50 && line.length > 4) {
        address = line;
        break;
      }
    }
  }

  // Email
  const emailMatch = text.match(/[\w.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/);
  const email = emailMatch ? emailMatch[0] : '';

  // Phone
  const phoneMatch = text.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  const phone = phoneMatch ? phoneMatch[0] : '';

  // LinkedIn
  const linkedinMatch = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([a-zA-Z0-9_-]+)/i);
  const linkedin = linkedinMatch ? linkedinMatch[1] : '';

  // GitHub
  const githubMatch = text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([a-zA-Z0-9_-]+)/i);
  const github = githubMatch ? githubMatch[1] : '';

  return { name, address, email, phone, linkedin, github, rawText: text };
}

/**
 * Escapes LaTeX reserved characters safely without double-escaping
 */
export function escapeLatexText(str = '') {
  if (!str) return '';
  return String(str)
    .replace(/(?<!\\)&/g, '\\&')
    .replace(/(?<!\\)%/g, '\\%')
    .replace(/(?<!\\)\$/g, '\\$')
    .replace(/(?<!\\)_/g, '\\_')
    .replace(/(?<!\\)#/g, '\\#');
}

/**
 * Detects whether user chat text is a raw resume / profile paste rather than a short chat command
 */
export function looksLikeResumeDump(text = '') {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (trimmed.length < 100) return false;

  const hasEmail = /[\w.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+/.test(trimmed);
  const hasPhone = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/.test(trimmed);
  const sectionHits = (
    trimmed.match(/\b(experience|education|skills|technical skills|projects|summary|profile|objective|certifications|work history|employment|cgpa|gpa|b\.?tech|bachelor|master)\b/gi) || []
  ).length;
  const lineCount = trimmed.split(/\r?\n/).filter(l => l.trim().length > 0).length;

  return (sectionHits >= 2 && (trimmed.length > 140 || lineCount >= 4)) ||
    ((hasEmail || hasPhone) && (sectionHits >= 1 || trimmed.length > 180)) ||
    (lineCount >= 6 && trimmed.length > 220);
}

/**
 * Splits raw pasted/uploaded resume text into named sections
 */
function splitResumeSections(text = '') {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const sections = { header: [], summary: [], skills: [], experience: [], education: [], projects: [], certifications: [] };
  let current = 'header';

  const headingMatchers = [
    { key: 'summary', regex: /^(?:professional\s+summary|executive\s+summary|summary|profile|about\s+me|career\s+objective|objective)[:\s]*$/i },
    { key: 'skills', regex: /^(?:technical\s+skills|core\s+skills|skills|competencies|technologies|tech\s+stack)[:\s]*$/i },
    { key: 'experience', regex: /^(?:work\s+experience|professional\s+experience|experience|employment\s+history|career\s+history|internships?)[:\s]*$/i },
    { key: 'projects', regex: /^(?:key\s+projects|academic\s+projects|personal\s+projects|projects)[:\s]*$/i },
    { key: 'education', regex: /^(?:education|academic\s+background|qualifications|degrees?)[:\s]*$/i },
    { key: 'certifications', regex: /^(?:certifications?|licenses?|achievements|awards|superbadges)[:\s]*$/i },
  ];

  for (const line of lines) {
    const cleanHeading = line.replace(/[•\-_*#:|]/g, ' ').replace(/\s+/g, ' ').trim();
    const matchedHeading = headingMatchers.find(h => h.regex.test(cleanHeading) || h.regex.test(line));
    if (matchedHeading && line.length < 45) {
      current = matchedHeading.key;
      continue;
    }
    sections[current].push(line);
  }

  return sections;
}

/**
 * Local offline fallback to populate template with extracted resume details
 * @param {string} currentCode
 * @param {string} resumeText
 * @returns {{ isCodeUpdate: boolean, newCode: string, explanation: string, profile: object }}
 */
export function parseResumeLocally(currentCode, resumeText) {
  if (!currentCode || !resumeText) {
    return { isCodeUpdate: false, newCode: currentCode, explanation: 'Unable to parse resume details.', profile: null };
  }

  const profile = extractQuickProfileFromText(resumeText);
  const sections = splitResumeSections(resumeText);
  let updatedCode = currentCode;
  const updatedSections = [];

  // Update Name
  if (profile.name) {
    const headerNameMatch = updatedCode.match(/(\\begin\{center\}[\s\S]*?\\textbf\s*\{\s*(?:\\(?:Large|Huge|huge|LARGE)\s*)?(?:\\scshape\s*)?\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i) ||
                            updatedCode.match(/(\\textbf\s*\{\s*\\(?:Large|Huge|huge|LARGE)\s*\\scshape\s*\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i) ||
                            updatedCode.match(/(\\textbf\s*\{\s*\\scshape\s*\\(?:Large|Huge|huge|LARGE)\s*\{?)([A-Z][a-zA-Z\s.-]+?)(\}?\}\s*\\\\)/i);
    if (headerNameMatch) {
      updatedCode = updatedCode.replace(headerNameMatch[0], `${headerNameMatch[1]}${escapeLatexText(profile.name)}${headerNameMatch[3]}`);
      updatedSections.push('Header Name');
    }
  }

  // Update Address / Location (Sanitize placeholder address)
  if (profile.address) {
    if (updatedCode.includes('San Francisco, CA')) {
      updatedCode = updatedCode.replace('San Francisco, CA', escapeLatexText(profile.address));
      updatedSections.push('Address');
    } else {
      const addrMatch = updatedCode.match(/(\\begin\{center\}[\s\S]*?\\textbf\{[^\}]+\}\s*\\\\\s*(?:\\vspace\{[^}]*\}\s*)?)([A-Za-z\s.-]+,\s*[A-Za-z\s.-]+)(\s*\$\|\$)/i);
      if (addrMatch) {
        updatedCode = updatedCode.replace(addrMatch[0], `${addrMatch[1]}${escapeLatexText(profile.address)}${addrMatch[3]}`);
        updatedSections.push('Address');
      }
    }
  } else {
    updatedCode = updatedCode.replace(/San Francisco, CA\s*\$\|\$\s*/i, '');
  }

  // Update Email
  if (profile.email) {
    updatedCode = updatedCode.replace(
      /\\href\{mailto:[^}]+\}\{\\underline\{[^}]+\}\}/g,
      `\\href{mailto:${profile.email}}{\\underline{${escapeLatexText(profile.email)}}}`
    );
    updatedSections.push('Email');
  }

  // Update Phone
  if (profile.phone) {
    updatedCode = updatedCode.replace(/\\small\s*(\+?\d[\d\s().-]{7,}\d)/g, `\\small ${escapeLatexText(profile.phone)}`);
    updatedCode = updatedCode.replace(/\+1\s*\(555\)\s*019-2834/g, escapeLatexText(profile.phone));
    updatedSections.push('Phone');
  }

  // Update LinkedIn & GitHub
  if (profile.linkedin) {
    updatedCode = updatedCode.replace(
      /\\href\{https:\/\/linkedin\.com\/in\/[^}]+\}\{\\underline\{linkedin\.com\/in\/[^}]+\}\}/g,
      `\\href{https://linkedin.com/in/${profile.linkedin}}{\\underline{linkedin.com/in/${escapeLatexText(profile.linkedin)}}}`
    );
    updatedSections.push('LinkedIn');
  }

  if (profile.github) {
    updatedCode = updatedCode.replace(
      /\\href\{https:\/\/github\.com\/[^}]+\}\{\\underline\{github\.com\/[^}]+\}\}/g,
      `\\href{https://github.com/${profile.github}}{\\underline{github.com/${escapeLatexText(profile.github)}}}`
    );
    updatedSections.push('GitHub');
  }

  // Update Professional Summary if found in pasted text
  if (sections.summary.length > 0) {
    const cleanSummary = escapeLatexText(sections.summary.join(' '));
    const sumSectionMatch = updatedCode.match(/(\\section\*?\{(?:Professional\s+)?Summary\}[\s\S]*?\n)([\s\S]*?)(\n\s*(?:\\vspace|\\section|\\end\{document\}))/i);
    if (sumSectionMatch) {
      updatedCode = updatedCode.replace(sumSectionMatch[0], `${sumSectionMatch[1]}${cleanSummary}${sumSectionMatch[3]}`);
      updatedSections.push('Summary');
    }
  }

  // Update Technical Skills if found (supports both Jake's template and standard itemize)
  if (sections.skills.length > 0 && /\\section\*?\{[^}]*Skills[^}]*\}/i.test(updatedCode)) {
    const cleanedSkills = sections.skills
      .map(line => line.replace(/^[•\-*▪]\s*/, '').trim())
      .filter(Boolean);

    const skillsBlockMatch = updatedCode.match(/(\\section\*?\{[^}]*Skills[^}]*\}[\s\S]*?\\small\{\\item\{)([\s\S]*?)(\}\}\s*\\end\{itemize\})/i);
    if (skillsBlockMatch && cleanedSkills.length > 0) {
      const jakeLines = cleanedSkills.map(line => {
        const colonIdx = line.indexOf(':');
        if (colonIdx > 1 && colonIdx < 36) {
          const cat = escapeLatexText(line.slice(0, colonIdx).trim());
          const vals = escapeLatexText(line.slice(colonIdx + 1).trim());
          return `     \\textbf{${cat}}{: ${vals}} \\\\`;
        }
        return `     \\textbf{Skills}{: ${escapeLatexText(line)}} \\\\`;
      });
      jakeLines[jakeLines.length - 1] = jakeLines[jakeLines.length - 1].replace(/\s*\\\\$/, '');
      updatedCode = updatedCode.replace(skillsBlockMatch[0], `${skillsBlockMatch[1]}\n${jakeLines.join('\n')}\n    ${skillsBlockMatch[3]}`);
      updatedSections.push('Technical Skills');
    } else {
      const stdSkillsMatch = updatedCode.match(/(\\section\*?\{[^}]*Skills[^}]*\}[\s\S]*?\\begin\{itemize\}(?:\[[^\]]*\])?\n)([\s\S]*?)(\n\s*\\end\{itemize\})/i);
      if (stdSkillsMatch && cleanedSkills.length > 0) {
        const stdLines = cleanedSkills.map(line => {
          const colonIdx = line.indexOf(':');
          if (colonIdx > 1 && colonIdx < 36) {
            return `    \\item \\textbf{${escapeLatexText(line.slice(0, colonIdx).trim())}:} ${escapeLatexText(line.slice(colonIdx + 1).trim())}`;
          }
          return `    \\item ${escapeLatexText(line)}`;
        });
        updatedCode = updatedCode.replace(stdSkillsMatch[0], `${stdSkillsMatch[1]}${stdLines.join('\n')}${stdSkillsMatch[3]}`);
        updatedSections.push('Technical Skills');
      }
    }
  }

  // Update Experience entries if Experience lines exist
  if (sections.experience.length > 0 && /\\section\*?\{[^}]*Experience[^}]*\}/i.test(updatedCode)) {
    const dateRegex = /(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|(?:19|20)\d{2})\s*(?:[-–—]+|to)\s*(?:Present|Current|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|(?:19|20)\d{2})/i;
    const expEntries = [];
    let activeEntry = null;

    for (const rawLine of sections.experience) {
      const isBullet = /^[•\-*▪]\s+/.test(rawLine);
      const cleanLine = rawLine.replace(/^[•\-*▪]\s+/, '').trim();
      const dateHit = cleanLine.match(dateRegex);

      if (!isBullet && (dateHit || (!activeEntry && cleanLine.length < 95))) {
        if (activeEntry) expEntries.push(activeEntry);
        const dateStr = dateHit ? dateHit[0] : '';
        const titlePart = dateHit ? cleanLine.replace(dateRegex, '').replace(/[|,–—-]+$/, '').trim() : cleanLine;
        const parts = titlePart.split(/\s*(?:\||@|—|\s+-\s+|\s+at\s+|,)\s*/i).map(p => p.trim()).filter(Boolean);
        activeEntry = {
          company: parts[1] || parts[0] || 'Experience',
          role: parts[0] || 'Role',
          dates: dateStr || 'Dates not specified',
          bullets: [],
        };
      } else if (activeEntry) {
        activeEntry.bullets.push(cleanLine);
      } else {
        activeEntry = { company: 'Experience', role: 'Professional Experience', dates: '', bullets: [cleanLine] };
      }
    }
    if (activeEntry) expEntries.push(activeEntry);

    if (expEntries.length > 0) {
      const hasResumeSubheading = updatedCode.includes('\\resumeSubheading');
      const formattedEntries = expEntries.map(e => {
        const bulletsLatex = (e.bullets.length ? e.bullets : ['Key responsibilities and accomplishments imported from resume.'])
          .map(b => hasResumeSubheading ? `        \\resumeItem{${escapeLatexText(b)}}` : `    \\item ${escapeLatexText(b)}`)
          .join('\n');
        if (hasResumeSubheading) {
          return `    \\resumeSubheading\n      {${escapeLatexText(e.company)}}{}\n      {${escapeLatexText(e.role)}}{${escapeLatexText(e.dates)}}\n      \\resumeItemListStart\n${bulletsLatex}\n      \\resumeItemListEnd`;
        }
        return `\\textbf{${escapeLatexText(e.role)}} \\hfill \\textbf{${escapeLatexText(e.dates)}} \\\\\n\\textit{${escapeLatexText(e.company)}}\n\\begin{itemize}\n${bulletsLatex}\n\\end{itemize}`;
      }).join('\n\n\\vspace{2pt}\n');

      const expBlockMatch = updatedCode.match(/(\\section\*?\{[^}]*Experience[^}]*\}[\s\S]*?\\resumeSubHeadingListStart\n)([\s\S]*?)(\n\s*\\resumeSubHeadingListEnd)/i);
      if (expBlockMatch && hasResumeSubheading) {
        updatedCode = updatedCode.replace(expBlockMatch[0], `${expBlockMatch[1]}${formattedEntries}${expBlockMatch[3]}`);
        updatedSections.push(`Experience (${expEntries.length})`);
      } else {
        const stdExpMatch = updatedCode.match(/(\\section\*?\{[^}]*Experience[^}]*\}\n)([\s\S]*?)(\n\s*(?:%[^\n]*\n)?\\section\*?\{|\n\s*\\end\{document\})/i);
        if (stdExpMatch && !hasResumeSubheading) {
          updatedCode = updatedCode.replace(stdExpMatch[0], `${stdExpMatch[1]}\n${formattedEntries}\n${stdExpMatch[3]}`);
          updatedSections.push(`Experience (${expEntries.length})`);
        }
      }
    }
  }

  // Update Projects if Projects lines exist
  if (sections.projects.length > 0 && /\\section\*?\{[^}]*Projects[^}]*\}/i.test(updatedCode)) {
    const projEntries = [];
    let activeProj = null;
    for (const rawLine of sections.projects) {
      const isBullet = /^[•\-*▪]\s+/.test(rawLine);
      const cleanLine = rawLine.replace(/^[•\-*▪]\s+/, '').trim();
      if (!isBullet && cleanLine.length < 100) {
        if (activeProj) projEntries.push(activeProj);
        const parts = cleanLine.split(/\s*\|\s*/);
        activeProj = { title: parts[0] || cleanLine, stack: parts.slice(1).join(', '), bullets: [] };
      } else if (activeProj) {
        activeProj.bullets.push(cleanLine);
      } else {
        activeProj = { title: 'Key Project', stack: '', bullets: [cleanLine] };
      }
    }
    if (activeProj) projEntries.push(activeProj);

    if (projEntries.length > 0) {
      const hasProjHeading = updatedCode.includes('\\resumeProjectHeading');
      if (hasProjHeading) {
        const projBlockMatch = updatedCode.match(/(\\section\*?\{[^}]*Projects[^}]*\}[\s\S]*?\\resumeSubHeadingListStart\n)([\s\S]*?)(\n\s*\\resumeSubHeadingListEnd)/i);
        if (projBlockMatch) {
          const projLatex = projEntries.map(p => {
            const b = (p.bullets.length ? p.bullets : ['Engineered end-to-end solution from resume.'])
              .map(x => `        \\resumeItem{${escapeLatexText(x)}}`)
              .join('\n');
            return `    \\resumeProjectHeading\n      {\\textbf{${escapeLatexText(p.title)}}${p.stack ? ` $|$ \\emph{${escapeLatexText(p.stack)}}` : ''}}{}\n      \\resumeItemListStart\n${b}\n      \\resumeItemListEnd`;
          }).join('\n');
          updatedCode = updatedCode.replace(projBlockMatch[0], `${projBlockMatch[1]}${projLatex}${projBlockMatch[3]}`);
          updatedSections.push(`Projects (${projEntries.length})`);
        }
      } else {
        const stdProjMatch = updatedCode.match(/(\\section\*?\{[^}]*Projects[^}]*\}\n)([\s\S]*?)(\n\s*(?:%[^\n]*\n)?\\section\*?\{|\n\s*\\end\{document\})/i);
        if (stdProjMatch) {
          const projLatex = projEntries.map(p => {
            const b = (p.bullets.length ? p.bullets : ['Implemented key project deliverables.'])
              .map(x => `    \\item ${escapeLatexText(x)}`)
              .join('\n');
            return `\\textbf{${escapeLatexText(p.title)}}${p.stack ? ` \\ $|$ \\ \\textit{${escapeLatexText(p.stack)}}` : ''}\n\\begin{itemize}\n${b}\n\\end{itemize}`;
          }).join('\n\n\\vspace{2pt}\n');
          updatedCode = updatedCode.replace(stdProjMatch[0], `${stdProjMatch[1]}\n${projLatex}\n${stdProjMatch[3]}`);
          updatedSections.push(`Projects (${projEntries.length})`);
        }
      }
    }
  }

  // Update Certifications if present in target template
  if (sections.certifications.length > 0 && /\\section\*?\{[^}]*Certifications?[^}]*\}/i.test(updatedCode)) {
    const certMatch = updatedCode.match(/(\\section\*?\{[^}]*Certifications?[^}]*\}[\s\S]*?\\begin\{itemize\}(?:\[[^\]]*\])?\n)([\s\S]*?)(\n\s*\\end\{itemize\})/i);
    if (certMatch) {
      const certLines = sections.certifications
        .map(line => line.replace(/^[•\-*▪]\s*/, '').trim())
        .filter(Boolean)
        .map(line => `    \\item ${escapeLatexText(line)}`);
      if (certLines.length > 0) {
        updatedCode = updatedCode.replace(certMatch[0], `${certMatch[1]}${certLines.join('\n')}${certMatch[3]}`);
        updatedSections.push('Certifications');
      }
    }
  }

  // Update Education if Education lines exist
  if (sections.education.length > 0 && /\\section\*?\{Education\}/i.test(updatedCode)) {
    const eduText = sections.education.join(' | ');
    const dateMatch = eduText.match(/(?:19|20)\d{2}\s*(?:[-–—]+\s*(?:Present|(?:19|20)\d{2}))?/);
    const line1 = escapeLatexText(sections.education[0] || 'University');
    const line2 = escapeLatexText(sections.education.slice(1).join(' — ') || 'Degree');

    if (updatedCode.includes('\\resumeSubheading')) {
      const eduBlockMatch = updatedCode.match(/(\\section\*?\{Education\}[\s\S]*?\\resumeSubHeadingListStart\n)([\s\S]*?)(\n\s*\\resumeSubHeadingListEnd)/i);
      if (eduBlockMatch) {
        const eduEntry = `    \\resumeSubheading\n      {${line1}}{${escapeLatexText(dateMatch ? dateMatch[0] : '')}}\n      {${line2}}{}`;
        updatedCode = updatedCode.replace(eduBlockMatch[0], `${eduBlockMatch[1]}${eduEntry}${eduBlockMatch[3]}`);
        updatedSections.push('Education');
      }
    } else {
      const stdEduMatch = updatedCode.match(/(\\section\*?\{Education\}\n)([\s\S]*?)(\n\s*\\end\{document\})/i);
      if (stdEduMatch) {
        const eduEntry = `\\textbf{${line1}} \\hfill \\textbf{${escapeLatexText(dateMatch ? dateMatch[0] : '')}} \\\\\n${line2}`;
        updatedCode = updatedCode.replace(stdEduMatch[0], `${stdEduMatch[1]}${eduEntry}${stdEduMatch[3]}`);
        updatedSections.push('Education');
      }
    }
  }

  const isCodeUpdate = updatedCode !== currentCode;
  const explanation = isCodeUpdate
    ? `Extracted complete details (${updatedSections.join(', ')}):\n• Name: ${profile.name || 'Not detected'}\n• Address / Location: ${profile.address || 'None specified'}\n• Phone: ${profile.phone || 'None specified'}\n• Email: ${profile.email || 'None specified'}`
    : 'Could not extract structured resume fields automatically. Please ensure Cloud AI is configured or paste clear Name, Email, Experience, Skills, and Education headings.';

  return { isCodeUpdate, newCode: updatedCode, explanation, profile };
}

