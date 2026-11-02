import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { InternalServiceGuard } from '../common/guards/internal-service.guard';
import { EmployersService } from './employers.service';
import { FounderPrepareDto } from './dto/founder-prepare.dto';
import { FounderFinalizeDto } from './dto/founder-finalize.dto';
import { FounderRollbackDto } from './dto/founder-rollback.dto';

@Controller('employers/internal/founder')
@UseGuards(InternalServiceGuard)
export class FounderInternalController {
  constructor(private readonly employersService: EmployersService) {}

  @Post('prepare')
  prepare(@Body() dto: FounderPrepareDto) {
    return this.employersService.founderPrepare(dto);
  }

  @Post('finalize')
  finalize(@Body() dto: FounderFinalizeDto) {
    return this.employersService.founderFinalize(dto);
  }

  @Post('rollback')
  rollback(@Body() dto: FounderRollbackDto) {
    return this.employersService.founderRollback(dto);
  }
}
