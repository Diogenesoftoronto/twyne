//! Pictures on their way into the manuscript: chosen in the file dialog,
//! dropped on the page or pasted. Their files are read off the input thread,
//! and the page is asked again before anything goes into it.
use super::*;
use gpui_kit::{AnyElement, ExternalPaths};
use twyne_desktop::{
    consequence::{Consequence, docket},
    editor::{
        Command, EditorError, ImageAttributes, NodePath, OfferedPicture, RichDocument, RichEditor,
    },
    image_import::{load_image_bytes, load_image_file},
    image_inspector::{self, ImageInspector, ImageInspectorEvent},
};

#[derive(Default)]
pub(super) struct ImageHost {
    inspector: Option<Entity<ImageInspector>>,
    subscription: Option<Subscription>,
}

/// What came of reading the files.
struct ReadPictures {
    images: Vec<ImageAttributes>,
    /// Why the others stayed behind.
    refused: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct ImageFileRequest {
    request_id: Uuid,
    folio: Uuid,
    visit: u64,
    folio_revision: u64,
    editor: gpui_kit::EntityId,
    revision: u64,
    selection: Selection,
}

fn read(pictures: Vec<OfferedPicture>) -> ReadPictures {
    let mut read = ReadPictures {
        images: Vec::new(),
        refused: Vec::new(),
    };
    for picture in pictures {
        let (name, image) = match picture {
            OfferedPicture::File(path) => {
                let name = path.file_name().unwrap_or(path.as_os_str());
                (name.to_string_lossy().into_owned(), load_image_file(&path))
            }
            OfferedPicture::Copied { name, bytes } => {
                let image = load_image_bytes(&name, &bytes);
                (name, image.map(|image| image.attributes))
            }
        };
        match image {
            Ok(image) => read.images.push(image),
            Err(error) => read.refused.push(format!("{name}: {error:#}")),
        }
    }
    read
}

impl WritingRoom {
    pub(super) fn compositor_capabilities(&self) -> CompositorCapabilities {
        CompositorCapabilities {
            save_pdf: true,
            find: true,
            image_file: self.image_request.is_none(),
            margin_notes: self.marginalia.store.is_some()
                && self.margin.preflight.is_none()
                && self.rich.is_some()
                && !self.active_document().archived
                && !self.applying_source,
            version_history: self.revision_store.is_some(),
            outline: self.rich.is_some(),
            ..Default::default()
        }
    }

    fn image_target(&self, selection: Selection, cx: &App) -> Option<ImageFileRequest> {
        if self.library_route
            || self.settings_route
            || self.house_route
            || self.dossier.is_some()
            || self.source_mode
            || (self.proof_mode && !self.split_view)
            || self.active_document().archived
            || self.applying_source
            || self
                .source_session
                .as_ref()
                .is_some_and(|session| session.pending)
        {
            return None;
        }
        let editor = self.rich.as_ref()?;
        let view = editor.read(cx);
        if view.is_read_only() || view.selection() != selection {
            return None;
        }
        Some(ImageFileRequest {
            request_id: Uuid::new_v4(),
            folio: self.active,
            visit: self.revision_generation,
            folio_revision: self.active_document().revision,
            editor: editor.entity_id(),
            revision: view.revision(),
            selection,
        })
    }

    fn image_target_is_current(&self, target: ImageFileRequest, cx: &App) -> bool {
        self.image_target(target.selection, cx)
            .is_some_and(|current| {
                current.folio == target.folio
                    && current.visit == target.visit
                    && current.folio_revision == target.folio_revision
                    && current.editor == target.editor
                    && current.revision == target.revision
            })
    }

    pub(super) fn refresh_image_capabilities(&mut self, cx: &mut Context<Self>) {
        let capabilities = self.compositor_capabilities();
        if let Some(view) = &self.compositor {
            view.update(cx, |view, cx| view.set_capabilities(capabilities, cx));
        }
    }

    /// Ask for picture files, and put them in the place of the selection.
    pub(super) fn choose_image_file(
        &mut self,
        selection: Selection,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.ask_for_pictures(selection, None, window, cx);
    }

    /// Ask for the file of a picture that has none.
    pub(super) fn choose_lost_image(
        &mut self,
        path: NodePath,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Some(editor) = &self.rich {
            let selection = editor.read(cx).selection();
            self.ask_for_pictures(selection, Some(path), window, cx);
        }
    }

    fn ask_for_pictures(
        &mut self,
        selection: Selection,
        lost: Option<NodePath>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(target) = self.begin_image_request(selection, cx) else {
            return;
        };
        let picker = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: lost.is_none(),
            prompt: Some("Insert PNG, JPEG, GIF, or WebP images".into()),
        });
        cx.spawn_in(window, async move |this, cx| {
            let chosen = picker.await;
            let _ = this.update_in(cx, |this, window, cx| match chosen {
                Ok(Ok(Some(paths))) if !paths.is_empty() => {
                    let pictures = paths.into_iter().map(OfferedPicture::File).collect();
                    this.read_pictures(target, pictures, lost, window, cx);
                }
                Ok(Ok(_)) => {
                    if this.image_request == Some(target) {
                        this.image_request = None;
                        this.refresh_image_capabilities(cx);
                        cx.notify();
                    }
                }
                result => {
                    let error = anyhow::anyhow!("Could not open the image picker: {result:?}");
                    this.finish_image_request(target, Err(error), lost, window, cx);
                }
            });
        })
        .detach();
        cx.notify();
    }

    /// Pictures dropped on the page or pasted go in the place of `selection`.
    pub(super) fn take_offered_pictures(
        &mut self,
        pictures: Vec<OfferedPicture>,
        selection: Selection,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.image_request.is_some() {
            self.notice =
                Some("Another picture is still being read. Try again in a moment.".into());
            cx.notify();
            return;
        }
        if let Some(target) = self.begin_image_request(selection, cx) {
            self.read_pictures(target, pictures, None, window, cx);
        }
    }

    fn begin_image_request(
        &mut self,
        selection: Selection,
        cx: &mut Context<Self>,
    ) -> Option<ImageFileRequest> {
        if self.image_request.is_some() {
            return None;
        }
        let target = self.image_target(selection, cx)?;
        self.image_request = Some(target);
        self.refresh_image_capabilities(cx);
        Some(target)
    }

    fn read_pictures(
        &mut self,
        target: ImageFileRequest,
        pictures: Vec<OfferedPicture>,
        lost: Option<NodePath>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.image_request != Some(target) {
            return;
        }
        let mut snapshot = self.snapshot(cx);
        // A cloned shared tree is captured at the explicit file boundary. The
        // expensive conversion runs off the input thread and publishes no edit.
        snapshot.rich = self.rich.as_ref().map(|view| view.read(cx).snapshot());
        let place = lost.clone();
        let reading = cx.background_executor().spawn(async move {
            let read = read(pictures);
            if !read.images.is_empty() {
                let rich = snapshot.rich.take().ok_or_else(|| {
                    anyhow::anyhow!("The insertion point is no longer available.")
                })?;
                let mut candidate = RichEditor::new(rich);
                candidate.set_selection(target.selection)?;
                candidate.execute(change(candidate.document(), read.images.clone(), place)?)?;
                snapshot.rich = Some(candidate.document().clone());
                // The original Typst converter has its own source limit. A
                // valid upload must also fit that contract before it enters
                // live text, history or autosave.
                snapshot.materialize()?;
            }
            anyhow::Ok(read)
        });
        cx.spawn_in(window, async move |this, cx| {
            let read = reading.await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.finish_image_request(target, read, lost, window, cx);
            });
        })
        .detach();
        cx.notify();
    }

    fn finish_image_request(
        &mut self,
        target: ImageFileRequest,
        read: anyhow::Result<ReadPictures>,
        lost: Option<NodePath>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.image_request != Some(target) {
            return;
        }
        self.image_request = None;
        self.refresh_image_capabilities(cx);
        cx.notify();
        let read = match read {
            Ok(read) => read,
            Err(error) => {
                self.notice = Some(format!("Could not insert this image: {error:#}"));
                return;
            }
        };
        if !read.images.is_empty() {
            let Some(editor) = self
                .rich
                .clone()
                .filter(|_| self.image_target_is_current(target, cx))
            else {
                self.notice = Some("The insertion point changed while the image was opening. Choose the image again at the new position.".into());
                return;
            };
            let done = editor.update(cx, |editor, cx| {
                let command = change(editor.document(), read.images, lost)?;
                editor.execute(command, window, cx)
            });
            if let Err(error) = done {
                self.notice = Some(format!("Could not insert this image: {error}"));
                return;
            }
            if let Some(compositor) = &self.compositor {
                compositor.update(cx, |view, cx| view.close_image_panel(window, cx));
            }
            window.focus(&editor.read(cx).focus_handle(cx), cx);
        }
        if !read.refused.is_empty() {
            self.notice = Some(format!(
                "Could not insert this image: {}",
                read.refused.join("; ")
            ));
        }
    }

    /// Lies over the page while files are dragged across it, and says where a
    /// picture will be kept before it is let go.
    pub(super) fn drop_docket(&self, cx: &App) -> AnyElement {
        let colors = *palette(cx);
        let kept = "Kept in the manuscript on this device";
        div()
            .id("drop-docket")
            .test_support()
            .absolute()
            .inset_0()
            .invisible()
            .drag_over::<ExternalPaths>(|style, _, _, _| style.visible())
            .flex()
            .items_center()
            .justify_center()
            .border_2()
            .border_dashed()
            .border_color(rgb(colors.vermilion))
            .bg(rgb(colors.vermilion).opacity(0.07))
            .child(
                div()
                    .px(px(22.4))
                    .pt(px(16.))
                    .pb(px(14.4))
                    .flex()
                    .flex_col()
                    .items_center()
                    .gap(px(8.8))
                    .border_1()
                    .border_color(rgb(colors.vermilion))
                    .rounded(px(2.))
                    .bg(rgb(colors.paper_soft))
                    .shadow_lg()
                    .child(
                        div()
                            .px(px(12.))
                            .py(px(4.))
                            .rounded(px(2.))
                            .bg(rgb(colors.vermilion))
                            .text_color(rgb(colors.paper))
                            .font_family(twyne_desktop::theme::TYPEWRITER_FONT)
                            .text_size(px(11.52))
                            .child("DROP A PLATE"),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(7.2))
                            .font_family(twyne_desktop::theme::SERIF_FONT)
                            .text_size(px(14.08))
                            .italic()
                            .text_color(rgb(colors.ink_light))
                            .child(docket(
                                "drop-destination",
                                Consequence::Local,
                                None,
                                Some(kept.into()),
                                cx,
                            ))
                            .child(kept),
                    ),
            )
            .into_any_element()
    }

    /// The inspector, while a picture is chosen on a page to be written on.
    pub(super) fn image_overlay(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let editor = self
            .rich
            .clone()
            .filter(|_| self.page_can_be_written_on())?;
        let own = |tools: &&Entity<ImageInspector>| *tools.read(cx).editor() == editor;
        let inspector = match self.image.inspector.as_ref().filter(own) {
            Some(inspector) => inspector.clone(),
            None => {
                self.image = ImageHost::default();
                editor.read(cx).chosen_picture()?;
                let inspector = cx.new(|cx| ImageInspector::new(editor, window, cx));
                self.image.subscription = Some(cx.subscribe_in(
                    &inspector,
                    window,
                    |this, _, event: &ImageInspectorEvent, window, cx| match event {
                        ImageInspectorEvent::ChooseFiles => {
                            if let Some(editor) = &this.rich {
                                let selection = editor.read(cx).selection();
                                this.choose_image_file(selection, window, cx);
                            }
                        }
                        ImageInspectorEvent::Retry(path) => {
                            this.choose_lost_image(path.clone(), window, cx)
                        }
                        ImageInspectorEvent::Refused(reason) => {
                            this.error = Some(reason.clone());
                            cx.notify();
                        }
                    },
                ));
                self.image.inspector = Some(inspector.clone());
                inspector
            }
        };
        image_inspector::overlay(&inspector, self.writing_scroll.bounds(), cx)
    }
}

/// New pictures at the selection, or the file of the picture that had none.
fn change(
    document: &RichDocument,
    mut images: Vec<ImageAttributes>,
    lost: Option<NodePath>,
) -> Result<Command, EditorError> {
    let Some(path) = lost else {
        return Ok(Command::InsertImages(images));
    };
    let own = document
        .node(&path)
        .and_then(|node| node.as_element())
        .map(ImageAttributes::of)
        .ok_or(EditorError::UnsupportedStructure(
            "This picture is no longer in the manuscript",
        ))?;
    let read = images.remove(0);
    let image = ImageAttributes {
        src: read.src,
        aspect_ratio: read.aspect_ratio,
        offline: read.offline,
        upload_status: read.upload_status,
        upload_error: None,
        ..own
    };
    Ok(Command::SetImage { path, image })
}

#[cfg(all(test, feature = "ui-tests"))]
#[path = "image_tests.rs"]
mod image_tests;
