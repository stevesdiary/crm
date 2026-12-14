import { Injectable } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/** Where file bytes live. The app depends on this, so tests (and other vendors) can swap it. */
export abstract class ObjectStorage {
  abstract isConfigured(): boolean;
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract remove(key: string): Promise<void>;
  /** A time-limited link that downloads the object as an attachment. */
  abstract signedDownloadUrl(key: string, filename: string, expiresInSeconds: number): Promise<string>;
}

/** Backblaze B2 through its S3-compatible API. Configure with B2_* environment variables. */
@Injectable()
export class B2ObjectStorage extends ObjectStorage {
  private client?: S3Client;

  isConfigured(): boolean {
    return !!(process.env.B2_KEY_ID && process.env.B2_APPLICATION_KEY && process.env.B2_BUCKET_NAME);
  }

  private s3(): S3Client {
    if (!this.client) {
      this.client = new S3Client({
        endpoint: process.env.B2_ENDPOINT || 'https://s3.us-west-000.backblazeb2.com',
        region: process.env.B2_REGION || 'us-west-000',
        credentials: { accessKeyId: process.env.B2_KEY_ID!, secretAccessKey: process.env.B2_APPLICATION_KEY! },
      });
    }
    return this.client;
  }

  async put(key: string, body: Buffer, contentType: string) {
    await this.s3().send(new PutObjectCommand({ Bucket: process.env.B2_BUCKET_NAME, Key: key, Body: body, ContentType: contentType }));
  }

  async remove(key: string) {
    await this.s3().send(new DeleteObjectCommand({ Bucket: process.env.B2_BUCKET_NAME, Key: key }));
  }

  signedDownloadUrl(key: string, filename: string, expiresInSeconds: number) {
    const safe = filename.replace(/[^\w.\- ]/g, '_');
    return getSignedUrl(
      this.s3(),
      new GetObjectCommand({ Bucket: process.env.B2_BUCKET_NAME, Key: key, ResponseContentDisposition: `attachment; filename="${safe}"` }),
      { expiresIn: expiresInSeconds },
    );
  }
}
