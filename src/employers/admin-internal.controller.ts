import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployersService } from './employers.service';

@Controller('employers/internal/admin')
@UseGuards(InternalServiceGuard)
export class EmployerAdminInternalController {
  constructor(private readonly employersService: EmployersService) {}

  @Post('summaries')
  summaries(@Body() body: { employerIds?: string[] }) {
    return this.employersService.getAdminSummaries(body.employerIds ?? []);
  }

  @Post('companies/search')
  listCompanies(@Body() body: { page?: number; limit?: number; q?: string }) {
    return this.employersService.listAdminCompanies(body);
  }

  @Post('companies/archive')
  archiveCompany(@Body() body: { employerId?: string }) {
    return this.employersService.archiveCompany((body.employerId ?? '').trim());
  }
}
