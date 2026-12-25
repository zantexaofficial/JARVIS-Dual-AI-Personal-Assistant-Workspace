import crypto from 'node:crypto';
import ImageKit from 'imagekit';

export interface ImageKitCredentials {
  publicKey: string;
  privateKey: string;
  urlEndpoint: string;
  isConfigured: boolean;
}

export function getImageKitCredentials(): ImageKitCredentials {
  const publicKey = (process.env.IMAGEKIT_PUBLIC_KEY || '').trim().replace(/^["']|["']$/g, '');
  const privateKey = (process.env.IMAGEKIT_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '');
  const urlEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/^["']|["']$/g, '');

  return {
    publicKey,
    privateKey,
    urlEndpoint,
    isConfigured: Boolean(publicKey && privateKey && urlEndpoint),
  };
}

export function isImageKitConfigured(): boolean {
  return getImageKitCredentials().isConfigured;
}

/**
 * Classifies an incoming file into structured cloud folders based on MIME type and file extension.
 * Supports images, documents (PDF, DOCX, TXT), media (audio/video), and code/archives.
 */
export function classifyCloudFolder(mimeType: string, fileName: string): string {
  const lowerMime = (mimeType || '').toLowerCase();
  const lowerExt = (fileName.split('.').pop() || '').toLowerCase();

  if (lowerMime.startsWith('image/')) {
    return '/jarvis/images';
  }

  if (
    lowerMime === 'application/pdf' ||
    lowerExt === 'pdf' ||
    lowerExt === 'doc' ||
    lowerExt === 'docx' ||
    lowerExt === 'xls' ||
    lowerExt === 'xlsx' ||
    lowerExt === 'ppt' ||
    lowerExt === 'pptx' ||
    lowerExt === 'txt' ||
    lowerExt === 'md' ||
    lowerExt === 'rtf' ||
    lowerExt === 'csv' ||
    lowerMime.includes('document') ||
    lowerMime.includes('word') ||
    lowerMime.includes('sheet') ||
    lowerMime.includes('presentation')
  ) {
    return '/jarvis/documents';
  }

  if (lowerMime.startsWith('audio/') || lowerMime.startsWith('video/')) {
    return '/jarvis/media';
  }

  return '/jarvis/files';
}

/**
 * Sanitizes file names to prevent directory traversal and invalid characters.
 */
export function sanitizeFileName(name: string, fallback = 'file'): string {
  if (!name || typeof name !== 'string') return `${fallback}-${Date.now().toString(36)}`;
  const clean = name
    .trim()
    .replace(/[/\\]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120);
  return clean || `${fallback}-${Date.now().toString(36)}`;
}

export interface UploadOptions {
  file: string | Buffer; // Base64 data URL, plain base64, buffer, or accessible URL
  fileName: string;
  folder?: string;
  tags?: string[];
  mimeType?: string;
}

export interface UploadSuccessResult {
  ok: true;
  isCloud: true;
  fileId: string;
  name: string;
  url: string;
  thumbnailUrl?: string;
  sizeBytes: number;
  filePath: string;
  fileType: string;
  height?: number;
  width?: number;
}

export interface UploadFallbackResult {
  ok: true;
  isCloud: false;
  fallback: true;
  name: string;
  dataUrl?: string;
  sizeBytes?: number;
  mimeType?: string;
}

export interface UploadErrorResult {
  ok: false;
  isCloud: boolean;
  error: string;
}

export type UploadResult = UploadSuccessResult | UploadFallbackResult | UploadErrorResult;

let imageKitInstance: ImageKit | null = null;
let lastCredentialsHash = '';

export function getImageKitClient(): ImageKit | null {
  const creds = getImageKitCredentials();
  if (!creds.isConfigured) {
    imageKitInstance = null;
    return null;
  }

  const hash = `${creds.publicKey}:${creds.privateKey}:${creds.urlEndpoint}`;
  if (imageKitInstance && lastCredentialsHash === hash) {
    return imageKitInstance;
  }

  imageKitInstance = new ImageKit({
    publicKey: creds.publicKey,
    privateKey: creds.privateKey,
    urlEndpoint: creds.urlEndpoint,
  });
  lastCredentialsHash = hash;
  return imageKitInstance;
}

/**
 * Uploads any image, document (PDF, DOCX, TXT), audio, video, or data file to ImageKit.
 * If credentials are not configured, returns a seamless fallback structure with local data.
 */
export async function uploadToStorage(options: UploadOptions): Promise<UploadResult> {
  const client = getImageKitClient();
  const safeName = sanitizeFileName(options.fileName, 'attachment');
  const targetFolder = options.folder || classifyCloudFolder(options.mimeType || '', safeName);

  if (!client) {
    // Graceful offline / unconfigured fallback
    const rawDataUrl = typeof options.file === 'string' && options.file.startsWith('data:')
      ? options.file
      : undefined;
    return {
      ok: true,
      isCloud: false,
      fallback: true,
      name: safeName,
      dataUrl: rawDataUrl,
      sizeBytes: typeof options.file === 'string' ? Math.round((options.file.length * 3) / 4) : undefined,
      mimeType: options.mimeType,
    };
  }

  try {
    const uploadResponse = await client.upload({
      file: options.file,
      fileName: safeName,
      folder: targetFolder,
      tags: options.tags || ['jarvis', 'chat-attachment'],
      useUniqueFileName: true,
    });

    return {
      ok: true,
      isCloud: true,
      fileId: uploadResponse.fileId,
      name: uploadResponse.name,
      url: uploadResponse.url,
      thumbnailUrl: uploadResponse.thumbnailUrl || uploadResponse.url,
      sizeBytes: uploadResponse.size,
      filePath: uploadResponse.filePath,
      fileType: uploadResponse.fileType,
      height: uploadResponse.height,
      width: uploadResponse.width,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? 'Upload failed');
    return {
      ok: false,
      isCloud: false,
      error: msg,
    };
  }
}

/**
 * Generates security parameters for client-side direct uploads.
 */
export function getStorageAuthenticationParameters(): {
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
  urlEndpoint: string;
} | null {
  const creds = getImageKitCredentials();
  if (!creds.isConfigured) return null;

  const client = getImageKitClient();
  if (!client) return null;

  const params = client.getAuthenticationParameters();
  return {
    ...params,
    publicKey: creds.publicKey,
    urlEndpoint: creds.urlEndpoint,
  };
}

/**
 * Deletes an asset from ImageKit by fileId.
 */
export async function deleteFromStorage(fileId: string): Promise<boolean> {
  const client = getImageKitClient();
  if (!client || !fileId) return false;

  try {
    await client.deleteFile(fileId);
    return true;
  } catch {
    return false;
  }
}
