import { describe, expect, it } from "vitest";
import auth from "./components-auth";
import home from "./components-home";
import login from "./components-login";
import objects from "./components-objects";
import personal from "./components-personal";
import search from "./components-search";
import contacts from "./contacts-ui";
import history from "./components-history";
import loadMore from "./load-more";
import setup from "./settings-setup";
import settings from "./settings-shell";
import shell from "./shell";

// SHELL-22: a failed load is retried under one name. „Načíst znovu“ stays only where it discards a draft after a conflict.
describe("retry wording", () => {
  it("says „Zkusit znovu“ wherever a failed load is retried", () => {
    const labels = [auth.recovery.reload, home.retry, login.reload, objects.unlinked.reload, personal.items.reload, personal.panel.retry, search.notifications.reload,
      contacts.directory.reload, contacts.duplicates.reload, contacts.overviewView.reload, history.panel.retry, history.panel.retryFilter, history.panel.retryPreview,
      loadMore.retry, setup.reload, settings.trash.reload, shell.common.retry];
    expect(new Set(labels)).toEqual(new Set([shell.common.retry]));
    expect(shell.common.retry).toBe("Zkusit znovu");
  });
});
