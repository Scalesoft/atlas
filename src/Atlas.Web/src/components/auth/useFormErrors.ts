import { ref } from "vue";
import t from "../../i18n/components-login";

/**
 * What the fields of a sign-in or password form still need, said under each one (FormField, SettingsRow) in the language of the wiki instead
 * of the browser's bubble in the browser's language. The form is `novalidate`; the rules stay `required` and `minlength` on its inputs, and an
 * input's `name` is the key of its error. Typing in a field takes its error away.
 */
export function useFormErrors() {
  const errors = ref<Record<string, string | undefined>>({});
  /** True when the form may be sent; otherwise the first field to fix has the focus. */
  function check(event: Event) {
    errors.value = {};
    let first: HTMLInputElement | undefined;
    for (const input of (event.currentTarget as HTMLFormElement).querySelectorAll("input")) {
      const error = input.required && !input.value ? t.fieldRequired : input.value.length < input.minLength ? t.fieldTooShort(input.minLength) : undefined;
      if (!error) continue;
      errors.value[input.name] = error;
      first ??= input;
    }
    first?.focus();
    return !first;
  }
  function forget(event: Event) {
    delete errors.value[(event.target as HTMLInputElement).name];
  }
  return { errors, check, forget };
}
