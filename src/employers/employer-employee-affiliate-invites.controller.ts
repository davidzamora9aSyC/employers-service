import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Post } from '@nestjs/common';
import { EmployerEmployeeAffiliateInvitesService } from './employer-employee-affiliate-invites.service';
import { CreateEmployerEmployeeAffiliateInviteDto } from './dto/create-employer-employee-affiliate-invite.dto';
import { SendEmployerEmployeeAffiliateInviteDto } from './dto/send-employer-employee-affiliate-invite.dto';
import { AcceptEmployerEmployeeAffiliateInviteDto } from './dto/accept-employer-employee-affiliate-invite.dto';

@Controller('employers/employee-affiliate-invites')
export class EmployerEmployeeAffiliateInvitesController {
  constructor(private readonly invites: EmployerEmployeeAffiliateInvitesService) {}

  @Post()
  create(
    @Body() dto: CreateEmployerEmployeeAffiliateInviteDto,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const inviterAccountId = authUserId?.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.invites.createInvite({ employerId, inviterAccountId, dto });
  }

  @Get()
  list(
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.invites.listInvites(employerId, requesterAccountId);
  }

  @Delete(':inviteId')
  revokeInvite(
    @Param('inviteId') inviteId: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.invites.revokeInvite(employerId, inviteId, requesterAccountId);
  }

  @Post(':inviteId/link')
  issueLink(
    @Param('inviteId') inviteId: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.invites.issueInviteLink({
      employerId,
      inviteId,
      authUserId: requesterAccountId,
    });
  }

  @Post(':inviteId/send')
  send(
    @Param('inviteId') inviteId: string,
    @Body() dto: SendEmployerEmployeeAffiliateInviteDto,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.invites.sendInvite({
      employerId,
      inviteId,
      authUserId: requesterAccountId,
      channel: dto.channel,
      linkOnly: dto.linkOnly,
      token: dto.token,
      overrideEmail: dto.overrideEmail,
      overridePhoneE164: dto.overridePhoneE164,
    });
  }

  @Get(':token')
  getByToken(@Param('token') token: string) {
    return this.invites.getInvitePreviewByToken(token);
  }

  @Post(':token/accept')
  acceptByToken(
    @Param('token') token: string,
    @Body() dto: AcceptEmployerEmployeeAffiliateInviteDto,
  ) {
    return this.invites.acceptInviteByToken(token, dto);
  }
}
