# 7. The model fills in a form, code makes the cuts

**Decision.** A planning model never writes edit operations. It fills in a typed form: which moments must
stay or go, how tight the pace is, how long the video should be, what matters most. A deterministic cutter
turns that into frames. The result is compiled before the plan is shown, so the length on the card is the
real one.

**Why**

- A model that writes timestamps clips words. The cutter works from word times and loudness, so it cannot.
- "Never keep a punchline without its setup" is a rule in the cutter, checked by a test on random stories.
  A prompt can only ask for it.
- The same plan always gives the same edit.
- It limits what hostile text in footage can do. The worst case is a bad choice of moments, inside the
  selection, shown on a card before anything happens.

**Target length** is a constrained choice: the most valuable moments that fit, each together with everything
it depends on. A greedy pass plus one round of swaps reaches at least 75% of the best possible value on small
cases where the best can be worked out, and usually far more. An exact solver would add a dependency for
little gain, because the scores themselves are estimates.

**Attempts.** Wrong numbers, contradictions and edits that do not compile go back to the model with the exact
problem, at most three times in all. After that, or when the model is missing, slow, too expensive or down,
simple rules write the plan and the card says so.

**Scope.** A request about a selection is enforced twice: new cuts are trimmed to the selection, then the edit
before and after are compared and anything that changed outside it is refused. The comparison does not know
how the edit was made, so it also catches mistakes in our own code.
