export function formatPhotoCount(count: number): string {
  if (count === 1) return '1 fotografie';
  if (count >= 2 && count <= 4) return `${count} fotografie`;
  return `${count} fotografií`;
}
