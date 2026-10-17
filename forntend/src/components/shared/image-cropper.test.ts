import { describe, expect, it, vi } from 'vitest';
import { cropAvatar, validateAvatarFile } from './image-cropper';

describe('ImageCropper', () => {
  it('accepts avatar image formats and rejects invalid or oversized input', () => {
    expect(validateAvatarFile(new File(['image'], 'face.webp', { type: 'image/webp' }))).toBeNull();
    expect(validateAvatarFile(new File(['text'], 'notes.txt', { type: 'text/plain' }))).toMatch(/JPG/);
    const large = new File(['image'], 'large.png', { type: 'image/png' });
    Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
    expect(validateAvatarFile(large)).toMatch(/10 MB/);
  });

  it('exports the selected crop at the configured square dimensions', async () => {
    const drawImage = vi.fn();
    const toBlob = vi.fn((callback: BlobCallback, type?: string) => callback(new Blob(['crop'], { type })));
    const originalCreate = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => tag === 'canvas'
      ? { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob } as unknown as HTMLCanvasElement
      : originalCreate(tag)) as typeof document.createElement);
    const image = { naturalWidth: 1200, naturalHeight: 800, src: 'blob:photo' } as HTMLImageElement;
    const result = await cropAvatar(image, 1.5, { x: 30, y: -20 }, 512);
    expect(result.type).toBe('image/webp');
    expect(drawImage).toHaveBeenCalledWith(image, expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number), 0, 0, 512, 512);
    const canvas = vi.mocked(document.createElement).mock.results[0].value as HTMLCanvasElement;
    expect(canvas.width).toBe(512); expect(canvas.height).toBe(512);
    vi.restoreAllMocks();
  });
});
