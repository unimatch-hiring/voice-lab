import { backflip } from "./backflip";
import { bow } from "./bow";
import { dance } from "./dance";
import { rinse } from "./rinse";
import type { Trick } from "./trick";
import { wave } from "./wave";

export const TRICKS = { dance, backflip, wave, bow, rinse } satisfies Record<string, Trick>;
export type TrickName = keyof typeof TRICKS;
export const TRICK_NAMES = Object.keys(TRICKS) as TrickName[];
