/** How much of the picture to draw: share of the coat, pixels per CSS pixel and pixels in all, at most. */
export interface Quality {
  hair: number;
  density: number;
  pixels: number;
}

export const QUALITIES: readonly Quality[] = [
  { hair: 1, density: 2, pixels: 2_200_000 },
  { hair: 0.6, density: 1.6, pixels: 1_100_000 },
  { hair: 0.35, density: 1.25, pixels: 500_000 },
];

/** For a whole window: a laptop's retina screen in full, and shorter steps down from it. */
export const WINDOW_QUALITIES: readonly Quality[] = [
  { hair: 1, density: 2, pixels: 5_300_000 },
  { hair: 0.8, density: 1.75, pixels: 3_400_000 },
  { hair: 0.6, density: 1.4, pixels: 2_200_000 },
  { hair: 0.35, density: 1.1, pixels: 1_100_000 },
];

/** Slower than this and something has to go; 60 Hz is 16.7 ms, a phone saving power 33 ms. */
const SLOW_MS = 24;
/** Past this even the simplest drawing is worse than a still portrait. */
const HOPELESS_MS = 45;
/** Nothing short of a missing graphics card: no lower quality will save it, so none is tried. */
const NO_GPU_MS = 150;
/** A verdict takes this long to reach, or one busy moment would decide it… */
const SAMPLE_MS = 1000;
/** …and this many frames, so a single stall is not a verdict either. */
const SAMPLE_FRAMES = 3;
/** A gap this long is a sleeping tab, not a slow one; two in a row are frames that take that long. */
const ASLEEP_MS = 1500;

/** Watches the frame rate and gives up quality, then the 3D itself, before the page suffers. */
export class Pace {
  fps = 0;
  private frames = 0;
  private spent = 0;
  private gaps = 0;

  constructor(
    public level: number,
    private readonly qualities: readonly Quality[] = QUALITIES,
  ) {}

  get quality(): Quality {
    return this.qualities[this.level];
  }

  /** Feed the time since the last frame. */
  frame(ms: number): "keep" | "lower" | "stop" {
    if (ms > ASLEEP_MS) {
      this.frames = this.spent = 0;
      this.gaps += 1;
      return this.gaps > 1 ? "stop" : "keep";
    }
    this.gaps = 0;
    this.frames += 1;
    this.spent += ms;
    if (this.spent < SAMPLE_MS || this.frames < SAMPLE_FRAMES) return "keep";
    const mean = this.spent / this.frames;
    this.fps = 1000 / mean;
    this.frames = this.spent = 0;
    if (mean > NO_GPU_MS) return "stop";
    if (mean <= SLOW_MS) return "keep";
    if (this.level < this.qualities.length - 1) {
      this.level += 1;
      return "lower";
    }
    return mean > HOPELESS_MS ? "stop" : "keep";
  }
}
