import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_MESSAGE_LENGTH } from './chat.dto';

/** Only these user fields ever leave the API (never the password hash). */
const PUBLIC_USER = { select: { id: true, name: true, email: true } } as const;

@Injectable()
export class ChatService {
  constructor(private prisma: PrismaService) {}

  async createConversation(tenantId: string, creatorId: string, participantIds: string[], type: 'direct' | 'group' = 'direct', name?: string) {
    const ids = Array.from(new Set([...participantIds, creatorId]));
    if (type === 'direct' && ids.length !== 2) {
      throw new BadRequestException('A direct conversation has exactly two participants');
    }
    // Every participant must belong to the caller's tenant
    const found = await this.prisma.user.count({ where: { id: { in: ids }, tenantId, status: 'active' } });
    if (found !== ids.length) throw new BadRequestException('Unknown participant');

    return this.prisma.conversation.create({
      data: {
        tenantId,
        type,
        name,
        participants: { create: ids.map((userId) => ({ userId, tenantId })) },
      },
      include: { participants: { include: { user: PUBLIC_USER } } },
    });
  }

  async getUserConversations(tenantId: string, userId: string) {
    return this.prisma.conversation.findMany({
      where: { tenantId, participants: { some: { userId } } },
      include: {
        participants: { include: { user: PUBLIC_USER } },
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async isParticipant(tenantId: string, conversationId: string, userId: string): Promise<boolean> {
    const row = await this.prisma.conversationParticipant.findFirst({
      where: { tenantId, conversationId, userId },
      select: { id: true },
    });
    return !!row;
  }

  private async assertParticipant(tenantId: string, conversationId: string, userId: string) {
    if (!(await this.isParticipant(tenantId, conversationId, userId))) {
      throw new ForbiddenException('Not a participant of this conversation');
    }
  }

  async sendMessage(tenantId: string, conversationId: string, senderId: string, content: string) {
    const text = typeof content === 'string' ? content.trim() : '';
    if (!text || text.length > MAX_MESSAGE_LENGTH) {
      throw new BadRequestException(`Message must be 1-${MAX_MESSAGE_LENGTH} characters`);
    }
    await this.assertParticipant(tenantId, conversationId, senderId);

    const message = await this.prisma.message.create({
      data: { tenantId, conversationId, senderId, content: text },
      include: { sender: PUBLIC_USER },
    });
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    return message;
  }

  async getMessages(tenantId: string, conversationId: string, userId: string, limit = 50) {
    await this.assertParticipant(tenantId, conversationId, userId);
    return this.prisma.message.findMany({
      where: { tenantId, conversationId },
      orderBy: { createdAt: 'asc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: { sender: PUBLIC_USER },
    });
  }
}
