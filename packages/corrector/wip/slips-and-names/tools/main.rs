//! `corrector-tools <command>`: everything that makes or measures the pack.

mod build;
mod contexts;
mod count;
mod cut;
mod features;
mod fit;
mod gold;
mod judge;
mod kin;
mod pack;
mod rulebook;
mod sample;
mod say;
mod tally;
mod trial;
mod typos;
mod uses;
mod ways;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let rest = args.get(1..).unwrap_or(&[]);
    match args.first().map(String::as_str) {
        Some("count") => count::run(rest),
        Some("build") => build::run(),
        Some("features") => features::run(rest),
        Some("gold") => gold::run(rest),
        Some("contexts") => contexts::run(rest),
        Some("kin") => kin::run(rest),
        Some("uses") => uses::run(rest),
        Some("fit") => fit::run(rest),
        Some("trial") => trial::run(rest),
        Some("ways") => ways::run(rest),
        Some("judge") => judge::run(rest),
        Some("tune") => typos::tune(rest),
        Some("typos") => typos::run(rest),
        Some("tally") => tally::run(rest),
        Some("sample") => sample::run(rest),
        Some("say") => say::run(rest),
        Some("tags") => say::tags(rest),
        Some("census") => say::census(rest),
        Some("piece") => say::piece(rest),
        Some("keys") => say::keys(rest),
        Some("mark") => say::mark(rest),
        Some("cut") => cut::run(rest),
        Some("case") => say::case(rest),
        _ => {
            eprintln!("corrector-tools build");
            eprintln!("corrector-tools count <out.tsv> <name=text.txt>...");
            eprintln!("corrector-tools sample <out> <words> <seed> <text.txt>");
            std::process::exit(2);
        }
    }
}
