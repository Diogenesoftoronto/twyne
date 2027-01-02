use crate::{DevicePixels, Pixels, Result, SharedString, Size, size};
use smallvec::SmallVec;

use image::{Delay, Frame, RgbaImage};
use std::{
    borrow::Cow,
    fmt,
    hash::Hash,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
};

/// A source of assets for this app to use.
pub trait AssetSource: 'static + Send + Sync {
    /// Load the given asset from the source path.
    fn load(&self, path: &str) -> Result<Option<Cow<'static, [u8]>>>;

    /// List the assets at the given path.
    fn list(&self, path: &str) -> Result<Vec<SharedString>>;
}

impl AssetSource for () {
    fn load(&self, _path: &str) -> Result<Option<Cow<'static, [u8]>>> {
        Ok(None)
    }

    fn list(&self, _path: &str) -> Result<Vec<SharedString>> {
        Ok(vec![])
    }
}

/// A unique identifier for the image cache
#[derive(Copy, Clone, Debug, Eq, PartialEq, Ord, PartialOrd, Hash)]
pub struct ImageId(pub usize);

#[derive(PartialEq, Eq, Hash, Clone)]
#[expect(missing_docs)]
pub struct RenderImageParams {
    pub image_id: ImageId,
    pub frame_index: usize,
}

/// A cached and processed image, in BGRA format
pub struct RenderImage {
    /// The ID associated with this image
    pub id: ImageId,
    /// The scale factor of this image on render.
    pub(crate) scale_factor: f32,
    data: SmallVec<[Frame; 1]>,
    /// Smaller copies of its frames, each made once when the image is painted
    /// at half its size or less. The sampler reads four neighbouring pixels,
    /// so it would skip the others and leave the picture ragged.
    reduced: Mutex<SmallVec<[Reduced; 1]>>,
}

struct Reduced {
    frame_index: usize,
    factor: u32,
    image: Arc<RenderImage>,
}

impl PartialEq for RenderImage {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}

impl Eq for RenderImage {}

impl RenderImage {
    /// Create a new image from the given data.
    pub fn new(data: impl Into<SmallVec<[Frame; 1]>>) -> Self {
        static NEXT_ID: AtomicUsize = AtomicUsize::new(0);

        Self {
            id: ImageId(NEXT_ID.fetch_add(1, SeqCst)),
            scale_factor: 1.0,
            data: data.into(),
            reduced: Mutex::default(),
        }
    }

    /// The copy of a frame to paint at `target`, with the frame to use of it:
    /// this image itself unless it is at least twice as large in both
    /// directions.
    pub(crate) fn fitting(
        self: &Arc<Self>,
        frame_index: usize,
        target: Size<DevicePixels>,
    ) -> (Arc<Self>, usize) {
        let natural = self.size(frame_index);
        let times = |natural: DevicePixels, target: DevicePixels| natural.0 / target.0.max(1);
        let factor =
            times(natural.width, target.width).min(times(natural.height, target.height)) as u32;
        let Some(frame) = self.data.get(frame_index).filter(|_| factor >= 2) else {
            return (self.clone(), frame_index);
        };
        let mut reduced = self.reduced.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(made) = reduced
            .iter()
            .find(|made| made.frame_index == frame_index && made.factor == factor)
        {
            return (made.image.clone(), 0);
        }
        let image = Arc::new(Self::new(SmallVec::from_elem(
            Frame::new(reduce(frame.buffer(), factor)),
            1,
        )));
        reduced.push(Reduced {
            frame_index,
            factor,
            image: image.clone(),
        });
        (image, 0)
    }

    /// Every smaller copy made so far.
    pub(crate) fn reduced_copies(&self) -> SmallVec<[(usize, Arc<Self>); 1]> {
        self.reduced
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .map(|made| (made.frame_index, made.image.clone()))
            .collect()
    }

    /// Convert this image into a byte slice.
    pub fn as_bytes(&self, frame_index: usize) -> Option<&[u8]> {
        self.data
            .get(frame_index)
            .map(|frame| frame.buffer().as_raw().as_slice())
    }

    /// Get the size of this image, in pixels.
    pub fn size(&self, frame_index: usize) -> Size<DevicePixels> {
        self.data
            .get(frame_index)
            .map(|frame| {
                let (width, height) = frame.buffer().dimensions();
                size(width.into(), height.into())
            })
            .unwrap_or_default()
    }

    /// Get the size of this image, in pixels for display, adjusted for the scale factor.
    pub(crate) fn render_size(&self, frame_index: usize) -> Size<Pixels> {
        self.size(frame_index)
            .map(|v| (v.0 as f32 / self.scale_factor).into())
    }

    /// Get the delay of this frame from the previous
    pub fn delay(&self, frame_index: usize) -> Delay {
        self.data
            .get(frame_index)
            .map(|frame| frame.delay())
            .unwrap_or(Delay::from_numer_denom_ms(100, 1))
    }

    /// Get the number of frames for this image.
    pub fn frame_count(&self) -> usize {
        self.data.len()
    }
}

/// The mean of each group of pixels. Colours count as much as they cover.
fn reduce(source: &RgbaImage, factor: u32) -> RgbaImage {
    let (width, height) = source.dimensions();
    let (columns, rows) = (width.div_ceil(factor), height.div_ceil(factor));
    let pixels = source.as_raw();
    let span = |index: u32, length: u32, parts: u32| {
        let at = |index: u32| (u64::from(index) * u64::from(length) / u64::from(parts)) as usize;
        at(index)..at(index + 1).max(at(index) + 1)
    };
    let mut target = Vec::with_capacity(columns as usize * rows as usize * 4);
    for row in 0..rows {
        let down = span(row, height, rows);
        for column in 0..columns {
            let across = span(column, width, columns);
            let (mut sums, mut cover, mut count) = ([0_u64; 3], 0_u64, 0_u64);
            for line in down.clone() {
                let from = line * width as usize * 4;
                for pixel in pixels[from + across.start * 4..from + across.end * 4].chunks_exact(4)
                {
                    let alpha = u64::from(pixel[3]);
                    for (sum, channel) in sums.iter_mut().zip(pixel) {
                        *sum += u64::from(*channel) * alpha;
                    }
                    cover += alpha;
                    count += 1;
                }
            }
            for sum in sums {
                target.push(if cover == 0 {
                    0
                } else {
                    ((sum + cover / 2) / cover) as u8
                });
            }
            target.push(((cover + count / 2) / count) as u8);
        }
    }
    RgbaImage::from_raw(columns, rows, target).expect("four bytes for every pixel")
}

impl fmt::Debug for RenderImage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ImageData")
            .field("id", &self.id)
            .field("size", &self.data.first().map(|f| f.buffer().dimensions()))
            .finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use smallvec::SmallVec;

    #[test]
    fn an_image_painted_small_keeps_every_pixel_s_share() {
        // Three clear columns and a white one, four times over; the clear ones
        // are red underneath, which must not show.
        let source = RgbaImage::from_fn(16, 8, |x, _| {
            image::Rgba(if x % 4 == 3 {
                [255, 255, 255, 255]
            } else {
                [255, 0, 0, 0]
            })
        });
        let image = Arc::new(RenderImage::new(SmallVec::from_elem(Frame::new(source), 1)));
        let at = |width: i32, height: i32| size(DevicePixels(width), DevicePixels(height));
        let (same, frame) = image.fitting(0, at(9, 5));
        assert_eq!((same.id, frame), (image.id, 0));
        let (small, _) = image.fitting(0, at(4, 2));
        assert_ne!(small.id, image.id);
        assert_eq!(small.size(0), at(4, 2));
        assert!(
            small
                .as_bytes(0)
                .unwrap()
                .chunks_exact(4)
                .all(|pixel| pixel == [255, 255, 255, 64])
        );
        // One copy for a size, however often it is painted.
        assert_eq!(image.fitting(0, at(4, 2)).0.id, small.id);
        assert_eq!(image.reduced_copies().len(), 1);
        // A thin picture is not reduced past its short side.
        assert_eq!(image.fitting(0, at(2, 8)).0.id, image.id);
    }

    #[test]
    fn empty_render_image_does_not_panic() {
        let image = RenderImage::new(SmallVec::new());
        assert_eq!(image.frame_count(), 0);
        assert_eq!(image.size(0), Size::default());
        assert_eq!(image.as_bytes(0), None);
        assert_eq!(image.render_size(0), Size::default());
        assert_eq!(image.delay(0), Delay::from_numer_denom_ms(100, 1));
        let _ = format!("{image:?}");
    }
}
