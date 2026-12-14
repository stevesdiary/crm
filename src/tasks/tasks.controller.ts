import { Controller, Get, Post, Body, Param, Query, UseGuards, Request, Patch, Delete } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantGuard } from '../auth/tenant.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { TasksService } from './tasks.service';
import { CreateTaskDto, TaskQuery, UpdateTaskDto } from './tasks.dto';

@Controller('tasks')
@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
export class TasksController {
  constructor(private tasksService: TasksService) {}

  @Post() @RequirePermissions('tasks:write')
  create(@Request() req: any, @Body() dto: CreateTaskDto) {
    return this.tasksService.create(req.tenantId, dto);
  }

  @Get() @RequirePermissions('tasks:read')
  findAll(@Request() req: any, @Query() q: TaskQuery) {
    return this.tasksService.list(req.tenantId, { status: q.status, assignedTo: q.mine === 'true' ? req.user.id : undefined });
  }

  @Get(':id') @RequirePermissions('tasks:read')
  findOne(@Request() req: any, @Param('id') id: string) {
    return this.tasksService.get(req.tenantId, id);
  }

  @Patch(':id') @RequirePermissions('tasks:write')
  update(@Request() req: any, @Param('id') id: string, @Body() dto: UpdateTaskDto) {
    return this.tasksService.update(req.tenantId, id, dto);
  }

  @Delete(':id') @RequirePermissions('tasks:write')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.tasksService.remove(req.tenantId, id);
  }
}
