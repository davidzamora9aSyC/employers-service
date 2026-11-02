import { BadRequestException, Controller, Delete, Get, Headers, Param, Query } from '@nestjs/common';
import { EmployerEmployeeAffiliateMembersService } from './employer-employee-affiliate-members.service';

@Controller('employers/employee-affiliate-members')
export class EmployerEmployeeAffiliateMembersController {
  constructor(private readonly members: EmployerEmployeeAffiliateMembersService) {}

  @Get()
  list(
    @Query('includeDisabled') includeDisabled?: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.members.listForEmployer(
      employerId,
      requesterAccountId,
      includeDisabled?.trim().toLowerCase() === 'true',
    );
  }

  @Get(':lookup')
  getByLookup(
    @Param('lookup') lookup: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.members.getByLookup(employerId, requesterAccountId, lookup);
  }

  @Delete(':lookup')
  remove(
    @Param('lookup') lookup: string,
    @Headers('x-subject-id') subjectId?: string,
    @Headers('x-auth-user-id') authUserId?: string,
  ) {
    const employerId = subjectId?.trim();
    const requesterAccountId = authUserId?.trim();
    if (!employerId || !requesterAccountId) {
      throw new BadRequestException('Contexto de empresa requerido');
    }
    return this.members.removeMember(employerId, requesterAccountId, lookup);
  }
}
