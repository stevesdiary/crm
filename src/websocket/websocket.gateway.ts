import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class WebsocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket) {
    console.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('join-tenant')
  handleJoinTenant(client: Socket, tenantId: string) {
    client.join(`tenant-${tenantId}`);
    return { event: 'joined-tenant', data: tenantId };
  }

  @SubscribeMessage('leave-tenant')
  handleLeaveTenant(client: Socket, tenantId: string) {
    client.leave(`tenant-${tenantId}`);
    return { event: 'left-tenant', data: tenantId };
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