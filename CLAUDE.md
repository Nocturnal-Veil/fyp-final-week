# Auxilio AI Project Review

This document describes the repository as implemented in the workspace at review time. It was reconstructed from the source tree, configuration, Supabase migrations, existing documentation, and recent Git history. Older notes are treated as claims only where the current code confirms them.

## 1. Project Overview

### Project name

**Auxilio AI**

### Purpose and problem solved

Auxilio AI is an interview-practice web application. It lets authenticated users practice curated technical interview questions or upload PDF study material and generate questions from that material. Submitted answers get an instant keyword score, then an AI check of each rubric point (synonyms count) from which the code computes one final score, plus AI feedback.

The application also supports a request-based local voice workflow: browser audio is transcribed through a local Whisper-compatible HTTP service, and interview questions can be read aloud through a local Piper installation.

### Target users

- Learners and job seekers preparing for technical interviews.
- Users practicing from predefined question banks.
- Users who want to practice from their own PDF notes or study material.
- Administrators who create topics and rubric-based interview questions.

## 2. Tech Stack

| Area | Implemented technology |
|---|---|
| Language | TypeScript/TSX; a few JavaScript utility scripts |
| Runtime | Node.js; exact required version is **Needs confirmation** because no `engines` field is defined |
| Framework | Next.js `^16.3.2` App Router |
| UI | React `^19.0.0`, Tailwind CSS v4, custom CSS |
| Database | Supabase Postgres |
| Vector search | PostgreSQL `pgvector`, 1,536-dimensional embeddings |
| Authentication | Supabase Auth with email/password, email confirmation, password reset, and server/client session helpers |
| Storage | Private Supabase Storage bucket named `documents` |
| AI | OpenRouter chat completions for question generation and evaluation; OpenRouter embeddings for PDF chunks |
| PDF processing | `pdf-parse` and `pdfjs-dist` |
| Speech-to-text | Local Whisper-compatible HTTP service, expected to be `whisper.cpp` |
| Text-to-speech | Local Piper executable and ONNX voice model |
| Package manager | npm (`package.json`, `package-lock.json`) |
| Formatting | `oxfmt` via `npm run format` |
| Build | Next.js via `npm run build` |
| Tests | Vitest unit tests for `src/lib` (`npm test`); no route, component or end-to-end tests |

Major dependencies are declared in `package.json`: `@supabase/ssr`, `@supabase/supabase-js`, `openai`, `pdf-parse`, `next`, `react`, `react-dom`, Tailwind packages, TypeScript, and `oxfmt`.

## 3. Project Structure

```text
.
├── app/                         Next.js App Router pages and route handlers
│   ├── api/                     Authenticated server APIs
│   │   ├── admin/questions/     Admin question-bank read/create API
│   │   ├── documents/           PDF upload/list and generated-question APIs
│   │   ├── profile/             Profile read/update API
│   │   ├── sessions/            Interview session list/create/read/delete APIs
│   │   ├── speech/              Whisper transcription and Piper synthesis APIs
│   │   └── topics/              Curated topic and question-count API
│   ├── auth/                    OAuth/email callback, redirect, and password update pages
│   ├── dashboard/               Learner and admin dashboard routes
│   ├── login/                   Login, sign-up, reset-password UI
│   ├── onboarding/              First-use profile setup
│   ├── globals.css              App-wide CSS
│   ├── layout.tsx               Root layout
│   └── page.tsx                 Root entry page
├── components/shared/           Shared dashboard shell and sidebar components
├── src/
│   ├── lib/                     Auth, Supabase, document, scoring, evaluation, and API helpers
│   ├── screens/                 Client-heavy screen components used by route pages
│   ├── imports/                 Imported design/reference material
│   └── types/                   Type declarations, including PDF worker typing
├── utils/supabase/              Browser, server, and middleware Supabase clients
├── supabase/migrations/         Ordered database schema, RLS, storage, and vector-search migrations
├── package.json                 Scripts and dependency manifest
├── package-lock.json            npm lockfile
├── next.config.mjs              Next.js configuration
├── proxy.ts                     Next.js proxy entry for Supabase session refresh and route guards
├── tsconfig.json                Strict TypeScript configuration and path aliases
├── .env.example                 Environment-variable names and local defaults
├── README.md                    PDF RAG and local voice setup notes
├── improvements.md              Product/architecture gap analysis
├── improvements2.md             Earlier product recommendations
├── auxilio-ai-design.md         Design brief/reference
├── test.js                      Standalone OpenRouter-compatible API experiment
└── test-openrouter.js           Standalone OpenRouter experiment; contains a credential risk
```

Important screen components:

- `src/screens/AuthScreen.tsx`: email/password sign-in, account creation, reset flow.
- `src/screens/HomeScreen.tsx`: practice entry points, recent sessions, resumable sessions.
- `src/screens/InterviewScreen.tsx`: session setup, question/answer UI, timer, pause/exit UI, recording, transcription, read-aloud, submission.
- `src/screens/ContentScreen.tsx`: PDF upload and document-grounded interview generation.
- `src/screens/HistoryScreen.tsx`: session history and average completed score.
- `src/screens/FeedbackScreen.tsx`: session points total and per-question score, matched/missing points, and feedback.
- `src/screens/AdminHome.tsx`, `AdminCreateBank.tsx`, `AdminBanks.tsx`, `AdminBankEditor.tsx`, `AdminUsers.tsx`, `AdminAnalytics.tsx`: admin dashboard, bank creation, bank management/editing, user management, question analytics. Shared admin UI (theme tokens, confirm modal, question fields) lives in `AdminUi.tsx`.
- `src/screens/ProfileScreen.tsx`: onboarding and profile editing.

## 4. Setup and Requirements

### Prerequisites

- Node.js compatible with Next.js 16; exact minimum version is **Needs confirmation**.
- npm.
- A Supabase project with the migrations in `supabase/migrations/` applied in numeric order.
- Supabase Auth enabled for email/password accounts.
- OpenRouter API access for chat completions and 1,536-dimensional embeddings.
- For voice features only:
  - A running Whisper-compatible HTTP service exposing `/inference`.
  - Piper executable and a matching `.onnx` model/config pair.
  - Browser microphone access over `localhost` or HTTPS.

### Installation

```powershell
npm install
Copy-Item .env.example .env.local
```

Apply the Supabase migrations in order:

```text
001_auth_profiles.sql
002_profile_permissions.sql
003_interview_sessions.sql
004_service_role_permissions.sql
005_document_rag.sql
006_voice_answers.sql
007_profile_details.sql
008_lock_profile_role.sql
009_follow_up_questions.sql
```

Set the required values in `.env.local`. Never commit `.env`, `.env.local`, API keys, service-role keys, or local model files.

### Environment variables

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only privileged Supabase access |
| `OPENROUTER_API_KEY` | Server-side OpenRouter authentication |
| `OPENROUTER_MODEL` | Chat model for question generation and evaluation; default `baidu/ernie-5.5-flash-preview:free` |
| `OPENROUTER_FALLBACK_MODEL` | Backup chat model (e.g. `particle-ai/particle-1:free`); evaluation retries on it after a failure or 45 s timeout, question generation passes it to OpenRouter's `models` routing |
| `OPENROUTER_EMBEDDING_MODEL` | Embedding model for PDF chunks; code has a default |
| `WHISPER_URL` | Local Whisper HTTP endpoint |
| `WHISPER_LANGUAGE` | Language passed to the transcription service |
| `PIPER_EXECUTABLE` | Server-side path to the Piper executable |
| `PIPER_MODEL_PATH` | Server-side path to the Piper ONNX model |
| `PIPER_CONFIG_PATH` | Server-side path to the Piper model JSON configuration |

`EXPLABS_API_KEY` is referenced only by the standalone `ai-assistant.js` experiment and is not part of the main application flow. Its status is **Needs confirmation**.

### Commands

```powershell
npm run dev       # Start the development server
npm run build     # Create a production build
npm start         # Start the production server after npm run build
npm run format    # Run oxfmt
npm test          # Run the Vitest unit tests (src/lib/*.test.ts)
```

`npm test` runs the Vitest unit tests in `src/lib/*.test.ts`. `test.js` and `test-openrouter.js` are ad hoc scripts, not a test suite.

## 5. Implemented Features

### Authentication and access control

- Email/password sign-in and account creation through Supabase Auth (`src/screens/AuthScreen.tsx`, `utils/supabase/*`).
- Google and GitHub sign-in through Supabase OAuth (`signInWithOAuth` in `AuthScreen.tsx`, finished by `app/auth/callback/route.ts`). The providers must be enabled in the Supabase dashboard.
- Email confirmation callback and role-based redirect (`app/auth/callback/route.ts`, `app/auth/redirect/page.tsx`).
- Password reset/update UI (`app/auth/update-password/page.tsx`).
- Dashboard protection and admin-route protection in the proxy (`proxy.ts`, `utils/supabase/middleware.ts`).
- Server-side `requireUser()` and `requireAdmin()` checks (`src/lib/api-auth.ts`).

### Onboarding and profile

- Optional onboarding form with name, target role, experience, professional status, profession, and interests (`app/onboarding/page.tsx`, `src/screens/ProfileScreen.tsx`).
- Profile editing and onboarding skip behavior (`app/api/profile/route.ts`).
- Profile schema and update RLS policy (`supabase/migrations/001_auth_profiles.sql`, `007_profile_details.sql`).

### Curated interviews

- Curated topics are loaded from `/api/topics`.
- Users can select difficulty and question count in the interview setup UI.
- Sessions are created from active questions (`app/api/sessions/route.ts`).
- Questions are shuffled server-side and stored in `interview_sessions.question_ids`.
- The interview UI supports written answers, elapsed time, pause display state, exit confirmation UI, progress, local answer persistence, and session deletion (`src/screens/InterviewScreen.tsx`, `src/screens/HomeScreen.tsx`).

### Answer scoring and feedback

- Deterministic concept/keyword matching with weighted rubric coverage (`src/lib/scoring.ts`).
- Answers are stored with correctness, matched concepts, missing concepts, source, and optional voice metadata (`app/api/sessions/[sessionId]/answers/route.ts`).
- Each answer is evaluated on its own right after submission: the browser calls `POST /api/sessions/[sessionId]/answers/[questionId]/evaluate`, which makes one OpenRouter call for per-concept verdicts, strengths, and feedback (`src/lib/evaluateAnswer.ts`).
- Verification follow-ups: when an answer's overall score is below 50, the same call returns a similar, one-level-easier question on the same concept. It is stored in `interview_session_questions` with `parent_question_id` and appended to the end of the interview by the `insert_follow_up_session_question` SQL function (migration 018), so follow-ups come after all selected questions and never replace the question on screen (max 3 per interview, no follow-ups of follow-ups).
- On completion (`src/lib/completeSession.ts`), `src/lib/verification.ts` assigns each weak original answer a verdict (`knows_concept`, `gap_confirmed`, `unsupported`, `not_verified`); `knows_concept` rewards the follow-up (`recovered_score` = min(100, original + 0.7 x follow-up)). The session score averages original questions only. Self-check: `node --experimental-strip-types src/lib/verification.check.ts`.
- Scoring is one number: the instant keyword score is provisional; the LLM then marks each rubric concept `covered`/`partial`/`missing` with an exact quote from the answer (synonyms count), and `scoreFromPoints` in `src/lib/scoring.ts` computes Σ weight × (1 / 0.5 / 0). A quote not found in the answer counts as missing. The result replaces `correctness_score` and `overall_score`; `semantic_score` is null for new evaluations.
- If the LLM evaluation fails on both the primary and backup model, the answer keeps its keyword score (`evaluation_status = 'fallback'`), gets no follow-up, and the session's `llm_status` becomes `fallback`.
- Results show the session points total and, per question, the score, matched/missing rubric points and feedback (`src/screens/FeedbackScreen.tsx`); there is no separate correctness/semantic breakdown. A fallback session shows an "estimated from keyword matching" banner.
- Question-word rule: a concept name or keyword that also appears in the question is ignored for keyword matching (`keywordMatch` in `src/lib/scoring.ts`, given the prompt by the answer and evaluate routes), so echoing the question earns nothing; the AI can still award it with a real quote. Concepts may therefore repeat question words.

### PDF upload and RAG question generation

- Authenticated users can upload PDF files up to 10 MB (`app/api/documents/route.ts`, `src/lib/documents.ts`).
- Server validation checks MIME type, size, and the `%PDF-` file signature.
- Text is extracted by page, chunked into 700-word chunks with 100-word overlap, embedded through OpenRouter, and stored in Supabase vector columns.
- Documents are stored in a private Supabase Storage bucket and marked `processing`, `ready`, or `failed`.
- Relevant chunks are retrieved through the `match_document_chunks` Postgres function.
- OpenRouter generates exactly the requested number of document-grounded questions. Each response must include `prompt`, `difficulty`, `topic`, `referenceAnswer`, and `correctnessFactors` (`src/lib/generateQuestions.ts`).
- Each correctness factor contains a factual `name`, alternative `keywords`, and a positive `weight`. The server requires at least one factor, requires a `what`, `which`, `when`, `who`, or `how` question word, and rejects questions without a grounded reference answer.
- The server normalizes factor weights equally to `100 / factorCount`, so a multi-part question such as a person-and-date question gives each required fact equal credit. The topic is not used as the correctness criterion unless it is itself the factual answer.
- Factors are stored in the existing `questions.concepts` JSON field and are scored per point: instantly by the keyword matcher, then finally by the AI per-point check (`scoreFromPoints`). A response covering one of two factors receives 50%; both receives 100%.
- Correctness matching normalizes punctuation and whitespace, so aliases such as `Quaid-e-Azam` and `Quaid e Azam` match consistently, while whole-term matching avoids substring false positives such as matching `war` inside `software`.
- The authenticated question-generation and answer-submission routes remain `/api/documents/[documentId]/questions` and `/api/sessions/[sessionId]/answers`; existing authentication middleware protects both routes.
- Users can delete an uploaded PDF from the study-materials screen through `DELETE /api/documents/[documentId]`; document chunks and unreferenced generated questions are removed by the existing database cascades, the private Storage object is removed explicitly, and unreferenced generated topics are cleaned up. Questions referenced by submitted answers are detached from the deleted document so session history remains valid, and their topics are retained when referenced by existing sessions.
- The PDF/RAG correctness flow was audited: no PDF generation path still uses the topic-only rubric `concepts: [{ name: question.topic, keywords: [question.topic], weight: 100 }]`. `npm run build` and `git diff --check` pass for the implementation.
- Previously generated question sets retain their stored rubric; regenerate a PDF interview to use factor-based correctness.
- Users can launch a session from generated questions (`src/screens/ContentScreen.tsx`).

### Voice interaction

- Browser `MediaRecorder` captures audio in the interview screen.
- `POST /api/speech/transcribe` forwards the uploaded audio to the configured Whisper endpoint and returns transcript text.
- The transcript is appended to the answer field for review/submission.
- `POST /api/speech/synthesize` runs Piper and returns a temporary WAV response.
- Voice answer source and metadata are persisted in `session_answers`.

### Administration

- Sidebar: Dashboard (`/dashboard/admin`), Create Question Bank, Manage Question Banks, Users, Analytics.
- A "question bank" is a topic not generated from a PDF (`description <> GENERATED_TOPIC_DESCRIPTION`); bank questions have no `document_id` and no `parent_question_id`.
- Admin bank questions use the same fields as the specialist bank tables (`devops_questions` etc.): category, competency, difficulty, prompt, reference answer, evaluation criteria, counterquestion text, follow-up expected concepts, max counterquestions (0–3), and rubric `concepts` `[{name, keywords[], weight}]`. The admin enters only fact + keywords; `parseQuestionInput` (`src/lib/adminData.ts`) keeps keywords, sets every weight to 1 (equal shares, as in the bank tables), and drops duplicate concept names (`uniqueConcepts`).
- Create a bank with many questions in one save, optionally imported from CSV/JSON in the same column format as the bank tables (`src/lib/questionDrafts.ts`, tests in `questionDrafts.test.ts`).
- Edit, add, delete, and restore questions. Deleting a bank or question used in any session archives it (`is_active = false`) instead, because `interview_sessions.topic_id` and `session_answers.question_id` are `on delete restrict`.
- Users screen: last activity = latest of sign-in and interview start; promote/demote admins; delete one user or all non-admins inactive 60+ days (admin-triggered only). `deleteUserAccount` in `src/lib/adminData.ts` deletes sessions, generated topics, the auth user (cascade), then Storage PDFs.
- Admins cannot change their own role or delete themselves.
- Admin authorization: proxy, `requireAdminPage()` (`src/lib/admin-page.ts`) on pages, `requireAdmin()` on every `/api/admin/*` route.

## 6. Application Flow

### Learner flow

1. A visitor enters through `/` or `/login`.
2. Supabase Auth creates or authenticates the user.
3. The callback exchanges the auth code for a session.
4. Middleware refreshes Supabase cookies and protects dashboard/onboarding routes.
5. The redirect page reads the user profile and sends admins to the admin dashboard; other users go through onboarding or the learner dashboard.
6. The learner chooses curated practice or uploaded content.
7. The client creates an interview session through `/api/sessions`.
8. The client loads the session and submits one answer at a time.
9. The server performs weighted concept matching immediately.
10. Each saved answer is evaluated in the background; weak answers may add a follow-up question. Once every question is answered and evaluated, the session completes with verdicts and a final score.
11. History and feedback pages retrieve the session through `/api/sessions/[sessionId]`.

### PDF flow

```mermaid
flowchart LR
  A[Browser selects PDF] --> B[POST /api/documents]
  B --> C[Validate PDF and extract pages]
  C --> D[Chunk text]
  D --> E[OpenRouter embeddings]
  E --> F[Supabase Storage + documents/document_chunks]
  F --> G[POST /api/documents/:id/questions]
  G --> H[Vector similarity search]
  H --> I[OpenRouter question generation]
  I --> J[Generated topic and questions]
  J --> K[POST /api/sessions]
  K --> L[Interview and evaluation flow]
```

### Voice flow

```text
Browser microphone
  -> MediaRecorder
  -> POST /api/speech/transcribe
  -> local Whisper HTTP service
  -> transcript in answer editor
  -> POST /api/sessions/:sessionId/answers

Question text
  -> POST /api/speech/synthesize
  -> local Piper executable
  -> temporary WAV response
  -> browser playback
```

## 7. API / Routes / Key Components

### API endpoints

| Method | Path | Purpose | Access |
|---|---|---|---|
| `GET` | `/api/profile` | Read the current user's profile | Authenticated |
| `PATCH` | `/api/profile` | Update profile or mark onboarding skipped | Authenticated |
| `GET` | `/api/topics` | List curated topics, or count matching questions for a topic/difficulty | Authenticated |
| `GET` | `/api/sessions` | List the current user's sessions | Authenticated |
| `POST` | `/api/sessions` | Create a session from active topic questions | Authenticated |
| `GET` | `/api/sessions/[sessionId]` | Read a user's session, questions, and answers | Authenticated owner |
| `DELETE` | `/api/sessions/[sessionId]` | Delete a user's session | Authenticated owner |
| `POST` | `/api/sessions/[sessionId]/answers` | Save an answer with its instant rubric score | Authenticated owner |
| `POST` | `/api/sessions/[sessionId]/answers/[questionId]/evaluate` | Evaluate one answer, add a verification follow-up if weak, complete the session when nothing is pending | Authenticated owner |
| `GET` | `/api/documents` | List the user's uploaded documents | Authenticated |
| `POST` | `/api/documents` | Validate, store, parse, embed, and index a PDF | Authenticated |
| `POST` | `/api/documents/[documentId]/questions` | Generate document-grounded interview questions | Authenticated owner |
| `GET`/`POST` | `/api/admin/banks` | List banks / create a bank with its questions | Admin |
| `GET`/`PATCH`/`DELETE` | `/api/admin/banks/[topicId]` | Bank questions / rename / delete-or-archive | Admin |
| `POST` | `/api/admin/questions` | Add one question to a bank | Admin |
| `PATCH`/`DELETE` | `/api/admin/questions/[questionId]` | Edit or restore / delete-or-archive a question | Admin |
| `GET`/`DELETE` | `/api/admin/users` | List users with activity / delete users | Admin |
| `PATCH` | `/api/admin/users/[userId]` | Change a user's role | Admin |
| `GET` | `/api/admin/stats` | Dashboard statistics | Admin |
| `GET` | `/api/admin/analytics` | Lowest-scoring bank questions | Admin |
| `POST` | `/api/speech/transcribe` | Send recorded audio to Whisper | Authenticated |
| `POST` | `/api/speech/synthesize` | Generate WAV speech with Piper | Authenticated |

### Key components and helpers

- `DashboardShell.tsx` and `Sidebar.tsx`: shared dashboard navigation.
- `utils/supabase/client.ts`, `server.ts`, and `middleware.ts`: Supabase client/session integration.
- `src/lib/supabase-admin.ts`: server-side service-role client.
- `src/lib/route-response.ts`: standard route error responses.
- `src/lib/scoring.ts`: concept parsing, normalization, weighted correctness.
- `src/lib/evaluateAnswer.ts`: per-answer OpenRouter evaluation and follow-up generation.
- `src/lib/verification.ts`, `src/lib/completeSession.ts`: verdict rules and session completion.
- `src/lib/documents.ts`: PDF validation, extraction, chunking, storage, embeddings.
- `src/lib/generateQuestions.ts`: RAG retrieval and structured question generation.

## 8. Data Models

The schema is defined by the ordered migrations under `supabase/migrations/`.

| Entity | Main fields and relationships |
|---|---|
| `profiles` | One row per `auth.users` record; role is `user` or `admin`; includes onboarding/profile fields |
| `topics` | Named question-bank topic; optionally linked to the creator profile |
| `questions` | Topic, difficulty, prompt, server-only reference answer, JSON rubric concepts, active flag, optional source document |
| `interview_sessions` | User, topic, ordered question UUID array, optional document, status, overall score, LLM status, timestamps |
| `session_answers` | Session/question answer text, answer source, voice metadata, correctness/overall scores (`semantic_score` is legacy, null for new evaluations), matched/missing concepts, feedback |
| `documents` | User-owned PDF metadata, storage path, size/page count, processing status, and failure message |
| `document_chunks` | Document page/chunk text and 1,536-dimensional vector embedding |

Relationships:

- `profiles.id` references `auth.users.id`.
- `topics.created_by`, `questions.created_by`, and `documents.user_id` reference profiles.
- `questions.topic_id` references topics.
- `questions.document_id` optionally references documents.
- `interview_sessions.user_id` and `session_answers.session_id` connect users, sessions, and answers.
- `document_chunks.document_id` references documents.
- RLS restricts learner-owned data and keeps question reference answers out of direct learner question selects.

## 9. Pending Work / To-Do

### Confirmed incomplete or partial

1. **Automated testing**: only `src/lib` unit tests exist (Vitest, `npm test`); there are no route, component, or end-to-end tests. The FYP testing chapter is `docs/AuxilioAI-testing-documentation.docx`, built by `testing-requirements/build-doc.js`. The standalone `test.js` and `test-openrouter.js` scripts are experiments, not coverage.
2. **Admin question management**: create, edit, archive/delete, restore and import exist; there is no question versioning or audit log, and editing a question changes how it appears in past session history.
3. **Session lifecycle**: the database has `abandoned`, but the application does not provide a complete abandon/cleanup state transition. The UI pause state is client-only and does not persist pause/resume progress to the server.
4. **Evaluation persistence/retry**: answers carry an `evaluation_status`, and the interview screen retries pending evaluations on load or via its Retry button, but there is no server-side job queue.
5. **Profile personalization**: onboarding fields are stored, but current session selection and question generation do not materially use most profile preferences.
6. **Voice robustness**: transcription is request-based, browser codec compatibility is not comprehensively handled, and there is no stored audio replay. Whisper/Piper availability depends on local services.
7. **Production documentation**: deployment, migrations automation, supported Node version, and operational monitoring are not documented or configured.

### Suggested priority order

1. Remove and rotate any credential exposed by `test-openrouter.js`; replace ad hoc scripts with environment-based, non-secret smoke tests.
2. Add route/service tests for authentication, ownership checks, validation, scoring, PDF processing failure, Whisper failure, Piper failure, and LLM fallback.
3. Make session lifecycle explicit: persist pause/resume state, add a real abandon action, and define recovery behavior after partial submissions.
4. Move evaluation to a durable job or retryable workflow if synchronous OpenRouter latency is unacceptable.
5. Add admin edit/deactivate/delete workflows with auditability and question versioning.
6. Add deployment and environment validation documentation, including exact Node/Supabase/OpenRouter requirements.
7. Improve voice UX with permission/error states, recording format validation, transcript editing/retry, and optional metadata persistence.

## 10. Known Issues and Technical Debt

- **Credential exposure risk:** `test-openrouter.js` contains a hard-coded OpenRouter credential. The value is intentionally not reproduced here. It should be revoked/rotated and removed from the file immediately.
- **Legacy/experimental scripts:** `ai-assistant.js`, `test.js`, and `test-openrouter.js` are not integrated into npm scripts and may use unrelated or obsolete providers/models.
- **Broad service-role access:** many server routes use the Supabase service-role client, bypassing RLS and relying on explicit application-level ownership filters. A missed filter would be high impact.
- **Synchronous heavy work:** PDF parsing, embedding batches, question generation, and per-answer LLM evaluation all happen inside request handlers; large files or slow providers can exceed request time limits.
- **Randomization implementation:** question selection uses `sort(() => Math.random() - 0.5)`, which is not a uniform shuffle and is not deterministic for debugging.
- **Answer recovery is client-side:** draft text is saved in browser local storage, while only submitted answers are durable server data.
- **Incomplete data validation:** some route payloads rely on TypeScript casts and basic checks rather than a shared runtime schema library.
- **No rate limiting or abuse controls:** upload, question generation, speech, and AI-backed evaluation endpoints have no visible per-user rate limits.
- **No explicit provider timeout on most OpenRouter calls:** the speech route has a timeout, but the embedding, generation, and evaluation fetches do not define equivalent abort behavior.
- **RAG assumptions:** embeddings are hard-coded to 1,536 dimensions and require a compatible provider/model; generated questions are stored with a minimal concept rubric based on the generated topic.
- **User-facing copy overstates some behavior:** the UI labels document storage as a "RAG knowledge graph," while the implementation is a document/chunk/vector similarity pipeline, not a graph model.
- **Potential stale documentation:** older design/improvement notes describe Twitter login, adaptive interviews, timers, richer analytics, and broader admin functions, but these are not confirmed by the current code and are therefore not listed as implemented.

## 11. Testing and Deployment

### Current validation

- `npm run build` was run during this review and completed successfully, including TypeScript checking and Next.js route generation.
- Vitest unit tests run with `npm test`; manual functional and integration results are in `testing-requirements/results-log.md`.
- No coverage reporting is configured.
- `npm run format` is available but was not treated as a test.

### Deployment setup

No deployment provider, CI workflow, Dockerfile, infrastructure-as-code, or production environment configuration is present in the reviewed source tree. The application is deployable as a standard Next.js app, but deployment is **Needs confirmation** and requires:

- A host compatible with Next.js 16 and Node.js.
- Production Supabase URL/key configuration and all migrations applied.
- OpenRouter credentials and compatible chat/embedding models.
- A reachable Whisper service and Piper installation if voice features are required; these local Windows paths are not a portable cloud deployment design.
- Secure handling of `SUPABASE_SERVICE_ROLE_KEY` and all other server-only variables.
