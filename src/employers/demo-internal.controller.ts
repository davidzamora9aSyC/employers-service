import { Body, Controller, Headers, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployersService } from './employers.service';

@Controller('employers/internal/demo')
@UseGuards(InternalServiceGuard)
export class DemoInternalController {
  constructor(private readonly employersService: EmployersService) {}

  @Post('sync')
  sync(
    @Body() body: { employerId?: string; mode?: 'FRESH' | 'READY' },
    @Headers('x-role') role?: string,
  ) {
    if (role?.toUpperCase() !== 'SYSTEM') {
      throw new UnauthorizedException('No autorizado');
    }
    return this.employersService.syncDemoEmployer({
      employerId: body.employerId ?? '',
      mode: body.mode === 'READY' ? 'READY' : 'FRESH',
    });
  }

  @Post('member')
  syncMember(
    @Body() body: {
      employerId?: string;
      authUserId?: string;
      productRole?: string;
      firstName?: string;
      lastName?: string;
    },
    @Headers('x-role') role?: string,
  ) {
    if (role?.toUpperCase() !== 'SYSTEM') {
      throw new UnauthorizedException('No autorizado');
    }
    if (!body.employerId || !body.authUserId) {
      throw new UnauthorizedException('employerId y authUserId son requeridos');
    }
    return this.employersService.syncDemoMember({
      employerId: body.employerId,
      authUserId: body.authUserId,
      productRole: body.productRole ?? 'EMPLOYER_BILLING',
      firstName: body.firstName,
      lastName: body.lastName,
    });
  }
}
