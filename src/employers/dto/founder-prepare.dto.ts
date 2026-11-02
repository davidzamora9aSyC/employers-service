import { IsEmail, IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class FounderPrepareDto {
  @IsUUID()
  employerId!: string;

  @IsString()
  @MinLength(2)
  displayName!: string;

  @IsString()
  @MinLength(5)
  taxId!: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  phoneNumber?: string;
}
