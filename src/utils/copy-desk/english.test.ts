import { describe, expect, test } from "bun:test";
import { dialectOf, guessDialect, isEnglish } from "./english";

describe("which English", () => {
  test("a language tag names it", () => {
    expect(dialectOf("en-GB")).toBe("gb");
    expect(dialectOf("en_AU")).toBe("au");
    expect(dialectOf("en-IE")).toBe("gb");
    expect(dialectOf("en")).toBeNull();
    expect(dialectOf("es-US")).toBeNull();
  });

  test("the piece's own spellings come before the browser", () => {
    expect(
      guessDialect("The colour of the harbour, my favourite.", ["en-US"]),
    ).toBe("gb");
    expect(guessDialect("The color of the theater.", ["en-GB"])).toBe("us");
    expect(guessDialect("The colour of the theatre.", ["en-CA", "en"])).toBe(
      "ca",
    );
    expect(guessDialect("A grey day.", ["fr", "en-AU"])).toBe("au");
    expect(guessDialect("A day.", ["es"])).toBe("us");
  });
});

describe("whether it is English", () => {
  test("small words tell", () => {
    expect(
      isEnglish(
        "She sat on her case and counted the coins in her pocket, and then she counted them again.",
      ),
    ).toBe(true);
    expect(
      isEnglish(
        "En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo.",
      ),
    ).toBe(false);
    expect(
      isEnglish(
        "Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett verwandelt.",
      ),
    ).toBe(false);
  });
  test("a few words pass", () => {
    expect(isEnglish("Vellichor")).toBe(true);
  });
});
