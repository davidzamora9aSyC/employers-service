import { IsEmail, IsOptional, IsString, MinLength, ValidateIf } from 'class-validator';

export class AcceptEmployerEmployeeAffiliateInviteDto {
  @IsEmail()
  email: string;

  /** Requerida solo si el correo aún no tiene cuenta (el backend valida). */
  @IsOptional()
  @IsString()
  @ValidateIf((dto) => typeof dto.password === 'string' && dto.password.length > 0)
  @MinLength(8)
  password?: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;
}

