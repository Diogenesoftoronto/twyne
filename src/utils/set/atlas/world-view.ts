/**
 * A world on a canvas. It weighs over a megabyte with what it needs, so it is
 * only ever loaded by the press of a key, and it draws when something has
 * changed and not on a clock.
 */
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { SparkRenderer, SplatFileType, SplatMesh } from "@sparkjsdev/spark";
import { posed, type Camera } from "../view";

export interface WorldView {
  /** Metres and headings are the plan's own. */
  look(from: Camera): void;
  leave(): void;
}

/** Fails where the browser cannot draw in three dimensions. */
export async function openWorld(
  holder: HTMLElement,
  bytes: ArrayBuffer,
): Promise<WorldView> {
  const renderer = new WebGLRenderer({ antialias: false, alpha: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(54, 16 / 9, 0.05, 400);
  let beat = 0;
  const draw = () => {
    beat ||= requestAnimationFrame(() => {
      beat = 0;
      renderer.render(scene, camera);
    });
  };
  const spark = new SparkRenderer({ renderer, onDirty: draw });
  const room = new SplatMesh({
    fileBytes: bytes,
    fileType: SplatFileType.SPZ,
  });
  scene.add(spark, room);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const size = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = holder;
    if (!clientWidth || !clientHeight) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    draw();
  });
  const leave = () => {
    cancelAnimationFrame(beat);
    size.disconnect();
    room.dispose();
    spark.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  };
  holder.append(renderer.domElement);
  size.observe(holder);
  try {
    await room.initialized;
  } catch (error) {
    leave();
    throw error;
  }
  return {
    look(from) {
      const { position, quaternion } = posed(from).extrinsics;
      camera.position.set(...position);
      camera.quaternion.set(...quaternion);
      camera.fov = from.fov;
      camera.updateProjectionMatrix();
      draw();
    },
    leave,
  };
}
