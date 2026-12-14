const kibibyte = 1024;
const mebibyte = 1024 * kibibyte;

export const limits = {
  packageBytes: 10 * mebibyte,
  packageFiles: 300,
  videoBytes: 20 * mebibyte,
  videoMinSeconds: 5,
  videoMaxSeconds: 60,
  videoMaxLongSide: 1280,
  videoMaxShortSide: 720,
  posterBytes: 300 * kibibyte,
} as const;

export function formatBytes(bytes: number): string {
  if (bytes < mebibyte) return `${Math.ceil(bytes / kibibyte)}KB`;
  return `${(bytes / mebibyte).toFixed(1)}MB`;
}
