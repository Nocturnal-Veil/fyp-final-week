# Modules

Auxilio AI is made up of integrated modules that together deliver an AI-powered technical interview practice platform. Learners can practice from curated question banks or from their own PDF study material, answer by text or voice, and receive rubric-based and AI-generated feedback. Administrators manage the question banks. The system is built with Next.js (App Router), React, Supabase (Auth, Postgres, pgvector, Storage), OpenRouter LLM and embedding APIs, a local Whisper speech-to-text service, and Piper text-to-speech. Features marked *(To be implemented)* are planned and are not part of the current build.

## Module 1: User Authentication & Access Control

- **FE-1:** Users register with an email and password through Supabase Auth. Password-strength requirements are enforced, and the account must be confirmed through an email verification link before the first login.
- **FE-2:** Users log in and log out through Supabase Auth. Sessions are kept in cookies as JWT access tokens and refreshed automatically by the Next.js proxy on every request.
- **FE-3:** Users can recover their account through a password reset email that links to a secure update-password page where they set new credentials.
- **FE-4:** The system has two roles, user and admin. After login, each role is redirected to its own dashboard, and route guards stop unauthenticated users from reaching dashboard, onboarding and admin pages. Users cannot change their own role.
- **FE-5:** Users can sign in with Google and GitHub through Supabase OAuth for faster account access.

## Module 2: Onboarding & Profile Personalization

- **FE-1:** After the first sign-in, an onboarding form collects the user's full name, target role, experience level, professional status, profession and areas of interest. The answers are stored in the Supabase profiles table.
- **FE-2:** Users can skip onboarding and go straight to the dashboard. The skip is recorded so the form is not shown again.
- **FE-3:** A Profile screen, reachable from the dashboard sidebar, lets users view and update their personal and professional details at any time.
- **FE-4:** Interview topics and question banks are suggested to the user based on their field, target role, experience and interests. *(To be implemented)*

## Module 3: Curated Interview Setup & Domain Selection

- **FE-1:** Users select an interview topic, such as DSA, OOP or web development, from the curated question banks maintained by administrators.
- **FE-2:** Users pick a difficulty level (beginner, intermediate, advanced or mixed) and a number of questions. The system shows how many active questions match and rejects a count higher than that.
- **FE-3:** The server picks the session's questions at random from the matching set, so repeated attempts get a different selection and order.
- **FE-4:** The home screen lists recent and in-progress sessions, so users can resume an unfinished interview or delete a session they no longer need.
- **FE-5:** Topics matching the field entered during onboarding are suggested first. *(To be implemented)*

## Module 4: Study Material Upload & Document Processing

- **FE-1:** Users upload their own study material as PDF files to generate personalized interviews.
- **FE-2:** Each upload is checked on the server for PDF type, a maximum size of 10 MB and a valid `%PDF-` file signature before it is processed.
- **FE-3:** Text is extracted page by page with pdf-parse and split into overlapping chunks of 700 words (100-word overlap).
- **FE-4:** Each chunk is converted into a 1,536-dimension embedding with the OpenRouter embeddings API and stored in Supabase Postgres with pgvector.
- **FE-5:** The original file goes into a private Supabase Storage bucket, and its status (processing, ready or failed) is shown in the Study Materials list with page count and size.
- **FE-6:** Users can delete an uploaded PDF. Its stored file, chunks and unused generated questions are removed, while sessions that already used those questions keep their history.

## Module 5: Document-Grounded Question Generation (RAG)

- **FE-1:** An OpenRouter LLM generates interview questions from the most relevant parts of the uploaded document only, retrieved through pgvector similarity search. Each question has a difficulty, a topic and a reference answer grounded in the document.
- **FE-2:** Each generated question gets correctness factors: the key facts a correct answer must contain, with alternative keywords and equal weights, used to score answers automatically.
- **FE-3:** Users can start an interview session from generated questions and regenerate or retake document interviews.
- **FE-4:** Users choose the number of questions (1 to 20) and the difficulty level before generating a PDF interview. *(To be implemented)*

## Module 6: Speech Processing & Voice Interaction

- **FE-1:** The browser's MediaRecorder API captures spoken answers from the microphone, asking for permission once per interview.
- **FE-2:** Recorded audio is converted to text by a local Whisper (whisper.cpp) speech-to-text service.
- **FE-3:** The transcript is added to the answer box, where the user can review and edit it before submitting.
- **FE-4:** Questions are read aloud automatically by Piper, a local text-to-speech engine, and recording starts once the question has been read, creating a hands-free interview experience.
- **FE-5:** For each answer, the system records whether it was typed or spoken, along with voice metadata.
- **FE-6:** Live subtitles appear while the user is speaking. *(To be implemented)*

## Module 7: AI Interview Session Engine

- **FE-1:** The interview shows one question at a time with a progress indicator, and each answer is saved to the server as it is submitted.
- **FE-2:** An elapsed-time timer runs during the interview, with pause and exit controls; exiting asks for confirmation.
- **FE-3:** Draft answers are saved in the browser so text is not lost on refresh, and submitted answers are kept in Supabase.
- **FE-4:** When every question, including follow-ups, has been answered and evaluated, the session is marked completed and its final score is calculated.
- **FE-5:** Each answer is evaluated by the OpenRouter LLM in the background right after it is submitted, while the next question is already shown. When an answer scores below 50, the LLM generates a similar, easier verification follow-up question on the same concept. The follow-up is asked next, labelled "Follow-up question", and increases the interview's question count. At most 3 follow-ups are asked per interview, and follow-ups do not get follow-ups of their own.
- **FE-6:** By comparing the original answer with the follow-up answer, the system classifies why the first answer was weak: "Knows concept, couldn't express it" (follow-up scores 50 or more), "Knowledge gap confirmed" (both score below 50) or "Bluffing / unsupported answer" (a long first answer with few required concepts and a weak follow-up). Weak answers beyond the follow-up limit are marked "Not verified".
- **FE-7:** When a follow-up proves the user knows the concept, the original question regains partial credit, up to 70% of the follow-up score. Each verdict is shown as a badge on the feedback screen.

## Module 8: Answer Evaluation & Scoring

- **FE-1:** Each answer gets an instant correctness score from a weighted rubric: required concepts and their keyword synonyms are matched, showing matched and missing concepts.
- **FE-2:** Before matching, text is normalized (punctuation and spacing) and whole terms are matched, so variants like "Quaid-e-Azam" and "Quaid e Azam" both count and partial-word false matches are avoided.
- **FE-3:** After the session, an OpenRouter LLM scores the semantic quality of each answer against the reference answer and returns strengths and constructive feedback.
- **FE-4:** The overall score combines correctness (50%) and semantic quality (50%).
- **FE-5:** If the AI evaluation fails, a correctness-only score is saved and marked as a fallback, so the session still completes.
- **FE-6:** Each question receives an individual score out of 100, and the interview result is shown as total points obtained over total points possible, with the percentage.

## Module 9: Feedback, Progress Tracking & Reports

- **FE-1:** The feedback screen shows the session's overall score breakdown, plus per-question scores, strengths, missing concepts and AI feedback.
- **FE-2:** The history screen lists all past sessions with topic, date, status and score, and shows the average score across completed sessions.
- **FE-3:** Users can open any past session to see its feedback again.
- **FE-4:** Bar charts show score trends across sessions and topics so users can see their improvement.
- **FE-5:** Users can export a session or progress report as a PDF to share with mentors.

## Module 10: Admin Dashboard & Question Bank Management

- **FE-1:** Display an admin dashboard with a welcome message and system statistics such as total users, active users, question banks, questions, weekly completed interviews and average score, using Supabase Postgres queries.
- **FE-2:** Highlight items needing attention on the dashboard, such as users inactive for 60+ days, failed PDF uploads and sessions scored without AI feedback.
- **FE-3:** Enable admins to create a question bank with multiple questions in one step, each with a difficulty level, reference answer and weighted concepts with keyword synonyms.
- **FE-4:** Support importing questions from CSV or JSON files, with a preview so admins can review them before saving.
- **FE-5:** Display question banks as tiles with delete, edit and add-question buttons. Deleting asks for confirmation, and a bank already used in interviews is archived instead of deleted to keep learner history intact.
- **FE-6:** Allow admins to edit any question in a bank, including its text, difficulty, reference answer, concepts, synonyms and weights, and to restore archived questions.
- **FE-7:** Display a list of all users with role, join date, last activity, session count and uploaded PDFs, with search and an Active/Inactive filter.
- **FE-8:** Allow admins to promote users to admin or remove admin rights through the Supabase service role. Admins cannot change their own role.
- **FE-9:** Allow admins to delete a single user, or all users inactive for 60+ days after a confirmation. This removes their account, interview history and uploaded PDFs from Supabase Storage.
- **FE-10:** Display question analytics ranking questions by learners' average score, with the most-missed concepts, to help admins improve unclear questions.
