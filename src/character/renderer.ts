import { look, lookFromLight, type Shot } from "./camera";
import type { Model, PartName } from "./model";
import { BODY_PARTS, growHair, growLashes, growTail, growWhiskers, HAIR_BYTES, VERTEX_BYTES } from "./model";
import type { Pose } from "./pose";
import type { Vec3 } from "./rig/math";
import { apply, FLOOR, type Skeleton } from "./rig/skeleton";
import type { Tail } from "./rig/tail";
import * as glsl from "./shaders";

/** Hairs at full quality; `setDetail` draws a share of them, wider. */
export const HAIRS = 64_000;
const TAIL_HAIRS = 11_000;

const EYE_GRID = 24;
const LID_HAIRS = 700;
const LID_ACROSS = 24;
const LID_ALONG = 10;
const TAIL_GRID = [44, 14] as const;

const SHADE_SIZE = 1024;
/** Half of what the key light looks at: the character with its arms out or its legs up. */
const SHADE_REACH = 2.9;
/** Where the key light comes from; `KEY` in the shaders. */
const SUN: Vec3 = [-0.27, 0.49, 0.8288];

/** Everything about one instant that the drawing needs. */
export interface Scene {
  pose: Pose;
  body: Skeleton;
  tail: Pick<Tail, "nodes" | "sides">;
  shot: Shot;
  /** The share of the frame, from below, that the page lies over. */
  covered?: number;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  id: WebGLProgram;
  at: Uniforms;
}

export interface Renderer {
  draw(scene: Scene): void;
  /** Share of the coat to draw, 0…1. */
  setDetail(share: number): void;
  resize(width: number, height: number): void;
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

function texture(gl: WebGL2RenderingContext, image: ImageBitmap, color: boolean): WebGLTexture {
  const id = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, id);
  gl.texImage2D(gl.TEXTURE_2D, 0, color ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return id;
}

/** A depth picture taken from the key light, compared on the fly when it is read. */
function shadeTarget(gl: WebGL2RenderingContext) {
  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE_SIZE, SHADE_SIZE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
  gl.drawBuffers([gl.NONE]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { map, frame };
}

/** Balls standing for the body where it darkens the floor: centre and radius each. */
function blockers({ hips, chest, joints: { left, right } }: Skeleton): Float32Array {
  const limb = (l: typeof left) => [
    [...l.ball, 0.17], [...l.heel, 0.17], [...l.knee, 0.19], [...l.wrist, 0.14], [...l.elbow, 0.16],
  ];
  return new Float32Array([
    ...limb(left), ...limb(right),
    [...apply(hips, [0, -2.0, -0.1]), 0.48], [...apply(chest, [0, -1.35, -0.1]), 0.60], [...apply(chest, [0, 0.35, 0.1]), 0.80],
  ].flat());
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

/**
 * Browsers can draw WebGL without a graphics card. Such frames pile up unseen and then freeze
 * the page for seconds at a time, so the frame rate finds out too late: better not to begin.
 */
function drawnByProcessor(gl: WebGL2RenderingContext): boolean {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

/** Throws when WebGL2 is missing or a shader does not build; the caller shows the portrait. */
export function createRenderer(canvas: HTMLCanvasElement, model: Model): Renderer {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, failIfMajorPerformanceCaveat: true });
  if (!gl) throw new Error("no WebGL2");
  if (drawnByProcessor(gl)) throw new Error("no graphics card");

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
    tail: compile(gl, glsl.TAIL_VERT, glsl.TAIL_FRAG),
    tailHair: compile(gl, glsl.TAIL_HAIR_VERT, glsl.HAIR_FRAG),
    shadeSuit: compile(gl, glsl.SHADE_SUIT_VERT, glsl.SHADE_FRAG),
    shadeHead: compile(gl, glsl.SHADE_HEAD_VERT, glsl.SHADE_FRAG),
    shadeTail: compile(gl, glsl.SHADE_TAIL_VERT, glsl.SHADE_FRAG),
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
        if (BODY_PARTS.includes(name)) {
          attribute(1, 2, gl.UNSIGNED_BYTE, false, VERTEX_BYTES, 6);
          attribute(2, 4, gl.BYTE, true, VERTEX_BYTES, 8);
          attribute(3, 2, gl.UNSIGNED_SHORT, true, VERTEX_BYTES, 12);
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
  const tube = patch(TAIL_GRID[0], TAIL_GRID[1], (u, v) => [u, v * Math.PI * 2]);
  const tailHair = layout(() => {
    upload(gl.ARRAY_BUFFER, growTail(TAIL_HAIRS));
    attribute(0, 2, gl.FLOAT, false, 24, 0, 1);
    attribute(1, 4, gl.FLOAT, false, 24, 8, 1);
  });
  const empty = gl.createVertexArray();

  const furMap = texture(gl, model.fur, true);
  const suitMap = texture(gl, model.suit, true);
  const bumpMap = texture(gl, model.bump, false);
  const glossMap = texture(gl, model.gloss, false);
  const shade = shadeTarget(gl);

  let detail = 1;
  let [width, height] = [canvas.width, canvas.height];

  const draw = ({ pose, body, tail, shot, covered }: Scene) => {
    const head = rotation(pose.yaw, pose.pitch, -pose.roll);
    const view = look(shot, width, height, covered);
    const { turn, shift } = body.chest;
    const middle = apply(body.hips, [0, -1.5, 0]);
    const sun = lookFromLight(SUN, [middle[0], middle[1], 0], SHADE_REACH);
    const drag = [pose.dragX, pose.dragY, pose.dragZ] as const;
    const nodes = new Float32Array(tail.nodes.flat());
    const sides = new Float32Array(tail.sides.flat());
    /** Half the width of a line that is still a line on this screen. */
    const thinnest = 0.36 * view.pixel;

    const use = ({ id, at }: Program, fromLight = false) => {
      gl.useProgram(id);
      gl.uniformMatrix4fv(at.uView, false, fromLight ? sun : view.matrix);
      gl.uniform3f(at.uEye, ...view.eye);
      gl.uniformMatrix4fv(at.uSun, false, sun);
      gl.uniform4f(at.uChestTurn, ...turn);
      gl.uniform3f(at.uChestShift, ...shift);
      gl.uniformMatrix3fv(at.uHead, false, head);
      gl.uniformMatrix3fv(at.uHeadF, false, head);
      gl.uniform2f(at.uPush, pose.crane, pose.push);
      gl.uniform4f(at.uMouth, pose.jaw, pose.round, pose.wide, pose.upperLip);
      gl.uniform4f(at.uSmile, pose.smileL, pose.smileR, pose.press, pose.sniff);
      gl.uniform4f(at.uBrow, pose.browInL, pose.browOutL, pose.browInR, pose.browOutR);
      gl.uniform4f(at.uEar, pose.earSwivelL, pose.earFoldL, pose.earSwivelR, pose.earFoldR);
      gl.uniform1f(at.uCheek, pose.squint);
      gl.uniform1f(at.uGlow, pose.glow);
      gl.uniform1f(at.uBreath, pose.breath);
      gl.uniform1f(at.uRange, model.range);
      gl.uniform3f(at.uDrag, ...drag);
      gl.uniform3fv(at["uTail[0]"], nodes);
      gl.uniform3fv(at["uTailSide[0]"], sides);
      gl.uniform1i(at.uFurMap, 0);
      gl.uniform1i(at.uSuitMap, 1);
      gl.uniform1i(at.uBumpMap, 2);
      gl.uniform1i(at.uGlossMap, 3);
      gl.uniform1i(at.uShade, 4);
      return at;
    };
    const triangles = ({ vao, count }: { vao: WebGLVertexArrayObject; count: number }) => {
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    };
    const sided = (at: Uniforms, side: number) => {
      gl.uniform1f(at.uMirror, side);
      gl.uniform4fv(at["uBones[0]"], side < 0 ? body.left : body.right);
    };
    const wear = (at: Uniforms) => {
      sided(at, 1);
      triangles(meshes.torso);
      for (const side of [1, -1]) {
        sided(at, side);
        (["arm", "hand", "leg", "boot"] as const).forEach((name) => triangles(meshes[name]));
      }
    };
    const maps = [furMap, suitMap, bumpMap, glossMap];
    maps.forEach((map, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, map);
    });

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // The light's picture first; it cannot be read while it is being written.
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shade.frame);
    gl.viewport(0, 0, SHADE_SIZE, SHADE_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 4);
    wear(use(programs.shadeSuit, true));
    use(programs.shadeHead, true);
    triangles(meshes.head);
    use(programs.shadeTail, true);
    triangles(tube);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, shade.map);

    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    let at = use(programs.suit);
    gl.uniform1f(at.uLamp, 0);
    wear(at);
    gl.uniform1f(at.uLamp, 1);
    for (const side of [1, -1]) {
      sided(at, side);
      if (side > 0) triangles(meshes.torsoLights);
      triangles(meshes.armLights);
    }

    use(programs.tail);
    triangles(tube);
    at = use(programs.tailHair);
    gl.uniform1f(at.uWidth, Math.max(0.0075 / Math.sqrt(detail), thinnest));
    gl.bindVertexArray(tailHair);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 9, Math.round(TAIL_HAIRS * detail));

    at = use(programs.skin);
    gl.uniform1f(at.uOpen, pose.jaw);
    (["head", "nose", "tongue", "lower", "upper"] as const).forEach((name, kind) => {
      gl.uniform1f(at.uPart, kind);
      triangles(meshes[name]);
    });

    at = use(programs.hair);
    const hairs = Math.round(HAIRS * detail);
    // Fewer hairs have to be wider to hide the same skin; never thinner than a pixel.
    gl.uniform1f(at.uWidth, Math.max(0.0048 / Math.sqrt(detail), thinnest));
    gl.bindVertexArray(hair);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 9, hairs);

    for (const side of [-1, 1]) {
      const open = side < 0 ? pose.lidL : pose.lidR;
      const frame = rotation(side * 0.09, -0.02, side * -0.10);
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
      gl.uniform1f(at.uWidth, Math.max(0.0042, thinnest));
      gl.bindVertexArray(lashes);
      for (const upper of [0, 1]) {
        gl.uniform1f(at.uUpper, upper);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 9, LID_HAIRS);
      }
    }

    at = use(programs.backdrop);
    gl.uniformMatrix3fv(at.uRay, false, view.ray);
    gl.uniform1f(at.uFloor, FLOOR);
    gl.uniform1f(at.uCentreX, shot.x);
    gl.uniform4fv(at["uBlockers[0]"], blockers(body));
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    at = use(programs.whisker);
    gl.uniform1f(at.uWidth, Math.max(0.0035, thinnest * 1.4));
    gl.bindVertexArray(whiskers);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 18, whiskerRoots.length / 7);

    gl.blendFunc(gl.ONE, gl.ONE);
    at = use(programs.glow);
    gl.bindVertexArray(empty);
    gl.uniform1f(at.uStrength, 0.42);
    for (const { limb, bone, at: centre, facing, axis, half } of model.glows) {
      gl.uniform3f(at.uCentre, ...centre);
      gl.uniform3f(at.uAxis, ...axis);
      gl.uniform3f(at.uFacing, ...facing);
      gl.uniform2f(at.uSpan, ...half);
      gl.uniform1f(at.uBone, bone);
      for (const side of limb ? [1, -1] : [1]) {
        sided(at, side);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindVertexArray(null);
  };

  return {
    draw,
    setDetail: (share) => {
      detail = share;
    },
    resize: (w, h) => {
      width = canvas.width = w;
      height = canvas.height = h;
    },
    dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}
