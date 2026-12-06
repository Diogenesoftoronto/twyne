import { risoFragment, type PrintSpot } from "./garden-print-riso";

const vertexSource = `
attribute vec2 position;
varying vec2 uv;
void main() {
  // DOM images start at the top left. Use that convention for both textures.
  uv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragmentSource = (riso: boolean) => `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D frame;
uniform sampler2D depthMap;
uniform vec2 shift;
varying vec2 uv;
${riso ? risoFragment : ""}
void main() {
  // Pin the outer edge so the virtual viewpoint never uncovers empty pixels.
  vec2 edge = min(uv, 1.0 - uv);
  vec2 travel = clamp(shift, -0.025, 0.025) * smoothstep(vec2(0.0), vec2(0.035), edge);
  float nearHere = texture2D(depthMap, uv).r;
  float nearSource = texture2D(depthMap, uv - travel * nearHere).r;
  vec2 source = uv - travel * (0.5 * (nearHere + nearSource));
  ${riso ? "gl_FragColor = vec4(printRiso(source), 1.0);" : "gl_FragColor = texture2D(frame, source);"}
}`;

interface PrintShaderOptions {
  lightPaper: boolean;
  spot: PrintSpot;
  plumDensity?: number;
  poster?: boolean;
}

interface InkPull {
  x: number;
  y: number;
  radius: number;
  strength: number;
  registration: number;
}

/** Shift the finished print in source pixels using a registered, near-white depth map. */
export function createGardenDepthWarp(
  depth: HTMLImageElement,
  width: number,
  height: number,
  signal: AbortSignal,
  riso?: PrintShaderOptions,
):
  | ((
      frame: HTMLCanvasElement,
      shiftX: number,
      shiftY: number,
      pull?: InkPull,
    ) => HTMLCanvasElement)
  | undefined {
  if (signal.aborted || !width || !height || !depth.naturalWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl", { antialias: false, depth: false });
  if (!gl) return;

  const program = gl.createProgram();
  const vertices = gl.createBuffer();
  const depthTexture = gl.createTexture();
  const frameTexture = gl.createTexture();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (gl.isContextLost()) return;
    gl.deleteTexture(depthTexture);
    gl.deleteTexture(frameTexture);
    gl.deleteBuffer(vertices);
    gl.deleteProgram(program);
    // Sessions end on scroll-away. Return the detached canvas's context slot now.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
  if (!program || !vertices || !depthTexture || !frameTexture) {
    dispose();
    return;
  }
  try {
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource(Boolean(riso))],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Unable to allocate print shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      dispose();
      return;
    }
    gl.useProgram(program);
    const position = gl.getAttribLocation(program, "position");
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [unit, texture] of [
      [gl.TEXTURE1, depthTexture],
      [gl.TEXTURE0, frameTexture],
    ] as const) {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, depth);
    gl.uniform1i(gl.getUniformLocation(program, "depthMap"), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.uniform1i(gl.getUniformLocation(program, "frame"), 0);
    const shift = gl.getUniformLocation(program, "shift");
    const inkPull = riso && gl.getUniformLocation(program, "inkPull");
    const register = riso && gl.getUniformLocation(program, "register");
    if (riso) {
      gl.uniform2f(
        gl.getUniformLocation(program, "platePixels"),
        width,
        height,
      );
      gl.uniform3f(gl.getUniformLocation(program, "spot"), ...riso.spot);
      gl.uniform1f(
        gl.getUniformLocation(program, "poster"),
        Number(!!riso.poster),
      );
      gl.uniform1f(
        gl.getUniformLocation(program, "plumDensity"),
        riso.plumDensity ?? 1,
      );
      gl.uniform1f(
        gl.getUniformLocation(program, "lightPaper"),
        Number(riso.lightPaper),
      );
    }
    gl.viewport(0, 0, width, height);
    if (gl.getError() !== gl.NO_ERROR) {
      dispose();
      return;
    }

    signal.addEventListener("abort", dispose, { once: true });
    canvas.addEventListener("webglcontextlost", dispose, {
      once: true,
      signal,
    });
    return (frame, shiftX, shiftY, pull) => {
      if (
        disposed ||
        gl.isContextLost() ||
        (!riso && !shiftX && !shiftY) ||
        frame.width !== width ||
        frame.height !== height
      )
        return frame;
      try {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          frame,
        );
        gl.uniform2f(shift, shiftX / width, shiftY / height);
        if (riso && inkPull && register) {
          gl.uniform4f(
            inkPull,
            (pull?.x ?? 0) / width,
            (pull?.y ?? 0) / height,
            pull?.radius ?? 0,
            pull?.strength ?? 0,
          );
          gl.uniform1f(register, pull?.registration ?? 0);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return canvas;
      } catch {
        dispose();
        return frame;
      }
    };
  } catch {
    dispose();
    return;
  }
}
