import { Controller, Get, Post, Body, Param, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ChatService } from './chat.service';
import { CreateConversationDto } from './chat.dto';

@Controller('chat')
@UseGuards(JwtAuthGuard, TenantGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('conversations')
  createConversation(@Request() req: any, @Body() body: CreateConversationDto) {
    return this.chatService.createConversation(req.tenantId, req.user.id, body.participantIds, body.type, body.name);
  }

  @Get('conversations')
  getUserConversations(@Request() req: any) {
    return this.chatService.getUserConversations(req.tenantId, req.user.id);
  }

  @Get('conversations/:id/messages')
  getMessages(@Request() req: any, @Param('id') conversationId: string) {
    return this.chatService.getMessages(req.tenantId, conversationId, req.user.id);
  }
}
