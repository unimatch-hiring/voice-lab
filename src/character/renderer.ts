import type { Model, PartName } from "./model";
import { growHair, growLashes, growWhiskers, HAIR_BYTES, VERTEX_BYTES } from "./model";
import type { Pose } from "./pose";
import * as glsl from "./shaders";

/** Hairs at full quality; `setDetail` draws a share of them, wider. */
export const HAIRS = 64_000;

/** Closer than the portrait was: the face is what moves, and the page shows it small. */
const ZOOM = 1.1;
const LIFT = -0.025;
const EYE_GRID = 24;
const LID_HAIRS = 700;
const LID_ACROSS = 24;
const LID_ALONG = 10;

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  id: WebGLProgram;
  at: Uniforms;
}

export interface Renderer {
  draw(pose: Pose): void;
  /** Share of the coat to draw, 0…1. */
  setDetail(share: number): void;
  /** The drawing is square, this many pixels a side. */
  resize(pixels: number): void;
  dispose(): void;
}

/** Column-major rotation: turn, then nod, then tilt. */
function rotation(yaw: number, pitch: number, roll: number): Float32Array {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  return new Float32Array([
    cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr,
    -cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr,
    sy * cp, -sp, cy * cp,
  ]);
}

function compile(gl: WebGL2RenderingContext, vert: string, frag: string): Program {
  const id = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(id, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  return { id, at: {} };
}

/** Status is read after every program is queued, so drivers can compile them side by side. */
function finish(gl: WebGL2RenderingContext, program: Program): void {
  if (!gl.getProgramParameter(program.id, gl.LINK_STATUS)) {
    const logs = (gl.getAttachedShaders(program.id) ?? []).map((s) => gl.getShaderInfoLog(s));
    throw new Error(`character shader: ${gl.getProgramInfoLog(program.id)} ${logs.join(" ")}`);
  }
  const count = gl.getProgramParameter(program.id, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program.id, i)!;
    program.at[name] = gl.getUniformLocation(program.id, name);
  }
}

function texture(gl: WebGL2RenderingContext, image: ImageBitmap): WebGLTexture {
  const id = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, id);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return id;
}

/** A sheet of quads over a grid, as triangles. */
function sheet(columns: number, rows: number, at: (u: number, v: number) => [number, number]) {
  const points: number[] = [];
  const faces: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      points.push(...at(i / columns, j / rows));
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i;
        faces.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
      }
    }
  }
  return { points: new Float32Array(points), faces: new Uint16Array(faces) };
}

/** Throws when WebGL2 is missing or a shader does not build; the caller shows the portrait. */
export function createRenderer(canvas: HTMLCanvasElement, model: Model): Renderer {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error("no WebGL2");

  const programs = {
    backdrop: compile(gl, glsl.BACKDROP_VERT, glsl.BACKDROP_FRAG),
    skin: compile(gl, glsl.SKIN_VERT, glsl.SKIN_FRAG),
    hair: compile(gl, glsl.HAIR_VERT, glsl.HAIR_FRAG),
    eye: compile(gl, glsl.EYE_VERT, glsl.EYE_FRAG),
    lid: compile(gl, glsl.LID_VERT, glsl.LID_FRAG),
    lash: compile(gl, glsl.LASH_VERT, glsl.HAIR_FRAG),
    whisker: compile(gl, glsl.WHISKER_VERT, glsl.WHISKER_FRAG),
    suit: compile(gl, glsl.SUIT_VERT, glsl.SUIT_FRAG),
    glow: compile(gl, glsl.GLOW_VERT, glsl.GLOW_FRAG),
  };
  Object.values(programs).forEach((p) => finish(gl, p));

  const upload = (target: number, data: AllowSharedBufferSource) => {
    gl.bindBuffer(target, gl.createBuffer());
    gl.bufferData(target, data, gl.STATIC_DRAW);
  };
  const attribute = (slot: number, size: number, type: number, normal: boolean, stride: number, offset: number, each = 0) => {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, type, normal, stride, offset);
    gl.vertexAttribDivisor(slot, each);
  };
  const layout = (build: () => void) => {
    const id = gl.createVertexArray();
    gl.bindVertexArray(id);
    build();
    gl.bindVertexArray(null);
    return id;
  };

  const mesh = (name: PartName) => {
    const part = model.parts[name];
    return {
      count: part.indices,
      vao: layout(() => {
        upload(gl.ARRAY_BUFFER, new Uint8Array(model.buffers, part.vertex, part.vertices * VERTEX_BYTES));
        attribute(0, 3, gl.SHORT, true, VERTEX_BYTES, 0);
        if (name === "suit" || name === "lights") {
          attribute(1, 3, gl.BYTE, true, VERTEX_BYTES, 8);
          attribute(2, 2, gl.UNSIGNED_SHORT, true, VERTEX_BYTES, 12);
        } else {
          attribute(1, 2, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 6);
          attribute(2, 4, gl.BYTE, true, VERTEX_BYTES, 8);
        }
        upload(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(model.buffers, part.index, part.indices));
      }),
    };
  };
  const meshes = Object.fromEntries(
    (Object.keys(model.parts) as PartName[]).map((name) => [name, mesh(name)]),
  ) as Record<PartName, ReturnType<typeof mesh>>;

  const hair = layout(() => {
    upload(gl.ARRAY_BUFFER, growHair(model, HAIRS));
    attribute(0, 3, gl.SHORT, true, HAIR_BYTES, 0, 1);
    attribute(1, 2, gl.UNSIGNED_BYTE, true, HAIR_BYTES, 6, 1);
    attribute(2, 4, gl.BYTE, true, HAIR_BYTES, 8, 1);
    attribute(3, 4, gl.BYTE, true, HAIR_BYTES, 12, 1);
    attribute(4, 4, gl.UNSIGNED_BYTE, true, HAIR_BYTES, 16, 1);
  });
  const whiskerRoots = growWhiskers();
  const whiskers = layout(() => {
    upload(gl.ARRAY_BUFFER, whiskerRoots);
    attribute(0, 3, gl.FLOAT, false, 28, 0, 1);
    attribute(1, 4, gl.FLOAT, false, 28, 12, 1);
  });
  const patch = (columns: number, rows: number, at: (u: number, v: number) => [number, number]) => {
    const { points, faces } = sheet(columns, rows, at);
    return {
      count: faces.length,
      vao: layout(() => {
        upload(gl.ARRAY_BUFFER, points);
        attribute(0, 2, gl.FLOAT, false, 8, 0);
        upload(gl.ELEMENT_ARRAY_BUFFER, faces);
      }),
    };
  };
  const eyeball = patch(EYE_GRID, EYE_GRID, (u, v) => [u * 2 - 1, v * 2 - 1]);
  const lid = patch(LID_ACROSS, LID_ALONG, (u, v) => [u * 2 - 1, v * 1.25]);
  const lashes = layout(() => {
    upload(gl.ARRAY_BUFFER, growLashes(LID_HAIRS));
    attribute(0, 4, gl.FLOAT, false, 16, 0, 1);
  });
  const empty = gl.createVertexArray();

  const furMap = texture(gl, model.fur);
  const suitMap = texture(gl, model.suit);

  let detail = 1;
  let size = canvas.width;

  const draw = (pose: Pose) => {
    const head = rotation(pose.yaw, pose.pitch, -pose.roll);
    const use = ({ id, at }: Program) => {
      gl.useProgram(id);
      gl.uniform4f(at.uTorso, pose.sway, pose.twist, pose.lean, pose.breath);
      gl.uniform2f(at.uShoulder, pose.shoulderL, pose.shoulderR);
      gl.uniformMatrix3fv(at.uHead, false, head);
      gl.uniformMatrix3fv(at.uHeadF, false, head);
      gl.uniform1f(at.uPush, pose.push);
      gl.uniform4f(at.uMouth, pose.jaw, pose.round, pose.wide, pose.upperLip);
      gl.uniform4f(at.uSmile, pose.smileL, pose.smileR, pose.press, pose.sniff);
      gl.uniform4f(at.uBrow, pose.browInL, pose.browOutL, pose.browInR, pose.browOutR);
      gl.uniform4f(at.uEar, pose.earSwivelL, pose.earFoldL, pose.earSwivelR, pose.earFoldR);
      gl.uniform1f(at.uCheek, pose.squint);
      gl.uniform1f(at.uAspect, 1);
      gl.uniform1f(at.uZoom, ZOOM);
      gl.uniform1f(at.uLift, LIFT);
      gl.uniform1f(at.uGlow, pose.glow);
      gl.uniform1f(at.uRange, model.range);
      gl.uniform3f(at.uDrag, pose.dragX, pose.dragY, 0);
      gl.uniform1i(at.uFurMap, 0);
      gl.uniform1i(at.uSuitMap, 1);
      return at;
    };
    const triangles = ({ vao, count }: { vao: WebGLVertexArrayObject; count: number }) => {
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    };

    gl.viewport(0, 0, size, size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, furMap);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, suitMap);

    let at = use(programs.suit);
    gl.uniform1f(at.uLamp, 0);
    triangles(meshes.suit);
    gl.uniform1f(at.uLamp, 1);
    triangles(meshes.lights);

    at = use(programs.skin);
    gl.uniform1f(at.uOpen, pose.jaw);
    (["head", "nose", "tongue", "lower", "upper"] as const).forEach((name, kind) => {
      gl.uniform1f(at.uPart, kind);
      triangles(meshes[name]);
    });

    at = use(programs.hair);
    const hairs = Math.round(HAIRS * detail);
    // Fewer hairs have to be wider to hide the same skin; never thinner than a pixel.
    gl.uniform1f(at.uWidth, Math.max(0.0048 / Math.sqrt(detail), 1.15 / size));
    gl.bindVertexArray(hair);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 9, hairs);

    for (const side of [-1, 1]) {
      const open = side < 0 ? pose.lidL : pose.lidR;
      const frame = rotation(side * 0.09, -0.02, side * 0.12);
      const lids: [number, number] = [-0.16 + 0.70 * open, -0.16 - (0.46 - 0.30 * pose.squint) * Math.min(open, 1)];
      const place = (u: Uniforms) => {
        gl.uniform3f(u.uCentre, side * glsl.EYE[0], glsl.EYE[1], glsl.EYE[2]);
        gl.uniformMatrix3fv(u.uFrame, false, frame);
        gl.uniform2f(u.uLids, lids[0], lids[1]);
      };
      at = use(programs.eye);
      place(at);
      // The sockets face a little outwards; seen straight on, the irises sit in their middle.
      gl.uniform4f(at.uLook, pose.gazeX + side * 0.015, pose.gazeY, pose.pupil, side);
      triangles(eyeball);
      at = use(programs.lid);
      place(at);
      gl.uniform3f(at.uLidColor, 0.022, 0.015, 0.013);
      for (const upper of [0, 1]) {
        gl.uniform1f(at.uUpper, upper);
        triangles(lid);
      }
      at = use(programs.lash);
      place(at);
      gl.uniform3f(at.uLidColor, 0.021, 0.014, 0.012);
      gl.uniform1f(at.uWidth, Math.max(0.0042, 1.15 / size));
      gl.bindVertexArray(lashes);
      for (const upper of [0, 1]) {
        gl.uniform1f(at.uUpper, upper);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 9, LID_HAIRS);
      }
    }

    at = use(programs.backdrop);
    gl.bindVertexArray(empty);
    gl.depthFunc(gl.LEQUAL);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    at = use(programs.whisker);
    gl.uniform1f(at.uWidth, Math.max(0.0035, 1.7 / size));
    gl.bindVertexArray(whiskers);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 18, whiskerRoots.length / 7);

    gl.blendFunc(gl.ONE, gl.ONE);
    at = use(programs.glow);
    gl.bindVertexArray(empty);
    for (const [x, y, z, w, h, angle, strength] of model.glows) {
      gl.uniform3f(at.uCentre, x, y, z);
      gl.uniform3f(at.uSpan, w, h, angle);
      gl.uniform1f(at.uStrength, strength);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
  };

  return {
    draw,
    setDetail: (share) => {
      detail = share;
    },
    resize: (pixels) => {
      size = canvas.width = canvas.height = pixels;
    },
    dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}
