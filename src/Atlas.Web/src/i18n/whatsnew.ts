import { translate } from ".";

/** The „Co je nového“ notice (whatsNew/notice.ts); eager, so small. The release notes themselves are bilingual files (whatsNew/releaseNotes.ts). The Czech source. */
const cs = {
  title: (named: string) => `Atlas ${named} — co je nového`,
  text: "Podívejte se, co se v nové verzi změnilo.",
  show: "Zobrazit",
};

export type WhatsNewMessages = typeof cs;
export default translate(cs, { en: () => import("./whatsnew.en") });
