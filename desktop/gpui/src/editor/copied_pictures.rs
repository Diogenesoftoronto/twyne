//! Pictures that come from outside: files dropped on the page, copied files,
//! and pictures copied out of another program.

use std::{path::PathBuf, sync::Arc};

use super::{NodeKind, RichFragment};

/// A picture given to the manuscript whose file has not been read yet.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OfferedPicture {
    File(PathBuf),
    Copied { name: String, bytes: Arc<[u8]> },
}

/// What a clipboard offers besides words.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CopiedPictures {
    /// A picture, or why it could not be taken over.
    pub bytes: Option<Result<Arc<[u8]>, String>>,
    /// The addresses of copied files, one to a line.
    pub files: Option<String>,
}

/// Whether a file is a picture going by its name. Its bytes decide later.
pub fn is_picture_name(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            ["png", "jpg", "jpeg", "gif", "webp"]
                .iter()
                .any(|known| extension.eq_ignore_ascii_case(known))
        })
}

impl CopiedPictures {
    /// The pictures to put into the manuscript. Words win: a spreadsheet, for
    /// one, copies a picture of its cells beside the cells themselves.
    pub(crate) fn offered(
        &self,
        text: &str,
        html: Option<&str>,
    ) -> Result<Option<Vec<OfferedPicture>>, String> {
        let files: Vec<_> = self
            .files
            .iter()
            .flat_map(|files| files.lines())
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(|line| url::Url::parse(line).ok()?.to_file_path().ok())
            .collect::<Option<_>>()
            .unwrap_or_default();
        if !files.is_empty() && files.iter().all(|path: &PathBuf| is_picture_name(path)) {
            return Ok(Some(files.into_iter().map(OfferedPicture::File).collect()));
        }
        let Some(picture) = &self.bytes else {
            return Ok(None);
        };
        let mut name = "image".to_owned();
        if let Some(html) = html.filter(|html| !html.trim().is_empty()) {
            let Some(alt) = only_picture(html) else {
                return Ok(None);
            };
            if !alt.trim().is_empty() {
                name = alt;
            }
        } else if !text.trim().is_empty() {
            return Ok(None);
        }
        let bytes = picture.clone()?;
        Ok(Some(vec![OfferedPicture::Copied { name, bytes }]))
    }
}

/// The words for readers who cannot see the picture that is all of this page.
fn only_picture(html: &str) -> Option<String> {
    let fragment = RichFragment::from_external_html(html).ok()?;
    let blocks = fragment.document().nodes();
    let mut pictures = blocks
        .iter()
        .filter(|node| node.projection_len() > 0)
        .map(|node| {
            let element = node.as_element()?;
            (element.kind == NodeKind::Image).then(|| super::ImageAttributes::of(element).alt)
        });
    let first = pictures.next()??;
    pictures.next().is_none().then_some(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture() -> Option<Result<Arc<[u8]>, String>> {
        Some(Ok(vec![1, 2, 3].into()))
    }

    fn copied(name: &str) -> Vec<OfferedPicture> {
        vec![OfferedPicture::Copied {
            name: name.into(),
            bytes: vec![1, 2, 3].into(),
        }]
    }

    #[test]
    fn a_copied_picture_is_taken_when_no_words_come_with_it() {
        let clipboard = CopiedPictures {
            bytes: picture(),
            files: None,
        };
        assert_eq!(clipboard.offered("", None), Ok(Some(copied("image"))));
        // A browser copies the picture's own element with it.
        let html = "<meta charset='utf-8'><img src=\"https://example.com/a.png\" alt=\"A gull\"/>";
        assert_eq!(
            clipboard.offered("", Some(html)),
            Ok(Some(copied("A gull")))
        );
        // A spreadsheet copies a picture of the cells as well.
        let cells = "<table><tr><td>one</td></tr></table>";
        assert_eq!(clipboard.offered("one", Some(cells)), Ok(None));
        assert_eq!(clipboard.offered("words", None), Ok(None));
        let words = "<p>Before <img src=\"a.png\"> after</p>";
        assert_eq!(clipboard.offered("", Some(words)), Ok(None));
    }

    #[test]
    fn a_picture_that_could_not_be_read_says_why_unless_there_are_words() {
        let clipboard = CopiedPictures {
            bytes: Some(Err("too large".into())),
            files: None,
        };
        assert_eq!(clipboard.offered("", None), Err("too large".into()));
        assert_eq!(clipboard.offered("words", None), Ok(None));
    }

    #[test]
    fn copied_files_are_taken_when_all_of_them_are_pictures() {
        let clipboard = |files: &str| CopiedPictures {
            bytes: None,
            files: Some(files.into()),
        };
        let two = "# comment\r\nfile:///tmp/a%20gull.PNG\r\nfile:///tmp/b.jpeg\r\n";
        assert_eq!(
            clipboard(two).offered("/tmp/a gull.PNG\n/tmp/b.jpeg", None),
            Ok(Some(vec![
                OfferedPicture::File("/tmp/a gull.PNG".into()),
                OfferedPicture::File("/tmp/b.jpeg".into()),
            ]))
        );
        let mixed = "file:///tmp/a.png\nfile:///tmp/notes.txt\n";
        assert_eq!(clipboard(mixed).offered("a", None), Ok(None));
        assert_eq!(
            clipboard("https://example.com/a.png").offered("a", None),
            Ok(None)
        );
    }
}
