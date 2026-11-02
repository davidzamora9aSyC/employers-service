import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
} from '@nestjs/common';
import { EmployerInvitesService } from './employer-invites.service';
import { CreateEmployerInviteDto } from './dto/create-employer-invite.dto';
import { AcceptEmployerInviteDto } from './dto/accept-employer-invite.dto';
import { EmployerInviteTokenDto } from './dto/employer-invite-preview.dto';
import { SendEmployerInviteDto } from './dto/send-employer-invite.dto';

@Controller('employers')
export class EmployerInvitesController {
  constructor(private readonly employerInvitesService: EmployerInvitesService) {}

  @Post('invites')
  createInvite(
    @Body() dto: CreateEmployerInviteDto,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const inviterAccountId = authUserId?.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.employerInvitesService.createInvite({
      employerId,
      inviterAccountId,
      dto,
    });
  }

  @Post('invites/preview')
  previewInvite(@Body() dto: EmployerInviteTokenDto) {
    return this.employerInvitesService.getInvitePreviewByToken(dto.token);
  }

  @Post('invites/accept')
  acceptInviteByToken(@Body() dto: AcceptEmployerInviteDto & EmployerInviteTokenDto) {
    return this.employerInvitesService.acceptInviteByToken({ ...dto, token: dto.token });
  }

  @Get('invites')
  listInvites(
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const inviterAccountId = authUserId?.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.employerInvitesService.listInvites(employerId, inviterAccountId);
  }

  @Get('invites/:token')
  getInvite(@Param('token') token: string) {
    return this.employerInvitesService.getInviteByToken(token);
  }

  @Post('invites/:inviteId/send')
  resendInvite(
    @Param('inviteId') inviteId: string,
    @Body() dto: SendEmployerInviteDto,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const inviterAccountId = authUserId?.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.employerInvitesService.resendInvite({
      employerId,
      inviteId,
      authUserId: inviterAccountId,
      channel: dto.channel,
      token: dto.token,
      overridePhoneE164: dto.overridePhoneE164,
    });
  }

  @Delete('invites/:inviteId')
  revokeInvite(
    @Param('inviteId') inviteId: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const inviterAccountId = authUserId?.trim();
    if (!employerId || !inviterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.employerInvitesService.revokeInvite(
      employerId,
      inviteId,
      inviterAccountId,
    );
  }

  @Post('invites/:token/accept')
  acceptInvite(@Param('token') token: string, @Body() dto: AcceptEmployerInviteDto) {
    return this.employerInvitesService.acceptInvite(token, dto);
  }
}
