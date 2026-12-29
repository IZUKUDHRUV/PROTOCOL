/**
 * Checks how an email address is written. It cannot tell whether the inbox exists.
 * @returns {{ ok: true, email: string } | { ok: false, error: string }}
 */
export function checkEmail(value) {
  const email = String(value ?? '').trim();
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const labels = domain.split('.');
  const ok =
    at > 0 && email.length <= 254 && local.length <= 64 &&
    /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local) &&
    labels.length >= 2 &&
    labels.every((l) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(l)) &&
    /^(?:[A-Za-z]{2,}|xn--[A-Za-z0-9-]+)$/.test(labels.at(-1));
  return ok ? { ok, email } : { ok: false, error: 'Enter a valid email address, for example name@example.com.' };
}
