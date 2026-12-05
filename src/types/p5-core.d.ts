// p5 provides the constructor's types on its main export only.
declare module "p5/core" {
  export { default } from "p5";
}

declare module "p5/accessibility" {
  import type p5 from "p5";
  export default function accessibility(constructor: typeof p5): void;
}
