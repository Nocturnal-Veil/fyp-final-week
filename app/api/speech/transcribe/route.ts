import { requireUser } from "@/lib/api-auth"

import { badRequest, routeError } from "@/lib/route-response"

import { NextRequest, NextResponse } from "next/server"

export const runtime = "nodejs"

export const dynamic = "force-dynamic"

const maxAudioBytes = 25 * 1024 * 1024

export async function POST(request: NextRequest) {
  try {
    await requireUser()

    const form = await request.formData()

    const audio = form.get("audio")

    if (!(audio instanceof File))
      return badRequest("Attach recorded audio in the audio field.")

    if (!audio.size) return badRequest("The recorded audio is empty.")

    if (audio.size > maxAudioBytes)
      return badRequest("The recorded audio must be smaller than 25 MB.")

    const configuredWhisperUrl = process.env.WHISPER_URL
    const whisperUrl = configuredWhisperUrl
      ? configuredWhisperUrl.endsWith("/inference")
        ? configuredWhisperUrl
        : `${configuredWhisperUrl.replace(/\/$/, "")}/inference`
      : undefined

    if (!whisperUrl) throw new Error("WHISPER_URL is missing.")

    const upstreamForm = new FormData()

    upstreamForm.append("file", audio, audio.name || "answer.webm")

    upstreamForm.append("response_format", "json")

    upstreamForm.append(
      "language",
      String(form.get("language") ?? process.env.WHISPER_LANGUAGE ?? "en"),
    )

    let response: Response
    try {
      response = await fetch(whisperUrl, {
        method: "POST",
        body: upstreamForm,
        signal: AbortSignal.timeout(120_000),
      })
    } catch {
      throw new Error(
        `Whisper service is unavailable at ${whisperUrl}. Start whisper-server.exe on port 9000.`,
      )
    }

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500)

      throw new Error(
        `Whisper service failed (${response.status}): ${detail || response.statusText}`,
      )
    }

    const contentType = response.headers.get("content-type") ?? ""

    const result = contentType.includes("application/json")
      ? (await response.json()) as { text?: string }
      : { text: await response.text() }

    // whisper.cpp marks silence and noise with tags like [BLANK_AUDIO]; they are not part of the answer.
    const text = result.text?.replace(/\[[A-Z_ ]+\]/g, " ").replace(/\s+/g, " ").trim()

    if (!text) throw new Error("Whisper returned an empty transcript.")

    return NextResponse.json({ text })
  } catch (error) {
    return routeError(error)
  }
}
