import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class SendEmployerEmployeeAffiliateInviteDto {
  @IsOptional()
  @IsBoolean()
  linkOnly?: boolean;

  @ValidateIf((dto: SendEmployerEmployeeAffiliateInviteDto) => !dto.linkOnly)
  @IsIn(['email', 'whatsapp'])
  channel?: 'email' | 'whatsapp';

  @IsOptional()
  @IsString()
  @MaxLength(128)
  token?: string;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  overrideEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  overridePhoneE164?: string;
}
