export type PrintSpot = readonly [x: number, y: number, radius: number];

/** Coverage is sampled in plate coordinates so the paper tooth travels with the image. */
export const risoFragment = `
uniform vec2 platePixels;
uniform vec4 inkPull;
uniform vec3 spot;
uniform float register;
uniform float lightPaper;
uniform float plumDensity;
uniform float poster;

float grainHash(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float tooth(vec2 pixel, vec2 salt) {
  float fleck = grainHash(floor(pixel * 1.2) + salt);
  vec2 fiber = floor(vec2(pixel.x + pixel.y * 0.25, pixel.y) / vec2(3.7, 1.7));
  return fleck * 0.78 + grainHash(fiber + salt) * 0.22;
}

float pigment(float coverage, float grain) {
  float print = smoothstep(grain - 0.18, grain + 0.15, coverage);
  return mix(coverage, print, 0.43) * smoothstep(0.0, 0.055, coverage);
}

float inkTone(vec3 color) {
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return mix(
    smoothstep(0.16, 0.72, luma),
    smoothstep(0.16, 0.85, 1.0 - luma),
    lightPaper
  );
}

vec3 printRiso(vec2 source) {
  vec2 pixel = source * platePixels;
  vec2 px = 1.0 / platePixels;
  vec2 distanceToPull = (uv - inkPull.xy) * platePixels;
  float lens = 1.0 - smoothstep(0.0, max(1.0, inkPull.z), length(distanceToPull));
  float edge = smoothstep(0.0, 12.0, min(min(pixel.x, pixel.y),
    min(platePixels.x - pixel.x, platePixels.y - pixel.y)));
  vec2 offset = vec2(1.75, -0.72) * register;
  offset += vec2(7.5, 2.8) * lens * inkPull.w * register;
  vec2 under = source - offset * px * edge;

  vec3 image = texture2D(frame, source).rgb;
  vec3 secondImage = texture2D(frame, under).rgb;
  float key = inkTone(image);
  // Tiny deposits at a contour, rather than a uniform blur of the print.
  float neighbor = max(
    inkTone(texture2D(frame, source + vec2(1.15, 0.25) * px).rgb),
    inkTone(texture2D(frame, source + vec2(-0.6, 0.85) * px).rgb)
  );
  float keyGrain = tooth(pixel, vec2(17.0, 13.0));
  key = max(key, mix(key, neighbor, 0.32 * keyGrain));

  float warmth = max(secondImage.r - secondImage.g, 0.0);
  float shadow = inkTone(secondImage);
  float red = shadow * mix(0.20, 0.90, smoothstep(0.014, 0.16, warmth));

  // A stippled spot can show through the highlights behind a medal or plate.
  vec2 spotFrom = (source - spot.xy) * vec2(platePixels.x / platePixels.y, 1.0);
  float spotDistance = length(spotFrom);
  float spotInk = (1.0 - smoothstep(spot.z * 0.12, spot.z, spotDistance));
  float spotFade = smoothstep(-spot.z, spot.z * 0.72, -spotFrom.y);
  float accent = max(red, spotInk * spotFade * (1.0 - key * 0.85) * 0.63);

  float plumCoverage = pigment(clamp(key * plumDensity, 0.0, 1.0), keyGrain);
  plumCoverage *= 1.0 - 0.27 * lightPaper * smoothstep(0.035, 0.19, warmth);
  float redCoverage = pigment(accent, tooth(under * platePixels, vec2(67.0, 83.0)));
  vec3 plum = vec3(0.33, 0.17, 0.36);
  vec3 vermilion = vec3(0.86, 0.35, 0.22);

  // The light proofs use transparent inks. On the dark proof the same
  // two separations use lighter, opaque inks so their marks are visible.
  vec3 lightPrint = image * mix(vec3(1.0), plum, 0.54 * plumCoverage);
  lightPrint *= mix(vec3(1.0), vermilion, 0.70 * redCoverage);
  vec3 darkPrint = mix(image, vec3(0.72, 0.57, 0.73), 0.56 * plumCoverage);
  darkPrint = mix(darkPrint, vermilion * (1.0 - 0.29 * plumCoverage), 0.54 * redCoverage);
  // Pull just the two separations onto a fresh sheet for poster proofs.
  vec3 lightPoster = vec3(0.97, 0.91, 0.81)
    * mix(vec3(1.0), plum, 0.93 * plumCoverage)
    * mix(vec3(1.0), vermilion, 0.92 * redCoverage);
  vec3 darkPoster = mix(vec3(0.112, 0.083, 0.126), vec3(0.77, 0.64, 0.73), plumCoverage);
  darkPoster = mix(darkPoster, vermilion * (1.0 - 0.29 * plumCoverage), 0.84 * redCoverage);
  return mix(mix(darkPrint, lightPrint, lightPaper), mix(darkPoster, lightPoster, lightPaper), poster);
}
`;
