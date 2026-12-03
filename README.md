<div align="center">

<img src="./src/assets/hero.png" alt="SR Builder Hero Emblem" width="84" />

# SR Builder

**AI-Powered LaTeX Resume Studio, 15-Page Document Synthesizer, and Self-Improving Career IDE**

[![Live App](https://img.shields.io/badge/Live_Application-GitHub_Pages-0b0d12?style=for-the-badge&logo=github)](https://shubhnamdeo.github.io/sr-builder/)
[![API Status](https://img.shields.io/badge/Backend_API-Render_Cloud-6366f1?style=for-the-badge&logo=render)](https://sr-builder.onrender.com/api/health)
[![Database](https://img.shields.io/badge/Database-MongoDB_Atlas-10b981?style=for-the-badge&logo=mongodb)](https://www.mongodb.com/atlas)
[![React](https://img.shields.io/badge/React-19.3.1-0b0d12?style=for-the-badge&logo=react)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-0b0d12?style=for-the-badge&logo=node.js)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-MIT-D4BCC8?style=for-the-badge)](#license)

<p>
  <strong>Live Frontend:</strong> <a href="https://shubhnamdeo.github.io/sr-builder/">shubhnamdeo.github.io/sr-builder</a> •
  <strong>Live Backend (Render):</strong> <a href="https://sr-builder.onrender.com">sr-builder.onrender.com</a> •
  <strong>Health Check:</strong> <a href="https://sr-builder.onrender.com/api/health">/api/health</a>
</p>

<p>
  <a href="#visual-product-showcase">Visual Tour</a> •
  <a href="#system-architecture-high-level-design">Architecture</a> •
  <a href="#15-page-multi-format-latex-synthesis-engine">15-Page Engine</a> •
  <a href="#adaptive-self-improving-ai--prompt-injection-guardrails">Adaptive AI</a> •
  <a href="#interactive-api-reference">API Reference</a> •
  <a href="#interactive-deployment-checklist">Deploy Guide</a>
</p>

</div>

---

## Table of Contents

- [Overview and Key Capabilities](#overview-and-key-capabilities)
- [Visual Product Showcase](#visual-product-showcase)
- [System Architecture (High-Level Design)](#system-architecture-high-level-design)
- [15-Page Multi-Format LaTeX Synthesis Engine](#15-page-multi-format-latex-synthesis-engine)
- [Adaptive Self-Improving AI & Prompt-Injection Guardrails](#adaptive-self-improving-ai--prompt-injection-guardrails)
- [Component Architecture (Low-Level Design)](#component-architecture-low-level-design)
- [Data Flow and SyncTeX Compilation Pipeline](#data-flow-and-synctex-compilation-pipeline)
- [Security Architecture and Role-Based Access Control](#security-architecture-and-role-based-access-control)
- [Database Schema Design (MongoDB Atlas)](#database-schema-design-mongodb-atlas)
- [Interactive API Reference](#interactive-api-reference)
- [Interactive Prompt Playbook](#interactive-prompt-playbook)
- [Project Directory Structure](#project-directory-structure)
- [Local Installation and Setup](#local-installation-and-setup)
- [Interactive Deployment Checklist](#interactive-deployment-checklist)
- [License](#license)

---

## Overview and Key Capabilities

SR Builder is a full-stack, Overleaf-inspired LaTeX resume engineering platform combining CodeMirror 6 authoring, live browser-based rendering, multi-format resume extraction (PDF, Word `.docx`/`.doc`, TXT, or direct multi-line paste), high-capacity Gemini 3.5 Flash synthesis (supporting 1-page ATS layouts up to 15-page academic/executive CVs), and a continuously learning AI knowledge base protected by dual prompt-injection guardrails.

### Live Deployments

| Service | Host | Live URL |
| :--- | :--- | :--- |
| **Frontend IDE (React + Vite)** | GitHub Pages | https://shubhnamdeo.github.io/sr-builder/ |
| **Backend API (Node + Express)** | Render Cloud | https://sr-builder.onrender.com |
| **API & MongoDB Health Check** | Render Cloud | https://sr-builder.onrender.com/api/health |

| Layer | Technology Stack | Core Responsibility |
| :--- | :--- | :--- |
| **Frontend IDE** | React 19.3.1, Vite 8.3.5, CodeMirror 6 | Dual-pane LaTeX authoring, live preview, SyncTeX polish, PDF vector export |
| **Document Parsing** | `pdfjs-dist` 6.5.438, `mammoth` 1.13.0 | Client-side PDF & Word extraction plus structured local resume fallback parser |
| **PDF Generation** | `jspdf` 4.2.1, `html2canvas` 1.4.1 | Multi-page / single-page printable PDF generation inside the browser |
| **AI & Learning Engine** | Gemini 3.5 Flash-Lite Cascade (`16,384` tokens) | Full LaTeX mapping, inline bullet polishing, JD tailoring, and rule distillation |
| **Backend API** | Node.js, Express 4.21.2, JWT, `bcryptjs` | Stateless session auth, RBAC administration, rule curation, AI orchestration |
| **Cloud Persistence** | MongoDB Atlas + Local JSON/Storage Fallbacks | `User`, `Project` (10-resume quota), and `LearnedRule` persistence |
| **Cloud Hosting** | GitHub Pages (Frontend) + Render (API) | Automated CI/CD builds and managed cloud API routing |

---

## Visual Product Showcase

Inspect the core workspaces across SR Builder. Expand any panel below for feature details and interaction shortcuts.

### 1. Landing Experience and Value Architecture

![SR Builder Landing Page](./docs/images/ui-landing.png)

<details>
<summary><strong>Explore Landing Page Features and Design Language</strong></summary>

- **Obsidian and Soft Lilac Theme**: Styled in `#000000` / `#0b0d12` dark obsidian surfaces paired with `#D4BCC8` soft lilac accents for high contrast and readability.
- **Interactive Navigation**: Direct links to `#architecture`, `#features`, and `#workflow`, plus direct onboarding actions (`Log in`, `Get started`, `Create your resume`).
- **Live Architecture Tour**: Interactive preview explaining Input Layer -> SR Engine + Gemini AI -> ATS-Ready Delivery.

</details>

---

### 2. Cloud Project Portfolio Dashboard

![SR Builder Project Dashboard](./docs/images/ui-dashboard.png)

<details>
<summary><strong>Explore Project Management and Storage Quota Controls</strong></summary>

- **10-Resume Cloud Quota Tracking**: Real-time quota badge (`Cloud Storage: X / 10 resumes`) enforced both in MongoDB (`server/models/Project.js`) and UI state (`src/contexts/ProjectContext.jsx`).
- **Organization Views**: Filter across `Your projects`, `Shared with you`, `Archived projects`, `Library` templates, and `Trash`.
- **Automatic Local-to-Cloud Sync**: Supports `/api/projects/sync-local` to migrate offline browser drafts into MongoDB Atlas once signed in.

</details>

---

### 3. Dual-Pane LaTeX IDE and Real-Time PDF Preview

![SR Builder Dual-Pane Editor](./docs/images/ui-editor.png)

<details>
<summary><strong>Explore CodeMirror 6 Editor and Live Preview Controls</strong></summary>

- **Synchronous Split View**: Edit `main.tex` on the left with custom LaTeX tokenization (comments, commands, environments, brackets, braces) while viewing compiled pages on the right.
- **Overleaf-Style Menu Bar**: Quick access to `File`, `Edit`, `Insert`, `View` (Split / Editor-only / PDF-only), `Format`, `AI resume`, `History`, and `Layout`.
- **Overflow and Single-Page Fit Diagnostics**: Warns candidates when bullets spill across page boundaries while remaining flexible for 2 to 15-page CVs.
- **Instant Snippet Polish**: Select any bullet or highlight text to request metric-driven rewrites via `POST /api/ai/polish`.

</details>

---

### 4. AI Resume Assistant and Large Copy/Paste Extraction

![SR Builder AI Resume Assistant](./docs/images/ui-ai-assistant.png)

<details>
<summary><strong>Explore Multi-Format Upload, Large Paste Box, and Diff Review</strong></summary>

- **Drag-and-Drop File Upload**: Accepts `.pdf`, `.docx`, `.doc`, `.txt`, `.tex`, and `.md` files in the client browser before sending extracted text to the AI pipeline.
- **Auto-Expanding Multi-Line Paste Box**: Dedicated 3-row auto-growing `<textarea>` (`70px` to `220px`) preserves pasted line breaks (`Enter` sends, `Shift+Enter` adds a new line).
- **Multi-Turn Resume Context Memory**: Automatically detects pasted resumes as well as follow-up commands such as *"add all these in my resume"* or *"format this"* by inspecting recent chat history.
- **Review Before Applying**: Shows a live code preview diff with **Accept & Apply to Code** or **Discard** buttons so user code is never overwritten silently.

</details>

---

## System Architecture (High-Level Design)

SR Builder separates static client rendering (GitHub Pages) from AI orchestration, JWT authentication, RBAC governance, and database storage (Render + MongoDB Atlas), while retaining resilient local fallbacks when offline.

![SR Builder Full-Stack Cloud & AI Architecture](./docs/images/architecture-hld.jpg)

<details>
<summary><strong>Interactive Mermaid Diagram: End-to-End Service Topology</strong></summary>

```mermaid
graph TD
    subgraph ClientTier ["Tier 1: Client SPA (GitHub Pages / Vite React 19)"]
        UI["React 19 Router & Pages"]
        CM["CodeMirror 6 IDE"]
        Parser["PDF (pdfjs-dist) & DOCX (Mammoth) Extractor"]
        PDFExp["Vector PDF Export (jsPDF + html2canvas)"]
        LocalFallback["Structured Offline Parser & localStorage"]
    end

    subgraph ApiTier ["Tier 2: Express API Gateway (Render Cloud :5000)"]
        Router["REST API Router (/api)"]
        AuthMW["JWT authMiddleware & adminMiddleware"]
        ProjectsAPI["Projects CRUD & Sync"]
        AIAPI["AI Cascade & Self-Improvement Engine"]
        AdminAPI["Admin Oversight Endpoints"]
    end

    subgraph AIEngine ["Tier 3: Adaptive Gemini Engine"]
        Cascade["Model Cascade: gemini-3.5-flash-lite -> 3.8-flash -> 3.5-flash"]
        Guard["Dual Injection Firewall (Regex + LLM Inspector)"]
        Distiller["Reflective Rule Distiller"]
    end

    subgraph DataTier ["Tier 4: Persistence Layer"]
        Mongo["MongoDB Atlas (users, projects, learnedrules)"]
        JsonMem["server/data/learned_rules.json Fallback"]
    end

    UI --> CM
    UI --> Parser
    UI --> PDFExp
    UI --> LocalFallback
    UI -->|HTTPS JSON + Bearer JWT| Router
    Router --> AuthMW
    AuthMW --> ProjectsAPI
    AuthMW --> AdminAPI
    Router --> AIAPI
    AIAPI --> Cascade
    AIAPI --> Guard
    Guard --> Distiller
    ProjectsAPI --> Mongo
    AdminAPI --> Mongo
    Distiller --> Mongo
    Distiller -.->|Offline Fallback| JsonMem
```

</details>

---

## 15-Page Multi-Format LaTeX Synthesis Engine

To handle everything from single-page tech resumes to 15-page academic/executive CVs without truncation, SR Builder combines client-side document extraction, high-token Gemini generation (`maxOutputTokens: 16384`), macro preservation, and local structured fallback parsing.

![15-Page Multi-Format Resume & LaTeX Synthesis Engine](./docs/images/latex-synthesis-pipeline.jpg)

<details>
<summary><strong>How Multi-Format Extraction and Placeholder Sanitization Work</strong></summary>

1. **Multi-Format Input**:
   - **PDF**: Parsed in-browser via `pdfjs-dist` page by page in reading order.
   - **Word (`.docx` / `.doc`)**: Extracted in-browser via `mammoth` with binary text-recovery fallback.
   - **Direct Paste / TXT / TeX**: Normalized through `looksLikeResumeDump()` and multi-turn history detection (`findResumeDumpInContext()`).
2. **Header and Location Accuracy**:
   - Dedicated multi-line header scanning (`extractQuickProfileFromText`) extracts Full Name, City/State/Country Address, Email, Phone, LinkedIn, and GitHub.
   - Replaces default template location strings (`San Francisco, CA`) with the candidate's real location—or removes the placeholder entirely if the uploaded resume omits location.
3. **15-Page Preservation Rules**:
   - System prompts enforce complete extraction of every role, bullet point, degree, project, and publication across 1 to 15 pages with `\newpage` section breaks where appropriate.
4. **Resilient Fallback Cascade**:
   - **Step 1**: Backend `/api/ai/parse-resume` or `/api/ai/chat` (uses active MongoDB `LearnedRule` directives).
   - **Step 2**: Optional direct browser Gemini API call (if user sets a custom key in `Set API Key`).
   - **Step 3**: Built-in `parseResumeLocally()` maps Contact Header, Summary, Technical Skills, Experience entries, and Education cleanly into LaTeX with character escaping (`\&`, `\%`, `\$`, `\_`, `\#`).

</details>

---

## Adaptive Self-Improving AI & Prompt-Injection Guardrails

Rather than repeating formatting or parsing errors across sessions, SR Builder runs a background **Reflection-Memory Loop**. Every user critique or flaw report is inspected by a two-layer firewall before being distilled into a reusable rule in MongoDB Atlas and injected into future Gemini system prompts.

![Adaptive AI & Prompt-Injection Guardrail Pipeline](./docs/images/adaptive-ai-pipeline.jpg)

<details>
<summary><strong>Interactive Inspection: Security Invariants and Dual-Layer Defense</strong></summary>

```mermaid
flowchart TD
    Feedback["User Correction / Critique in Chat"] --> Layer1{"Layer 1: Heuristic Filter"}
    Layer1 -- "Matches override/jailbreak/write18 pattern" --> Reject["Status: rejected (flaggedAsInjection = true)"]
    Layer1 -- "Clean" --> Layer2{"Layer 2: LLM Quality & Security Officer"}
    Layer2 -- "Attempts fixed personal data or prompt hijack" --> Reject
    Layer2 -- "Valid general formatting/parsing improvement" --> Distill["Distill Generalized Directive JSON"]
    Distill --> DB[("MongoDB: learnedrules collection")]
    Reject --> SecLog[("Admin Security Log: Blocked Attacks")]
    DB --> PromptInject["Appended to System Prompt for All Future Requests"]
```

- **Heuristic Pre-Filter (`checkHeuristicInjection`)**: Instantly rejects known jailbreaks, system prompt override attempts, `DAN mode`, database destruction strings, and dangerous TeX primitives (`\write18`, `\immediate\write`, `\input{...passwd...}`).
- **Constitutional LLM Invariant Check (`distillAndEvaluateCritique`)**: Verifies that any proposed directive governs only `LATEX_SYNTAX`, `PARSING_EXTRACTION`, `FORMATTING_STYLE`, `PAGE_LAYOUT`, or `GENERAL` quality—never allowing a rule to hardcode fixed personal names, phone numbers, or emails across other candidates' resumes.
- **Database Auto-Sync (`syncRulesToDatabase`)**: On backend startup with MongoDB connected, baseline rules from `server/data/learned_rules.json` automatically sync into the MongoDB Atlas `learnedrules` collection so cloud deployments preserve rules across restarts.
- **Admin Governance Tab**: Administrators can inspect active directives, review blocked injection attempts, toggle rules between `active` and `disabled`, delete entries, or create verified manual directives inside `/admin`.

</details>

---

## Component Architecture (Low-Level Design)

```mermaid
graph TD
    App["App.jsx (HashRouter)"]

    subgraph Contexts ["Global React Contexts"]
        AuthCtx["AuthContext.jsx (Session & RBAC)"]
        ProjCtx["ProjectContext.jsx (Resumes & Cloud Sync)"]
    end

    subgraph Pages ["Route Views"]
        Landing["LandingPage.jsx"]
        Login["LoginPage.jsx"]
        Dashboard["ProjectDashboard.jsx"]
        Editor["EditorPage.jsx"]
        Admin["AdminPage.jsx (AdminRoute)"]
    end

    subgraph EditorModules ["Editor & AI Workspace Components"]
        MenuBar["MenuBar.jsx"]
        Toolbar["EditorToolbar.jsx"]
        CodeEd["CodeEditor.jsx (CodeMirror 6)"]
        PdfPrev["PdfPreview.jsx"]
        AiModal["AiResumeModal.jsx"]
        Extractor["pdfTextExtractor.js"]
    end

    App --> AuthCtx --> ProjCtx
    ProjCtx --> Landing & Login & Dashboard & Editor & Admin
    Editor --> MenuBar & Toolbar & CodeEd & PdfPrev & AiModal
    AiModal --> Extractor
```

---

## Data Flow and SyncTeX Compilation Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor User as Candidate
    participant IDE as CodeMirror 6 IDE
    participant Modal as AI Resume Assistant
    participant API as Render Express API
    participant Gemini as Gemini 3.5 Flash + LearnedRules
    participant Preview as Browser LaTeX Preview & PDF Export

    User->>Modal: Upload PDF/DOCX or Paste Full Resume
    Modal->>Modal: Extract text + check profile/sections
    Modal->>API: POST /api/ai/parse-resume or /api/ai/chat
    API->>Gemini: Inject active LearnedRules + Template Macros
    Gemini-->>API: Summary + Complete Updated LaTeX (up to 15 pages)
    API-->>Modal: JSON { text, isCodeUpdate, newCode, model }
    Modal-->>User: Display Extracted Info + Clean Code Preview
    User->>IDE: Click "Accept & Apply to Code"
    IDE->>Preview: Click "Recompile" -> Render LaTeX Pages
    User->>API: PUT /api/projects/:id (Persist to MongoDB Atlas)
```

---

## Security Architecture and Role-Based Access Control

```mermaid
graph LR
    Req["Incoming HTTP Request"] --> Token["Authorization: Bearer JWT"]
    Token --> AuthMW["authMiddleware (JWT Signature Verify + User Lookup)"]
    AuthMW --> ProjectScope["/api/projects/* (Owner-Scoped CRUD)"]
    AuthMW --> AdminMW["adminMiddleware (req.user.role === 'admin')"]
    AdminMW -->|Authorized| AdminScope["/api/admin/* & Rule Mutations"]
    AdminMW -.->|Non-Admin Token| Denied["HTTP 403 Forbidden"]
```

<details>
<summary><strong>Security Controls Implemented</strong></summary>

- **Password Storage**: Account passwords are hashed using salted `bcryptjs` (`passwordHash` on `User` schema) and stripped before API responses via `User.toSafeObject()`.
- **Admin Route Isolation**: All routes under `/api/admin/*` as well as rule mutations (`PUT /api/ai/rules/:id`, `DELETE /api/ai/rules/:id`, `POST /api/ai/rules/manual`) enforce both `authMiddleware` and `adminMiddleware`.
- **Per-User Project Ownership**: All `/api/projects/*` queries scope filters explicitly by `{ userId: req.user._id }` and enforce `MAX_RESUMES_PER_USER = 10`.
- **Environment Isolation**: `.env` and `server/.env` are excluded from version control via `.gitignore`.

</details>

---

## Database Schema Design (MongoDB Atlas)

The database (`sr_builder`) stores three primary Mongoose models:

<details>
<summary><strong>1. User Schema (<code>server/models/User.js</code>)</strong></summary>

| Field | Type | Attributes | Purpose |
| :--- | :--- | :--- | :--- |
| `_id` | ObjectId | Primary Key | Unique user identifier |
| `name` | String | Required, Trim | Candidate full name |
| `email` | String | Required, Unique, Lowercase | Login identifier or email |
| `passwordHash` | String | Nullable (`bcrypt`) | Salted password digest |
| `avatar` | String | Default `""` | Initials or avatar string |
| `role` | String | Enum `['user', 'admin']` | Role-based access privilege |
| `plan` | String | Enum / Default `'free'` | Account tier (`free` / `pro`) |
| `isGoogle` | Boolean | Default `false` | Federated login flag |
| `createdAt` / `updatedAt` | Date | Auto timestamps | Audit lifecycle dates |

</details>

<details>
<summary><strong>2. Project Schema (<code>server/models/Project.js</code>)</strong></summary>

| Field | Type | Attributes | Purpose |
| :--- | :--- | :--- | :--- |
| `_id` | ObjectId | Primary Key | Unique resume document ID |
| `userId` | ObjectId | Ref: `User`, Required, Indexed | Document owner |
| `title` | String | Required, Trim | Resume project name |
| `owner` | String | Default `'You'` | Display ownership tag |
| `content` | String | Default `''` | Complete LaTeX source document |
| `archived` | Boolean | Default `false` | Archival toggle |
| `trashed` | Boolean | Default `false` | Soft-delete bin state |
| `lastModified` | Date | Default `Date.now` | Last edited timestamp |

</details>

<details>
<summary><strong>3. LearnedRule Schema (<code>server/models/LearnedRule.js</code>)</strong></summary>

| Field | Type | Attributes | Purpose |
| :--- | :--- | :--- | :--- |
| `_id` | ObjectId | Primary Key | Unique rule ID |
| `ruleKey` | String | Sparse Index | Deterministic sync key for baseline seed rules |
| `category` | String | Enum (`PARSING_EXTRACTION`, `LATEX_SYNTAX`, `FORMATTING_STYLE`, `PAGE_LAYOUT`, `SECURITY_BLOCK`, `GENERAL`) | Rule domain classification |
| `userFeedback` | String | Required | Original critique triggering learning |
| `problemIdentified` | String | Required | Distilled root cause |
| `ruleInstruction` | String | Required | Actionable directive injected into prompts |
| `confidenceScore` | Number | Range `0..1`, Default `0.85` | Confidence weighting |
| `status` | String | Enum `['active', 'pending_review', 'rejected', 'disabled']` | Lifecycle & safety state |
| `flaggedAsInjection` | Boolean | Default `false`, Indexed | True when blocked by injection firewall |
| `rejectionReason` | String | Default `''` | Exact pattern or LLM reason for rejection |
| `usageCount` | Number | Default `0` | Reinforcement counter |

</details>

---

## Interactive API Reference

Base URL (Production): `https://sr-builder.onrender.com/api`  
Base URL (Local): `http://localhost:5000/api`

<details>
<summary><strong>System & Health Endpoints</strong></summary>

- `GET /` — Returns `{ service, status: "ok", health: "/api/health" }`
- `GET /api/health` — Returns uptime, MongoDB connection status (`database.connected`), and server timestamp.

```bash
curl https://sr-builder.onrender.com/api/health
```

</details>

<details>
<summary><strong>Authentication & Account Endpoints</strong></summary>

- `POST /api/auth/register` — Registers a new user, hashes password via bcrypt, seeds 1 starter resume, returns `{ token, user }`.
- `POST /api/auth/login` — Authenticates credentials and returns `{ token, user }`.
- `GET /api/auth/me` *(JWT Required)* — Returns user profile and `10`-resume storage quota.

</details>

<details>
<summary><strong>Resume Project CRUD Endpoints (JWT Required)</strong></summary>

- `GET /api/projects` — Lists all resumes belonging to `req.user._id`.
- `POST /api/projects` — Creates a resume (enforces `MAX_RESUMES_PER_USER = 10`).
- `GET /api/projects/:id` — Fetches single resume owned by user.
- `PUT /api/projects/:id` — Updates title, LaTeX `content`, `archived`, or `trashed`.
- `DELETE /api/projects/:id` — Permanently removes resume.
- `POST /api/projects/sync-local` — Imports offline browser resumes into MongoDB.

</details>

<details>
<summary><strong>AI Assistant & Adaptive Memory Endpoints</strong></summary>

- `POST /api/ai/chat` — Conversational editing, multi-turn pasted resume extraction, and JD tailoring.
- `POST /api/ai/parse-resume` — Dedicated structured resume extraction across 1 to 15 pages.
- `POST /api/ai/polish` — Rewrites a highlighted bullet point with action verbs and metrics.
- `POST /api/ai/learn` — Runs dual injection guardrails + distills critique into `LearnedRule`.
- `GET /api/ai/rules` — Lists active directives (supports `?status=active` and `?includeInjections=true`).
- `PUT /api/ai/rules/:id` *(Admin JWT Required)* — Updates rule status or wording.
- `DELETE /api/ai/rules/:id` *(Admin JWT Required)* — Deletes a rule.
- `POST /api/ai/rules/manual` *(Admin JWT Required)* — Adds a verified rule directly from Admin Dashboard.

</details>

<details>
<summary><strong>Admin Oversight Endpoints (Admin JWT Required)</strong></summary>

- `GET /api/admin/stats` — Total registered users, project count, DB status, server uptime.
- `GET /api/admin/users` — Lists users with project counts.
- `GET /api/admin/projects` & `GET /api/admin/projects/:id` — Audits candidate resumes and LaTeX source.
- `PATCH /api/admin/users/:id/role`, `DELETE /api/admin/users/:id`, `PUT /api/admin/projects/:id`, `DELETE /api/admin/projects/:id`.

</details>

---

## Interactive Prompt Playbook

Copy any example prompt below into the **AI Resume Assistant** modal to test its workflows:

<details>
<summary><strong>Workflow 1: Paste Your Existing Resume Directly in Chat</strong></summary>

Paste your plain-text resume directly into the multi-line input box (even without uploading a PDF/DOCX):

```text
Alex Rivera
Seattle, WA | +1 (206) 555-1920 | alex.rivera@mail.com
linkedin.com/in/alexrivera | github.com/alexrivera

Professional Summary
Backend engineer with 5+ years scaling Node.js microservices and AWS cloud pipelines.

Technical Skills
Languages: Python, TypeScript, JavaScript, SQL
Frameworks & Tools: Node.js, React, Docker, Kubernetes, AWS, PostgreSQL

Experience
Senior Software Engineer | CloudScale Inc. | Jan 2022 - Present
- Reduced API p95 latency by 45% across 20M daily requests.
- Migrated batch billing workflows to resilient Kafka consumers.

Education
B.S. in Computer Science, University of Washington, 2017 - 2021
```

</details>

<details>
<summary><strong>Workflow 2: Expand to a Full Multi-Page CV (Up to 15 Pages)</strong></summary>

```text
Convert my full academic and engineering background above into a detailed multi-page LaTeX CV. Preserve all work experience, publications, patents, and project bullets without summarizing, and place clean \newpage transitions before major sections.
```

</details>

<details>
<summary><strong>Workflow 3: Teach the Adaptive AI a Formatting Preference</strong></summary>

```text
You missed my address in the header and left unescaped & in my company name. Always check multi-line headers for location and escape & as \& so LaTeX compiles cleanly.
```

</details>

---

## Project Directory Structure

```text
resume-builder/
├── .github/
│   └── workflows/
│       └── deploy.yml                    # Automated GitHub Pages build & deploy pipeline
├── docs/
│   └── images/                           # Architecture diagrams & UI showcase screenshots
├── public/                               # Static icons & favicon
├── render.yaml                           # Render Web Service deployment blueprint
├── server/                               # Node.js + Express backend
│   ├── data/
│   │   └── learned_rules.json            # Baseline & offline fallback adaptive AI rules
│   ├── middleware/
│   │   ├── admin.js                      # Admin role authorization guard
│   │   └── auth.js                       # JWT signature verification middleware
│   ├── models/
│   │   ├── LearnedRule.js                # Adaptive AI directives & security block schema
│   │   ├── Project.js                    # LaTeX resume schema (10-resume quota)
│   │   └── User.js                       # User credentials & RBAC schema
│   ├── routes/
│   │   ├── admin.js                      # Admin metrics, user & project management
│   │   ├── ai.js                         # Gemini cascade, critique distiller & rules API
│   │   ├── auth.js                       # Register, login, /me profile routes
│   │   └── projects.js                   # Resume CRUD & local-to-cloud sync
│   ├── services/
│   │   └── learnedRulesService.js        # MongoDB sync, injection guardrails & JSON store
│   ├── templates/
│   │   └── defaultResume.js              # Standard LaTeX base template
│   ├── .env.example                      # Backend environment variable template
│   ├── package.json                      # Server dependencies
│   └── server.js                         # Express bootstrap & MongoDB connection
├── src/
│   ├── assets/                           # App brand emblem & vectors
│   ├── components/
│   │   ├── AiResumeModal/                # AI Assistant (upload, multi-line paste, JD tailor)
│   │   ├── CodeEditor/                   # CodeMirror 6 LaTeX IDE
│   │   ├── EditorToolbar/                # Quick formatting & compile controls
│   │   ├── MenuBar/                      # Overleaf-inspired top bar
│   │   ├── Modals/                       # New resume creation dialog
│   │   ├── PdfPreview/                   # Multi-page rendered preview & SyncTeX polish
│   │   └── Sidebar/                      # File tree & outline navigation
│   ├── contexts/
│   │   ├── AuthContext.jsx               # Session & auth API integration
│   │   └── ProjectContext.jsx            # Project portfolio state
│   ├── pages/
│   │   ├── Admin/                        # Admin Dashboard + AI Knowledge & Guardrails tab
│   │   ├── Editor/                       # Split-pane IDE workspace
│   │   ├── Landing/                      # Product showcase & landing page
│   │   ├── Login/                        # Sign-in / Sign-up screen
│   │   └── ProjectDashboard/             # User project manager
│   ├── services/
│   │   └── api.js                        # Centralized REST client
│   ├── utils/
│   │   ├── latexTemplates.js             # Prebuilt LaTeX templates
│   │   ├── pdfTextExtractor.js           # PDF/DOCX extraction & local structured parser
│   │   └── storage.js                    # LocalStorage fallback engine
│   ├── App.jsx                           # Route definitions & Protected/Admin guards
│   └── main.jsx                          # Vite client entry point
├── package.json                          # Frontend dependencies (React 19, CodeMirror, PDF/DOCX)
└── vite.config.js                        # Vite bundler config
```

---

## Local Installation and Setup

### Prerequisites

- Node.js `v20+` and npm `v10+`
- MongoDB Atlas connection URI (or local MongoDB instance)
- Google AI Studio Gemini API Key (`GEMINI_API_KEY`)

### 1. Clone and Install Frontend

```bash
git clone https://github.com/Shubhnamdeo/sr-builder.git
cd sr-builder
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`.

### 2. Configure and Launch Backend

Create `server/.env` using `server/.env.example`:

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb+srv://<username>:<password>@<cluster-url>/sr_builder?retryWrites=true&w=majority
JWT_SECRET=replace_with_a_strong_random_secret
CLIENT_URL=http://localhost:5173
GEMINI_API_KEY=your_gemini_api_key_here
```

Start the API server:

```bash
cd server
npm install
npm start
```

Verify database and API health at `http://localhost:5000/api/health`.

---

## Interactive Deployment Checklist

Follow this checklist when deploying SR Builder to GitHub Pages (Frontend), Render (Backend API), and MongoDB Atlas (Database):

- [ ] **MongoDB Atlas Network Access**: Add `0.0.0.0/0` under **Security -> Network Access -> IP Access List** so Render cloud instances can reach `cluster0`.
- [ ] **Render Web Service (`sr-builder`)**: Connect repository `Shubhnamdeo/sr-builder` with Root Directory set to `server`, Build Command `npm install`, Start Command `npm start`, and Instance Type `Free` (or use root `render.yaml`).
- [ ] **Render Environment Variables**: Set `NODE_ENV=production`, `PORT=5000`, `MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, and `CLIENT_URL=https://shubhnamdeo.github.io`.
- [ ] **GitHub Actions CI/CD**: Pushing to `main` triggers `.github/workflows/deploy.yml`, building `./dist` with `VITE_API_BASE_URL` pointing to `https://sr-builder.onrender.com/api` and publishing to GitHub Pages.
- [ ] **Post-Deploy Verification**: Confirm `https://sr-builder.onrender.com/api/health` returns `"database": { "connected": true }` and test `POST /api/ai/chat` and `https://shubhnamdeo.github.io/sr-builder/`.

---

## License

This project is licensed under the MIT License. See the repository for full licensing details.
