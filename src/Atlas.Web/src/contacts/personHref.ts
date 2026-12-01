/** The person page (`#/people/<contact>/<section>`), the place for everything about one person. */
export const personHref = (contactId: string, section?: string) => `#/people/${encodeURIComponent(contactId)}${section ? `/${section}` : ""}`;
/** The person page reached through an account only; the page resolves it to the account's contact. */
export const accountPersonHref = (accountId: string, section?: string) => `#/people/account/${encodeURIComponent(accountId)}${section ? `/${section}` : ""}`;
