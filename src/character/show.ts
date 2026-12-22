import { TRICK_NAMES, type TrickName } from "./tricks";

/** A trick by name, or `any`: he chooses, and not the last one again. */
export type Request = TrickName | "any";

export type Outcome = "finished" | "interrupted";

export interface ShowState {
  /** There is somebody on the stage to ask. */
  ready: boolean;
  /** Asked for and not begun yet: he is still getting to his place. */
  next: TrickName | null;
  playing: TrickName | null;
  /** How the one before ended. */
  last: { trick: TrickName; outcome: Outcome } | null;
}

/** Whoever does the tricks: the 3D character, or the portrait in his absence. */
export interface Artist {
  play(trick: TrickName): void;
  stop(): void;
}

/** What the artist reports back. */
export interface Reports {
  began(trick: TrickName): void;
  ended(trick: TrickName, outcome: Outcome): void;
  /** Asked for, and will not begin. */
  dropped(): void;
}

/**
 * The one door to the tricks. The page asks here and watches here; who performs, and whether
 * anybody can at the moment, is settled behind it.
 */
export class Show implements Reports {
  private state: ShowState = { ready: false, next: null, playing: null, last: null };
  private artist: Artist | null = null;
  private latest: TrickName | null = null;
  private readonly watchers = new Set<() => void>();

  constructor(private readonly random: () => number = Math.random) {}

  /** Both bound, for `useSyncExternalStore`. */
  readonly read = (): ShowState => this.state;
  readonly watch = (fn: () => void): (() => void) => {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  };

  /** Comes on stage; the returned function takes the artist off again. */
  enter(artist: Artist): () => void {
    this.artist = artist;
    this.set({ ready: true });
    return () => {
      if (this.artist !== artist) return;
      this.artist = null;
      const { playing } = this.state;
      if (playing) this.ended(playing, "interrupted");
      this.set({ ready: false, next: null });
    };
  }

  /** False when there is nobody to ask. A trick that is on gives way to the new one. */
  play(request: Request): boolean {
    if (!this.artist) return false;
    const trick = request === "any" ? this.another() : request;
    this.latest = trick;
    this.set({ next: trick });
    this.artist.play(trick);
    return true;
  }

  /** Ends what is on as soon as he can stand: from the air he lands first. */
  stop(): void {
    this.artist?.stop();
  }

  began(trick: TrickName): void {
    this.set({ playing: trick, next: null });
  }

  ended(trick: TrickName, outcome: Outcome): void {
    if (this.state.playing !== trick) return;
    this.set({ playing: null, last: { trick, outcome } });
  }

  dropped(): void {
    this.set({ next: null });
  }

  private another(): TrickName {
    const others = TRICK_NAMES.filter((name) => name !== this.latest);
    return others[Math.floor(this.random() * others.length)];
  }

  private set(change: Partial<ShowState>): void {
    this.state = { ...this.state, ...change };
    for (const fn of [...this.watchers]) fn();
  }
}
