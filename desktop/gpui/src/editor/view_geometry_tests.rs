//! The web editor's own manuscript, laid out natively and held against the
//! boxes recorded by `fixtures/editor/capture-geometry-web.ts`.

use gpui_kit::test::TestWindowExt;
use gpui_kit::{AnyWindowHandle, HeadlessAppContext};
use serde_json::Value;

use super::*;

struct Paper(Entity<RichEditorView>);
impl Render for Paper {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().w_full().p(px(40.)).child(self.0.clone())
    }
}

fn reference() -> Value {
    serde_json::from_str(include_str!(
        "../../fixtures/editor/geometry-web-reference.json"
    ))
    .unwrap()
}

/// A manuscript on a page as wide as the web editor's, in the real typefaces.
fn paper(html: &str, width: f32) -> (HeadlessAppContext, AnyWindowHandle, Entity<RichEditorView>) {
    let document = RichDocument::from_html(html).unwrap();
    let mut app = HeadlessAppContext::with_asset_source(
        gpui_kit::platform::current_platform(true).text_system(),
        Arc::new(crate::assets::TwyneAssets),
    );
    app.update(|cx| {
        gpui_kit::init(cx);
        crate::theme::apply(cx).unwrap();
    });
    let mut view = None;
    let window: AnyWindowHandle = app
        .open_window(size(px(width + 80.), px(2400.)), |_, cx| {
            let editor = cx.new(|cx| RichEditorView::new(document, cx));
            view = Some(editor.clone());
            cx.new(|_| Paper(editor))
        })
        .unwrap()
        .into();
    app.update_window(window, |_, window, cx| window.render_frame(cx))
        .unwrap();
    (app, window, view.unwrap())
}

fn number(value: &Value) -> f32 {
    value.as_f64().unwrap() as f32
}

/// Where the first letters of a block stand: their left edge and baseline,
/// and the block's top, all from the page's corner.
struct Set {
    x: f32,
    width: f32,
    baseline: f32,
    top: f32,
    height: f32,
    ascent: f32,
}

fn set(view: &RichEditorView, path: &[usize], corner: Point<Pixels>) -> Set {
    let placed = view.placed.borrow();
    let placed = &placed[path];
    let piece = placed
        .layout
        .pieces
        .iter()
        .find(|piece| !piece.float_initial && !piece.whitespace)
        .expect("a block with words");
    let [_, baseline, _] = ink::letters(piece, &placed.layout.lines[piece.line]);
    let origin = placed.bounds.origin - corner;
    Set {
        x: f32::from(origin.x + piece.origin.x),
        width: placed
            .layout
            .pieces
            .iter()
            .filter(|other| other.line == piece.line)
            .map(|piece| f32::from(piece.width()))
            .sum(),
        baseline: f32::from(origin.y + baseline),
        top: f32::from(origin.y),
        height: f32::from(placed.bounds.size.height),
        ascent: f32::from(piece.shape.ascent),
    }
}

/// Every block keeps the web's distance to the one before it, its indent and
/// its size of type. Nested boxes settle on whole pixels, so the distances are
/// compared and not the sum of all of them.
#[test]
fn every_block_sits_where_the_web_editor_puts_it() {
    let reference = reference();
    let (mut app, _, view) = paper(
        reference["html"].as_str().unwrap(),
        number(&reference["width"]),
    );
    app.update(|cx| {
        let view = view.read(cx);
        let blocks: Vec<_> = view
            .document()
            .blocks_in_range(0..view.document().text_len())
            .into_iter()
            .filter(|block| !block.kind.is_atom())
            .collect();
        let words = reference["words"].as_array().unwrap();
        assert_eq!(blocks.len(), words.len());
        let corner = view.placed.borrow()[&vec![0]].bounds.origin;
        let mut report = Vec::new();
        let mut wrong = 0;
        let mut previous = None;
        for (block, web) in blocks.iter().zip(words) {
            assert_eq!(block.editing_text(), web["text"].as_str().unwrap());
            let native = set(view, &block.path, corner);
            // The first paragraph's letters begin with a picture.
            let opening = block.path == [0];
            let web_x = number(&web["ink"]["x"]);
            // The code block's words start below its padding. Its letters come
            // from another face on the web, so the baseline is given here.
            let code = block.kind == NodeKind::CodeBlock;
            let web_top = number(&web["y"]) + if code { 18. } else { 0. };
            let web_baseline = if code {
                web_top + 23.
            } else {
                number(&web["ink"]["y"]) + native.ascent.round()
            };
            let (last_native, last_web) = previous.unwrap_or((native.top, web_top));
            let step = (native.top - last_native) - (web_top - last_web);
            let rise = (native.baseline - native.top) - (web_baseline - web_top);
            // Centred words are held by their middle.
            let middle = if web["type"]["align"] == "center" {
                number(&web["ink"]["w"]) / 2.
            } else {
                0.
            };
            let across = if opening {
                0.
            } else if middle > 0. {
                native.x + native.width / 2. - web_x - middle
            } else {
                native.x - web_x
            };
            let words = !matches!(block.kind, NodeKind::Heading(1) | NodeKind::CodeBlock);
            let off = step.abs() > 1.05
                || (!opening && rise.abs() > 1.)
                || across.abs() > 1.05
                || (words && (native.height - number(&web["h"])).abs() > 1.05);
            wrong += usize::from(off);
            report.push(format!(
                "{} {:<4} {:<18} step {step:>6.2}  baseline {rise:>6.2}  across {across:>6.2}  total {:>6.2}",
                if off { "✗" } else { " " },
                web["tag"].as_str().unwrap(),
                block.editing_text().replace('\n', "/"),
                native.top - web_top,
            ));
            previous = Some((native.top, web_top));
        }
        assert_eq!(wrong, 0, "{}", report.join("\n"));
    });
}

/// Long paragraphs break where the web breaks them, and every line is filled
/// to the same edge.
#[test]
fn long_paragraphs_break_and_fill_as_on_the_web() {
    let reference = reference();
    let (mut app, _, view) = paper(
        reference["html"].as_str().unwrap(),
        number(&reference["width"]),
    );
    app.update(|cx| {
        let view = view.read(cx);
        let corner = view.placed.borrow()[&vec![0]].bounds.origin.x;
        let mut lines = 0;
        for web in reference["words"].as_array().unwrap() {
            let Some(expected) = web["lines"].as_array() else {
                continue;
            };
            let text = web["text"].as_str().unwrap();
            let block = view
                .document()
                .blocks()
                .into_iter()
                .find(|block| block.editing_text() == text)
                .unwrap();
            let placed = view.placed.borrow();
            let placed = &placed[&block.path];
            let characters: Vec<char> = text.chars().collect();
            for (line, web) in placed.layout.lines.iter().zip(expected) {
                let words: String = characters[line.range.clone()].iter().collect();
                assert_eq!(words.trim_end(), web["text"].as_str().unwrap().trim_end());
                let last = placed.layout.pieces[line.first..line.last]
                    .iter()
                    .rfind(|piece| !piece.whitespace)
                    .unwrap();
                let right = f32::from(placed.bounds.right() - placed.bounds.size.width - corner)
                    + f32::from(last.origin.x + last.width());
                assert!(
                    (right - number(&web["right"])).abs() < 0.6,
                    "{words:?} ends at {right}, on the web at {}",
                    web["right"],
                );
                lines += 1;
            }
            assert_eq!(placed.layout.lines.len(), expected.len());
        }
        assert!(lines > 50);
    });
}
