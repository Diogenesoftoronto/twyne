//! What a host calls when the corrector runs as WebAssembly.
//!
//! Every call but the last two takes the pack, a request and room for the
//! answer, and returns the size of the answer. When that is more than the room,
//! nothing was written and the host asks again with more.

use crate::api;
use crate::probe;
use std::slice::{from_raw_parts, from_raw_parts_mut};

fn call(answer: fn(&[u8], &[u8]) -> Vec<u8>, pack: *const u8, pack_len: usize, request: *const u8, request_len: usize, out: *mut u8, room: usize) -> u32 {
    // SAFETY: the host passes three ranges of memory it took with
    // `corrector_alloc`, which do not overlap.
    let (pack, request, out) = unsafe { (from_raw_parts(pack, pack_len), from_raw_parts(request, request_len), from_raw_parts_mut(out, room)) };
    let bytes = answer(pack, request);
    if bytes.len() <= room {
        out[..bytes.len()].copy_from_slice(&bytes);
    }
    bytes.len() as u32
}

macro_rules! export {
    ($name:ident, $answer:expr) => {
        #[unsafe(no_mangle)]
        pub extern "C" fn $name(pack: *const u8, pack_len: usize, request: *const u8, request_len: usize, out: *mut u8, room: usize) -> u32 {
            call($answer, pack, pack_len, request, request_len, out, room)
        }
    };
}

export!(corrector_read, api::read);
export!(corrector_judge, api::judge);
export!(corrector_words, api::words);
export!(corrector_notes, |pack, _| api::notes(pack));
export!(corrector_probe, probe::probe);

#[unsafe(no_mangle)]
pub extern "C" fn corrector_alloc(size: usize) -> *mut u8 {
    let mut room = Vec::with_capacity(size);
    let at = room.as_mut_ptr();
    std::mem::forget(room);
    at
}

#[unsafe(no_mangle)]
pub extern "C" fn corrector_free(at: *mut u8, size: usize) {
    // SAFETY: `at` came from `corrector_alloc` with the same size.
    drop(unsafe { Vec::from_raw_parts(at, 0, size) });
}
