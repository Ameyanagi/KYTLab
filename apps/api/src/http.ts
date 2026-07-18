export class PublicError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const requireValue = <T>(
  value: T | null | undefined,
  status: number,
  message: string,
): T => {
  if (value == null) throw new PublicError(status, message);
  return value;
};
