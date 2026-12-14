export function localReturnPath(value: string | null, origin: string) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const url = new URL(value, origin);
  if (url.origin !== origin || /^\/(sign-in|sign-up|accept-invitation)(\/|$)/.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}
