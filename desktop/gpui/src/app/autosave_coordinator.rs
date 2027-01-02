//! The draft goes to the disk while it is being written: after a pause, or a
//! few seconds after the first words that are not there yet, since a writer
//! in full flow may not pause for a long time.

use super::*;
use std::time::Instant;

/// A pause in the writing long enough to store the draft.
const PAUSE: Duration = Duration::from_millis(700);
/// The longest that words wait for a pause.
const LONGEST_WAIT: Duration = Duration::from_millis(2500);

#[derive(Default)]
pub(super) struct Autosave {
    /// When the oldest words were written that are not stored yet.
    waiting: Option<Instant>,
    /// The write on its way. One at a time: words written meanwhile go with
    /// the next, and never hold up the ones before them.
    storing: Option<Task<()>>,
}

/// A draft as it was written to the disk.
struct Stored {
    id: Uuid,
    revision: u64,
    rich_revision: Option<u64>,
    result: anyhow::Result<(Manuscript, Statistics)>,
}

impl WritingRoom {
    pub(super) fn changed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.invalidate_rubric_context(cx);
        let document = self
            .documents
            .iter_mut()
            .find(|doc| doc.id == self.active)
            .unwrap();
        document.revision = document.revision.saturating_add(1);
        document.updated_at = timestamp();
        self.dirty = true;
        self.schedule_autosave(window, cx);
        cx.notify();
    }

    /// No whole-manuscript string, scan, Markdown parse, or file I/O here.
    fn schedule_autosave(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let now = cx.background_executor().now();
        let since = *self.autosave.waiting.get_or_insert(now);
        let wait = PAUSE.min((since + LONGEST_WAIT).saturating_duration_since(now));
        let timer = cx.background_executor().timer(wait);
        self.debounce = Some(cx.spawn_in(window, async move |this, cx| {
            timer.await;
            let _ = this.update_in(cx, |this, window, cx| this.store_draft(window, cx));
        }));
    }

    pub(super) fn stop_autosave(&mut self) {
        self.debounce = None;
        self.autosave = Autosave::default();
    }

    fn store_draft(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.autosave.storing.is_some() {
            return;
        }
        self.autosave.waiting = None;
        let snapshot = self.snapshot(cx);
        let store = self.store.clone();
        let id = snapshot.document.id;
        let revision = snapshot.document.revision;
        let rich_revision = snapshot.rich_revision;
        if let Some(editor) = &self.rich {
            editor.update(cx, |editor, _| editor.draft_captured());
        }
        let written = cx.background_executor().spawn(async move {
            let document = snapshot.materialize()?;
            let statistics =
                Statistics::for_body(&twyne_desktop::document_edit::visible_text(&document));
            store.save(&document)?;
            anyhow::Ok((document, statistics))
        });
        self.autosave.storing = Some(cx.spawn_in(window, async move |this, cx| {
            let stored = Stored {
                id,
                revision,
                rich_revision,
                result: written.await,
            };
            let _ = this.update_in(cx, |this, window, cx| this.draft_stored(stored, window, cx));
        }));
    }

    fn draft_stored(&mut self, stored: Stored, window: &mut Window, cx: &mut Context<Self>) {
        self.autosave.storing = None;
        if self.active != stored.id {
            return;
        }
        if let Some(editor) = &self.rich {
            let landed = stored.result.is_ok();
            editor.update(cx, |editor, cx| editor.draft_stored(landed, cx));
        }
        let written_since = self.active_document().revision != stored.revision;
        if written_since {
            self.schedule_autosave(window, cx);
        }
        match stored.result {
            Ok(_) if written_since => {}
            Ok((document, statistics)) => {
                self.preview = document
                    .workspace
                    .as_deref()
                    .map_or_else(
                        || document.body.clone(),
                        |workspace| workspace.content.html.clone(),
                    )
                    .into();
                *self
                    .documents
                    .iter_mut()
                    .find(|doc| doc.id == stored.id)
                    .unwrap() = document;
                self.statistics = statistics;
                if let Some(revision) = stored.rich_revision {
                    self.rich_saved_revision = revision;
                }
                #[cfg(target_os = "linux")]
                self.refresh_clipboard_context();
                self.refresh_math_source_base();
                self.sync_source_after_save(window, cx);
                self.dirty = false;
                self.refresh_rubric_context(cx);
                self.error = None;
                if let Err(error) = self.file_marked_composition(window, cx) {
                    self.error = Some(format!("Your marked note is still held: {error:#}"));
                }
                self.reconcile_marginalia(window, cx);
                self.automatic_revision_after_save(cx);
                if self.revision_view.is_some() {
                    self.refresh_revision_view(window, cx);
                }
                if self.proof_mode || self.split_view {
                    self.request_proof(false, window, cx);
                }
            }
            Err(error) => {
                self.error = Some(format!(
                    "Could not save your draft: {error:#}. Your text is still in this window. Retry Save or export a copy."
                ));
            }
        }
        cx.notify();
    }

    /// An explicit save has everything on the page.
    pub(super) fn dry_ink(&self, cx: &mut Context<Self>) {
        if let Some(editor) = &self.rich {
            editor.update(cx, |editor, cx| {
                editor.draft_captured();
                editor.draft_stored(true, cx);
            });
        }
    }
}
