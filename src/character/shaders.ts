import { BONES } from "./rig/skeleton";
import { TAIL_NODES } from "./rig/tail";

/**
 * The face is a field in the vertex shader: every moving part of it bends the resting head,
 * so skin, fur and whiskers move together and nothing can come apart at a seam. The head
 * rides on the chest, and the body below follows the skeleton (`rig/skeleton.ts`).
 */

/** Camera of the portrait the coat's colours were taken from. */
const CAMERA_Z = 9;
const EYE_LEVEL = -0.04;
export const EYE = [0.308, 0.388, 0.5] as const;
export const EYE_RADIUS = 0.135;

const n = (v: number) => v.toFixed(4);

const VIEW = /* glsl */ `
uniform mat4 uView;
uniform vec3 uEye;
vec4 lens(vec3 p) { return uView * vec4(p, 1.0); }
vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

const RIG = VIEW + /* glsl */ `
uniform vec4 uChestTurn;
uniform vec3 uChestShift;
uniform mat3 uHead;
uniform vec2 uPush;   // up, towards the viewer
uniform vec4 uMouth;   // jaw, round, wide, upper lip
uniform vec4 uSmile;   // left, right, press, sniff
uniform vec4 uBrow;    // inner left, outer left, inner right, outer right
uniform vec4 uEar;     // swivel left, fold left, swivel right, fold right
uniform float uCheek;

const vec3 NECK = vec3(0.0, -0.28, -0.12);
const vec3 HINGE = vec3(0.0, 0.02, 0.14);

float mouthLine(float ax) { return -0.172 + 0.55 * ax * ax; }
float blob(vec3 p, vec3 c, float r) { vec3 d = (p - c) / r; return exp(-dot(d, d)); }

/**
 * Share of the jaw's turn a point takes. Along the lips it is a clean cut that closes
 * towards the corners, where both lips take half: that is what makes the opening a mouth
 * and not a drawer.
 */
float jawShare(vec3 p) {
  float ax = abs(p.x);
  float below = mouthLine(min(ax, 0.3)) - p.y;
  float cut = smoothstep(0.220, 0.070, ax) * smoothstep(0.48, 0.62, p.z);
  float share = mix(smoothstep(-0.17, 0.17, below), step(0.0, below), cut);
  return share * smoothstep(0.10, 0.52, p.z) * smoothstep(0.62, 0.40, ax) * smoothstep(-0.62, -0.36, p.y);
}

vec3 face(vec3 p) {
  float side = p.x < 0.0 ? -1.0 : 1.0, ax = abs(p.x);
  vec3 q = p;
  float jaw = jawShare(p);
  float line = p.y - mouthLine(min(ax, 0.3));
  float lips = exp(-line * line / 0.006) * smoothstep(0.42, 0.20, ax) * smoothstep(0.50, 0.70, p.z);

  // at rest the lips meet: the sculpt has a gap there to be cut along
  q.y += (line < 0.0 ? 0.0135 : -0.0095) * exp(-line * line / 0.003) * smoothstep(0.50, 0.70, p.z) * smoothstep(0.240, 0.222, ax) * (1.0 - uMouth.x);
  float smile = side < 0.0 ? uSmile.x : uSmile.y;
  float corner = blob(p, vec3(side * 0.250, -0.145, 0.78), 0.135);
  q.x += side * corner * (0.050 * uMouth.z + 0.028 * smile - 0.070 * uMouth.y);
  q.y += corner * (0.095 * smile - 0.012 * uMouth.z);
  q.z += corner * (0.045 * uMouth.y - 0.025 * smile);
  q.z += lips * (0.055 * uMouth.y - 0.030 * uSmile.z * jaw);
  q.y += lips * jaw * 0.022 * uSmile.z;
  q.y += (1.0 - jaw) * lips * (0.034 * uMouth.w + 0.010 * uMouth.x) * smoothstep(0.0, 0.12, ax + 0.05);
  // round lips narrow the whole opening
  q.x -= p.x * 0.20 * uMouth.y * lips;

  float cheek = blob(p, vec3(side * 0.40, 0.13, 0.56), 0.20);
  q += cheek * (0.045 * uCheek + 0.030 * smile) * vec3(side * 0.3, 1.0, 0.35);

  float inner = blob(p, vec3(side * 0.17, 0.62, 0.60), 0.135);
  float outer = blob(p, vec3(side * 0.43, 0.60, 0.50), 0.155);
  vec2 brow = side < 0.0 ? uBrow.xy : uBrow.zw;
  q.y += 0.115 * (inner * brow.x + outer * brow.y);
  q.x -= side * inner * 0.030 * max(-brow.x, 0.0);
  q.z += 0.020 * inner * max(-brow.x, 0.0);

  float tip = blob(p, vec3(0.0, 0.03, 1.10), 0.20);
  q.y += tip * 0.022 * uSmile.w;
  q.x += tip * 0.010 * uSmile.w;

  // the jaw last, so that everything above rides on it
  float turn = 0.40 * uMouth.x * jaw;
  float c = cos(turn), s = sin(turn);
  vec3 r = q - HINGE;
  q = HINGE + vec3(r.x, c * r.y - s * r.z, s * r.y + c * r.z);
  q.x -= p.x * 0.10 * uMouth.x * jaw;

  // only what stands clear of the skull turns, the scalp under it stays round
  float clear = length((vec3(ax, p.y, p.z) - vec3(0.0, 0.44, -0.08)) / vec3(0.77, 0.55, 0.70)) - 1.0;
  float ear = smoothstep(0.10, 0.40, clear) * smoothstep(0.62, 0.74, p.y) * smoothstep(0.30, 0.44, ax);
  if (ear > 0.0) {
    vec2 set = (side < 0.0 ? uEar.xy : uEar.zw) * ear;
    vec3 root = vec3(side * 0.55, 0.78, -0.08);
    // a flattened ear also slides down the side of the head
    vec3 e = q - root - vec3(-side * 0.02, 0.09, 0.03) * max(set.y, 0.0);
    float a = side * set.x, ca = cos(a), sa = sin(a);
    e.xz = vec2(ca * e.x + sa * e.z, -sa * e.x + ca * e.z);
    float f = -side * set.y * 0.75, cf = cos(f), sf = sin(f);
    e.xy = vec2(cf * e.x - sf * e.y, sf * e.x + cf * e.y);
    float b = -set.y * 0.55, cb = cos(b), sb = sin(b);
    e.yz = vec2(cb * e.y - sb * e.z, sb * e.y + cb * e.z);
    q = root + e;
  }
  return q;
}

vec3 head(vec3 q, float share) {
  vec3 turned = uHead * (q - NECK) + NECK + vec3(0.0, uPush);
  return mix(q, turned, share);
}

vec3 torso(vec3 q) { return spin(uChestTurn, q) + uChestShift; }

float headShare(vec3 p) { return smoothstep(-0.78, -0.34, p.y); }
vec3 pose(vec3 p) { return torso(head(face(p), headShare(p))); }

vec2 portrait(vec3 p) {
  float k = ${n((CAMERA_Z * 300) / 1024)} / (${n(CAMERA_Z)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${n(EYE_LEVEL)}) * k);
}
`;

const COAT = /* glsl */ `
uniform sampler2D uFurMap;
vec3 coat(vec3 p, vec2 at) {
  vec3 c = texture(uFurMap, at).rgb;
  c *= mix(0.50, 1.80, smoothstep(0.09, 0.42, dot(c, vec3(0.33))));
  // the portrait knows nothing of the back of the head: brindled there, the ears dark with a pale rim
  float ear = smoothstep(0.74, 0.86, p.y) * smoothstep(0.34, 0.46, abs(p.x));
  float behind = mix(smoothstep(0.22, -0.42, p.z), smoothstep(-0.12, -0.17, p.z), ear);
  vec3 nape = mix(vec3(0.115, 0.084, 0.066), vec3(0.060, 0.044, 0.036), smoothstep(0.35, -0.35, p.y));
  nape = mix(nape, vec3(0.040, 0.030, 0.027), ear);
  c = mix(c, nape, behind);
  // the throat is dark, whatever pale chin the portrait has in front of it
  float throat = smoothstep(-0.22, -0.38, p.y) * smoothstep(0.60, 0.44, p.z) * smoothstep(0.62, 0.48, abs(p.x));
  c = mix(c, vec3(0.017, 0.012, 0.011), throat * 0.94);
  float lip = abs(p.y - (-0.172 + 0.55 * p.x * p.x)) + 0.5 * smoothstep(0.195, 0.250, abs(p.x)) + step(p.z, 0.55);
  return c * mix(0.07, 1.0, smoothstep(0.016, 0.042, lip));
}
`;

const LIGHT = /* glsl */ `
uniform float uGlow;
const vec3 KEY = vec3(-0.2700, 0.4900, 0.8288);
const vec3 KEY_COLOR = vec3(1.00, 0.93, 0.85);
const vec3 RIM_L = vec3(-0.7970, 0.4210, -0.4330);
const vec3 RIM_R = vec3(0.7900, 0.3700, -0.4890);
const vec3 RIM_COLOR = vec3(0.80, 0.91, 1.00);
const vec3 GLOW = vec3(0.25, 0.85, 1.00);

vec3 sky(vec3 d) {
  return mix(vec3(0.16, 0.14, 0.14), vec3(0.46, 0.50, 0.58), 0.5 + 0.5 * d.y);
}
float softbox(vec3 r, vec3 c, float size, float edge) {
  return smoothstep(size - edge, size + edge, dot(r, c));
}
/** What a mirror would see: two strips behind, a window in front. */
vec3 studio(vec3 r) {
  return sky(r) * 0.35 + KEY_COLOR * 2.6 * softbox(r, KEY, 0.90, 0.06)
    + RIM_COLOR * 3.0 * (softbox(r, RIM_L, 0.86, 0.10) + softbox(r, RIM_R, 0.86, 0.10));
}
vec3 develop(vec3 c) {
  c = max(c, 0.0);
  c = c * (1.0 + c * 0.18) / (1.0 + c * 0.55);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

const SHADOW = /* glsl */ `
uniform mat4 uSun;
uniform highp sampler2DShadow uShade;
/** Share of the key light that gets to a point: a soft edge out of a few taps. */
float sunlit(vec3 p, float blur) {
  vec3 at = (uSun * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.399963, r = sqrt((float(i) + 0.5) / 8.0) * blur;
    sum += texture(uShade, vec3(at.xy + r * vec2(cos(a), sin(a)), at.z - 0.004));
  }
  // Past the edge of the light's picture nothing is known, so nothing is dark.
  float edge = max(abs(at.x - 0.5), abs(at.y - 0.5));
  return at.z > 1.0 ? 1.0 : mix(sum / 8.0, 1.0, smoothstep(0.38, 0.48, edge));
}
float sunlitOnce(vec3 p) {
  vec3 at = (uSun * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  return texture(uShade, vec3(at.xy, at.z - 0.004));
}
`;

const HEADER = `#version 300 es\nprecision highp float;\nprecision highp int;\n`;
const VERT = HEADER + RIG;
const FRAG = HEADER + `out vec4 color;\nuniform vec3 uEye;\n` + LIGHT + SHADOW;

/** The skin under the fur, the nose, the tongue and the teeth. */
export const SKIN_VERT = VERT + /* glsl */ `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aFur;
layout(location = 2) in vec4 aNormal;
uniform float uRange, uPart;
out vec3 vPos, vNormal, vRest; out vec2 vFur; out float vInside;
void main() {
  vec3 p = aPos * uRange, m = aNormal.xyz;
  vec3 q = p;
  // tongue and lower teeth sit on the jaw, upper teeth on the skull
  if (uPart > 1.5) {
    float jaw = uPart < 3.5 ? 1.0 : 0.0;
    float turn = 0.40 * uMouth.x * jaw, c = cos(turn), s = sin(turn);
    if (uPart < 2.5) { q.y += 0.045 * uMouth.x * smoothstep(0.55, 0.95, p.z) * (1.0 - uMouth.y); q.x *= 1.0 - 0.25 * uMouth.y; }
    vec3 r = q - HINGE;
    q = HINGE + vec3(r.x, c * r.y - s * r.z, s * r.y + c * r.z);
    vNormal = vec3(m.x, c * m.y - s * m.z, s * m.y + c * m.z);
    q = torso(head(q, 1.0));
    vNormal = spin(uChestTurn, uHead * vNormal);
  } else {
    float e = 0.01;
    vec3 t = normalize(cross(m, abs(m.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), b = cross(m, t);
    q = pose(p);
    vec3 n1 = cross(pose(p + t * e) - q, pose(p + b * e) - q);
    vNormal = normalize(dot(n1, n1) > 1e-14 ? n1 : m);
  }
  vPos = q; vRest = p; vFur = aFur; vInside = aNormal.w;
  gl_Position = lens(q);
}`;

export const SKIN_FRAG = FRAG + /* glsl */ `
in vec3 vPos, vNormal, vRest; in vec2 vFur; in float vInside;
${COAT}
uniform float uPart, uOpen;
vec2 portrait(vec3 p) {
  float k = ${n((CAMERA_Z * 300) / 1024)} / (${n(CAMERA_Z)} - p.z);
  return vec2(0.502 + p.x * k, 0.5 - (p.y - ${n(EYE_LEVEL)}) * k);
}
void main() {
  vec3 nn = normalize(vNormal), v = normalize(uEye - vPos);
  vec3 base; float gloss = 0.0, tight = 40.0, ao = vFur.y;
  if (uPart < 0.5) {
    base = coat(vRest, portrait(vRest));
    base *= mix(0.55, 0.95, smoothstep(0.06, 0.0, vFur.x));
    if (vInside > 0.5) { base = vec3(0.10, 0.018, 0.018) * smoothstep(0.02, 0.30, uOpen) * smoothstep(0.210, 0.130, abs(vRest.x)); ao *= mix(0.25, 1.0, smoothstep(0.45, 0.95, vRest.z)); gloss = 0.10; }
    float lip = abs(vRest.y - (-0.172 + 0.55 * vRest.x * vRest.x));
    float onLip = smoothstep(0.030, 0.008, lip) * smoothstep(0.250, 0.205, abs(vRest.x)) * step(0.64, vRest.z);
    base = mix(base, vec3(0.020, 0.012, 0.012), onLip * 0.92); gloss = max(gloss, onLip * 0.16);
  } else if (uPart < 1.5) {
    float grain = noise(vRest.xy * 190.0) * 0.6 + noise(vRest.xy * 90.0 + 7.0) * 0.4;
    nn = normalize(nn + (vec3(noise(vRest.xy * 150.0), noise(vRest.yx * 150.0 + 3.0), 0.5) - 0.5) * 0.14);
    base = vec3(0.022, 0.017, 0.017) * (0.7 + 0.6 * grain); gloss = 0.36; tight = 26.0;
  } else if (uPart < 2.5) {
    float groove = smoothstep(0.012, 0.0, abs(vRest.x));
    base = vec3(0.46, 0.13, 0.12) * (1.0 - 0.35 * groove) * (0.85 + 0.3 * noise(vRest.xz * 110.0));
    gloss = 0.22; ao *= smoothstep(0.42, 0.90, vRest.z) * 0.9 + 0.05;
  } else {
    base = vec3(0.68, 0.61, 0.50); gloss = 0.35; tight = 70.0; ao *= 0.35 + 0.35 * uOpen;
  }
  float wrap = max((dot(nn, KEY) + 0.25) / 1.25, 0.0);
  wrap *= sunlit(vPos + nn * 0.03, 0.006);
  vec3 light = sky(nn) * ao + KEY_COLOR * 1.15 * wrap * ao;
  light += RIM_COLOR * 0.9 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0)) * step(uPart, 1.5);
  vec3 h = normalize(KEY + v);
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(nn, v), 0.0), 5.0);
  vec3 c = base * light + gloss * ao * (KEY_COLOR * pow(max(dot(nn, h), 0.0), tight) * 1.7 + studio(reflect(-v, nn)) * (0.10 + fres * 0.5));
  color = vec4(develop(c), 1.0);
}`;

/** One hair per instance: a tapered ribbon of nine vertices, always facing the viewer. */
export const HAIR_VERT = VERT + /* glsl */ `
layout(location = 0) in vec3 aRoot;
layout(location = 1) in vec2 aFur;
layout(location = 2) in vec4 aNormal;
layout(location = 3) in vec4 aFlow;
layout(location = 4) in vec4 aRand;
uniform float uRange, uWidth;
uniform vec3 uDrag;
${COAT}${SHADOW}
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
void main() {
  float row = float(gl_VertexID >> 1), along = row / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec3 p = aRoot * uRange, m = aNormal.xyz;
  float len = aFur.x * 0.255 * (0.62 + 0.62 * aRand.x);
  float fluff = smoothstep(0.03, 0.16, aFur.x * 0.255);
  // the ruff hangs in locks, not in an even brush
  len *= 1.0 + 0.32 * smoothstep(0.13, 0.24, aFur.x * 0.255) * sin(p.y * 41.0 + 4.0 * sin(p.x * 13.0 + p.z * 9.0));
  vec3 across = cross(m, aFlow.xyz);
  // tufts: neighbours lean the same way
  float tuft = sin(p.x * 31.0 + p.y * 17.0) * 0.5 + sin(p.y * 37.0 - p.z * 23.0) * 0.5;
  vec3 comb = normalize(aFlow.xyz + across * ((aRand.y - 0.5) * 0.75 + tuft * 0.30));
  vec3 rise = normalize(m * mix(0.55, 0.95, fluff) + comb * 0.75);
  vec3 fall = normalize(m * mix(0.10, 0.34, aRand.z) + comb);

  vec3 root = pose(p);
  float e = 0.02;
  vec3 up = normalize(pose(p + rise * e) - root), out_ = normalize(pose(p + fall * e) - root);
  float bend = along * along;
  vec3 lag = uDrag * len * 5.0;
  vec3 q = root + (up * (along - 0.5 * bend) + out_ * bend * 0.62) * len + lag * bend;
  vec3 tangent = normalize(up * (1.0 - along) + out_ * 1.24 * along + lag / max(len, 0.01) * 2.0 * along);
  vec3 v = normalize(uEye - q);
  vec3 sideways = normalize(cross(tangent, v));
  float width = uWidth * (0.75 + 0.5 * aRand.w) * (1.0 - 0.85 * along * along) * mix(0.75, 1.15, fluff);
  q += sideways * edge * width;

  // a long hair ends where the portrait shows another colour: that is how the ruff gets its pale fringe
  vec3 end = p + (rise * 0.4 + fall * 0.6) * len;
  vec3 base = mix(coat(p, portrait(p)), coat(p, portrait(end)), along * along * fluff * 0.85);
  float grey = dot(base, vec3(0.3, 0.6, 0.1));
  base *= mix(0.72, 1.36, aRand.w * aRand.w + 0.15 * tuft);
  // guard hairs: here and there a dark or a pale one
  base = mix(base, vec3(grey) * 1.9 + 0.05, step(0.93, aRand.x) * 0.45);
  base *= mix(0.42, 1.16, smoothstep(0.0, 0.75, along));
  vColor = base; vTangent = tangent; vNormal = normalize(pose(p + m * e) - root); vPos = q; vAlong = along; vAo = aFur.y;
  // the cheeks stand between the lamps behind and the muzzle
  vRim = 1.0 - 0.88 * smoothstep(0.58, 0.34, abs(p.x)) * smoothstep(0.34, 0.06, p.y);
  vRim *= mix(0.55, 1.0, fluff);
  vSun = sunlitOnce(root + vNormal * 0.10);
  // the collar lights the throat
  vCollar = smoothstep(-0.12, -0.66, p.y) * smoothstep(0.15, 0.62, abs(p.x)) * smoothstep(-0.45, -0.10, p.z);
  // skin stretched by a folded ear turns to the lamps behind, the hair lying on it does not
  float fold = max(p.x < 0.0 ? uEar.y : uEar.w, 0.0);
  vRim *= 1.0 - min(fold * 1.6, 0.92) * smoothstep(0.62, 0.80, p.y) * smoothstep(0.74, 0.56, abs(p.x)) * smoothstep(0.22, 0.36, abs(p.x));
  gl_Position = lens(q);
}`;

export const HAIR_FRAG = FRAG + /* glsl */ `
in vec3 vColor, vTangent, vNormal, vPos; in float vAlong, vAo, vRim, vSun, vCollar;
float strand(vec3 t, vec3 l, vec3 v, float power) {
  float th = dot(t, normalize(l + v));
  return pow(max(1.0 - th * th, 0.0), power);
}
void main() {
  vec3 t = normalize(vTangent), nn = normalize(vNormal), v = normalize(uEye - vPos);
  float ao = mix(vAo * vAo, 1.0, 0.25 * vAlong);
  float lit = max((dot(nn, KEY) + 0.35) / 1.35, 0.0) * vSun;
  float across = sqrt(max(1.0 - dot(t, KEY) * dot(t, KEY), 0.0));
  vec3 c = vColor * (sky(nn) * 0.95 * ao + KEY_COLOR * 1.30 * lit * mix(0.55, 1.0, across) * ao);
  c += KEY_COLOR * (0.010 + vColor * 0.62) * strand(normalize(t + nn * 0.12), KEY, v, 34.0) * lit * ao * vAlong;
  // light from behind shines through the tips: this is what separates fur from the backdrop
  float thin = pow(1.0 - max(dot(nn, v), 0.0), 3.4) * vAlong;
  float left = max(dot(nn, RIM_L) + 0.30, 0.0), right = max(dot(nn, RIM_R) + 0.30, 0.0);
  c += RIM_COLOR * (vColor * 2.2 + 0.20) * thin * (left * left + right * right) * 7.5 * vRim;
  c += GLOW * vCollar * uGlow * (vColor * 1.6 + 0.012);
  color = vec4(develop(c), 1.0);
}`;

/** Eyeball: the iris sits behind a clear dome, so it shifts against it as the eye turns. */
export const EYE_VERT = VERT + /* glsl */ `
layout(location = 0) in vec2 aGrid;
uniform vec3 uCentre; uniform mat3 uFrame;
out vec3 vLocal, vPos;
void main() {
  float a = aGrid.x * 1.45, b = aGrid.y * 1.45;
  vec3 d = vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b));
  vLocal = d;
  vPos = torso(head(uCentre + uFrame * d * ${n(EYE_RADIUS)}, 1.0));
  gl_Position = lens(vPos);
}`;

export const EYE_FRAG = FRAG + /* glsl */ `
in vec3 vLocal, vPos;
uniform vec3 uCentre; uniform mat3 uFrame, uHeadF;
uniform vec4 uLook;  // gaze x, gaze y, pupil, side
uniform vec2 uLids;  // margins, as elevation angles
void main() {
  vec3 d = normalize(vLocal);
  vec3 v = normalize(uEye - vPos);
  vec3 lv = normalize(transpose(uHeadF * uFrame) * v);
  float cx = cos(uLook.x), sx = sin(uLook.x), cy = cos(uLook.y), sy = sin(uLook.y);
  vec3 axis = vec3(sx * cy, sy, cx * cy);
  vec3 right = normalize(cross(vec3(0, 1, 0), axis)), up = cross(axis, right);
  // refraction: walk from the surface to the iris plane along a bent ray
  float dome = 0.71;
  vec3 into = normalize(-lv - d * 0.45);
  float reach = clamp((dot(d, axis) - dome) / max(-dot(into, axis), 0.25), 0.0, 0.4);
  vec3 hit = dot(d, axis) > dome ? d + into * reach : d;
  vec2 iris = vec2(dot(hit, right), dot(hit, up));
  float r = length(iris), rim = 0.70, angle = atan(iris.y, iris.x);
  float pupil = mix(0.18, 0.42, uLook.z);
  float fibre = noise(vec2(angle * 9.0 + 20.0, r * 5.0)) * 0.6 + noise(vec2(angle * 26.0 + 60.0, r * 9.0)) * 0.4;
  float t = clamp((r - pupil) / (rim - pupil), 0.0, 1.0);
  vec3 iriscolor = mix(vec3(0.105, 0.026, 0.019), vec3(0.040, 0.009, 0.009), smoothstep(0.05, 0.85, t));
  iriscolor *= 0.62 + 0.85 * fibre;
  iriscolor *= 0.70 + 0.95 * smoothstep(0.35, -0.55, dot(normalize(iris + 1e-4), vec2(-0.35, 0.93))) ;
  iriscolor *= smoothstep(1.02, 0.80, t);
  float soft = 0.02 + fwidth(r);
  vec3 white = vec3(0.085, 0.060, 0.056) * (1.0 - 0.45 * smoothstep(0.75, 1.0, length(d.xy)));
  vec3 base = mix(iriscolor, white, smoothstep(rim - soft, rim + soft, r));
  base = mix(vec3(0.004), base, smoothstep(pupil - soft, pupil + soft, r));
  // the upper lid shades what is under it
  float elevation = atan(d.y, max(d.z, 0.05));
  float shade = smoothstep(uLids.x + 0.02, uLids.x - 0.42, elevation) * 0.80 + 0.20;
  float corner = smoothstep(0.92, 0.45, abs(d.x));
  vec3 nn = normalize(uHeadF * uFrame * d);
  vec3 c = base * (sky(nn) + KEY_COLOR * 1.5 * max(dot(nn, KEY) * 0.6 + 0.4, 0.0)) * shade * mix(0.35, 1.0, corner);
  // The spark of attention. A true reflection would slide over the pupil as the head turns
  // and blind the eye, so it mostly travels with the iris, the way animators cheat it.
  vec2 window = (iris - vec2(-0.235, 0.265) + 0.22 * uLook.xy) / vec2(0.135, 0.125);
  float spark = smoothstep(1.18, 0.78, pow(pow(abs(window.x), 4.0) + pow(abs(window.y), 4.0), 0.25));
  c += KEY_COLOR * 1.7 * spark * smoothstep(uLids.x + 0.05, uLids.x - 0.10, elevation) * step(0.0, dot(d, axis));
  c += vec3(0.75, 0.88, 1.0) * 0.10 * smoothstep(0.15, 0.03, length(iris - vec2(0.26, -0.30)));
  c += RIM_COLOR * 0.10 * pow(1.0 - max(dot(nn, v), 0.0), 3.0);
  // wet line along the lower lid
  c += vec3(0.5) * smoothstep(0.055, 0.015, abs(elevation - uLids.y - 0.035)) * corner * 0.30;
  color = vec4(develop(c), 1.0);
}`;

const LID = /* glsl */ `
uniform vec3 uCentre; uniform mat3 uFrame;
uniform vec2 uLids; uniform float uUpper;
/** A point of the lid in the eye's own frame: across -1…1, from the root 0 to the edge 1. */
vec3 lid(vec2 at) {
  float a = at.x * 1.02;
  float almond = pow(max(1.0 - pow(abs(at.x), 2.4), 0.0), 0.85);
  float margin = mix(-0.16 - 0.10 * almond, uUpper > 0.5 ? uLids.x : uLids.y, almond);
  float theta = mix(uUpper > 0.5 ? 1.75 : -1.65, margin, at.y);
  float radius = ${n(EYE_RADIUS)} * (1.055 + 0.050 * sin(at.y * 3.1416) + 0.018 * at.y);
  return vec3(sin(a), cos(a) * sin(theta), cos(a) * cos(theta)) * radius;
}
`;

/** Eyelids: spherical shutters whose edge slides over the eyeball. */
export const LID_VERT = VERT + LID + /* glsl */ `
layout(location = 0) in vec2 aGrid; // as in lid(), then past 1 the rolled edge
out vec3 vPos, vNormal; out vec2 vGrid;
void main() {
  float roll = max(aGrid.y - 1.0, 0.0);
  vec3 p = lid(vec2(aGrid.x, min(aGrid.y, 1.0)));
  p *= 1.0 - roll * 0.10;
  vNormal = spin(uChestTurn, uHead * uFrame * normalize(normalize(p) + vec3(0.0, (uUpper > 0.5 ? -0.8 : 0.8) * roll, 0.0)));
  vPos = torso(head(uCentre + uFrame * p, 1.0));
  vGrid = aGrid;
  gl_Position = lens(vPos);
}`;

/** Short fur on the lids, so that a shut eye is a shut eye and not a button. */
export const LASH_VERT = VERT + COAT + LID + /* glsl */ `
layout(location = 0) in vec4 aSeed;
uniform float uWidth;
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
void main() {
  float along = float(gl_VertexID >> 1) / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec2 at = vec2(aSeed.x * 2.1 - 1.05, 0.10 + 0.88 * aSeed.y);
  vec3 p = lid(at), out_ = normalize(p);
  vec3 down = normalize(lid(at + vec2((aSeed.x - 0.5) * 0.25 + (aSeed.z - 0.5) * 0.2, 0.05)) - p);
  float len = 0.050 + 0.035 * aSeed.w;
  // the last row leans out over the eye: lashes
  float lash = smoothstep(0.90, 0.97, at.y) * uUpper;
  vec3 t = normalize(down * mix(1.0, 0.5, lash) + out_ * mix(0.30, 0.9, lash));
  vec3 q = p + (t * along - out_ * 0.25 * along * along) * len;
  vPos = torso(head(uCentre + uFrame * q, 1.0));
  vTangent = spin(uChestTurn, uHead * uFrame * t);
  // lit like the brow around it, not like the ball underneath
  vNormal = spin(uChestTurn, uHead * uFrame * normalize(out_ + vec3(0.0, 0.1, 1.2)));
  vPos += normalize(cross(vTangent, normalize(uEye - vPos))) * edge * uWidth * (1.0 - 0.8 * along);
  vec3 rest = uCentre + uFrame * p;
  vColor = coat(rest, portrait(rest)) * mix(0.42, 0.95, aSeed.z * aSeed.z) * mix(0.5, 1.15, along) * mix(1.0, 0.25, lash);
  vAlong = along * 0.5; vAo = 0.85; vRim = 0.2; vSun = 1.0; vCollar = 0.0;
  gl_Position = lens(vPos);
}`;

export const LID_FRAG = FRAG + /* glsl */ `
in vec3 vPos, vNormal; in vec2 vGrid;
uniform float uUpper;
uniform vec3 uLidColor;
void main() {
  vec3 nn = normalize(vNormal), v = normalize(uEye - vPos);
  float hair = noise(vec2(vGrid.x * 60.0 + vGrid.y * 5.0, vGrid.y * 7.0));
  vec3 base = uLidColor * (0.7 + 0.5 * hair);
  float edge = smoothstep(0.86, 0.97, vGrid.y);
  base = mix(base, vec3(0.012, 0.008, 0.008), edge);
  float lit = max((dot(nn, KEY) + 0.3) / 1.3, 0.0);
  vec3 c = base * (sky(nn) + KEY_COLOR * 1.4 * lit);
  c += KEY_COLOR * 0.02 * pow(max(dot(nn, normalize(KEY + v)), 0.0), 24.0);
  color = vec4(develop(c), 1.0);
}`;

export const WHISKER_VERT = VERT + /* glsl */ `
layout(location = 0) in vec3 aRoot;
layout(location = 1) in vec4 aSpan; // direction, length
uniform float uWidth; uniform vec3 uDrag;
out float vAlong;
void main() {
  float along = float(gl_VertexID >> 1) / 8.0, edge = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec3 d = aSpan.xyz;
  vec3 p = aRoot + d * aSpan.w * along;
  vec3 root = torso(head(face(aRoot), 1.0));
  vec3 dir = mat3(1.0) * (torso(head(face(aRoot) + d * 0.05, 1.0)) - root) / 0.05;
  vec3 q = root + dir * aSpan.w * along;
  q += spin(uChestTurn, uHead * vec3(0.0, -0.16, -0.10)) * aSpan.w * along * along + uDrag * 1.1 * along * along;
  vec3 v = normalize(uEye - q);
  q += normalize(cross(dir, v)) * edge * uWidth * (1.0 - 0.8 * along);
  vAlong = along;
  gl_Position = lens(q);
}`;

export const WHISKER_FRAG = FRAG + /* glsl */ `
in float vAlong;
void main() { color = vec4(develop(mix(vec3(0.30, 0.28, 0.27), vec3(0.62, 0.68, 0.74), vAlong)), 1.0) * mix(0.85, 0.25, vAlong); }`;

/** Follows two bones by blending their dual quaternions: a bent joint keeps its volume. */
const SKIN = /* glsl */ `
uniform vec4 uBones[${BONES * 2}];
uniform float uMirror, uBreath, uRange;
vec4 gTurn;
vec3 follow(vec3 p, vec2 bones, float share) {
  int a = int(bones.x) * 2, b = int(bones.y) * 2;
  vec4 ra = uBones[a], da = uBones[a + 1], rb = uBones[b], db = uBones[b + 1];
  float s = dot(ra, rb) < 0.0 ? -share : share;
  vec4 r = ra * (1.0 - share) + rb * s, d = da * (1.0 - share) + db * s;
  float l = 1.0 / length(r);
  r *= l; d *= l;
  gTurn = r;
  return spin(r, p) + 2.0 * (r.w * d.xyz - d.w * r.xyz + cross(r.xyz, d.xyz));
}
/** Ribs widen with the lungs. */
vec3 breathe(vec3 p) {
  vec3 d = (p - vec3(0.0, -1.32, 0.10)) / vec3(0.70, 0.55, 0.60);
  return p + vec3(0.10 * p.x, 0.012, 0.055) * exp(-dot(d, d)) * uBreath;
}
`;

export const SUIT_VERT = HEADER + VIEW + SKIN + /* glsl */ `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aBones;
layout(location = 2) in vec4 aNormal;
layout(location = 3) in vec2 aUv;
out vec2 vUv; out vec3 vRest, vPos; out vec4 vTurn;
void main() {
  vec3 p = aPos * uRange;
  p.x *= uMirror;
  p = breathe(p);
  vUv = aUv; vRest = aNormal.xyz;
  vPos = follow(p, aBones, aNormal.w);
  vTurn = gTurn;
  gl_Position = lens(vPos);
}`;

export const SUIT_FRAG = FRAG + /* glsl */ `
in vec2 vUv; in vec3 vRest, vPos; in vec4 vTurn;
uniform sampler2D uSuitMap, uBumpMap, uGlossMap;
uniform float uLamp, uMirror;
vec3 spin(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float gloss(vec3 nn, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v);
  float a = rough * rough, d = max(dot(nn, h), 0.0);
  float k = d * d * (a * a - 1.0) + 1.0;
  return a * a / (k * k * 3.1416) * max(dot(nn, l), 0.0) * 0.8;
}
/** The studio as a surface this rough mirrors it. */
vec3 mirrored(vec3 r, float rough) {
  float wide = 0.06 + 0.55 * rough;
  vec3 c = sky(r) * mix(0.55, 0.75, rough);
  c += KEY_COLOR * 2.2 / (1.0 + 5.0 * rough) * softbox(r, KEY, 0.86 - 0.3 * rough, wide);
  c += RIM_COLOR * 4.2 / (1.0 + 3.0 * rough) * (softbox(r, RIM_L, 0.74 - 0.3 * rough, wide) + softbox(r, RIM_R, 0.74 - 0.3 * rough, wide));
  return c;
}
void main() {
  if (uLamp > 0.5) {
    vec3 hot = mix(vec3(0.30, 0.86, 0.97), vec3(0.92, 1.0, 1.0), clamp(uGlow * 0.55, 0.0, 1.0));
    color = vec4(hot * min(0.55 + 0.45 * uGlow, 1.0), 1.0);
    return;
  }
  vec3 rest = normalize(vRest) + (texture(uBumpMap, vUv).rgb * 2.0 - 1.0);
  rest.x *= uMirror;
  vec3 nn = spin(normalize(vTurn), normalize(rest)), v = normalize(uEye - vPos);
  vec3 base = texture(uSuitMap, vUv).rgb, g = texture(uGlossMap, vUv).rgb;
  float rough = g.r, metal = g.g, ao = g.b * g.b;
  float sun = sunlit(vPos + nn * 0.02, 0.005);
  float wrap = max((dot(nn, KEY) + 0.12) / 1.12, 0.0) * sun;
  vec3 light = sky(nn) * 0.62 * ao + KEY_COLOR * 1.25 * wrap;
  light += RIM_COLOR * 0.6 * (max(dot(nn, RIM_L), 0.0) + max(dot(nn, RIM_R), 0.0)) * ao;
  vec3 c = base * base * 1.9 * (1.0 - metal * 0.75) * light + base * 0.22 * light;
  float graze = pow(1.0 - max(dot(nn, v), 0.0), 5.0);
  vec3 f = mix(vec3(0.022), base * 0.88, metal) + (1.0 - rough) * mix(0.10, 0.45, metal) * graze;
  c += f * mirrored(reflect(-v, nn), rough) * ao * mix(0.45, 1.0, sun);
  c += f * KEY_COLOR * 1.6 * gloss(nn, v, KEY, max(rough, 0.28)) * sun;
  color = vec4(develop(c), 1.0);
}`;

export const GLOW_VERT = HEADER + VIEW + SKIN + /* glsl */ `
uniform vec3 uCentre, uAxis, uFacing; uniform vec2 uSpan; uniform float uBone;
out vec2 vAt; out float vSeen;
void main() {
  vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vAt = at;
  vec3 flip = vec3(uMirror, 1.0, 1.0);
  vec3 centre = follow(uCentre * flip, vec2(uBone), 0.0);
  vec3 axis = spin(gTurn, uAxis * flip), out_ = spin(gTurn, uFacing * flip), v = normalize(uEye - centre);
  vSeen = smoothstep(0.05, 0.55, dot(out_, v));
  gl_Position = lens(centre + axis * at.x * uSpan.x + normalize(cross(out_, axis)) * at.y * uSpan.y);
}`;

export const GLOW_FRAG = FRAG + /* glsl */ `
in vec2 vAt; in float vSeen; uniform float uStrength;
void main() {
  float f = max(1.0 - dot(vAt, vAt), 0.0);
  color = vec4(GLOW * f * f * f * uStrength * uGlow * vSeen, 0.0);
}`;

/** The tail is a tube around a live chain: along 0…1 from the root, and an angle around it. */
const TAIL = /* glsl */ `
uniform vec3 uTail[${TAIL_NODES}], uTailSide[${TAIL_NODES}];
float girth(float s) { return mix(0.105, 0.165, smoothstep(0.0, 0.35, s)) * sqrt(max(1.0 - pow(s, 7.0), 0.0)) * mix(1.0, 0.80, s); }
void tube(float s, float angle, out vec3 centre, out vec3 along, out vec3 out_) {
  float at = clamp(s, 0.0, 0.9999) * ${n(TAIL_NODES - 1)};
  int i = int(at); float t = at - float(i);
  vec3 a = uTail[max(i - 1, 0)], b = uTail[i], c = uTail[i + 1], d = uTail[min(i + 2, ${TAIL_NODES - 1})];
  centre = 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
  along = normalize((c - a) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * t + 3.0 * (3.0 * b - a - 3.0 * c + d) * t * t);
  vec3 side = mix(uTailSide[i], uTailSide[i + 1], t);
  side = normalize(side - along * dot(side, along));
  out_ = cos(angle) * side + sin(angle) * cross(along, side);
}
vec3 rings(float s) {
  float band = smoothstep(-0.25, 0.25, sin(s * 34.0 - 1.1));
  vec3 c = mix(vec3(0.200, 0.158, 0.125), vec3(0.022, 0.017, 0.016), band);
  c = mix(vec3(0.085, 0.064, 0.052), c, smoothstep(0.02, 0.12, s));
  return mix(c, vec3(0.018, 0.014, 0.013), smoothstep(0.90, 0.95, s));
}
`;

export const TAIL_VERT = HEADER + VIEW + TAIL + SHADOW + /* glsl */ `
layout(location = 0) in vec2 aAt;
out vec3 vPos, vNormal; out float vS;
void main() {
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  vPos = centre + out_ * girth(aAt.x); vNormal = out_; vS = aAt.x;
  gl_Position = lens(vPos);
}`;

export const TAIL_FRAG = FRAG + TAIL + /* glsl */ `
in vec3 vPos, vNormal; in float vS;
void main() {
  vec3 nn = normalize(vNormal);
  color = vec4(develop(rings(vS) * 0.35 * (sky(nn) + KEY_COLOR * max(dot(nn, KEY), 0.0) * sunlit(vPos + nn * 0.05, 0.008))), 1.0);
}`;

export const TAIL_HAIR_VERT = HEADER + VIEW + TAIL + SHADOW + /* glsl */ `
layout(location = 0) in vec2 aAt;
layout(location = 1) in vec4 aRand;
uniform float uWidth;
out vec3 vColor, vTangent, vNormal, vPos; out float vAlong, vAo, vRim, vSun, vCollar;
void main() {
  float grow = float(gl_VertexID >> 1) / 4.0;
  float edge = gl_VertexID == 8 ? 0.0 : (gl_VertexID % 2 == 0 ? -1.0 : 1.0);
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  vec3 root = centre + out_ * girth(aAt.x), around = cross(along, out_);
  float len = mix(0.07, 0.215, smoothstep(0.0, 0.25, aAt.x)) * (0.65 + 0.6 * aRand.x);
  float tuft = sin(aAt.x * 90.0 + aAt.y * 5.0) * 0.5 + sin(aAt.y * 7.0 - aAt.x * 60.0) * 0.5;
  vec3 comb = normalize(along + around * ((aRand.y - 0.5) * 0.6 + 0.25 * tuft));
  vec3 rise = normalize(out_ * 0.95 + comb * 0.7), fall = normalize(out_ * mix(0.15, 0.45, aRand.z) + comb);
  float bend = grow * grow;
  vec3 q = root + (rise * (grow - 0.5 * bend) + fall * bend * 0.62) * len;
  vTangent = normalize(rise * (1.0 - grow) + fall * 1.24 * grow);
  vec3 v = normalize(uEye - q);
  q += normalize(cross(vTangent, v)) * edge * uWidth * (0.8 + 0.5 * aRand.w) * (1.0 - 0.85 * bend);
  vColor = rings(aAt.x + 0.035 * grow + 0.012 * (aRand.w - 0.5)) * mix(0.70, 1.40, aRand.w * aRand.w + 0.15 * tuft) * mix(0.40, 1.15, smoothstep(0.0, 0.7, grow));
  vNormal = out_; vPos = q; vAlong = grow; vAo = 0.92; vRim = 0.75; vCollar = 0.0;
  vSun = sunlitOnce(root + out_ * 0.12);
  gl_Position = lens(q);
}`;

/** What the key light sees: only depth is kept, so the face stays at rest. */
export const SHADE_SUIT_VERT = HEADER + VIEW + SKIN + /* glsl */ `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aBones;
layout(location = 2) in vec4 aNormal;
void main() { gl_Position = lens(follow(aPos * uRange * vec3(uMirror, 1.0, 1.0), aBones, aNormal.w)); }`;
export const SHADE_HEAD_VERT = VERT + /* glsl */ `
layout(location = 0) in vec3 aPos;
uniform float uRange;
void main() { vec3 p = aPos * uRange; gl_Position = lens(torso(head(p, headShare(p)))); }`;
export const SHADE_TAIL_VERT = HEADER + VIEW + TAIL + /* glsl */ `
layout(location = 0) in vec2 aAt;
void main() {
  vec3 centre, along, out_;
  tube(aAt.x, aAt.y, centre, along, out_);
  gl_Position = lens(centre + out_ * (girth(aAt.x) + 0.09));
}`;
export const SHADE_FRAG = HEADER + `void main() {}`;

export const BACKDROP_VERT = HEADER + /* glsl */ `
out vec2 vAt;
void main() {
  vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0;
  gl_Position = vec4(vAt, 0.99999, 1.0);
}`;

/** Balls that stand for the body where it darkens the floor. */
export const BLOCKERS = 13;

export const BACKDROP_FRAG = FRAG + /* glsl */ `
in vec2 vAt;
uniform mat3 uRay;   // screen to direction: right, up, forward, scaled to the frame
uniform float uFloor, uCentreX;
uniform vec4 uBlockers[${BLOCKERS}];
const vec3 BACK = vec3(0.150, 0.175, 0.202), EDGE = vec3(0.045, 0.052, 0.062);
void main() {
  float d = length((vAt - vec2(0.0, 0.10)) * vec2(0.92, 1.0));
  vec3 c = mix(BACK, EDGE, smoothstep(0.05, 1.25, d));
  vec3 ray = uRay * vec3(vAt, 1.0);
  if (ray.y < -1e-4) {
    vec3 p = uEye + ray * ((uFloor - uEye.y) / ray.y);
    float away = length((p.xz - vec2(uCentreX, 0.0)) * vec2(1.0, 0.85));
    vec3 ground = mix(vec3(0.215, 0.245, 0.275), vec3(0.055, 0.064, 0.076), smoothstep(0.2, 5.5, away));
    ground *= 0.985 + 0.03 * noise(p.xz * 26.0);
    float open = 1.0;
    for (int i = 0; i < ${BLOCKERS}; i++) {
      vec3 to = uBlockers[i].xyz - p;
      float r = uBlockers[i].w, far = dot(to, to);
      open *= 1.0 - 0.92 * clamp(to.y / sqrt(far), 0.0, 1.0) * min(r * r / far, 1.0);
    }
    float sun = sunlit(p, 0.022);
    ground *= mix(0.12, 1.0, open) * mix(0.62, 1.0, sun);
    // the floor runs up into the wall without a line
    float beyond = dot(p.xz - vec2(uCentreX, 0.0), -normalize(uEye.xz - vec2(uCentreX, 0.0)));
    c = mix(ground, c, smoothstep(1.0, 9.0, beyond));
  }
  color = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;
