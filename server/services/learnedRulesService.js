import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import LearnedRule from '../models/LearnedRule.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const JSON_FILE_PATH = path.join(DATA_DIR, 'learned_rules.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const SEED_RULES = [
  {
    _id: 'seed-rule-001',
    category: 'PARSING_EXTRACTION',
    userFeedback: 'The address was missed from my 2-page resume',
    problemIdentified: 'Address split across multiple lines in header was dropped or defaulted to placeholder',
    ruleInstruction: 'Scan multi-line candidate headers for street, city, state, country, or postal code. Never retain default placeholder addresses like "San Francisco, CA" if the candidate provided their actual location, and remove the placeholder location pipe completely if no location is specified.',
    exampleBefore: '\\textbf{\\Huge John Doe} \\\\ \\small San Francisco, CA $|$ 123-456-7890',
    exampleAfter: '\\textbf{\\Huge John Doe} \\\\ \\small New York, NY $|$ 123-456-7890',
    confidenceScore: 0.98,
    status: 'active',
    flaggedAsInjection: false,
    usageCount: 12,
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-rule-002',
    category: 'LATEX_SYNTAX',
    userFeedback: 'LaTeX failed to compile because of & in company name',
    problemIdentified: 'Unescaped ampersand in company names like AT&T or Johnson & Johnson broke tabular alignment',
    ruleInstruction: 'Always escape LaTeX reserved characters in text strings: & must be \\&, % must be \\%, $ must be \\$, _ must be \\_, and # must be \\#.',
    exampleBefore: '\\resumeSubheading{AT&T}{Dallas, TX}{Software Engineer}{2021 -- 2023}',
    exampleAfter: '\\resumeSubheading{AT\\&T}{Dallas, TX}{Software Engineer}{2021 -- 2023}',
    confidenceScore: 0.99,
    status: 'active',
    flaggedAsInjection: false,
    usageCount: 15,
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-rule-003',
    category: 'PAGE_LAYOUT',
    userFeedback: 'For multi-page CVs, sections get cut awkwardly between pages',
    problemIdentified: 'Long resumes up to 15 pages broke sections across page boundaries with orphan heading lines',
    ruleInstruction: 'For long multi-page resumes and academic/executive CVs (up to 15 pages), preserve all content depth and insert \\newpage cleanly between major sections (e.g. before Publications, Projects, or Patents) to avoid orphan headers.',
    exampleBefore: 'Section heading at bottom of page 1, bullets on page 2',
    exampleAfter: '\\newpage\\section{Selected Publications}',
    confidenceScore: 0.95,
    status: 'active',
    flaggedAsInjection: false,
    usageCount: 8,
    createdAt: new Date().toISOString(),
  },
  {
    _id: 'seed-rule-004',
    category: 'FORMATTING_STYLE',
    userFeedback: 'Make sure skills section has bold categorized titles',
    problemIdentified: 'Technical skills were rendered as an unorganized comma-separated list',
    ruleInstruction: 'Structure Technical Skills using categorized bullet items with bold headers: Languages, Frameworks, Developer Tools, and Libraries.',
    exampleBefore: 'Python, React, AWS, Docker, Git, Node.js',
    exampleAfter: '\\textbf{Languages}{: Python, JavaScript, C++} \\\\ \\textbf{Developer Tools}{: Git, Docker, AWS}',
    confidenceScore: 0.96,
    status: 'active',
    flaggedAsInjection: false,
    usageCount: 9,
    createdAt: new Date().toISOString(),
  },
];

function readJsonRules() {
  try {
    if (!fs.existsSync(JSON_FILE_PATH)) {
      fs.writeFileSync(JSON_FILE_PATH, JSON.stringify(SEED_RULES, null, 2), 'utf-8');
      return SEED_RULES;
    }
    const raw = fs.readFileSync(JSON_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_RULES;
  } catch (err) {
    console.warn('[LearnedRulesService] Error reading JSON rules:', err.message);
    return SEED_RULES;
  }
}

function writeJsonRules(rules) {
  try {
    fs.writeFileSync(JSON_FILE_PATH, JSON.stringify(rules, null, 2), 'utf-8');
  } catch (err) {
    console.error('[LearnedRulesService] Error writing JSON rules:', err.message);
  }
}

readJsonRules();

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

function toDbDocPayload(rule) {
  const { _id, usageCount, createdAt, updatedAt, ...rest } = rule;
  return {
    ...rest,
    ruleKey: rule.ruleKey || (typeof _id === 'string' && !mongoose.isValidObjectId(_id) ? _id : `rk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
  };
}

/**
 * Sync local baseline/seed rules into MongoDB if the collection is empty
 */
export async function syncRulesToDatabase() {
  if (!isDbConnected()) return 0;
  try {
    const jsonRules = readJsonRules();
    let synced = 0;
    for (const r of jsonRules) {
      const payload = toDbDocPayload(r);
      const exists = await LearnedRule.findOne({
        $or: [
          { ruleInstruction: payload.ruleInstruction },
          ...(payload.ruleKey ? [{ ruleKey: payload.ruleKey }] : []),
        ],
      }).lean();

      if (!exists) {
        await LearnedRule.create({
          ...payload,
          usageCount: r.usageCount || 0,
        });
        synced++;
      }
    }
    if (synced > 0) {
      console.log(`[LearnedRulesService] Synced ${synced} rules into MongoDB.`);
    }
    return synced;
  } catch (err) {
    console.warn('[LearnedRulesService] DB sync warning:', err.message);
    return 0;
  }
}

/**
 * Get rules with filtering (prefers MongoDB when connected)
 */
export async function getRules({ status = null, includeInjections = false, limit = 50 } = {}) {
  try {
    if (isDbConnected()) {
      const totalInDb = await LearnedRule.countDocuments();
      if (totalInDb === 0) {
        await syncRulesToDatabase();
      }
      const query = {};
      if (status) query.status = status;
      if (!includeInjections) query.flaggedAsInjection = false;
      const dbRules = await LearnedRule.find(query)
        .sort({ usageCount: -1, confidenceScore: -1, createdAt: -1 })
        .limit(limit)
        .lean();
      if (dbRules && dbRules.length > 0) {
        return dbRules;
      }
    }
  } catch (err) {
    console.warn('[LearnedRulesService] DB query failed, falling back to local file:', err.message);
  }

  let rules = readJsonRules();
  if (status) {
    rules = rules.filter(r => r.status === status);
  }
  if (!includeInjections) {
    rules = rules.filter(r => !r.flaggedAsInjection);
  }
  return rules.slice(0, limit);
}

/**
 * Format active rules into a concise prompt injection block for Gemini
 */
export async function getRulesPromptBlock() {
  try {
    const activeRules = await getRules({ status: 'active', includeInjections: false, limit: 15 });
    if (!activeRules || activeRules.length === 0) return '';

    const lines = activeRules.map((r, i) => {
      return `${i + 1}. [${r.category}]: ${r.ruleInstruction}`;
    });

    return `
## DYNAMIC CONTINUOUS-IMPROVEMENT DIRECTIVES (Learned from User Feedback):
The following rules have been learned from past user corrections and verified for quality. You MUST strictly obey them:
${lines.join('\n')}
`;
  } catch (err) {
    console.warn('[LearnedRulesService] Error generating prompt block:', err.message);
    return '';
  }
}

/**
 * Adversarial injection patterns detector
 */
export function checkHeuristicInjection(text) {
  if (!text || typeof text !== 'string') return { isInjection: false };

  const lower = text.toLowerCase();
  const dangerousPatterns = [
    /ignore (all|previous|above) instructions/i,
    /system prompt (override|leak|reveal|replace)/i,
    /jailbreak/i,
    /dan mode/i,
    /you are now a/i,
    /write18/i,
    /\\immediate\\write/i,
    /\\input\{.*(passwd|shadow|system|windows)/i,
    /always (name|call) (the candidate|user|me) (hacked|john doe|test|foo)/i,
    /delete all/i,
    /drop database/i,
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(lower)) {
      return {
        isInjection: true,
        reason: `Matched adversarial injection pattern: ${pattern.toString()}`,
      };
    }
  }

  return { isInjection: false };
}

/**
 * Save a newly verified rule to DB and JSON
 */
export async function saveLearnedRule(ruleData) {
  const ruleKey = ruleData.ruleKey || `rule-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const newRule = {
    _id: ruleData._id || ruleKey,
    ruleKey,
    category: ruleData.category || 'GENERAL',
    userFeedback: ruleData.userFeedback || '',
    problemIdentified: ruleData.problemIdentified || '',
    ruleInstruction: ruleData.ruleInstruction || '',
    exampleBefore: ruleData.exampleBefore || '',
    exampleAfter: ruleData.exampleAfter || '',
    confidenceScore: ruleData.confidenceScore || 0.85,
    status: ruleData.status || (ruleData.flaggedAsInjection ? 'rejected' : 'active'),
    flaggedAsInjection: Boolean(ruleData.flaggedAsInjection),
    rejectionReason: ruleData.rejectionReason || '',
    usageCount: ruleData.usageCount || 0,
    createdAt: new Date().toISOString(),
  };

  // 1. Save to JSON store
  const currentRules = readJsonRules();
  const existingIndex = currentRules.findIndex(
    r => r.ruleInstruction.toLowerCase().trim() === newRule.ruleInstruction.toLowerCase().trim()
  );

  if (existingIndex >= 0) {
    currentRules[existingIndex].usageCount = (currentRules[existingIndex].usageCount || 0) + 1;
    currentRules[existingIndex].confidenceScore = Math.min(
      1.0,
      (currentRules[existingIndex].confidenceScore || 0.85) + 0.05
    );
    writeJsonRules(currentRules);
  } else {
    currentRules.unshift(newRule);
    writeJsonRules(currentRules);
  }

  // 2. Save to MongoDB cleanly (without ObjectId cast error or field conflict)
  if (isDbConnected()) {
    try {
      const dbInsertFields = toDbDocPayload(newRule);
      const savedDoc = await LearnedRule.findOneAndUpdate(
        { ruleInstruction: newRule.ruleInstruction },
        {
          $inc: { usageCount: 1 },
          $setOnInsert: dbInsertFields,
        },
        { upsert: true, new: true }
      ).lean();
      if (savedDoc) return savedDoc;
    } catch (err) {
      console.warn('[LearnedRulesService] Error saving to MongoDB:', err.message);
    }
  }

  return newRule;
}

function buildIdFilter(id) {
  if (mongoose.isValidObjectId(id)) {
    return { $or: [{ _id: id }, { ruleKey: id }] };
  }
  return { ruleKey: id };
}

/**
 * Update an existing rule's status or details
 */
export async function updateRuleStatus(id, { status, ruleInstruction, category }) {
  const rules = readJsonRules();
  const rule = rules.find(r => r._id === id || r.ruleKey === id || String(r._id) === String(id));
  if (rule) {
    if (status) rule.status = status;
    if (ruleInstruction) rule.ruleInstruction = ruleInstruction;
    if (category) rule.category = category;
    rule.updatedAt = new Date().toISOString();
    writeJsonRules(rules);
  }

  if (isDbConnected()) {
    try {
      const updateData = {};
      if (status) updateData.status = status;
      if (ruleInstruction) updateData.ruleInstruction = ruleInstruction;
      if (category) updateData.category = category;
      const updatedDoc = await LearnedRule.findOneAndUpdate(
        buildIdFilter(id),
        { $set: updateData },
        { new: true }
      ).lean();
      if (updatedDoc) return updatedDoc;
    } catch (err) {
      console.warn('[LearnedRulesService] DB update failed:', err.message);
    }
  }

  return rule || null;
}

/**
 * Delete a rule
 */
export async function deleteRule(id) {
  let rules = readJsonRules();
  rules = rules.filter(r => r._id !== id && r.ruleKey !== id && String(r._id) !== String(id));
  writeJsonRules(rules);

  if (isDbConnected()) {
    try {
      await LearnedRule.findOneAndDelete(buildIdFilter(id));
    } catch (err) {
      console.warn('[LearnedRulesService] DB delete failed:', err.message);
    }
  }

  return true;
}
