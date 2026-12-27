import type { ChatAttachment } from '../types.ts';
import { apiUrl } from './appRelease.ts';

export interface CloudUploadResponse {
  ok: boolean;
  isCloud?: boolean;
  fileId?: string;
  name?: string;
  url?: string;
  thumbnailUrl?: string;
  sizeBytes?: number;
  filePath?: string;
  fileType?: string;
  fallback?: boolean;
  dataUrl?: string;
  error?: string;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file into data URL'));
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Expected string result from FileReader'));
      }
    };
    reader.readAsDataURL(blob);
  });
}

function generateAttachmentId(prefix = 'att'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Uploads an attachment to the secure cloud file storage service.
 * Supports images, documents (PDF, DOCX, TXT, etc.), audio, video, and code files.
 * If cloud credentials are not configured or the network is unavailable,
 * gracefully preserves local dataUrl so the app works 100% reliably.
 */
export async function uploadFileToCloudStorage(
  file: File,
  options?: {
    textContent?: string;
    folder?: string;
    id?: string;
  },
): Promise<ChatAttachment> {
  const attachmentId = options?.id || generateAttachmentId('file');
  const isImage = file.type.startsWith('image/');
  const kind: ChatAttachment['kind'] = isImage ? 'image' : 'file';

  let localDataUrl: string | undefined;
  try {
    localDataUrl = await blobToDataUrl(file);
  } catch {
    // If blob cannot be read into data URL, continue with text content if present
  }

  const baseAttachment: ChatAttachment = {
    id: attachmentId,
    kind,
    name: file.name || 'file',
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    dataUrl: localDataUrl,
    textContent: options?.textContent,
    isCloud: false,
  };

  // If we don't have a payload to upload, return base attachment
  if (!localDataUrl) {
    return baseAttachment;
  }

  try {
    const response = await fetch(apiUrl('/api/upload'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: localDataUrl,
        fileName: file.name,
        mimeType: file.type,
        folder: options?.folder,
      }),
    });

    if (!response.ok) {
      return baseAttachment;
    }

    const json = (await response.json()) as CloudUploadResponse;
    if (json.ok && json.isCloud && json.url) {
      return {
        ...baseAttachment,
        url: json.url,
        thumbnailUrl: json.thumbnailUrl || json.url,
        fileId: json.fileId,
        isCloud: true,
      };
    }

    return baseAttachment;
  } catch {
    // Seamless offline / local fallback
    return baseAttachment;
  }
}

/**
 * Uploads a base64 Data URL to cloud file storage.
 * Useful for pasted clipboard images or camera captures.
 */
export async function uploadDataUrlToCloudStorage(
  dataUrl: string,
  fileName: string,
  options?: {
    mimeType?: string;
    textContent?: string;
    folder?: string;
    id?: string;
  },
): Promise<ChatAttachment> {
  const attachmentId = options?.id || generateAttachmentId('img');
  const mimeType =
    options?.mimeType ||
    (dataUrl.match(/^data:([^;]+);/)?.[1] || 'application/octet-stream');
  const isImage = mimeType.startsWith('image/');
  const kind: ChatAttachment['kind'] = isImage ? 'image' : 'file';

  const baseAttachment: ChatAttachment = {
    id: attachmentId,
    kind,
    name: fileName,
    mimeType,
    dataUrl,
    textContent: options?.textContent,
    isCloud: false,
  };

  try {
    const response = await fetch(apiUrl('/api/upload'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: dataUrl,
        fileName,
        mimeType,
        folder: options?.folder,
      }),
    });

    if (!response.ok) {
      return baseAttachment;
    }

    const json = (await response.json()) as CloudUploadResponse;
    if (json.ok && json.isCloud && json.url) {
      return {
        ...baseAttachment,
        url: json.url,
        thumbnailUrl: json.thumbnailUrl || json.url,
        fileId: json.fileId,
        sizeBytes: json.sizeBytes,
        isCloud: true,
      };
    }

    return baseAttachment;
  } catch {
    return baseAttachment;
  }
}
