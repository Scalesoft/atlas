import type { PeopleMessages } from "./people";

const en: PeopleMessages = {
  page: {
    eyebrow: "Person",
    navLabel: "Sections of the person",
    loading: "Loading the person…",
    missingTitle: "The person is not available",
    missingText: "The contact does not exist, is in the trash, or you have no access to it.",
    failedTitle: "The person could not be loaded",
    external: "External contact",
    unknownTitle: "This section is not here",
    unknownText: "The section does not exist or you cannot see it.",
    unknownAction: "Overview",
    accountMissingTitle: "This account cannot be managed here",
    accountMissingText: "The account is not in the People list, for example the author of restored content.",
  },
  groups: { person: "Person", access: "Access", account: "Account", own: "Only for you" },
  sections: {
    overview: "Overview",
    knowledge: "Knowledge",
    activity: "Activity",
    mentions: "Mentions",
    access: "Access",
    groups: "Groups",
    tokens: "Tokens",
    account: "Account",
    audit: "Change log",
  },
  descriptions: {
    overview: "Who they are and how to reach them.",
    knowledge: "What they know: topics, level and who estimated it.",
    activity: "Changes of pages and boards you may read.",
    mentions: "Where the person is written about: pages, boards, relations and discussion.",
    spaceAccess: "The person's access to the spaces you manage. It is changed in the space settings.",
    ownAudit: "Who changed your access and account, and when.",
  },
  mentions: { usage: "Used on", relations: "Relations", discussion: "Discussion" },
  spaceAccess: { open: (space: string) => `Access in ${space}`, none: "You manage no space." },
};

export default en;
