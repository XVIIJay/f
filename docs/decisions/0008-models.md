# 8. Which model plans, and what it sees

**Decision.** One small interface, `LanguageModel.ask(prompt, form) -> filled form`, with two
implementations: Claude, and any server that speaks the common chat-completions protocol, such as a model on
your own machine. `OFFCUT_PLANNER` chooses. With no key and no setting, simple rules plan, so the app always
works.

**What leaves the machine.** With Claude: the transcript, the times and loudness of moments, and your requests.
In Studio mode also single pictures, when the model asks for them. Never the video or the sound. The default
Claude model needs 30-day data retention on the account that owns the key. With a local model or rules,
nothing leaves.

**Cost.** Describing the moments happens once per file and is cached. Planning reuses the same text, which the
API caches too. Every edit has limits for cost, tokens and time, checked before each request, and the real
use is stored with the plan and in `usage_events`.

**Refused requests.** Claude's server-side fallback is on: if the model declines a request, another Claude
model may answer it. Offcut records the price of the model that answered.

**Footage is data.** Speech goes to the model as quoted JSON inside a marked block, with `<` escaped, so it
cannot close the block. The request goes outside it. Anything the model returns is checked and shown as text.

**Embeddings** come from a small English model that runs on the CPU (all-MiniLM-L6-v2). They find passages by
meaning and spot repeated takes. Other languages work less well; a multilingual model is a one-class change.

**Voice.** Requests spoken into the microphone go to the same local speech model as the footage. The browser's
own speech input would send them to its maker.
