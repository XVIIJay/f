# 11. Other picture shapes and the virtual camera

**Decision.** The shape is one setting of the edit (`aspect`), and what each shot shows is an ordinary edit
(`reframe`). One edit therefore renders in every shape, each framing can be changed, locked or undone, and going
back to the recording's own shape loses nothing.

**What the camera does.** People are looked for five times a second, once per recording. For each shot the
camera path is the solution of one equation: stay near the subject, pay for speed, and pay far more for
acceleration. Inside a calm zone nothing pulls, so the picture rests while somebody only moves a little. A face
that would be cut off pulls six times as hard. Shots in which nobody is found follow the movement in the picture.

**Layouts change only at cuts.** The compiler enforces this: it chooses one layout for each stretch of footage
that plays on without a jump. Facecam layouts need a second picture, so they are offered only where one was found.

**Correcting by hand.** Dragging the preview moves the subject from that frame to the end of the shot, with a
glide of 0.4 s. The shot is then locked, so framing everything again leaves it alone.

**Formats.** H.264, HEVC, AV1 and ProRes, all with BT.709 colour tags and the same checks. The finished pieces
are cached by shape and format, so a second shape does not repeat the first.
