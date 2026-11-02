import { IsBoolean, IsOptional } from 'class-validator';

export class UpdateEmployerCarePolicyDto {
  @IsOptional()
  @IsBoolean()
  requireTicketForCorporateCoverage?: boolean;

  @IsOptional()
  @IsBoolean()
  allowImplicitCareRequestOnBooking?: boolean;

  @IsOptional()
  @IsBoolean()
  noShowNotifyEmployer?: boolean;
}

