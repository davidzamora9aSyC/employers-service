import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployerEmployeeAffiliateMembersService } from './employer-employee-affiliate-members.service';
import { EmployersService } from './employers.service';

@Controller('employers/internal')
@UseGuards(InternalServiceGuard)
export class EmployerBookingInternalController {
  constructor(
    private readonly members: EmployerEmployeeAffiliateMembersService,
    private readonly employersService: EmployersService,
  ) {}

  @Get('employee-affiliates/by-auth-user/:authUserId/booking-context')
  async bookingContext(@Param('authUserId') authUserId: string) {
    const affiliate = await this.members.resolveActiveByAuthUserId(authUserId.trim());
    const carePolicy = await this.employersService.getInternalCarePolicy(affiliate.employerId);
    return {
      employerId: affiliate.employerId,
      authUserId: affiliate.authUserId,
      patientId: affiliate.patientId,
      carePolicy,
    };
  }
}
