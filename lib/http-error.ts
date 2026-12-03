/** An error with an HTTP status, safe to show to the user. No framework deps (usable in scripts). */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
