import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployerEmployeeAffiliateMembersService } from './employer-employee-affiliate-members.service';

@Controller('employers/internal/employee-affiliates')
@UseGuards(InternalServiceGuard)
export class EmployeeAffiliatesInternalController {
  constructor(private readonly members: EmployerEmployeeAffiliateMembersService) {}

  @Get('by-auth-user/:authUserId')
  resolveByAuthUser(@Param('authUserId') authUserId: string) {
    return this.members.resolveActiveByAuthUserId(authUserId.trim());
  }

  @Post('validate')
  validate(@Body() body: { employerId?: string; authUserId?: string }) {
    return this.members.assertBelongsToEmployer({
      employerId: (body.employerId ?? '').trim(),
      authUserId: (body.authUserId ?? '').trim(),
    });
  }
}

