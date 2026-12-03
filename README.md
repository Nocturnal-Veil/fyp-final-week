# Auxilio AI

## PDF RAG setup

Apply every Supabase migration in `supabase/migrations/` in numeric order. Curated practice reads the DevOps, Web Developer, AI Engineer, System Design, and QA Engineer bank tables directly; Computer Networks is intentionally excluded and untouched. `014_session_question_snapshots.sql` stores per-session question snapshots so `bigint` bank IDs work safely for answers and history; `015_fix_counterquestion_insertion.sql` fixes bank counterquestion insertion; and `016_interview_video_reports.sql` creates private storage and report metadata for recordings users choose to share with admins. The legacy `public.questions` table is still used by document-generated questions and some admin routes.

`005_document_rag.sql` enables pgvector, creates the private `documents` storage bucket, and adds the document/chunk tables and similarity function. Apply migrations `011` through `013` as well for the latest answer and question-bank schema.

Interview videos remain in the user's browser unless they choose **Report to admin** from Practice History. Submitting a report uploads that selected video to the private `interview-video-reports` bucket and shares the session report and transcript with admins.

Set the variables in `.env.local` from `.env.example`. `OPENROUTER_EMBEDDING_MODEL` defaults to `openai/text-embedding-3-small`; the configured OpenRouter account must support the embeddings endpoint and return 1536-dimensional vectors.

Authenticated users can upload PDFs up to 10 MB from `/dashboard/content`. The server verifies the PDF signature, extracts page text, chunks it with overlap, stores embeddings in Supabase Postgres, and generates document-grounded questions through the existing OpenRouter chat model.

## Local voice setup (without LiveKit)

The interview screen now records microphone audio in the browser, sends it to `/api/speech/transcribe`, and appends the Whisper transcript to the answer. The `Read aloud` button calls `/api/speech/synthesize` and plays Piper audio.

The local pipeline is:

```text
Browser microphone
  -> Next.js /api/speech/transcribe
  -> whisper.cpp HTTP server
  -> transcript
  -> existing /api/sessions/[sessionId]/answers route
  
Question text
  -> Next.js /api/speech/synthesize
  -> Piper executable
  -> browser audio playback
```

### Install the exact models

Use **whisper.cpp**, not the Python `openai-whisper` package, for this project. Download the English `base` GGML model and save it as:

```text
C:\models\whisper\ggml-base.en.bin
```

Download the Windows `whisper-server.exe` build from the whisper.cpp releases and place it at:

```text
C:\tools\whisper.cpp\whisper-server.exe
```

Download Piper for Windows and its English voice. Use:

```text
C:\tools\piper\piper.exe
C:\models\piper\en_US-lessac-medium.onnx
C:\models\piper\en_US-lessac-medium.onnx.json
```

The `.onnx` and `.onnx.json` files must be the matching pair from the same Piper voice release. Do not put executables or model files in this repository.

### Configure and start the services

Copy the example environment file:

```powershell
Copy-Item .env.example .env.local
```

Set these values in `.env.local`:

```dotenv
WHISPER_URL=http://127.0.0.1:9000/inference
WHISPER_LANGUAGE=en
PIPER_EXECUTABLE=C:\tools\piper\piper.exe
PIPER_MODEL_PATH=C:\models\piper\en_US-lessac-medium.onnx
PIPER_CONFIG_PATH=C:\models\piper\en_US-lessac-medium.onnx.json
```

Start Whisper in a separate PowerShell window:

```powershell
C:\tools\whisper.cpp\whisper-server.exe `
  -m C:\models\whisper\ggml-base.en.bin `
  --host 127.0.0.1 `
  --port 9000
```

Verify it is listening:

```powershell
Test-NetConnection 127.0.0.1 -Port 9000
```

Then start the app:

```powershell
npm run dev
```

Sign in, open an interview, click **Record answer**, speak, click **Stop recording**, and wait for the transcript. Click **Read aloud** to test Piper. Browser microphone access requires `localhost` or HTTPS.

`openai-whisper`, `faster-whisper`, and `transformers` are not required for this setup. `ggml-base.en.bin` is the right starting model for this English, CPU-friendly local flow; use a `small` GGML model later only if transcription quality is insufficient.
