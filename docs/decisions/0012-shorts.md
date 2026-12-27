# 12. Shorts

**Decision.** A Short is a normal edit on its own branch of the same project. It can be changed with everything
the editor has, and the long video is never touched.

**Finding them.** Offcut tries every run of whole moments with the right length and scores five things: first line
(30%), ending (25%), making sense alone (20%), energy (15%) and looping (10%). A part that shares over 35% of its
footage with a better one, or means nearly the same (closeness 0.93), is dropped. At most ten are shown.

**Scores are estimates.** They say how well a part fits these five rules. The interface calls them that, next to
the list, and never speaks of views. Reasons quote the words that earned them, and weak points are shown too.

**Variants.** Up to three: in order, a stronger line first, or only the best part, with different caption styles.
A line is moved to the front as an `opening`, which the compiler plays first and skips later. If a part cannot be
understood alone, a short title gives the context.

**With a model,** it may suggest parts and titles. The code still checks length, whole sentences and overlap,
and computes the scores. What is said in the video is passed as data and cannot give instructions.
