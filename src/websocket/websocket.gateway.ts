import {
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server, Socket } from 'socket.io';

/**
 * Server-to-client push (notifications, data updates), one room per tenant.
 *
 * Connections are authenticated by the socket.io middleware registered in
 * ChatGateway (both gateways share the default namespace), which puts the
 * verified tenant on `client.data`. A socket is placed in its own tenant's room
 * automatically; clients cannot choose a room, so tenants cannot listen in on
 * each other.
 */
@WebSocketGateway({
  cors: { origin: process.env.FRONTEND_URL || 'http://localhost:5174', credentials: true },
})
export class WebsocketGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;
  private readonly logger = new Logger(WebsocketGateway.name);

  handleConnection(client: Socket) {
    const tenantId = (client.data as { tenantId?: string }).tenantId;
    if (!tenantId) {
      client.disconnect(true);
      return;
    }
    void client.join(`tenant-${tenantId}`);
    this.logger.debug(`Client ${client.id} joined its tenant room`);
  }

  emitToTenant(tenantId: string, event: string, data: any) {
    this.server.to(`tenant-${tenantId}`).emit(event, data);
  }

  emitNotification(tenantId: string, notification: any) {
    this.emitToTenant(tenantId, 'notification', notification);
  }

  emitDataUpdate(tenantId: string, type: string, data: any) {
    this.emitToTenant(tenantId, 'data-update', { type, data });
  }
}
