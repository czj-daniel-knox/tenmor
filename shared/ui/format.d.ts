export function beautify(
  html: string,
  refs: string[],
  iconFn: (name: string, size?: number, cls?: string) => string,
  fileIconFn?: (filename?: string, size?: number) => string,
): string;
