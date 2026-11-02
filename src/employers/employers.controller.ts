import { Body, Controller, Get, Headers, Post, ForbiddenException, Patch, Query } from '@nestjs/common';
import { EmployersService } from './employers.service';
import { EmployerOnboardingStepDto } from './dto/employer-onboarding-step.dto';
import { UpdateEmployerCarePolicyDto } from './dto/update-employer-care-policy.dto';
import { UpdateEmployerProfileDto } from './dto/update-employer-profile.dto';

@Controller('employers')
export class EmployersController {
  constructor(private readonly employersService: EmployersService) {}

  @Get('catalogs/ciiu/search')
  searchCiiu(
    @Query('q') q?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.employersService.searchCiiu({
      q,
      limit: parsedLimit !== undefined && Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });
  }

  @Get('me')
  async me(
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    return this.employersService.getMe(authUserId!.trim(), subjectId);
  }

  @Patch('me')
  async updateMe(
    @Body() dto: UpdateEmployerProfileDto,
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const employerId = subjectId?.trim();
    return this.employersService.updateProfile(authUserId!.trim(), employerId, dto);
  }

  @Post('me/onboarding/complete')
  async completeOnboarding(
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const sid = subjectId?.trim();
    if (sid) {
      await this.employersService.assertAuthUser(sid, authUserId!.trim());
    }
    return this.employersService.completeOnboarding(authUserId!.trim(), sid);
  }

  @Get('me/onboarding')
  async getOnboarding(
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const sid = subjectId?.trim();
    if (sid) {
      await this.employersService.assertAuthUser(sid, authUserId!.trim());
    }
    return this.employersService.getOnboardingStatus(authUserId!.trim(), sid);
  }

  @Post('me/onboarding/step')
  async setOnboardingStep(
    @Body() dto: EmployerOnboardingStepDto,
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const sid = subjectId?.trim();
    if (sid) {
      await this.employersService.assertAuthUser(sid, authUserId!.trim());
    }
    return this.employersService.setOnboardingStep(authUserId!.trim(), dto.step, sid);
  }

  @Get('me/care-policy')
  async getCarePolicy(
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const employerId = subjectId?.trim();
    return this.employersService.getCarePolicy(authUserId!.trim(), employerId);
  }

  @Get('members')
  async listMembers(
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
    @Query('includeDisabled') includeDisabled?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    return this.employersService.listAdminMembers(authUserId!.trim(), subjectId, includeDisabled === 'true');
  }

  @Patch('me/care-policy')
  async updateCarePolicy(
    @Body() dto: UpdateEmployerCarePolicyDto,
    @Headers('x-auth-user-id') authUserId?: string,
    @Headers('x-role') role?: string,
    @Headers('x-subject-id') subjectId?: string,
  ) {
    this.ensureEmployer(role, authUserId);
    const employerId = subjectId?.trim();
    return this.employersService.updateCarePolicy(authUserId!.trim(), employerId, dto);
  }

  private ensureEmployer(role?: string, authUserId?: string) {
    if (role?.toUpperCase() !== 'EMPLOYER' || !authUserId?.trim()) {
      throw new ForbiddenException('No autorizado');
    }
  }
}
