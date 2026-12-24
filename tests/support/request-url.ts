/** Extracts the URL string from a `fetch` `RequestInfo | URL` input without `String(object)`. */
export function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") {
    return input;
  }
  return input instanceof URL ? input.href : input.url;
}
