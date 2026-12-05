"use client"

import Link from "next/link"

import { useRouter, useSearchParams } from "next/navigation"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import InterviewCamera, { type InterviewCameraHandle } from "@/screens/InterviewCamera"

type Topic = { id: string; name: string; description: string | null; bankSlug?: string }

type Question = {
  id: string
  prompt: string
  difficulty: string
  parent_question_id?: string | null
}

type Answer = {
  question_id: string
  answer_text?: string
  answer_source?: "written" | "voice"
  evaluation_status?: "pending" | "completed" | "fallback"
}

type Session = {
  id: string
  status: string
  started_at?: string
  topic: { name: string }
  questions: Question[]
  answers: Answer[]
}

type VoiceState = "idle" | "permission" | "recording" | "transcribing" | "retry"

const formatTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")

  const remainder = (seconds % 60).toString().padStart(2, "0")

  return `${minutes}:${remainder}`
}

async function readJsonResponse(response: Response) {
  const body = await response.text()
  try {
    return JSON.parse(body)
  } catch {
    const responsePath = response.url ? new URL(response.url).pathname : 'the request'
    const redirect = response.redirected ? ` (the request was redirected to ${responsePath})` : ''
    throw new Error(`Expected JSON from ${responsePath}, but the server returned HTTP ${response.status}${redirect}.`)
  }
}

export default function InterviewScreen({
  type: _type,
}: {
  type: "curated" | "content"
}) {
  const router = useRouter()

  const searchParams = useSearchParams()

  const sessionId = searchParams.get("session")

  const [session, setSession] = useState<Session | null>(null)

  const [topics, setTopics] = useState<Topic[]>([])

  const [selectedTopic, setSelectedTopic] = useState("")

  const [difficulty, setDifficulty] = useState("mixed")

  const [questionCount, setQuestionCount] = useState("8")

  const [availableQuestionCount, setAvailableQuestionCount] = useState<number | null>(null)

  const [answer, setAnswer] = useState("")

  const [answerSource, setAnswerSource] = useState<"written" | "voice">(
    "written",
  )

  const [voiceState, setVoiceState] = useState<VoiceState>("idle")

  const [recordingSeconds, setRecordingSeconds] = useState(0)

  const [elapsedSeconds, setElapsedSeconds] = useState(0)

  const [paused, setPaused] = useState(false)

  const [showExitDialog, setShowExitDialog] = useState(false)

  const [submitting, setSubmitting] = useState(false)

  const [starting, setStarting] = useState(false)

  const [speakingQuestion, setSpeakingQuestion] = useState(false)

  const [voiceSupported, setVoiceSupported] = useState(false)

  const [error, setError] = useState("")

  const [loadError, setLoadError] = useState("")

  // Answers are evaluated one by one in the background while the next question is shown.
  const [evaluating, setEvaluating] = useState(0)

  const [evaluationError, setEvaluationError] = useState("")

  const requestedEvaluations = useRef(new Set<string>())

  const recorder = useRef<MediaRecorder | null>(null)

  const cameraRef = useRef<InterviewCameraHandle | null>(null)

  const reportNavigationStarted = useRef(false)

  const chunks = useRef<Blob[]>([])

  const recordingStartedAt = useRef(0)

  // Browser SpeechRecognition (Chrome/Edge) for live preview; Whisper still gives the final text.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const speech = useRef<any>(null)

  const baseAnswer = useRef("")

  const liveSpeechUsed = useRef(false)

  // Background Whisper transcripts per question, sent with that answer's AI evaluation.
  const whisperTexts = useRef(new Map<string, Promise<string>[]>())

  // One microphone stream for the whole interview, so permission is asked once.
  const micStream = useRef<MediaStream | null>(null)

  const getMicStream = async () => {
    if (micStream.current?.getAudioTracks().some((track) => track.readyState === "live"))
      return micStream.current

    micStream.current = await navigator.mediaDevices.getUserMedia({ audio: true })

    return micStream.current
  }

  const startedAt = useRef(Date.now())

  const questionAudio = useRef<HTMLAudioElement | null>(null)

  const spokenQuestionIds = useRef(new Set<string>())

  // Bumped whenever question audio should stop, so late Piper responses are dropped.
  const speechRequest = useRef(0)

  const stopQuestionAudio = () => {
    speechRequest.current += 1

    questionAudio.current?.pause()

    questionAudio.current = null

    setSpeakingQuestion(false)
  }

  const finishAndOpenReport = useCallback(async (replace = false) => {
    if (!sessionId || reportNavigationStarted.current) return
    reportNavigationStarted.current = true
    await cameraRef.current?.stopAndSave()
    const href = `/dashboard/feedback?session=${sessionId}`
    if (replace) router.replace(href)
    else router.push(href)
  }, [router, sessionId])

  useEffect(() => {
    if (!sessionId) return

    void (async () => {
      try {
        const response = await fetch(`/api/sessions/${sessionId}`)

        const result = await readJsonResponse(response)

        if (!response.ok)
          throw new Error(result.error ?? "This interview could not be loaded.")

        if (result.session.status === "abandoned")
          throw new Error(
            "This interview session has expired. Start a new interview to continue.",
          )

        setSession(result.session)

        startedAt.current = result.session.started_at
          ? new Date(result.session.started_at).getTime()
          : Date.now()

        const savedAnswer = window.localStorage.getItem(
          `auxilio-answer-${sessionId}`,
        )

        if (savedAnswer) setAnswer(savedAnswer)
      } catch (loadErrorValue) {
        setLoadError(
          loadErrorValue instanceof Error
            ? loadErrorValue.message
            : "Session cannot load. Refresh and try again.",
        )
      }
    })()
  }, [sessionId])

  useEffect(() => {
    if (sessionId || !selectedTopic) return

    const controller = new AbortController()
    setAvailableQuestionCount(null)
    setError("")

    void (async () => {
      try {
        const selectedBankSlug = topics.find((topic) => topic.id === selectedTopic)?.bankSlug
        const query = selectedBankSlug
          ? `bankSlug=${encodeURIComponent(selectedBankSlug)}`
          : `topicId=${encodeURIComponent(selectedTopic)}`
        const response = await fetch(
          `/api/topics?${query}&difficulty=${encodeURIComponent(difficulty)}`,
          { signal: controller.signal, cache: "no-store" },
        )
        const result = await readJsonResponse(response)
        if (!response.ok)
          throw new Error(result.error ?? "Question availability could not load.")
        setAvailableQuestionCount(result.count ?? 0)
      } catch (availabilityError) {
        if (controller.signal.aborted) return
        setAvailableQuestionCount(null)
        setError(
          availabilityError instanceof Error
            ? availabilityError.message
            : "Question availability could not load.",
        )
      }
    })()
    return () => controller.abort()
  }, [difficulty, selectedTopic, sessionId, topics])

  useEffect(() => {
    if (sessionId) return

    void (async () => {
      try {
        const response = await fetch("/api/topics")

        const result = await readJsonResponse(response)

        if (!response.ok)
          throw new Error(result.error ?? "Topics could not load.")

        setTopics(result.topics ?? [])
      } catch (topicError) {
        setError(
          topicError instanceof Error
            ? topicError.message
            : "Network request failed. Try again.",
        )
      }
    })()
  }, [sessionId])

  useEffect(() => {
    setVoiceSupported(
      typeof window !== "undefined" &&
        "MediaRecorder" in window &&
        "mediaDevices" in navigator,
    )
  }, [])

  useEffect(() => {
    if (!session || session.status === "completed") return

    const timer = window.setInterval(() => {
      if (!paused)
        setElapsedSeconds(
          Math.max(0, Math.floor((Date.now() - startedAt.current) / 1000)),
        )
    }, 1000)

    return () => window.clearInterval(timer)
  }, [paused, session])

  useEffect(() => {
    if (voiceState !== "recording") return
    const timer = window.setInterval(() => {
      setRecordingSeconds(Math.floor((Date.now() - recordingStartedAt.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [voiceState])

  useEffect(() => {
    if (!session || !sessionId) return

    window.localStorage.setItem(`auxilio-answer-${sessionId}`, answer)
  }, [answer, session, sessionId])

  useEffect(() => {
    if (session && session.status === "completed") void finishAndOpenReport(true)
  }, [finishAndOpenReport, session])

  const answered = useMemo(
    () => new Set((session?.answers ?? []).map((item) => item.question_id)),
    [session],
  )

  const questionIndex = session
    ? session.questions.findIndex((question) => !answered.has(question.id))
    : -1

  const current =
    session && questionIndex >= 0 ? session.questions[questionIndex] : null

  const progress =
    session && current
      ? ((questionIndex + 1) / session.questions.length) * 100
      : 0

  const startPractice = async () => {
    if (!selectedTopic) return

    const requestedCount = Number(questionCount)
    if (!/^\d+$/.test(questionCount) || requestedCount < 1) {
      setError("Enter a whole number of questions greater than zero.")
      return
    }
    if (
      availableQuestionCount !== null &&
      requestedCount > availableQuestionCount
    ) {
      setError(
        `Only ${availableQuestionCount} question${availableQuestionCount === 1 ? "" : "s"} are available for this topic and difficulty.`,
      )
      return
    }

    setStarting(true)

    setError("")

    try {
      const response = await fetch("/api/sessions", {
        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({
          topicId: topics.find((topic) => topic.id === selectedTopic)?.bankSlug ? undefined : selectedTopic,
          bankSlug: topics.find((topic) => topic.id === selectedTopic)?.bankSlug,
          difficulty,
          questionCount: requestedCount,
        }),
      })

      const result = await readJsonResponse(response)

      if (!response.ok)
        throw new Error(result.error ?? "Could not start the interview.")

      router.push(`/dashboard/interview-curated?session=${result.session.id}`)
    } catch (startError) {
      setError(
        startError instanceof Error
          ? startError.message
          : "Network request failed. Try again.",
      )
    } finally {
      setStarting(false)
    }
  }

  const refreshSession = async () => {
    const refreshed = await fetch(`/api/sessions/${sessionId}`)

    const refreshedResult = await readJsonResponse(refreshed)

    if (!refreshed.ok)
      throw new Error(refreshedResult.error ?? "The next question could not load.")

    setSession(refreshedResult.session)
  }

  const evaluateAnswer = async (questionId: string) => {
    setEvaluating((count) => count + 1)

    setEvaluationError("")

    try {
      const transcripts = await Promise.all(whisperTexts.current.get(questionId) ?? [])

      whisperTexts.current.delete(questionId)

      const transcript = transcripts.join(" ").trim()

      const response = await fetch(
        `/api/sessions/${sessionId}/answers/${questionId}/evaluate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(transcript ? { transcript } : {}),
        },
      )

      const result = await readJsonResponse(response)

      if (!response.ok)
        throw new Error(result.error ?? "Your answer could not be evaluated.")

      if (result.completed) {
        await finishAndOpenReport()

        return
      }

      // Follow-ups are appended to the end of the interview, so the current draft is untouched.
      if (result.followUpAdded) await refreshSession()
    } catch (evaluateError) {
      requestedEvaluations.current.delete(questionId)

      setEvaluationError(
        evaluateError instanceof Error
          ? evaluateError.message
          : "Your answer could not be evaluated.",
      )
    } finally {
      setEvaluating((count) => count - 1)
    }
  }

  useEffect(() => {
    if (!session || session.status === "completed") return

    for (const item of session.answers) {
      if (
        item.evaluation_status !== "pending" ||
        requestedEvaluations.current.has(item.question_id)
      )
        continue

      requestedEvaluations.current.add(item.question_id)

      void evaluateAnswer(item.question_id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  // Re-runs evaluation for pending answers; on an already evaluated answer it just retries completing the session.
  const retryEvaluation = () => {
    const pending = session?.answers.filter(
      (item) => item.evaluation_status === "pending",
    )

    const targets = pending?.length ? pending : session?.answers.slice(-1)

    for (const item of targets ?? []) {
      requestedEvaluations.current.add(item.question_id)

      void evaluateAnswer(item.question_id)
    }
  }

  const submit = async (skip = false) => {
    if (!current) return

    if (!skip && !answer.trim()) {
      setError("Empty answer. Write or record an answer before submitting.")

      return
    }

    // Stop an active recording first, so its live text cannot leak into the next question.
    if (recorder.current?.state === "recording") {
      const instance = recorder.current
      // Without live speech, Whisper would fill the box after it is cleared, so that audio is discarded.
      if (skip || !liveSpeechUsed.current) {
        stopLiveSpeech()
        instance.onstop = null
        instance.stop()
        chunks.current = []
        setVoiceState("idle")
      } else {
        // onstop (set earlier) runs before this listener and queues the Whisper request.
        await new Promise((resolve) => {
          instance.addEventListener("stop", resolve, { once: true })
          stopRecording()
        })
      }
    }

    baseAnswer.current = ""

    if (skip) whisperTexts.current.delete(current.id)

    setSubmitting(true)

    setError("")

    try {
      const response = await fetch(`/api/sessions/${session!.id}/answers`, {
        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({
          questionId: current.id,

          answerText: skip ? "" : answer,

          skip,

          answerSource: skip ? "written" : answerSource,

          voiceMetadata:
            !skip && answerSource === "voice" ? { recordingSeconds } : undefined,
        }),
      })

      const result = await readJsonResponse(response)

      if (!response.ok)
        throw new Error(result.error ?? "Your answer could not be saved.")

      setAnswer("")

      setAnswerSource("written")

      window.localStorage.removeItem(`auxilio-answer-${session!.id}`)

      if (result.completed) {
        await finishAndOpenReport()
        return
      }

      // Skips are already complete; regular answers are refreshed as pending and evaluated in the background.
      await refreshSession()
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Network request failed. Try again.",
      )
    } finally {
      setSubmitting(false)
    }
  }

  const requestWhisper = async (audio: Blob) => {
    const form = new FormData()

    form.append("audio", audio, "answer.webm")

    const response = await fetch("/api/speech/transcribe", {
      method: "POST",
      body: form,
    })

    const result = (await readJsonResponse(response)) as { text?: string; error?: string }

    if (!response.ok)
      throw new Error(
        result.error ??
          "Whisper service unavailable. Try again or type your answer.",
      )

    return result.text?.trim() ?? ""
  }

  // Only for browsers without live speech recognition: Whisper fills the answer box.
  const transcribe = async (audio: Blob) => {
    setVoiceState("transcribing")

    try {
      const text = await requestWhisper(audio)

      if (!text)
        throw new Error("Transcription returned no text. Try recording again.")

      setAnswer(`${baseAnswer.current} ${text}`.trim())

      setAnswerSource("voice")

      setVoiceState("idle")
    } catch (transcriptionError) {
      setError(
        transcriptionError instanceof Error
          ? transcriptionError.message
          : "Transcription failed. Try again.",
      )

      setVoiceState("retry")
    }
  }

  const stopLiveSpeech = () => {
    if (!speech.current) return
    speech.current.onend = null
    speech.current.onresult = null
    speech.current.stop()
    speech.current = null
  }

  const startLiveSpeech = () => {
    const SpeechRecognitionCtor =
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition
    if (!SpeechRecognitionCtor) return

    const recognition = new SpeechRecognitionCtor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = "en-US"

    let committed = ""
    let live = ""

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      live = Array.from(event.results as ArrayLike<{ 0: { transcript: string } }>)
        .map((result) => result[0].transcript)
        .join("")
      setAnswer(`${baseAnswer.current} ${committed} ${live}`.replace(/\s+/g, " ").trim())
    }

    // Chrome ends recognition after a pause; restart while still recording.
    recognition.onend = () => {
      if (recorder.current?.state !== "recording") return
      committed = `${committed} ${live}`
      live = ""
      try {
        recognition.start()
      } catch {}
    }

    recognition.onerror = () => {}

    try {
      recognition.start()
      speech.current = recognition
    } catch {}
  }

  const stopRecording = () => {
    stopLiveSpeech()
    recorder.current?.stop()

    setRecordingSeconds(
      Math.floor((Date.now() - recordingStartedAt.current) / 1000),
    )
  }

  const beginRecording = async () => {
    if (!voiceSupported) {
      setError(
        "Microphone recording is not supported in this browser. Type your answer instead.",
      )

      return
    }

    if (voiceState === "retry") setError("")

    if (micStream.current?.getAudioTracks().some((track) => track.readyState === "live"))
      return requestMicrophone()

    setVoiceState("permission")
  }

  const requestMicrophone = async () => {
    try {
      const instance = new MediaRecorder(await getMicStream())

      chunks.current = []

      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data)
      }

      const questionId = current?.id ?? ""

      instance.onstop = () => {
        const audio = new Blob(chunks.current, { type: instance.mimeType || "audio/webm" })

        if (!liveSpeechUsed.current) return void transcribe(audio)

        // Live browser text stays in the box; Whisper runs in the background and goes to the AI evaluation.
        const queued = whisperTexts.current.get(questionId) ?? []
        whisperTexts.current.set(questionId, [
          ...queued,
          requestWhisper(audio).catch(() => ""),
        ])

        setVoiceState("idle")
      }

      recorder.current = instance

      recordingStartedAt.current = Date.now()

      setRecordingSeconds(0)

      instance.start()

      baseAnswer.current = answer

      startLiveSpeech()

      liveSpeechUsed.current = Boolean(speech.current)

      setAnswerSource("voice")

      setVoiceState("recording")
    } catch {
      setError(
        "Microphone permission denied. Allow microphone access in your browser settings, then try again.",
      )

      setVoiceState("idle")
    }
  }

  const speakQuestion = async (auto = false) => {
    if (!current) return

    stopQuestionAudio()

    const request = speechRequest.current

    setSpeakingQuestion(true)

    setError("")

    try {
      const response = await fetch("/api/speech/synthesize", {
        method: "POST",

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify({
          text: current.parent_question_id
            ? `Follow-up question. ${current.prompt}`
            : current.prompt,
        }),
      })

      if (!response.ok)
        throw new Error(
          "Question audio is unavailable. You can read the question instead.",
        )

      const blob = await response.blob()

      // The question changed or the screen closed while Piper was synthesizing.
      if (request !== speechRequest.current) return

      const audio = new Audio(URL.createObjectURL(blob))

      questionAudio.current = audio

      const finish = () => {
        URL.revokeObjectURL(audio.src)

        if (questionAudio.current === audio) setSpeakingQuestion(false)
      }

      audio.onended = finish

      audio.onpause = finish

      await audio.play()
    } catch (speechError) {
      if (request !== speechRequest.current) return

      setSpeakingQuestion(false)

      // Auto-play can be blocked by the browser; the Read aloud button still works.
      if (auto) return

      setError(
        speechError instanceof Error
          ? speechError.message
          : "Question audio is unavailable.",
      )
    }
  }

  // Read each question aloud once, when it first appears; afterwards only Read aloud replays it.
  useEffect(() => {
    if (!current) return

    if (spokenQuestionIds.current.has(current.id)) return

    spokenQuestionIds.current.add(current.id)

    void speakQuestion(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id])

  // Ask for the microphone once when the interview opens; if denied, Record answer asks again.
  useEffect(() => {
    if (!session?.id || session.status === "completed" || !voiceSupported) return

    getMicStream().catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, session?.status, voiceSupported])

  useEffect(
    () => () => {
      micStream.current?.getTracks().forEach((track) => track.stop())

      stopLiveSpeech()

      speechRequest.current += 1

      questionAudio.current?.pause()
    },
    [],
  )

  if (!sessionId) {
    return (
      <div
        className="min-h-screen p-8 md:p-12"
        style={{ background: "#EFF0F4" }}
      >
        <div className="mx-auto max-w-5xl">
          <div className="mb-8 flex items-start justify-between gap-6">
            <div>
              <p
                className="text-xs font-bold uppercase tracking-widest"
                style={{ color: "#6192FC" }}
              >
                Interview setup
              </p>
              <h1
                className="mt-2 text-4xl font-extrabold"
                style={{ color: "#11358B" }}
              >
                Set up your practice.
              </h1>
              <p
                className="mt-2 text-sm"
                style={{ color: "rgba(17,53,139,0.6)" }}
              >
                Choose a topic, decide how much ground to cover, and start when
                you are ready.
              </p>
            </div>
            <Link
              href="/dashboard"
              className="mt-3 text-xs font-bold"
              style={{ color: "#6192FC" }}
            >
              Back to home
            </Link>
          </div>
          <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            <section
              className="rounded-2xl bg-white p-6"
              style={{ border: "1px solid rgba(17,53,139,0.1)" }}
            >
              <h2 className="font-bold" style={{ color: "#11358B" }}>
                Interview focus
              </h2>
              <p
                className="mb-6 mt-1 text-xs"
                style={{ color: "rgba(17,53,139,0.55)" }}
              >
                Your answers are evaluated against the selected topic rubric.
              </p>
              <label
                className="mb-4 block text-xs font-bold"
                style={{ color: "#11358B" }}
              >
                Difficulty
                <select
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}
                  className="mt-2 w-full rounded-xl px-3 py-3 outline-none"
                  style={{
                    border: "1px solid rgba(17,53,139,0.14)",
                    color: "#11358B",
                  }}
                >
                  <option value="mixed">Mixed</option>
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Hard</option>
                </select>
              </label>
              <label
                className="mb-4 block text-xs font-bold"
                style={{ color: "#11358B" }}
              >
                Number of questions
                <input
                  type="text"
                  inputMode="numeric"
                  value={questionCount}
                  onChange={(event) => setQuestionCount(event.target.value)}
                  className="mt-2 w-full rounded-xl px-3 py-3 outline-none"
                  style={{
                    border: "1px solid rgba(17,53,139,0.14)",
                    color: "#11358B",
                  }}
                />
                <span
                  className="mt-1 block font-normal"
                  style={{ color: "rgba(17,53,139,0.5)" }}
                >
                  {!selectedTopic
                    ? "Select a topic to see how many questions are available."
                    : availableQuestionCount === null
                    ? "Checking available questions..."
                    : `${availableQuestionCount} question${availableQuestionCount === 1 ? "" : "s"} available for this topic and difficulty.`}
                </span>
              </label>
              {error && (
                <p className="mb-3 text-sm" style={{ color: "#b42318" }}>
                  {error}
                </p>
              )}
              {selectedTopic ? (
                <>
                  <p className="mb-2 text-xs font-bold" style={{ color: "#11358B" }}>
                    Topic: {topics.find((topic) => topic.id === selectedTopic)?.name}
                  </p>
                  <button
                    id="start-practice"
                    type="button"
                    onClick={() => void startPractice()}
                    disabled={starting || availableQuestionCount === null}
                    className="w-full rounded-xl py-3 text-sm font-bold disabled:opacity-50"
                    style={{ background: "#C7EF66", color: "#11358B" }}
                  >
                    {starting ? "Starting..." : "Start Practice"}
                  </button>
                </>
              ) : (
                <p
                  className="rounded-xl py-3 text-center text-sm font-semibold"
                  style={{ background: "rgba(97,146,252,0.1)", color: "#6192FC" }}
                >
                  Select a topic below to start
                </p>
              )}
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                disabled={starting}
                className="mt-3 w-full rounded-xl py-3 text-sm font-bold disabled:opacity-50"
                style={{ background: "#6192FC", color: "white" }}
              >
                Cancel
              </button>
            </section>
            <aside
              className="rounded-2xl bg-white p-6"
              style={{ border: "1px solid rgba(17,53,139,0.1)" }}
            >
              <span
                className="mb-6 inline-block rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  background: "rgba(97,146,252,0.12)",
                  color: "#6192FC",
                }}
              >
                Before you begin
              </span>
              <h3 className="font-bold" style={{ color: "#11358B" }}>
                Answer in your own words
              </h3>
              <p
                className="mb-5 mt-1 text-sm"
                style={{ color: "rgba(17,53,139,0.58)" }}
              >
                Explain your reasoning, trade-offs, and assumptions.
              </p>
              <h3 className="font-bold" style={{ color: "#11358B" }}>
                Voice is optional
              </h3>
              <p
                className="mb-5 mt-1 text-sm"
                style={{ color: "rgba(17,53,139,0.58)" }}
              >
                Record an answer, edit the transcript, and submit it as text.
              </p>
              <h3 className="font-bold" style={{ color: "#11358B" }}>
                Your draft is saved locally
              </h3>
              <p
                className="mt-1 text-sm"
                style={{ color: "rgba(17,53,139,0.58)" }}
              >
                A refresh will not immediately erase what you are writing.
              </p>
              <h3 className="mt-5 font-bold" style={{ color: "#11358B" }}>
                Pause or exit anytime
              </h3>
              <p
                className="mt-1 text-sm"
                style={{ color: "rgba(17,53,139,0.58)" }}
              >
                Submitted answers are saved, so you can return to the session later.
              </p>
            </aside>
          </div>
          <section className="mt-9">
            <h2 className="text-lg font-extrabold" style={{ color: "#11358B" }}>
              Choose a topic
            </h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {topics.map((topic) => {
                const selected = selectedTopic === topic.id
                return (
                  <button
                    type="button"
                    key={topic.id}
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedTopic(topic.id)
                      // The Start button sits in the panel above; bring it into view once it renders.
                      window.setTimeout(() => {
                        const start = document.getElementById("start-practice")
                        start?.scrollIntoView({ behavior: "smooth", block: "center" })
                        start?.focus({ preventScroll: true })
                      }, 0)
                    }}
                    className={`group relative flex min-h-44 flex-col rounded-3xl p-6 text-left transition-all duration-200 hover:-translate-y-1 hover:bg-[#6192FC] ${
                      selected ? "bg-[#11358B] ring-4 ring-[#C7EF66]" : "bg-[#11358B]"
                    }`}
                    style={{ boxShadow: "0 8px 28px rgba(17,53,139,0.16)" }}
                  >
                    {selected && (
                      <span
                        className="absolute right-5 top-5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold"
                        style={{ background: "#C7EF66", color: "#11358B" }}
                        aria-hidden="true"
                      >
                        ✓
                      </span>
                    )}
                    <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#6192FC] text-xl text-white transition-colors group-hover:bg-white group-hover:text-[#6192FC]">
                      ✦
                    </div>
                    <h3 className="text-xl font-bold text-[#EFF0F4]">
                      {topic.name}
                    </h3>
                    <p className="mt-2 flex-1 text-sm text-[rgba(239,240,244,0.72)] group-hover:text-white">
                      {topic.description ||
                        "System-curated interview question bank."}
                    </p>
                  </button>
                )
              })}
            </div>
            {!topics.length && !error && (
              <p
                className="mt-4 text-sm"
                style={{ color: "rgba(17,53,139,0.55)" }}
              >
                No curated topic banks are available yet.
              </p>
            )}
          </section>
        </div>
      </div>
    )
  }

  if (loadError)
    return (
      <div
        className="min-h-screen p-8 md:p-12"
        style={{ background: "#EFF0F4", color: "#11358B" }}
      >
        <div className="mx-auto max-w-xl rounded-2xl bg-white p-8">
          <h1 className="text-2xl font-bold">Session cannot load</h1>
          <p className="mt-3 text-sm" style={{ color: "rgba(17,53,139,0.65)" }}>
            {loadError}
          </p>
          <Link
            href="/dashboard"
            className="mt-6 inline-block rounded-xl px-4 py-3 text-sm font-bold"
            style={{ background: "#C7EF66" }}
          >
            Return to dashboard
          </Link>
        </div>
      </div>
    )

  if (!session)
    return (
      <div
        className="min-h-screen p-12"
        style={{ background: "#EFF0F4", color: "#11358B" }}
      >
        Loading your interview...
      </div>
    )

  return (
    <div className="min-h-screen" style={{ background: "#EFF0F4" }}>
      <div className="h-1" style={{ background: "rgba(97,146,252,0.15)" }}>
        <div
          className="h-full transition-all"
          style={{ width: `${progress}%`, background: "#C7EF66" }}
        />
      </div>
      <header
        className="border-b bg-white px-5 py-4 md:px-8"
        style={{ borderColor: "rgba(17,53,139,0.08)" }}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4">
          <div>
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: "#6192FC" }}
            >
              Topic: {session.topic.name}
            </p>
            <div
              className="mt-1 flex flex-wrap items-center gap-3 text-sm font-bold"
              style={{ color: "#11358B" }}
            >
              <span>Difficulty: {current?.difficulty ?? "Evaluating"}</span>
              <span>
                {current
                  ? `Question ${questionIndex + 1} of ${session.questions.length}`
                  : "Preparing the next question"}
              </span>
              <span>Progress {Math.round(progress)}%</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div
              className="rounded-xl px-4 py-2 text-center"
              style={{ background: "#EFF0F4" }}
            >
              <span
                className="block text-[10px] font-bold uppercase tracking-wider"
                style={{ color: "rgba(17,53,139,0.5)" }}
              >
                Time
              </span>
              <span
                className="font-mono text-lg font-bold"
                style={{ color: "#11358B" }}
              >
                {formatTime(elapsedSeconds)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPaused((value) => !value)}
              disabled={voiceState === "recording" || submitting}
              className="rounded-xl border px-4 py-2 text-sm font-bold disabled:opacity-50"
              style={{ borderColor: "rgba(17,53,139,0.16)", color: "#11358B" }}
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={() => setShowExitDialog(true)}
              className="rounded-xl px-4 py-2 text-sm font-bold"
              style={{ background: "#fee4e2", color: "#b42318" }}
            >
              Exit
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-5 p-5 md:p-8 lg:grid-cols-[0.72fr_1.28fr]">
        <div className="space-y-5">
          <InterviewCamera
            ref={cameraRef}
            sessionId={session.id}
            topicName={session.topic.name}
            enabled={session.status === "in_progress"}
          />
        </div>

        <div className="space-y-5">
          {current ? (
            <>
          <section
            className="rounded-2xl bg-white p-6"
            style={{ border: "1px solid rgba(17,53,139,0.1)" }}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                {current.parent_question_id && (
                  <span
                    className="mr-2 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
                    style={{ background: "#C7EF66", color: "#11358B" }}
                  >
                    Follow-up question
                  </span>
                )}
                <span
                  className="rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
                  style={{
                    background: "rgba(97,146,252,0.12)",
                    color: "#6192FC",
                  }}
                >
                  {current.difficulty}
                </span>
                <h1
                  className="mt-4 text-2xl font-extrabold leading-snug md:text-3xl"
                  style={{ color: "#11358B" }}
                >
                  {current.prompt}
                </h1>
              </div>
              <button
                type="button"
                onClick={() => void speakQuestion()}
                disabled={speakingQuestion || submitting}
                className="shrink-0 rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-50"
                style={{
                  background: "rgba(97,146,252,0.12)",
                  color: "#11358B",
                }}
              >
                {speakingQuestion ? "Playing..." : "Read aloud"}
              </button>
            </div>
          </section>
          <section
            className="rounded-2xl bg-white p-5"
            style={{ border: "1px solid rgba(17,53,139,0.1)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="answer"
                className="font-bold"
                style={{ color: "#11358B" }}
              >
                Your answer
              </label>
              <div className="flex items-center gap-2">
                <span
                  className="rounded-lg px-3 py-2 text-xs font-bold"
                  style={{
                    background:
                      voiceState === "recording" ? "#fee4e2" : "#EFF0F4",
                    color: voiceState === "recording" ? "#b42318" : "#11358B",
                  }}
                >
                  {voiceState === "recording"
                    ? `Recording ${formatTime(recordingSeconds)}`
                    : voiceState === "transcribing"
                      ? "Transcribing..."
                      : voiceState === "retry"
                        ? "Retry transcription"
                        : answerSource === "voice"
                          ? "Transcript inserted"
                          : "Ready"}
                </span>
                <button
                  type="button"
                  onClick={
                    voiceState === "recording"
                      ? stopRecording
                      : voiceState === "permission"
                        ? () => void requestMicrophone()
                        : () => void beginRecording()
                  }
                  disabled={
                    submitting ||
                    voiceState === "transcribing" ||
                    !voiceSupported
                  }
                  className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50"
                  style={{
                    background:
                      voiceState === "recording" ? "#b42318" : "#11358B",
                    color: "white",
                  }}
                >
                  {voiceState === "recording"
                    ? "Stop recording"
                    : voiceState === "permission"
                      ? "Allow microphone"
                      : voiceState === "retry"
                        ? "Retry transcription"
                        : "Record answer"}
                </button>
              </div>
            </div>
            {voiceState === "permission" && (
              <div
                className="mt-4 rounded-xl p-4 text-sm"
                style={{ background: "#eef5ff", color: "#11358B" }}
              >
                Microphone access is used only to record this answer. Allow it
                in your browser, then recording will start.
              </div>
            )}
            <textarea
              id="answer"
              value={answer}
              readOnly={voiceState === "recording"}
              onChange={(event) => {
                setAnswer(event.target.value)
                setAnswerSource("written")
                setError("")
              }}
              rows={10}
              placeholder={
                voiceState === "recording"
                  ? "Recording... speak your answer."
                  : "Write your answer here, or record one and edit the transcript."
              }
              className="mt-4 w-full resize-none rounded-2xl p-4 text-sm leading-relaxed outline-none"
              style={{
                border: "1.5px solid rgba(97,146,252,0.28)",
                color: "#11358B",
              }}
            />
            {error && (
              <div
                className="mt-3 rounded-xl p-3 text-sm"
                style={{ background: "#fff1f0", color: "#b42318" }}
              >
                {error}
              </div>
            )}
            {submitting && (
              <div
                className="mt-3 rounded-xl p-3 text-sm"
                style={{
                  background: "rgba(97,146,252,0.08)",
                  color: "#11358B",
                }}
              >
                Saving your answer...
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs" style={{ color: "rgba(17,53,139,0.5)" }}>
                You can edit this answer before submission.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void submit(true)}
                  disabled={submitting || voiceState === "transcribing"}
                  className="rounded-xl border px-4 py-3 text-sm font-bold disabled:opacity-50"
                  style={{ borderColor: "rgba(17,53,139,0.2)", color: "#11358B", background: "white" }}
                >
                  {submitting ? "Saving..." : "Skip question · 0 points"}
                </button>
                <button
                  type="button"
                  onClick={() => void submit()}
                  disabled={
                    submitting || !answer.trim() || voiceState === "transcribing"
                  }
                  className="rounded-xl px-6 py-3 text-sm font-bold disabled:opacity-50"
                  style={{ background: "#C7EF66", color: "#11358B" }}
                >
                  {submitting
                    ? "Saving..."
                    : questionIndex + 1 === session.questions.length
                      ? "Finish interview"
                      : "Submit answer"}
                </button>
              </div>
            </div>
          </section>
            </>
          ) : (
            <section
              className="rounded-2xl bg-white p-6"
              style={{ border: "1px solid rgba(17,53,139,0.1)" }}
              aria-live="polite"
            >
              <p className="font-bold" style={{ color: "#11358B" }}>
                Checking your answer...
              </p>
              <p className="mt-2 text-sm" style={{ color: "rgba(17,53,139,0.6)" }}>
                Your next question will appear here after evaluation.
              </p>
              {evaluationError && (
                <p className="mt-4 text-sm" style={{ color: "#b42318" }}>
                  {evaluationError}
                </p>
              )}
              {evaluating === 0 && (
                <button
                  type="button"
                  onClick={retryEvaluation}
                  className="mt-4 rounded-xl px-4 py-2 text-sm font-bold"
                  style={{ background: "#C7EF66", color: "#11358B" }}
                >
                  Retry evaluation
                </button>
              )}
            </section>
          )}
        </div>
      </main>

      {showExitDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2
              id="exit-title"
              className="text-xl font-bold"
              style={{ color: "#11358B" }}
            >
              Exit this interview?
            </h2>
            <p
              className="mt-3 text-sm leading-relaxed"
              style={{ color: "rgba(17,53,139,0.68)" }}
            >
              Your progress is saved. You can resume this interview later.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowExitDialog(false)}
                className="rounded-xl border px-4 py-2 text-sm font-bold"
                style={{
                  borderColor: "rgba(17,53,139,0.16)",
                  color: "#11358B",
                }}
              >
                Keep working
              </button>
              <button
                type="button"
                onClick={async () => {
                  await cameraRef.current?.stopAndSave()
                  router.push("/dashboard")
                }}
                className="rounded-xl px-4 py-2 text-sm font-bold"
                style={{ background: "#fee4e2", color: "#b42318" }}
              >
                Exit interview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
