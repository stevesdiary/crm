import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ChatService {
  constructor(private prisma: PrismaService) {}

  async createConversation(tenantId: string, participantIds: string[], type: string = 'direct', name?: string) {
    return this.prisma.conversation.create({
      data: {
        tenantId,
        type,
        name,
        participants: {
          create: participantIds.map((userId) => ({
            userId,
            tenantId,
          })),
        },
      },
      include: {
        participants: {
          include: {
            user: true,
          },
        },
      },
    });
  }

  async getUserConversations(tenantId: string, userId: string) {
    return this.prisma.conversation.findMany({
      where: {
        tenantId,
        participants: {
          some: {
            userId,
          },
        },
      },
      include: {
        participants: {
          include: {
            user: true,
          },
        },
        messages: {
          orderBy: {
            createdAt: 'desc',
          },
          take: 1,
        },
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });
  }

  async sendMessage(tenantId: string, conversationId: string, senderId: string, content: string) {
    const message = await this.prisma.message.create({
      data: {
        tenantId,
        conversationId,
        senderId,
        content,
      },
      include: {
        sender: true,
      },
    });

    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return message;
  }

  async getMessages(tenantId: string, conversationId: string, limit: number = 50) {
    return this.prisma.message.findMany({
      where: {
        tenantId,
        conversationId,
      },
      orderBy: {
        createdAt: 'asc',
      },
      take: limit,
      include: {
        sender: true,
      },
    });
  }
}
