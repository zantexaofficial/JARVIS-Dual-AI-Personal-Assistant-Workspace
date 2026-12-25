import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCloudFolder,
  getImageKitCredentials,
  isImageKitConfigured,
  sanitizeFileName,
  uploadToStorage,
  getStorageAuthenticationParameters,
  deleteFromStorage,
} from '../imagekit.ts';

describe('ImageKit Cloud Storage Service', () => {
  it('correctly parses environment credentials and strips enclosing quotes', () => {
    const origPublic = process.env.IMAGEKIT_PUBLIC_KEY;
    const origPrivate = process.env.IMAGEKIT_PRIVATE_KEY;
    const origEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;

    try {
      delete process.env.IMAGEKIT_PUBLIC_KEY;
      delete process.env.IMAGEKIT_PRIVATE_KEY;
      delete process.env.IMAGEKIT_URL_ENDPOINT;

      assert.equal(isImageKitConfigured(), false);
      assert.deepEqual(getImageKitCredentials(), {
        publicKey: '',
        privateKey: '',
        urlEndpoint: '',
        isConfigured: false,
      });

      process.env.IMAGEKIT_PUBLIC_KEY = '"public_test_123"';
      process.env.IMAGEKIT_PRIVATE_KEY = "'private_test_456'";
      process.env.IMAGEKIT_URL_ENDPOINT = 'https://ik.imagekit.io/test_demo';

      const creds = getImageKitCredentials();
      assert.equal(creds.publicKey, 'public_test_123');
      assert.equal(creds.privateKey, 'private_test_456');
      assert.equal(creds.urlEndpoint, 'https://ik.imagekit.io/test_demo');
      assert.equal(creds.isConfigured, true);
      assert.equal(isImageKitConfigured(), true);
    } finally {
      if (origPublic !== undefined) process.env.IMAGEKIT_PUBLIC_KEY = origPublic;
      else delete process.env.IMAGEKIT_PUBLIC_KEY;
      if (origPrivate !== undefined) process.env.IMAGEKIT_PRIVATE_KEY = origPrivate;
      else delete process.env.IMAGEKIT_PRIVATE_KEY;
      if (origEndpoint !== undefined) process.env.IMAGEKIT_URL_ENDPOINT = origEndpoint;
      else delete process.env.IMAGEKIT_URL_ENDPOINT;
    }
  });

  it('classifies images, documents, PDFs, audio/video, and code into structured cloud folders', () => {
    // Images
    assert.equal(classifyCloudFolder('image/png', 'photo.png'), '/jarvis/images');
    assert.equal(classifyCloudFolder('image/jpeg', 'camera.jpg'), '/jarvis/images');
    assert.equal(classifyCloudFolder('image/webp', 'avatar.webp'), '/jarvis/images');

    // Documents & PDFs
    assert.equal(classifyCloudFolder('application/pdf', 'invoice.pdf'), '/jarvis/documents');
    assert.equal(classifyCloudFolder('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'proposal.docx'), '/jarvis/documents');
    assert.equal(classifyCloudFolder('text/plain', 'notes.txt'), '/jarvis/documents');
    assert.equal(classifyCloudFolder('text/markdown', 'README.md'), '/jarvis/documents');
    assert.equal(classifyCloudFolder('text/csv', 'data.csv'), '/jarvis/documents');

    // Media
    assert.equal(classifyCloudFolder('audio/mpeg', 'voice.mp3'), '/jarvis/media');
    assert.equal(classifyCloudFolder('video/mp4', 'screen.mp4'), '/jarvis/media');

    // Generic archives / code / other
    assert.equal(classifyCloudFolder('application/zip', 'project.zip'), '/jarvis/files');
    assert.equal(classifyCloudFolder('application/json', 'config.json'), '/jarvis/files');
  });

  it('sanitizes file names securely preventing directory traversal', () => {
    assert.equal(sanitizeFileName('../../etc/passwd.pdf'), '.._.._etc_passwd.pdf');
    assert.equal(sanitizeFileName('report 2026 (draft) #1.pdf'), 'report_2026__draft___1.pdf');
    assert.equal(sanitizeFileName('').startsWith('file-'), true);
    assert.equal(sanitizeFileName('a'.repeat(200) + '.png').length <= 120, true);
  });

  it('returns graceful fallback when credentials are not configured without crashing', async () => {
    const origPublic = process.env.IMAGEKIT_PUBLIC_KEY;
    const origPrivate = process.env.IMAGEKIT_PRIVATE_KEY;
    const origEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;

    try {
      delete process.env.IMAGEKIT_PUBLIC_KEY;
      delete process.env.IMAGEKIT_PRIVATE_KEY;
      delete process.env.IMAGEKIT_URL_ENDPOINT;

      const dummyDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const result = await uploadToStorage({
        file: dummyDataUrl,
        fileName: 'test.png',
        mimeType: 'image/png',
      });

      assert.equal(result.ok, true);
      assert.equal(result.isCloud, false);
      if ('fallback' in result) {
        assert.equal(result.fallback, true);
        assert.equal(result.name, 'test.png');
        assert.equal(result.dataUrl, dummyDataUrl);
      }

      assert.equal(getStorageAuthenticationParameters(), null);
      assert.equal(await deleteFromStorage('fake-id'), false);
    } finally {
      if (origPublic !== undefined) process.env.IMAGEKIT_PUBLIC_KEY = origPublic;
      if (origPrivate !== undefined) process.env.IMAGEKIT_PRIVATE_KEY = origPrivate;
      if (origEndpoint !== undefined) process.env.IMAGEKIT_URL_ENDPOINT = origEndpoint;
    }
  });
});
