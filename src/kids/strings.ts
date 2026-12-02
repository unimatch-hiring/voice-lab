import type { KidLanguage } from "../../server/contract";

export interface KidStrings {
  loading: string;
  unknownLinkTitle: string;
  unknownLinkBody: string;
  noPasswordBody: string;
  greeting: (name: string) => string;
  passwordLabel: string;
  passwordButton: string;
  wrongPassword: string;
  passwordAgain: string;
  deviceChanged: string;
  genericError: string;
  talkedTitle: string;
  talkedEmpty: string;
  forgetLabel: (topic: string) => string;
  forgetHint: string;
}

export const KID_STRINGS: Record<KidLanguage, KidStrings> = {
  en: {
    loading: "Loading...",
    unknownLinkTitle: "Hmm, this link does not work",
    unknownLinkBody: "Please ask your parent for a new link.",
    noPasswordBody: "Your parent needs to set a password first.",
    greeting: (name) => `Hi ${name}!`,
    passwordLabel: "Type the secret password",
    passwordButton: "Let us talk",
    wrongPassword: "That is not the right password. Try again.",
    passwordAgain: "Please type the password again.",
    deviceChanged: "This looks like a different device. Please type the password again.",
    genericError: "Something went wrong. Please try again.",
    talkedTitle: "Things we talked about",
    talkedEmpty: "Nothing yet. Let us talk and it will show up here.",
    forgetLabel: (topic) => `Forget ${topic}`,
    forgetHint: "You can also say: let's forget about …",
  },
  ru: {
    loading: "Загружаем...",
    unknownLinkTitle: "Ой, эта ссылка не работает",
    unknownLinkBody: "Попроси маму или папу дать тебе новую ссылку.",
    noPasswordBody: "Сначала маме или папе нужно придумать пароль.",
    greeting: (name) => `Привет, ${name}!`,
    passwordLabel: "Введи секретный пароль",
    passwordButton: "Давай поговорим",
    wrongPassword: "Это не тот пароль. Попробуй ещё раз.",
    passwordAgain: "Пожалуйста, введи пароль ещё раз.",
    deviceChanged: "Похоже, это другое устройство. Пожалуйста, введи пароль ещё раз.",
    genericError: "Что-то пошло не так. Попробуй ещё раз.",
    talkedTitle: "О чём мы говорили",
    talkedEmpty: "Пока ничего нет. Давай поговорим, и всё появится здесь.",
    forgetLabel: (topic) => `Забыть ${topic}`,
    forgetHint: "Можно просто сказать: давай забудем про …",
  },
};

export function pickLanguage(kidLanguage?: KidLanguage): KidLanguage {
  if (kidLanguage) return kidLanguage;
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("ru")
    ? "ru"
    : "en";
}
