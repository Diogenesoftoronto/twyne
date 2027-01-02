/** What the set's viewer asks of three.js, which comes without types of its own. */
declare module "three" {
  export class Vector3 {
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): this;
  }
  export class Quaternion {
    set(x: number, y: number, z: number, w: number): this;
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  export class Object3D<Events = unknown> {
    position: Vector3;
    quaternion: Quaternion;
    add(...objects: Object3D[]): this;
  }
  export class Mesh extends Object3D {}
  export class Scene extends Object3D {}
  export class PerspectiveCamera extends Object3D {
    constructor(fov: number, aspect: number, near: number, far: number);
    fov: number;
    aspect: number;
    updateProjectionMatrix(): void;
  }
  export class WebGLRenderer {
    constructor(options?: { antialias?: boolean; alpha?: boolean });
    domElement: HTMLCanvasElement;
    setPixelRatio(ratio: number): void;
    setSize(width: number, height: number, style?: boolean): void;
    render(scene: Scene, camera: PerspectiveCamera): void;
    dispose(): void;
    forceContextLoss(): void;
  }
}
