import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  WebSocketServer,
  OnGatewayInit,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { ChatService } from './chat.service';
import { PrismaService } from '../prisma/prisma.service';

interface SocketIdentity {
  userId?: string;
  tenantId?: string;
}

/**
 * Real-time chat. Every connection must present a valid access token in the
 * handshake (`io(url, { auth: { token } })`). Identity and tenant come from the
 * token and the database, never from message payloads, and a socket can only
 * join or post to conversations it participates in. Handlers answer through the
 * socket.io acknowledgement callback: `{ ok: true }`, the saved message, or `{ error }`.
 */
@WebSocketGateway({
  cors: { origin: process.env.FRONTEND_URL || 'http://localhost:5174', credentials: true },
})
export class ChatGateway implements OnGatewayInit {
  @WebSocketServer()
  server!: Server;
  private readonly logger = new Logger(ChatGateway.name);

  constructor(
    private readonly chatService: ChatService,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Authenticate in socket.io middleware so the connection is refused (the client
   * sees `connect_error`) before it can emit anything; there is no window in which
   * an unauthenticated socket is connected.
   */
  afterInit(server: Server) {
    server.use(async (client, next) => {
      try {
        const token = client.handshake.auth?.token;
        if (typeof token !== 'string' || !token) throw new Error('missing token');
        const payload = await this.jwt.verifyAsync<{ sub: string }>(token);
        const user = await this.prisma.user.findUnique({
          where: { id: payload.sub },
          select: { id: true, tenantId: true, status: true },
        });
        if (!user || user.status !== 'active') throw new Error('inactive user');
        (client.data as SocketIdentity).userId = user.id;
        (client.data as SocketIdentity).tenantId = user.tenantId;
        next();
      } catch {
        this.logger.warn('Rejected unauthenticated websocket connection');
        next(new Error('Unauthorized'));
      }
    });
  }

  private identity(client: Socket): Required<SocketIdentity> | null {
    const { userId, tenantId } = client.data as SocketIdentity;
    return userId && tenantId ? { userId, tenantId } : null;
  }

  @SubscribeMessage('joinRoom')
  async handleJoinRoom(@MessageBody() data: { conversationId?: string }, @ConnectedSocket() client: Socket) {
    const who = this.identity(client);
    if (!who || typeof data?.conversationId !== 'string') return { error: 'Unauthorized' };
    if (!(await this.chatService.isParticipant(who.tenantId, data.conversationId, who.userId))) {
      return { error: 'Not a participant' };
    }
    await client.join(data.conversationId);
    return { ok: true, conversationId: data.conversationId };
  }

  @SubscribeMessage('sendMessage')
  async handleSendMessage(@MessageBody() data: { conversationId?: string; content?: string }, @ConnectedSocket() client: Socket) {
    const who = this.identity(client);
    if (!who || typeof data?.conversationId !== 'string') return { error: 'Unauthorized' };
    try {
      const message = await this.chatService.sendMessage(who.tenantId, data.conversationId, who.userId, data.content as string);
      this.server.to(data.conversationId).emit('newMessage', message);
      return message;
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Failed' };
    }
  }
}
