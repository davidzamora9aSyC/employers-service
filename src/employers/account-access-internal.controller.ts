import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployersService } from './employers.service';

@Controller('employers/internal/account-access')
@UseGuards(InternalServiceGuard)
export class AccountAccessInternalController {
  constructor(private readonly employersService: EmployersService) {}

  @Post('disable')
  disable(@Body() body: { authUserId?: string; employerId?: string }) {
    return this.employersService.disableAccountAccess({
      authUserId: (body.authUserId ?? '').trim(),
      employerId: body.employerId?.trim() || undefined,
    });
  }

  @Post('impact')
  impact(@Body() body: { authUserId?: string; employerId?: string }) {
    return this.employersService.getAccountDeletionImpact({
      authUserId: (body.authUserId ?? '').trim(),
      employerId: body.employerId?.trim() || undefined,
    });
  }
}
