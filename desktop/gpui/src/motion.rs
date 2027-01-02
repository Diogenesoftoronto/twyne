//! How much the press moves: the writer's choice, or the system's.
//!
//! `Full` answers, arrives, holds ceremonies and has a life of its own; `Calm`
//! answers and arrives, with short ceremonies; `Still` does not move at all,
//! and says everything with colour and words.

use std::time::Duration;

use gpui_kit::prelude::*;
use gpui_kit::{Animation, AnimationExt, AnyElement, App, Global, Styled};

/// What the writer chose in the settings.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Preference {
    /// Full, or still where the system asks for less motion.
    #[default]
    System,
    Full,
    Calm,
    Still,
}

impl Preference {
    pub const ALL: [Self; 4] = [Self::System, Self::Full, Self::Calm, Self::Still];

    pub fn id(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Full => "full",
            Self::Calm => "calm",
            Self::Still => "still",
        }
    }

    pub fn from_id(id: &str) -> Self {
        Self::ALL
            .into_iter()
            .find(|preference| preference.id() == id)
            .unwrap_or_default()
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::System => "System",
            Self::Full => "Full",
            Self::Calm => "Calm",
            Self::Still => "Still",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::System => {
                "Full motion, or Still when your operating system asks for reduced motion."
            }
            Self::Full => {
                "Every response, plus the desk lamp and the stamps' ink. Ambient life rests while you type."
            }
            Self::Calm => {
                "Presses, arrivals and saves still answer. No ambient light, and ceremonies are brief."
            }
            Self::Still => "Nothing moves. State changes are shown by colour and wording alone.",
        }
    }

    pub fn level(self, system_asks_for_less: bool) -> Level {
        match self {
            Self::System if system_asks_for_less => Level::Still,
            Self::System | Self::Full => Level::Full,
            Self::Calm => Level::Calm,
            Self::Still => Level::Still,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    Full,
    Calm,
    Still,
}

impl Level {
    /// How long fresh ink dries once it is safely stored.
    pub fn dry(self) -> Duration {
        Duration::from_millis(match self {
            Self::Full => 1600,
            Self::Calm => 900,
            Self::Still => 0,
        })
    }
}

/// A panel landing on the desk.
const ARRIVE: Duration = Duration::from_millis(240);

/// Something laid on the desk fades in where it will stay. It is there, and
/// answers, from the first frame.
pub fn arriving<E>(id: &'static str, element: E, cx: &App) -> AnyElement
where
    E: IntoElement + Styled + 'static,
{
    if level(cx) == Level::Still {
        return element.into_any_element();
    }
    let ease = gpui_kit::base::animation::cubic_bezier(0.22, 1., 0.36, 1.);
    element
        .with_animation(
            id,
            Animation::new(ARRIVE).with_easing(ease),
            |element, share| element.opacity(0.05 + 0.95 * share.clamp(0., 1.)),
        )
        .into_any_element()
}

struct Chosen(Preference);
impl Global for Chosen {}

pub fn choose(preference: Preference, cx: &mut App) {
    cx.set_global(Chosen(preference));
}

pub fn preference(cx: &App) -> Preference {
    cx.try_global::<Chosen>()
        .map_or_else(Preference::default, |chosen| chosen.0)
}

/// The level in force.
pub fn level(cx: &App) -> Level {
    preference(cx).level(cx.reduce_motion())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_choice_wins_over_the_system() {
        for less in [false, true] {
            assert_eq!(Preference::Full.level(less), Level::Full);
            assert_eq!(Preference::Calm.level(less), Level::Calm);
            assert_eq!(Preference::Still.level(less), Level::Still);
        }
        assert_eq!(Preference::System.level(false), Level::Full);
        assert_eq!(Preference::System.level(true), Level::Still);
    }

    #[test]
    fn an_unknown_choice_follows_the_system() {
        for preference in Preference::ALL {
            assert_eq!(Preference::from_id(preference.id()), preference);
        }
        assert_eq!(Preference::from_id("hurried"), Preference::System);
    }
}
