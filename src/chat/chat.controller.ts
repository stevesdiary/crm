import { Controller, Get, Post, Body, Param, UseGuards, Request, Query } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { ChatService } from './chat.service';

@Controller('chat')
@UseGuards(JwtAuthGuard, TenantGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('conversations')
  createConversation(@Request() req: any, @Body() body: { participantIds: string[]; type?: string; name?: string }) {
    // Add current user to participants if not already included
    const participants = body.participantIds.includes(req.user.id) 
      ? body.participantIds 
      : [...body.participantIds, req.user.id];
      
    return this.chatService.createConversation(req.tenantId, participants, body.type, body.name);
  }

  @Get('conversations')
  getUserConversations(@Request() req: any) {
    return this.chatService.getUserConversations(req.tenantId, req.user.id);
  }

  @Get('conversations/:id/messages')
  getMessages(@Request() req: any, @Param('id') conversationId: string) {
    return this.chatService.getMessages(req.tenantId, conversationId);
  }
}
