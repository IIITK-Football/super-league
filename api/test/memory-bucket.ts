// In-memory stand-in for an R2 bucket binding, for tests run in Node.
import type { Bucket } from '../../backend/lib/storage';

export function memoryBucket() {
  const objects = new Map<string, { body: Uint8Array; contentType?: string }>();
  const bucket: Bucket = {
    put: async (key, value, options) => {
      objects.set(key, { body: value instanceof Uint8Array ? value : new Uint8Array(value as ArrayBuffer), contentType: options?.httpMetadata?.contentType });
      return {};
    },
    delete: async (key) => { objects.delete(key); },
    get: async (key) => {
      const o = objects.get(key);
      return o ? { body: new Blob([o.body.slice()]).stream(), httpMetadata: { contentType: o.contentType } } : null;
    },
  };
  return { bucket, objects };
}

// In-memory stand-in for the read-only R2_VIDEO binding (head, and get with an optional byte range).
export function memoryVideoBucket(files: Record<string, string | Uint8Array>) {
  const bytes = (key: string) => {
    const file = files[key];
    return file === undefined ? null : typeof file === 'string' ? new TextEncoder().encode(file) : file;
  };
  return {
    head: async (key: string) => {
      const file = bytes(key);
      return file && { size: file.length };
    },
    get: async (key: string, options?: { range: { offset: number; length: number } }) => {
      const file = bytes(key);
      if (!file) return null;
      const part = options ? file.slice(options.range.offset, options.range.offset + options.range.length) : file;
      return { size: file.length, body: new Blob([part.slice()]).stream() };
    },
  };
}
