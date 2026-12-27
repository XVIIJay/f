# 5. Versions and who may change what

Every change is a new row in `edls` with a parent. Rows are never updated. `projects.head_edl_id` says
which version is open, so undo, redo and restore only move a pointer, and editing after an undo starts a
new line beside the old one instead of erasing it.

- A change names the version it was made on. If that is no longer the open one, the API answers 409 and
  the editor reloads and says so. Nothing is merged silently.
- Whatever a person touches is locked. A new AI pass keeps locked ops and fits its own cuts around them.
- Keeping footage the AI wanted to cut sets `enabled: false` on the op. The decision and its reason stay
  visible, and a later AI pass does not cut there again.
- The server sets `createdBy`, `reason` and `confidence` for existing ops. A client cannot rewrite them.
- Splits, markers and muted tracks are part of the EDL, so they are versioned and undone like cuts.

**Cost.** Each version stores the whole document, about 90 KB for 345 cuts. If heavy trimming makes that
matter, old unnamed versions can be stored as differences.
