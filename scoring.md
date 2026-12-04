# Answer Evaluation and Scoring

Status: **Current implementation, reconciled 2026-12-04.** Section 0 is the authoritative description of the code now. Sections 1–6 preserve the original problem statement, proposal, and research; they are historical context, not a complete specification of the current algorithm.

## 0. Current scoring behavior

### 0.1 Rubrics and weights

Every question snapshot has a rubric in its `concepts` field. A rubric item is one answer fact or concept:

```ts
{
  name: "IP address",
  keywords: ["logical address"],
  weight: 60
}
```

- `name` is the canonical label shown in evaluation results.
- `keywords` are literal accepted terms/phrases for deterministic matching. Legacy `aliases` fields are also read as keywords.
- `weight` is the item's relative share of the question score. Weights do not have to add up to 100; only their proportions matter.
- A missing, zero, or negative weight is treated as `1`. A missing rubric is an empty rubric.

Rubric sources can prepare weights differently:

- Built-in bank tables (`devops_questions`, `webdev_questions`, `aiengineer_questions`, `systemdesign_questions`, `qaengineer_questions`) store structured concepts with names and keywords; every concept has weight `1`, so points count equally. Legacy string lists become equal-weight concepts.
- Admin-created banks use the same fields as those tables. The admin enters each concept as a name plus optional keywords; there is no weight input. The server drops duplicate concept names and sets every weight to `1` (equal shares). A concept may repeat words from the question (see "Terms that appear in the question" below).
- PDF-generated questions use one or two factual correctness factors with equal weights (`100 / factor count`) and their generated keywords.
- A stored counterquestion uses the relevant original concept's keywords and weight when its expected concept maps to a missing rubric concept.

See [`src/lib/scoring.ts`](src/lib/scoring.ts), [`src/lib/questionBanks.ts`](src/lib/questionBanks.ts), and [`src/lib/generateQuestions.ts`](src/lib/generateQuestions.ts).

### 0.2 Answer lifecycle: provisional score, then final score

1. **Submission saves an instant, deterministic estimate.** `scoreCorrectness` normalizes the answer and checks the rubric's concept names and keywords. The result is provisional; normal answers remain `evaluation_status = 'pending'`.
2. **The evaluation endpoint grades the saved answer.** The LLM returns a verdict for each rubric item—`covered`, `partial`, or `missing`—and evidence quoted from the candidate's answer. It does not choose a numeric score.
3. **The server computes one final answer score.** `scoreFromPoints` combines the rubric weights, validated evidence, keyword matches, and any exact reference-answer match. That final score replaces the provisional score in both `correctness_score` and `overall_score`; `semantic_score` remains `null`.
4. **If AI evaluation is unavailable, the answer uses deterministic scoring.** The keyword/reference scorer is rerun, the answer is marked `evaluation_status = 'fallback'`, and the session is marked as a fallback session. No AI-generated follow-up is available in this branch, though a matching saved bank counterquestion can still be selected.

A skipped question is saved as `[Skipped by candidate]` with a score of 0 and `evaluation_status = 'completed'`; it is not sent to the evaluator.

The score is rounded to two decimal places and clamped to the range 0–100. The report presents one score per answer, not an average of a keyword score and an AI score.

### 0.3 Deterministic matching

Before comparison, text is lowercased, punctuation and other non-alphanumeric characters are replaced with spaces, repeated whitespace is collapsed, and surrounding whitespace is trimmed. This makes capitalization, punctuation, and spacing differences insignificant.

For rubric keywords, matching is by whole word or phrase after normalization. For example:

| Rubric term | Answer text | Keyword match |
|---|---|---|
| `war` | `software` | No |
| `routing table` | `uses the routing table` | Yes |
| `TCP/IP` | `TCP IP` | Yes, after punctuation normalization |

#### Terms that appear in the question

A concept name or keyword that also appears (as a whole term, after normalization) in the question text is **never used for keyword matching**, in the instant score, the final score or fallback. Echoing the question therefore earns nothing by itself. Such a concept can still be earned through an AI `covered`/`partial` verdict backed by a real quote from the answer, or through its other keywords. Example: for "Explain binary search", the concept `binary search` with keyword `O(log n)` matches on `log n` but not on `binary search`.

In fallback mode (no AI), a concept whose every term appears in the question cannot be earned.

This is literal matching, not stemming, fuzzy matching, negation detection, or general semantic reasoning. A keyword appearing in a negated or incorrect sentence can still match; see the limitations below.

#### Exact reference-answer override

If the entire candidate answer equals the entire saved reference answer after normalization, it earns **100**, even if the answer's rubric is empty or the evaluator would otherwise mark a point missing. This is exact normalized equality—not substring matching and not paraphrase matching.

For example, `Transmission Control Protocol.` and ` transmission control protocol ` normalize to the same full string. `Transmission Control Protocol is connection-oriented` does not equal that reference answer.

#### Instant/provisional keyword score

For each rubric concept, the scorer checks the normalized concept name and keywords against the normalized answer using whole-term boundaries. Every matched concept earns its full weight; unmatched concepts earn zero:

```text
provisional score =
  100 × (sum of matched concept weights / sum of all concept weights)
```

If there are no concepts, a non-exact answer scores 0 in this deterministic path. The exact-reference override still applies.

### 0.4 Final rubric score with AI evidence

The evaluator is asked to return one point per rubric item:

| Verdict | Credit |
|---|---:|
| `covered` | 1.0 × weight |
| `partial` | 0.5 × weight |
| `missing` | 0 × weight |

Before applying the verdict, the server applies two deterministic safeguards:

1. **Saved keyword wins full credit.** If the candidate's answer contains the rubric's name or one of its saved keywords as a whole term/phrase (ignoring terms that appear in the question), that concept earns its full weight—even if the LLM returned `partial` or `missing`.
2. **Evidence must exist.** Otherwise, a non-empty evidence quote must be present in the normalized answer. A `covered` or `partial` verdict without a real quote receives zero. The quote is checked as a normalized substring; it does not have to repeat the rubric label. A missing or invalid quote cannot earn credit.

The final formula is:

```text
answer score =
  100 × sum(earned concept weights) / sum(all concept weights)

earned weight =
  full weight,  if a saved keyword matched
  verdict credit × weight, if valid evidence supports the verdict
  zero, otherwise
```

The exact-reference override is applied before these per-concept rules.

#### Worked weighted example

Rubric:

| Concept | Weight |
|---|---:|
| Logical addressing | 60 |
| Route selection | 40 |

Answer: `The network layer uses an IP address.`

Suppose `IP address` is a saved keyword for logical addressing, and the LLM says route selection is missing:

```text
(60 × 1.0 + 40 × 0) / 100 × 100 = 60
```

If the answer is `The network layer uses an IP address and chooses the path.`, it still matches the first keyword, but contains no saved keyword for route selection. If the LLM marks route selection `partial` and quotes `chooses the path` as valid evidence:

```text
(60 × 1.0 + 40 × 0.5) / 100 × 100 = 80
```

If no keyword matched and the LLM's quote is absent from the answer, that point earns zero even if the LLM labeled it `covered`.

#### Equal-weight example

With four equal rubric items, three covered and one partial:

```text
(1 + 1 + 1 + 0.5) / 4 × 100 = 87.5
```

### 0.5 Fallback scoring

If both configured OpenRouter evaluation attempts fail, time out, or return an unusable evaluation, the system:

- recalculates from the saved reference answer and literal rubric keywords;
- sets `correctness_score` and `overall_score` to that deterministic result;
- stores deterministic matched/missing concept lists;
- marks the answer as `fallback`, with a notice that AI feedback was unavailable.

Fallback scoring does not infer a paraphrase unless it is an exact normalized reference answer or includes a saved concept name/keyword. If the deterministic score is 100, a follow-up is suppressed. A saved bank counterquestion may still be selected for remaining gaps; no new AI-generated follow-up is created without a successful AI response.

## 0.6 Follow-up selection and grading

### When a follow-up can be asked

Follow-up selection happens **after final grading**, never from the submission-time provisional score. The current rules are:

1. A final score of **100** suppresses follow-ups, regardless of an earlier provisional miss or a model-generated suggestion.
2. A saved bank counterquestion is selected when its configured expected concepts match concepts still missing from the final rubric result. For a score from 50 up to (but not including) 100, this targeted match is required.
3. If the final score is **below 50**, a saved counterquestion may be used for the weak answer even if its expected concept cannot be mapped cleanly. If no suitable saved counterquestion is selected, a valid AI-generated follow-up may be used.
4. A question that is itself a follow-up cannot create another follow-up. The interview also observes the question's per-parent limit and a maximum of three follow-ups across the session.
5. Generated follow-ups are made easier: advanced becomes intermediate; other difficulty levels become beginner. The follow-up is stored as a session question with its own reference answer, rubric concepts, and parent-question link.

The under-50 rule is a strict comparison: `49.99` is weak; `50` is not. A saved targeted counterquestion can still be asked for a score of 50–99 when a specific expected concept remains missing.

### How the follow-up answer is graded

A follow-up is a real question with its **own** `reference_answer` and `concepts` rubric. Its answer goes through the same submission, final-evaluation, exact-reference, keyword, evidence, and fallback rules as any other answer. It does not inherit the parent's final score.

- A generated follow-up's one or two correctness factors receive equal weights.
- A saved counterquestion inherits the weights and keywords of mapped missing concepts. If a weak answer allows an unmapped expected concept, the fallback rubric uses those expected names with no keyword aliases.
- Therefore, a correct saved keyword in the follow-up answer can earn full credit even if the evaluator disagrees. A normalized exact match to the follow-up's saved reference answer earns 100.

Example: a follow-up rubric has two equally weighted concepts. The answer matches one concept's keyword and misses the other, so it earns 50. If the entire answer matches the saved reference answer after normalization, it earns 100.

### Follow-up verdict, recovery, and session score

Follow-up scores are used to verify a weak original answer; they are **not averaged as additional questions** into the session score.

For an original answer below 50:

| Follow-up outcome | Original verdict | Recovered original score |
|---|---|---:|
| Follow-up score is 50 or higher | `knows_concept` | `min(100, original + 0.7 × follow-up)` |
| Follow-up score is below 50 | `gap_confirmed` | No recovery |
| No follow-up was asked | `not_verified` | No recovery |

When the follow-up also scores below 50, a long original answer is labeled `unsupported` instead of `gap_confirmed` if it has at least 60 whitespace-separated words and its final correctness score is below 50.

Examples:

```text
Original 30, follow-up 80:
recovered = min(100, 30 + 0.7 × 80) = 86

Original 45, follow-up 60:
recovered = min(100, 45 + 0.7 × 60) = 87

Original 45, follow-up 100:
recovered = min(100, 45 + 0.7 × 100) = 100
```

The completed session score is the arithmetic mean of **original questions only**, substituting a recovered score where one exists. Thus, original scores 86 (recovered) and 80 produce a session score of 83. A follow-up to an original that scored 50 or more does not create a recovery verdict; its score remains visible on that follow-up answer but does not change the original-question average.

### What changed from the earlier implementation

The rubric-based design remains: concepts are weighted, the AI assesses each concept with evidence, and code—not the AI—calculates the numeric score. The fixes below changed how that design is applied:

| Earlier behavior / defect | Current behavior |
|---|---|
| The submission endpoint could insert a saved counterquestion using the provisional keyword score, before AI evaluation completed. | Submission only saves the provisional score. Follow-up selection waits for final grading. |
| A previously inserted counterquestion could remain even if final evaluation gave the original answer 100. | A final score of 100 always suppresses a follow-up. |
| An exact reference answer could be under-scored if the rubric or AI verdict did not recognize it. | A normalized exact full-answer/reference match earns 100. |
| A literal saved keyword could be contradicted by an AI `missing` verdict. | A saved keyword match earns that concept's full weight and cannot be reduced by the verdict. |
| A correct answer to a follow-up could fail to earn its own rubric credit if the AI verdict disagreed. | Follow-ups use their own rubric and the same exact-reference and keyword overrides as original questions. |
| A poor follow-up could appear not to affect a 100-point session because follow-ups are not separate items in the session average. | False follow-ups are prevented for correct originals; a valid follow-up can recover a weak original through the explicit recovery formula above. |

These updates apply to newly evaluated answers. Previously completed sessions are not automatically rescored or have their saved follow-up rows removed.

### Current implementation limitations

- Literal keyword matching checks presence, not context or negation. A matching term in a false or negated sentence can receive full concept credit.
- Deterministic matching does not stem words (`table` and `tables` are not automatically equivalent); add needed variants to keywords or rely on AI evidence evaluation.
- Exact-reference credit requires the entire normalized answer to equal the entire normalized reference answer.
- In fallback mode, unlisted paraphrases generally do not receive credit because the AI evaluator is unavailable.
- A partial concept is included in `matched_concepts` because it earned non-zero credit; inspect the numeric score and the `missing_concepts` list together.

For the implementation, see [`src/lib/scoring.ts`](src/lib/scoring.ts), [`src/lib/evaluateAnswer.ts`](src/lib/evaluateAnswer.ts), [`src/lib/followUps.ts`](src/lib/followUps.ts), [`src/lib/verification.ts`](src/lib/verification.ts), [`src/lib/completeSession.ts`](src/lib/completeSession.ts), and the answer routes under [`app/api/sessions`](app/api/sessions).

## 0.7 Historical scoring examples (2026-11-19)

These examples record the earlier review and are not a benchmark for every current rubric:

| Question | Answer | Earlier result | Updated example result |
|---|---|---:|---:|
| How many bits are in an IPv4 address? | `thirty-two bits long` | 50 | 100 |
| Default port for HTTP? | `port 443` (wrong) | 50 | 0 |
| Git merge vs. rebase (3 points) | Paraphrase covering 2 points | — | 67 |

The current algorithm may differ where the actual rubric weights, saved keywords, exact reference answer, or evidence differ.


## 1. Historical problem: FYP committee objection

The following example describes the earlier scoring implementation:

| | |
|---|---|
| Question | Which layer of the OSI model is responsible for routing? |
| Answer | network layer |
| Rubric (correct words) | `Network layer`, `Layer 3`, `routing` — 33.3 points each |
| Correctness (keywords) | 33 (only "network layer" matched) |
| Semantic (LLM) | 100 |
| Overall | (33 + 100) / 2 = **67** |

Session level: correctness 23%, semantic 67%.

### Why the earlier algorithm was unfair

1. **Synonyms count as separate required facts.** "Layer 3" is another name for "Network layer". Requiring both makes the learner say the same thing twice.
2. **Words from the question are required in the answer.** "routing" is part of the question. A correct, natural answer never repeats it.
3. **Two scores that disagree are averaged.** If one grader says 33 and the other 100, one is wrong. The 50/50 average produces a number neither grader supports, which is how "23% correctness vs 67% semantic" appears.

Old code: `toCorrectWords` in `src/lib/scoring.ts` gives every word an equal share and no aliases, and the overall score blended correctness 50% and semantic 50%. Both issues are fixed by section 0.

## 2. Historical proposal: one score from key points

### Step 1: rubric = key points, not words

Each key point is one fact the answer must contain, with its accepted wordings:

```text
Q: Which layer of the OSI model is responsible for routing?
Key point 1: "Network layer"   aliases: Layer 3, L3   → 100%
```

A harder question has several key points, for example:

```text
Q: How does the network layer deliver a packet?
Key point 1: IP / logical addressing                → 33.3%
Key point 2: path selection using routing tables    → 33.3%
Key point 3: router is the device that does it      → 33.3%
```

Rules:
- One key point = one fact. Synonyms go into aliases, not into new key points.
- Words that already appear in the question are never required.
- **In the proposal, weights are equal: each key point gets `100 / number of key points`.** The admin never types a weight or ranks key points. This matches what admin banks already do today (`toCorrectWords` in `src/lib/scoring.ts`), but current structured rubrics may supply unequal weights as described in section 0.
### Step 2: the LLM checks each key point and does not pick a 0–100 number

For each key point the LLM returns:
- a verdict: `covered`, `partial`, or `missing`
- the **exact quote** from the learner's answer that supports it

The key point text is a **description of the fact, not a phrase to match**. The LLM is asked "does the answer say this, in any wording?", so paraphrases count:

```text
Key point 2: path selection using routing tables
Answer:      "path will be selected from routing tables"

LLM → covered
      quote: "path will be selected from routing tables"
```

### Step 3: the score is plain arithmetic in code

```text
score = Σ weight × verdict value
        covered = 1, partial = 0.5, missing = 0
```

The LLM never decides the number. It only finds evidence for each key point.

### Step 4: keyword matching becomes the safety net

- **Evidence check:** if the LLM says `covered` but its quote is not found in the answer, reject that verdict. *(Implemented: the point scores 0; no per-point keyword retry.)* The check only confirms the quote **exists in the learner's answer**, which stops the LLM from inventing evidence. It does not require the quote to use the key point's words, so paraphrases still pass.
- **Fallback:** if the LLM is unavailable, score with keyword/alias matching alone and label the result "approximate".
- **Fallback keywords are short anchor terms, not full phrases.** For key point 2 the anchor is `routing table`, so "path selection using routing tables" and "path will be selected from routing tables" both match. Matching ignores plurals ("table" = "tables").

#### How the evidence check works: three cases

Think of the LLM as a teaching assistant with one rule: "If you say the student wrote something, point to the exact line in their answer." The code then checks that the line is really there (ignoring capital letters, punctuation and extra spaces).

Key point: **path selection using routing tables**

**Case 1: the student paraphrases. The verdict is accepted.**

```text
Answer: "the path will be selected from routing tables"
LLM:    covered, quote = "path will be selected from routing tables"
Check:  is the quote in the answer? YES → accept "covered"
```

The student never wrote the key point's words, but the meaning matches and the quote is real.

**Case 2: the LLM makes up evidence. The verdict is rejected.**

```text
Answer: "the network layer sends packets"
LLM:    covered, quote = "uses routing tables to pick the path"
Check:  is the quote in the answer? NO → reject, point = 0
```

The student never mentioned routing tables. The LLM invented the quote, for example by mixing up the reference answer with the student's answer. The code rejects the verdict and gives the point 0.

**Case 3: the student doesn't mention the point. The verdict is accepted.**

```text
Answer: "the network layer sends packets"
LLM:    missing, no quote
Check:  nothing to verify → accept "missing"
```

The check only matters when the LLM says "the student said it". A "missing" verdict has no quote to check.

| | Student's answer | LLM says | LLM's quote | Quote in the answer? | Result |
|---|---|---|---|---|---|
| Case 1 | "path will be selected from routing tables" | covered | "path will be selected from routing tables" | ✅ Yes | Point given |
| Case 2 | "the network layer sends packets" | covered | "uses routing tables to pick the path" | ❌ No, invented | LLM ignored, point = 0 |
| Case 3 | "the network layer sends packets" | missing | none | nothing to check | Point = 0 |

**Rule: the LLM can only give a point if it proves the student actually wrote it.**

**What the check cannot catch:** a real quote that the LLM misjudges. For example, "routing tables are stored in switches" exists in the answer but does not describe path selection. This is handled by showing the quote on the results screen and by the human-graded agreement test (section 3).

### Step 5: depth and clarity are reported, not scored

Explanation quality (e.g. "Good", "Needs more detail") is shown as feedback but not blended into the score. A short, correct answer to a factual question gets 100. When a question asks for depth ("Explain…", "Compare…"), the extra content is added to the rubric as key points.

### Worked example (same question)

| Key point | Verdict | Quote | Points |
|---|---|---|---|
| Network layer (aliases: Layer 3, L3) | covered | "network layer" | 100 |
| **Score** | | | **100** |

## 3. Historical answers for the committee

> **Overall:** The LLM only reads the answer and finds evidence for each rubric point. It never sets the number. The score is deterministic arithmetic over those findings, every "covered" verdict must quote the learner's own words, and if the LLM fails the system falls back to keyword matching.

> **"Who decides the weights?"** Nobody. Every key point counts equally: 100 divided by the number of key points. No percentages are typed by hand.

> **"What if the learner uses different words?"** Key points are checked by meaning, not wording. The LLM must quote the learner's own sentence as proof, and the system verifies that sentence exists in the answer. Keywords are only used when the LLM is unavailable.

### Likely follow-up objections

| Objection | Answer |
|---|---|
| "The LLM can give different verdicts for the same answer." | Temperature 0. Each key point gets only covered / partial / missing, so variation is small. Verdicts are stored, so a score never changes after it is given. |
| "What if the LLM marks a wrong answer as covered?" | It must quote the learner's words, and the quote is shown on the results screen. Anyone can check that the quote really states the fact. |
| "What if the learner writes extra wrong facts?" | There is no penalty, so they do not lower the score. The LLM points them out in the feedback instead. |
| "How do you know the scores are fair?" | Grade 30–50 answers by hand, run them through the system, and report how often the two agree. One table like this in the testing chapter is strong evidence. |

## 4. Historical implementation checklist at proposal stage

| Area | Change | Status |
|---|---|---|
| `src/lib/scoring.ts` | `scoreFromPoints` with evidence check | Done |
| `src/lib/evaluateAnswer.ts` | Per-point verdicts and quotes instead of `semanticScore`; backup model | Done |
| Evaluate route | One score, no 50/50 blend | Done |
| `FeedbackScreen.tsx` | Correctness/semantic bars removed | Done |
| Existing banks and Computer Networks CSV | Question words removed; System Design/DevOps rewritten | Done (data) |
| Alias groups, admin "key point + aliases" UI | Admin form takes a fact + comma-separated keywords per point; equal weights set by the server | Done (2026-12-04) |
| PDF-generated rubrics | Already factors with keywords; scored the same way | No change needed |

## 5. Comparison with other platforms

Researched 2026-10-29. Except for the Huru, Careerflow and Big Interview help pages, most sources are marketing pages or third-party listings. No platform publishes exact weights or algorithms.

| Platform | What it scores | Scale / output | Checks facts? |
|---|---|---|---|
| Huru.ai | Each answer on 5 criteria: relevance, structure, specificity, impact, articulation. Relevance is checked against the key points an interviewer looks for. | 0–100 per answer. Live-interview score is 70% answer quality + 30% conversation skills, with a verdict from "Keep practicing" to "Outstanding". | Not stated. Matches key points, does not claim fact verification. |
| Google Interview Warmup | Job terms, talking points and most-used words in the answer | No number; shows which talking points were covered | No |
| Careerflow.ai | Understanding, depth of reasoning, relevance, examples. Content only, no tone or body language. | Each criterion rated on 5 levels (Weak → Exceptional); average mapped to a grade: >75 A+, 51–75 B+, 21–50 C+, ≤20 D | Not stated |
| Big Interview | Mostly delivery: pace, filler words, pauses, eye contact, "power words", length | Bronze / Silver / Gold medal with a category breakdown | No; content judging not documented |
| Yoodli | Tone, pacing, content delivery | No published rubric | No |
| Final Round AI | "Main criteria" covered; 80 = main points covered, could be more specific | 0–100, criteria not published | Not stated |

Couldn't find scoring details for Exponent, Hello Interview or interviewing.io.

### What this means for Auxilio AI

1. **No platform averages a keyword score with an LLM score.** The 50/50 blend is what the committee questioned. Huru, the closest match, scores content against key points, which is the approach in section 2.
2. **Content counts more than presentation.** Huru gives answer quality 70%; Careerflow ignores delivery completely.
3. **Rating levels instead of free numbers.** Careerflow rates each criterion on named levels instead of asking for 0–100. Same idea as the covered / partial / missing verdicts here.
4. **Auxilio AI is different, and that is a strength.** These platforms mainly coach behavioural and communication skills. Auxilio AI asks technical questions with right answers, and none of them claim to check facts. "We check facts against a rubric and show the evidence" sets the project apart.
5. **Research backs checklist rubrics** (based on paper abstracts):
   - LLMs grade most reliably with checklist-style rubrics, and agree least with human graders on open analytic or evaluative judgements ([arXiv 2505.04645](https://www.arxiv.org/pdf/2505.04645)).
   - Good analytic rubrics bring LLM grading closer to human grading ([arXiv 2407.18328](https://arxiv.org/abs/2407.18328)).
   - LLM judges are sensitive to synonym substitution, which supports listing aliases explicitly in each key point ([arXiv 2601.08843](https://arxiv.org/abs/2601.08843)).

### Sources

- [Huru.ai](https://huru.ai)
- [Grow with Google Interview Warmup](https://grow.google/interview-warmup)
- [Dice: Google's AI interview tool review](https://insights.dice.com/2022/05/24/googles-a-i-job-interview-practice-tool-how-well-does-it-work/)
- [Careerflow: calculating mock interview verdicts](https://help.careerflow.ai/en/articles/12663445-calculating-mock-interview-verdicts)
- [Big Interview AI feedback FAQ](https://omjsupport.biginterview.com/en/article/faq-ai-feedback-dfr8q1/)
- [SIU Big Interview AI brochure](https://careerservices.siu.edu/_common/documents/interviewing/ai-brochure.pdf)
- [Yoodli: top AI tools for interview prep](https://yoodli.ai/blog/the-top-ai-tools-for-interview-preparation)
- [Final Round AI: interview scoring glossary](https://www.finalroundai.com/glossary/interview-scoring)
- [Karat: human + AI technical interview rubrics](https://karat.com/resource/human-ai-technical-interview-rubrics/)
- [arXiv 2505.04645](https://www.arxiv.org/pdf/2505.04645), [arXiv 2407.18328](https://arxiv.org/abs/2407.18328), [arXiv 2601.08843](https://arxiv.org/abs/2601.08843), [arXiv 2504.05239](https://arxiv.org/abs/2504.05239)

## 6. Open questions

- ~~Should `partial` exist?~~ Implemented with `partial` = half credit.
- Who writes the aliases: the admin only, or the LLM suggests and the admin approves?
- How should old session scores be shown once the algorithm changes?
- Should explanation quality ever affect the score for "Explain…" questions, or stay feedback-only?
