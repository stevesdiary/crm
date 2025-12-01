import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { FilesRepository } from './files.repository';

@Injectable()
export class FilesService {
  private s3Client: S3Client;
  private bucketName: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly filesRepository: FilesRepository,
  ) {
    this.s3Client = new S3Client({
      endpoint: 'https://s3.us-west-000.backblazeb2.com',
      region: 'us-west-000',
      credentials: {
        accessKeyId: this.configService.get('B2_KEY_ID')!,
        secretAccessKey: this.configService.get('B2_APPLICATION_KEY')!,
      },
    });
    this.bucketName = this.configService.get('B2_BUCKET_NAME')!;
  }

  async uploadFile(file: Express.Multer.File, tenantId: string, requestId: string, entityType: string) {
    const timestamp = Date.now();
    const fileExtension = file.originalname.split('.').pop();
    const key = `${tenantId}/${entityType}/${requestId}/${timestamp}-${file.originalname}`;
    
    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
    });

    await this.s3Client.send(command);
    const url = `https://s3.us-west-000.backblazeb2.com/${this.bucketName}/${key}`;
    
    return this.filesRepository.create(tenantId, {
      filename: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      url,
      key,
      requestId,
      entityType,
    });
  }

  async findAll(tenantId: string) {
    return this.filesRepository.findAll(tenantId);
  }

  async findByEntity(tenantId: string, entityType: string, requestId: string) {
    return this.filesRepository.findByEntity(tenantId, entityType, requestId);
  }

  async deleteFile(key: string): Promise<void> {
    const command = new DeleteObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    await this.s3Client.send(command);
  }

  async getSignedUrl(key: string): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucketName,
      Key: key,
    });

    return getSignedUrl(this.s3Client, command, { expiresIn: 3600 });
  }
}